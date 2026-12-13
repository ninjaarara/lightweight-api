use crate::api_keys::ApiKeyPolicy;
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    routing::get,
};
use reqwest::{Client, redirect::Policy};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{collections::HashSet, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;

const BASE_URL: &str = "https://mangaku.online";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct MangakuState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct PageQuery {
    page: Option<u32>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
}

type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::limited(5))
        .user_agent(UA)
        .build()
        .expect("mangaku http client");
    let state = MangakuState {
        http,
        token,
        db,
        policy,
    };

    Router::new()
        .route("/api/v1/mangaku/latest", get(latest))
        .route("/api/v1/mangaku/index/{letter}", get(by_index))
        .route("/api/v1/mangaku/genres", get(genres))
        .route("/api/v1/mangaku/genre/{slug}", get(by_genre))
        .route("/api/v1/mangaku/search", get(search))
        .route("/api/v1/mangaku/manga/{slug}", get(manga_detail))
        .route(
            "/api/v1/mangaku/manga/{slug}/chapter/{chapter}",
            get(chapter_pages),
        )
        .with_state(state)
}

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

async fn authorize(headers: &HeaderMap, state: &MangakuState) -> ApiResult<()> {
    let required = state
        .policy
        .required(&state.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "security policy unavailable"))?;
    if !required {
        return Ok(());
    }
    let presented = headers
        .get(AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .unwrap_or("");
    if presented.is_empty() {
        return Err(err(StatusCode::UNAUTHORIZED, "missing bearer token"));
    }
    if presented.as_bytes().ct_eq(state.token.as_bytes()).into() {
        return Ok(());
    }
    let hash = crate::auth::digest(presented);
    let valid = sqlx::query_scalar::<_, bool>(
        "WITH k AS (SELECT id, last_used_at FROM identity.api_keys WHERE key_hash=$1 AND status='enabled'), \
         touched AS (UPDATE identity.api_keys a SET last_used_at=now() FROM k \
                     WHERE a.id=k.id AND a.status='enabled' \
                       AND (k.last_used_at IS NULL OR k.last_used_at < now() - interval '60 seconds') \
                     RETURNING a.id) \
         SELECT EXISTS(SELECT 1 FROM k)",
    )
    .bind(&hash)
    .fetch_one(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "auth check failed"))?;
    if valid {
        Ok(())
    } else {
        Err(err(StatusCode::UNAUTHORIZED, "invalid api key"))
    }
}

fn valid_slug(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 240
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
}

/* ============================================================================
   Lightweight HTML Parsing Helpers
   ============================================================================ */

fn html_decode(input: &str) -> String {
    input
        .replace("&#038;", "&")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#8217;", "'")
        .replace("&#8211;", "-")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

fn strip_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    html_decode(&out)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_attr(tag: &str, attr: &str) -> Option<String> {
    for quote in ['"', '\''] {
        let needle = format!("{attr}={quote}");
        if let Some(pos) = tag.find(&needle) {
            let rest = &tag[pos + needle.len()..];
            if let Some(end) = rest.find(quote) {
                return Some(html_decode(&rest[..end]));
            }
        }
    }
    None
}

fn extract_between<'a>(haystack: &'a str, start_marker: &str, end_marker: &str) -> Option<&'a str> {
    let s = haystack.find(start_marker)? + start_marker.len();
    let e = haystack[s..].find(end_marker)? + s;
    Some(&haystack[s..e])
}

fn clean_slug(href: &str) -> String {
    href.trim()
        .trim_start_matches("https://mangaku.online")
        .trim_start_matches("http://mangaku.online")
        .trim_matches('/')
        .to_string()
}

fn parse_index_items(html: &str) -> Vec<Value> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();

    // 1. Parse featured strip cards (.mkw-aksen-item) when present (has poster image)
    for card in html.split("class=\"mkw-aksen-item\"").skip(1) {
        let block = card.split("</a>").next().unwrap_or(card);
        let href = extract_between(block, "href=\"", "\"").unwrap_or("");
        let slug = clean_slug(href);
        if slug.is_empty() || slug.contains('/') || !seen.insert(slug.clone()) {
            continue;
        }
        let title = extract_between(block, "class=\"mkw-aksen-nama\">", "</div>")
            .map(strip_tags)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| slug.replace('-', " "));
        let cover = block.find("<img").and_then(|p| {
            let e = block[p..].find('>')? + p;
            extract_attr(&block[p..=e], "src")
        });
        items.push(json!({
            "slug": slug,
            "title": title,
            "type": Value::Null,
            "chapters_label": Value::Null,
            "status": Value::Null,
            "cover_url": cover,
            "detail_endpoint": format!("/api/v1/mangaku/manga/{slug}"),
        }));
    }

    // 2. Parse list items (.mkw-item-indeks)
    for li in html.split("class=\"mkw-item-indeks\"").skip(1) {
        let block = li.split("</li>").next().unwrap_or(li);
        let href = extract_between(block, "href=\"", "\"").unwrap_or("");
        let slug = clean_slug(href);
        if slug.is_empty() || slug.contains('/') || !seen.insert(slug.clone()) {
            continue;
        }
        let title = extract_between(block, "class=\"mkw-item-judul\">", "</span>")
            .map(strip_tags)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| slug.replace('-', " "));
        let comic_type = extract_between(block, "class=\"mkw-lencana\">", "</span>")
            .map(strip_tags)
            .filter(|s| !s.is_empty());
        let chapters_label = extract_between(block, "class=\"mkw-item-bab\">", "</span>")
            .map(strip_tags)
            .filter(|s| !s.is_empty());
        let status = extract_between(block, "class=\"mkw-item-status\">", "</span>")
            .map(strip_tags)
            .filter(|s| !s.is_empty());

        items.push(json!({
            "slug": slug,
            "title": title,
            "type": comic_type,
            "chapters_label": chapters_label,
            "status": status,
            "cover_url": Value::Null,
            "detail_endpoint": format!("/api/v1/mangaku/manga/{slug}"),
        }));
    }

    items
}

/* ============================================================================
   Handlers
   ============================================================================ */

async fn latest(
    headers: HeaderMap,
    State(state): State<MangakuState>,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = if page <= 1 {
        format!("{BASE_URL}/")
    } else {
        format!("{BASE_URL}/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku read error: {e}")))?;

    let items = parse_index_items(&html);
    Ok(Json(json!({
        "service": "mangaku",
        "feed": "latest",
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn by_index(
    headers: HeaderMap,
    State(state): State<MangakuState>,
    Path(letter): Path<String>,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let letter = letter.trim().to_ascii_lowercase();
    if letter.len() != 1 || !(letter == "0" || letter.chars().all(|c| c.is_ascii_lowercase())) {
        return Err(err(StatusCode::BAD_REQUEST, "index letter must be a-z or 0"));
    }
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = if page <= 1 {
        format!("{BASE_URL}/indeks/{letter}/")
    } else {
        format!("{BASE_URL}/indeks/{letter}/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku index error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku read error: {e}")))?;

    let items = parse_index_items(&html);
    Ok(Json(json!({
        "service": "mangaku",
        "letter": letter,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn genres(
    headers: HeaderMap,
    State(state): State<MangakuState>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let list = [
        ("aksi", "Aksi"),
        ("petualangan", "Petualangan"),
        ("komedi", "Komedi"),
        ("drama", "Drama"),
        ("fantasi", "Fantasi"),
        ("harem", "Harem"),
        ("horor", "Horor"),
        ("isekai", "Isekai"),
        ("misteri", "Misteri"),
        ("psikologis", "Psikologis"),
        ("romansa", "Romansa"),
        ("sci-fi", "Sci-Fi"),
        ("seinen", "Seinen"),
        ("shoujo", "Shoujo"),
        ("shounen", "Shounen"),
        ("slice-of-life", "Slice of Life"),
        ("olahraga", "Olahraga"),
        ("supernatural", "Supernatural"),
        ("thriller", "Thriller"),
        ("tragedi", "Tragedi"),
    ];
    let items: Vec<Value> = list
        .into_iter()
        .map(|(slug, name)| {
            json!({
                "slug": slug,
                "name": name,
                "endpoint": format!("/api/v1/mangaku/genre/{slug}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "service": "mangaku",
        "count": items.len(),
        "genres": items,
    })))
}

async fn by_genre(
    headers: HeaderMap,
    State(state): State<MangakuState>,
    Path(slug): Path<String>,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().to_ascii_lowercase();
    if !valid_slug(&slug) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid genre slug"));
    }
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = if page <= 1 {
        format!("{BASE_URL}/genre/{slug}/")
    } else {
        format!("{BASE_URL}/genre/{slug}/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku genre error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku read error: {e}")))?;

    let items = parse_index_items(&html);
    Ok(Json(json!({
        "service": "mangaku",
        "genre": slug,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn search(
    headers: HeaderMap,
    State(state): State<MangakuState>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let term = q.q.trim();
    if term.is_empty() || term.len() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "query parameter q (1-120 chars) is required"));
    }

    let html = state
        .http
        .get(format!("{BASE_URL}/"))
        .query(&[("s", term)])
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku search error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku read error: {e}")))?;

    let items = parse_index_items(&html);
    Ok(Json(json!({
        "service": "mangaku",
        "query": term,
        "count": items.len(),
        "items": items,
    })))
}

async fn manga_detail(
    headers: HeaderMap,
    State(state): State<MangakuState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().trim_matches('/').to_string();
    if !valid_slug(&slug) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid manga slug"));
    }

    let url = format!("{BASE_URL}/{slug}/");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku detail error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "manga not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku read error: {e}")))?;

    let title = extract_between(&html, "class=\"mkw-entri-judul\">", "</h1>")
        .map(strip_tags)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| slug.replace('-', " "));

    let alt_title = extract_between(&html, "class=\"mkw-entri-alt\">", "</p>")
        .map(strip_tags)
        .map(|s| s.strip_prefix("Judul lain:").unwrap_or(&s).trim().to_string())
        .filter(|s| !s.is_empty());

    let cover_url = html.find("class=\"mkw-sampul\"").and_then(|pos| {
        let start = html[..pos].rfind("<img")?;
        let end = html[start..].find('>')? + start;
        extract_attr(&html[start..=end], "src")
    });

    let synopsis = extract_between(&html, "class=\"mkw-sinopsis-teks\">", "</p>")
        .map(strip_tags)
        .filter(|s| !s.is_empty());

    let mut comic_type = String::new();
    let mut author = String::new();
    let mut status = String::new();
    if let Some(dl) = extract_between(&html, "class=\"mkw-fakta\">", "</dl>") {
        for part in dl.split("<dt class=\"mkw-fakta-k\">").skip(1) {
            let key = part
                .split("</dt>")
                .next()
                .map(strip_tags)
                .unwrap_or_default()
                .to_ascii_lowercase();
            let val = extract_between(part, "<dd class=\"mkw-fakta-n\">", "</dd>")
                .map(strip_tags)
                .unwrap_or_default();
            match key.as_str() {
                "jenis" => comic_type = val,
                "pengarang" => author = val,
                "status" => status = val,
                _ => {}
            }
        }
    }

    let mut genre_list = Vec::new();
    for g in html.split("class=\"mkw-genre-taut\"").skip(1) {
        let block = g.split("</a>").next().unwrap_or(g);
        let g_href = extract_between(block, "href=\"", "\"").unwrap_or("");
        let g_slug = g_href
            .trim_start_matches("https://mangaku.online")
            .trim_matches('/')
            .strip_prefix("genre/")
            .unwrap_or("")
            .trim_matches('/');
        let g_name = block
            .split_once('>')
            .map(|(_, r)| strip_tags(r))
            .unwrap_or_default();
        if !g_slug.is_empty() && !g_name.is_empty() {
            genre_list.push(json!({
                "slug": g_slug,
                "name": g_name,
                "endpoint": format!("/api/v1/mangaku/genre/{g_slug}"),
            }));
        }
    }

    let mut chapters = Vec::new();
    let mut seen = HashSet::new();
    for li in html.split("class=\"mkw-bab-item\"").skip(1) {
        let block = li.split("</li>").next().unwrap_or(li);
        let ch_href = extract_between(block, "href=\"", "\"").unwrap_or("");
        // URL format: https://mangaku.online/bab/{slug}/{chapter}/
        let ch_id = ch_href
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or("")
            .to_string();
        if ch_id.is_empty() || !seen.insert(ch_id.clone()) {
            continue;
        }
        let ch_title = extract_between(block, "class=\"mkw-bab-no\">", "</span>")
            .map(strip_tags)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Bab {ch_id}"));
        let released = extract_between(block, "class=\"mkw-bab-tgl\">", "</span>")
            .map(strip_tags)
            .filter(|s| !s.is_empty());
        chapters.push(json!({
            "chapter": ch_id,
            "title": ch_title,
            "released": released,
            "endpoint": format!("/api/v1/mangaku/manga/{slug}/chapter/{ch_id}"),
        }));
    }

    Ok(Json(json!({
        "service": "mangaku",
        "slug": slug,
        "title": title,
        "alt_title": alt_title,
        "type": if comic_type.is_empty() { Value::Null } else { Value::String(comic_type) },
        "author": if author.is_empty() { Value::Null } else { Value::String(author) },
        "status": if status.is_empty() { Value::Null } else { Value::String(status) },
        "cover_url": cover_url,
        "synopsis": synopsis,
        "genres": genre_list,
        "chapter_count": chapters.len(),
        "chapters": chapters,
    })))
}

async fn chapter_pages(
    headers: HeaderMap,
    State(state): State<MangakuState>,
    Path((slug, chapter)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().trim_matches('/').to_string();
    let chapter = chapter.trim().trim_matches('/').to_string();
    if !valid_slug(&slug) || !valid_slug(&chapter) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid manga slug or chapter"));
    }

    let url = format!("{BASE_URL}/bab/{slug}/{chapter}/");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/{slug}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku chapter error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "chapter not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangaku read error: {e}")))?;

    let title = extract_between(&html, "class=\"mkw-baca-judul\">", "</h1>")
        .map(strip_tags)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{slug} Bab {chapter}"));

    let published_info = extract_between(&html, "class=\"mkw-baca-tgl\">", "</p>")
        .map(strip_tags)
        .filter(|s| !s.is_empty());

    let mut prev_chapter: Option<String> = None;
    let mut next_chapter: Option<String> = None;
    if let Some(nav) = extract_between(&html, "class=\"mkw-baca-nav\"", "</nav>") {
        let bab_prefix = format!("/bab/{slug}/");
        for a in nav.split("<a ").skip(1) {
            let block = a.split("</a>").next().unwrap_or(a);
            let href = extract_between(block, "href=\"", "\"").unwrap_or("");
            if !href.contains(&bab_prefix) {
                continue;
            }
            let ch_id = href
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or("")
                .to_string();
            let text = block
                .split_once('>')
                .map(|(_, r)| strip_tags(r))
                .unwrap_or_default();
            if text.contains('‹') || text.contains('<') {
                prev_chapter = Some(ch_id);
            } else if text.contains('›') || text.contains('>') {
                next_chapter = Some(ch_id);
            }
        }
    }

    let mut images = Vec::new();
    let mut seen = HashSet::new();
    if let Some(gallery) = extract_between(&html, "class=\"mkw-baca-galeri\">", "</div>") {
        let mut cursor = 0;
        while let Some(pos) = gallery[cursor..].find("<img") {
            let start = cursor + pos;
            let Some(end_rel) = gallery[start..].find('>') else {
                break;
            };
            let tag = &gallery[start..=start + end_rel];
            cursor = start + end_rel + 1;

            let Some(img_url) = extract_attr(tag, "src").or_else(|| extract_attr(tag, "data-src")) else {
                continue;
            };
            if !img_url.starts_with("http") {
                continue;
            }
            if seen.insert(img_url.clone()) {
                let page_num = images.len() + 1;
                images.push(json!({
                    "page": page_num,
                    "url": img_url,
                }));
            }
        }
    }

    Ok(Json(json!({
        "service": "mangaku",
        "slug": slug,
        "chapter": chapter,
        "title": title,
        "published": published_info,
        "page_count": images.len(),
        "prev_chapter": prev_chapter.as_ref().map(|c| json!({
            "chapter": c,
            "endpoint": format!("/api/v1/mangaku/manga/{slug}/chapter/{c}"),
        })),
        "next_chapter": next_chapter.as_ref().map(|c| json!({
            "chapter": c,
            "endpoint": format!("/api/v1/mangaku/manga/{slug}/chapter/{c}"),
        })),
        "images": images,
    })))
}
