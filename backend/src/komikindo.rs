use crate::api_keys::ApiKeyPolicy;
use axum::{
    Json, Router,
    response::IntoResponse,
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

const BASE_URL: &str = "https://komikindo.sh";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
pub struct KomikIndoState {
    pub http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct PopularQuery {
    #[serde(rename = "type", alias = "tipe")]
    comic_type: Option<String>,
    page: Option<u32>,
}

#[derive(Deserialize)]
struct PageQuery {
    page: Option<u32>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
    page: Option<u32>,
}

type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::limited(5))
        .user_agent(UA)
        .build()
        .expect("komikindo http client");
    let state = KomikIndoState {
        http,
        token,
        db,
        policy,
    };

    Router::new()
        .route("/api/v1/komikindo/latest", get(latest))
        .route("/api/v1/komikindo/popular", get(popular))
        .route("/api/v1/komikindo/genres", get(genres))
        .route("/api/v1/komikindo/genre/{slug}", get(by_genre))
        .route("/api/v1/komikindo/search", get(search))
        .route("/api/v1/komikindo/manga/{slug}", get(manga_detail))
        .route("/api/v1/komikindo/chapter/{chapter_slug}", get(chapter_pages))
        .route("/api/v1/komikindo/image-proxy", get(image_proxy))
        .with_state(state)
}

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

fn upstream_err(context: &'static str, error: impl std::fmt::Display) -> (StatusCode, Json<Value>) {
    tracing::warn!(context, error = %error, "komikindo upstream request failed");
    err(
        StatusCode::BAD_GATEWAY,
        format!("komikindo {context} temporarily unavailable"),
    )
}

async fn authorize(headers: &HeaderMap, state: &KomikIndoState) -> ApiResult<()> {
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

fn normalize_type(raw: Option<&str>) -> Option<&'static str> {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("manga") => Some("Manga"),
        Some("manhwa") => Some("Manhwa"),
        Some("manhua") => Some("Manhua"),
        _ => None,
    }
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

fn strip_origin(href: &str) -> &str {
    let trimmed = href.trim();
    if let Some(after_scheme) = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
    {
        after_scheme
            .split_once('/')
            .map(|(_, rest)| rest)
            .unwrap_or("")
    } else {
        trimmed
    }
}

fn clean_slug(href: &str) -> String {
    let path = strip_origin(href).trim_matches('/');
    if let Some(rest) = path.strip_prefix("komik/") {
        rest.trim_matches('/').to_string()
    } else {
        path.to_string()
    }
}

fn parse_animepost_cards(html: &str) -> Vec<Value> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();

    for card in html.split("class=\"animepost\"").skip(1) {
        let href = extract_between(card, "<a href=\"", "\"").unwrap_or("");
        let slug = clean_slug(href);
        if slug.is_empty() || !seen.insert(slug.clone()) {
            continue;
        }

        let title = extract_between(card, "<h4>", "</h4>")
            .map(strip_tags)
            .filter(|s| !s.is_empty())
            .or_else(|| {
                extract_between(card, "title=\"", "\"")
                    .map(html_decode)
                    .map(|t| t.strip_prefix("Komik ").unwrap_or(&t).to_string())
            })
            .unwrap_or_else(|| slug.replace('-', " "));

        let comic_type = extract_between(card, "class=\"typeflag ", "\"")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let cover = card.find("<img ").and_then(|pos| {
            let end = card[pos..].find('>')? + pos;
            let tag = &card[pos..=end];
            extract_attr(tag, "data-src").or_else(|| extract_attr(tag, "src"))
        });

        let rating = extract_between(card, "class=\"rating\"", "</div>")
            .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
            .filter(|s| !s.is_empty());

        let latest_chapter = extract_between(card, "class=\"lsch\"", "</div>").and_then(|blk| {
            let ch_href = extract_between(blk, "href=\"", "\"")?;
            let ch_slug = clean_slug(ch_href);
            if ch_slug.is_empty() {
                return None;
            }
            let ch_label = extract_between(blk, "<a ", "</a>")
                .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
                .unwrap_or_else(|| ch_slug.replace('-', " "));
            let updated = extract_between(blk, "class=\"datech\">", "</span>")
                .map(strip_tags)
                .filter(|s| !s.is_empty());
            Some(json!({
                "slug": ch_slug,
                "label": ch_label,
                "updated": updated,
                "endpoint": format!("/api/v1/komikindo/chapter/{ch_slug}"),
            }))
        });

        items.push(json!({
            "slug": slug,
            "title": title,
            "type": comic_type,
            "rating": rating,
            "cover_url": cover,
            "latest_chapter": latest_chapter,
            "detail_endpoint": format!("/api/v1/komikindo/manga/{slug}"),
        }));
    }
    items
}

/* ============================================================================
   Handlers
   ============================================================================ */

async fn latest(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = if page <= 1 {
        format!("{BASE_URL}/komik-terbaru/")
    } else {
        format!("{BASE_URL}/komik-terbaru/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| upstream_err("upstream", e))?
        .text()
        .await
        .map_err(|e| upstream_err("response", e))?;

    let items = parse_animepost_cards(&html);
    Ok(Json(json!({
        "service": "komikindo",
        "feed": "latest",
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn popular(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
    Query(q): Query<PopularQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let comic_type = normalize_type(q.comic_type.as_deref());
    let mut url = if page <= 1 {
        format!("{BASE_URL}/daftar-manga/?order=popular")
    } else {
        format!("{BASE_URL}/daftar-manga/page/{page}/?order=popular")
    };
    if let Some(t) = comic_type {
        url.push_str(&format!("&type={t}"));
    }

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| upstream_err("upstream", e))?
        .text()
        .await
        .map_err(|e| upstream_err("response", e))?;

    let items = parse_animepost_cards(&html);
    Ok(Json(json!({
        "service": "komikindo",
        "feed": "popular",
        "type": comic_type.unwrap_or("All"),
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn genres(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let list = [
        ("action", "Action"),
        ("adventure", "Adventure"),
        ("comedy", "Comedy"),
        ("crime", "Crime"),
        ("drama", "Drama"),
        ("fantasy", "Fantasy"),
        ("harem", "Harem"),
        ("historical", "Historical"),
        ("horror", "Horror"),
        ("isekai", "Isekai"),
        ("josei", "Josei"),
        ("magic", "Magic"),
        ("martial-arts", "Martial Arts"),
        ("mecha", "Mecha"),
        ("medical", "Medical"),
        ("mystery", "Mystery"),
        ("psychological", "Psychological"),
        ("romance", "Romance"),
        ("school-life", "School Life"),
        ("sci-fi", "Sci-Fi"),
        ("seinen", "Seinen"),
        ("shoujo", "Shoujo"),
        ("shounen", "Shounen"),
        ("slice-of-life", "Slice of Life"),
        ("sports", "Sports"),
        ("supernatural", "Supernatural"),
        ("thriller", "Thriller"),
        ("tragedy", "Tragedy"),
    ];
    let items: Vec<Value> = list
        .into_iter()
        .map(|(slug, name)| {
            json!({
                "slug": slug,
                "name": name,
                "endpoint": format!("/api/v1/komikindo/genre/{slug}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "service": "komikindo",
        "count": items.len(),
        "genres": items,
    })))
}

async fn by_genre(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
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
        format!("{BASE_URL}/genres/{slug}/")
    } else {
        format!("{BASE_URL}/genres/{slug}/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| upstream_err("upstream", e))?
        .text()
        .await
        .map_err(|e| upstream_err("response", e))?;

    let items = parse_animepost_cards(&html);
    Ok(Json(json!({
        "service": "komikindo",
        "genre": slug,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn search(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let term = q.q.trim();
    if term.is_empty() || term.len() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "query parameter q (1-120 chars) is required"));
    }
    let page = q.page.unwrap_or(1).clamp(1, 100);
    let url = if page <= 1 {
        format!("{BASE_URL}/")
    } else {
        format!("{BASE_URL}/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .query(&[("s", term)])
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| upstream_err("search", e))?
        .text()
        .await
        .map_err(|e| upstream_err("response", e))?;

    let items = parse_animepost_cards(&html);
    Ok(Json(json!({
        "service": "komikindo",
        "query": term,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn manga_detail(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().trim_matches('/').to_string();
    if !valid_slug(&slug) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid manga slug"));
    }

    let url = format!("{BASE_URL}/komik/{slug}/");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| upstream_err("detail", e))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "manga not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| upstream_err("response", e))?;

    let title = extract_between(&html, "<h1 class=\"entry-title\"", "</h1>")
        .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
        .map(|t| t.strip_prefix("Komik ").unwrap_or(&t).to_string())
        .or_else(|| {
            extract_between(&html, "property=\"og:title\" content=\"", "\"")
                .map(html_decode)
        })
        .unwrap_or_else(|| slug.replace('-', " "));

    let cover_url = extract_between(&html, "property=\"og:image\" content=\"", "\"")
        .map(html_decode);

    let rating = extract_between(&html, "itemprop=\"ratingValue\">", "</i>")
        .map(strip_tags)
        .filter(|s| !s.is_empty());

    let synopsis = extract_between(&html, "id=\"sinopsis\"", "</div>")
        .and_then(|s| extract_between(s, "<p>", "</p>"))
        .map(strip_tags)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            extract_between(&html, "property=\"og:description\" content=\"", "\"")
                .map(html_decode)
        });

    let mut alt_title = String::new();
    let mut status = String::new();
    let mut author = String::new();
    let mut illustrator = String::new();
    let mut demographic = String::new();
    let mut comic_type = String::new();

    if let Some(spe) = extract_between(&html, "class=\"spe\">", "</div>") {
        for span in spe.split("<span>").skip(1) {
            let block = span.split("</span>").next().unwrap_or(span);
            if let Some(label) = extract_between(block, "<b>", "</b>") {
                let key = label.trim().trim_end_matches(':').to_ascii_lowercase();
                let val = block
                    .split_once("</b>")
                    .map(|(_, r)| strip_tags(r))
                    .unwrap_or_default();
                match key.as_str() {
                    "judul alternatif" => alt_title = val,
                    "status" => status = val,
                    "pengarang" => author = val,
                    "ilustrator" => illustrator = val,
                    "grafis" => demographic = val,
                    "jenis komik" => comic_type = val,
                    _ => {}
                }
            }
        }
    }

    let mut genre_list = Vec::new();
    if let Some(genre_block) = extract_between(&html, "class=\"genre-info", "</div>") {
        for a in genre_block.split("<a ").skip(1) {
            let g_href = extract_between(a, "href=\"", "\"").unwrap_or("");
            let g_slug = strip_origin(g_href)
                .trim_matches('/')
                .strip_prefix("genres/")
                .unwrap_or("")
                .trim_matches('/');
            let g_name = a
                .split_once('>')
                .map(|(_, r)| strip_tags(r.split("</a>").next().unwrap_or(r)))
                .unwrap_or_default();
            if !g_slug.is_empty() && !g_name.is_empty() {
                genre_list.push(json!({
                    "slug": g_slug,
                    "name": g_name,
                    "endpoint": format!("/api/v1/komikindo/genre/{g_slug}"),
                }));
            }
        }
    }

    let mut chapters = Vec::new();
    if let Some(ch_list) = extract_between(&html, "id=\"chapter_list\">", "</div>") {
        for li in ch_list.split("<li>").skip(1) {
            let block = li.split("</li>").next().unwrap_or(li);
            let ch_href = extract_between(block, "href=\"", "\"").unwrap_or("");
            let ch_slug = clean_slug(ch_href);
            if ch_slug.is_empty() {
                continue;
            }
            let ch_title = extract_between(block, "class=\"lchx\">", "</span>")
                .map(strip_tags)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| ch_slug.replace('-', " "));
            let released = extract_between(block, "class=\"dt\">", "</span>")
                .map(strip_tags)
                .filter(|s| !s.is_empty());
            chapters.push(json!({
                "slug": ch_slug,
                "title": ch_title,
                "released": released,
                "endpoint": format!("/api/v1/komikindo/chapter/{ch_slug}"),
            }));
        }
    }

    Ok(Json(json!({
        "service": "komikindo",
        "slug": slug,
        "title": title,
        "alt_title": if alt_title.is_empty() { Value::Null } else { Value::String(alt_title) },
        "type": if comic_type.is_empty() { Value::Null } else { Value::String(comic_type) },
        "status": if status.is_empty() { Value::Null } else { Value::String(status) },
        "author": if author.is_empty() { Value::Null } else { Value::String(author) },
        "illustrator": if illustrator.is_empty() { Value::Null } else { Value::String(illustrator) },
        "demographic": if demographic.is_empty() { Value::Null } else { Value::String(demographic) },
        "rating": rating,
        "cover_url": cover_url,
        "synopsis": synopsis,
        "genres": genre_list,
        "chapter_count": chapters.len(),
        "chapters": chapters,
    })))
}

async fn chapter_pages(
    headers: HeaderMap,
    State(state): State<KomikIndoState>,
    Path(chapter_slug): Path<String>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let chapter_slug = chapter_slug.trim().trim_matches('/').to_string();
    if !valid_slug(&chapter_slug) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid chapter slug"));
    }

    let url = format!("{BASE_URL}/{chapter_slug}/");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| upstream_err("chapter", e))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "chapter not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| upstream_err("response", e))?;

    let title = extract_between(&html, "property=\"og:title\" content=\"", "\"")
        .map(html_decode)
        .unwrap_or_else(|| chapter_slug.replace('-', " "));

    let mut prev_slug: Option<String> = None;
    let mut next_slug: Option<String> = None;
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("<a ") {
        let start = cursor + pos;
        let Some(end_rel) = html[start..].find('>') else {
            break;
        };
        let tag = &html[start..=start + end_rel];
        cursor = start + end_rel + 1;
        if tag.contains("rel=\"prev\"") && prev_slug.is_none() {
            if let Some(h) = extract_attr(tag, "href") {
                let s = clean_slug(&h);
                if !s.is_empty() {
                    prev_slug = Some(s);
                }
            }
        } else if tag.contains("rel=\"next\"") && next_slug.is_none() {
            if let Some(h) = extract_attr(tag, "href") {
                let s = clean_slug(&h);
                if !s.is_empty() {
                    next_slug = Some(s);
                }
            }
        }
    }

    let mut images = Vec::new();
    let mut seen = HashSet::new();
    if let Some(block) = extract_between(&html, "id=\"chimg-auh\">", "</div>") {
        let mut ic = 0;
        while let Some(img_rel) = block[ic..].find("<img ") {
            let start = ic + img_rel;
            let Some(end_rel) = block[start..].find('>') else {
                break;
            };
            let tag = &block[start..=start + end_rel];
            ic = start + end_rel + 1;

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
                    "url": format!("https://cdn.suraweb.tech/komikindo/image?url={}", urlencode(&img_url)),
                }));
            }
        }
    }

    Ok(Json(json!({
        "service": "komikindo",
        "chapter_slug": chapter_slug,
        "title": title,
        "page_count": images.len(),
        "prev_chapter": prev_slug.as_ref().map(|s| json!({
            "slug": s,
            "endpoint": format!("/api/v1/komikindo/chapter/{s}"),
        })),
        "next_chapter": next_slug.as_ref().map(|s| json!({
            "slug": s,
            "endpoint": format!("/api/v1/komikindo/chapter/{s}"),
        })),
        "images": images,
    })))
}

#[derive(Deserialize)]
struct ImageProxyQuery {
    url: String,
}

fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

const ALLOWED_IMAGE_HOSTS: &[&str] = &[
    "bukansiapasiapa.lol",
    "amatipolanyatirudesainnya.lol",
    "guatauaslinyalusiapa.asia",
    "ss.guatauaslinyalusiapa.asia",
    "ss.menjadimanusiaikan.asia",
    "ss.rasainginberak.asia",
    "menjadimanusiaikan.asia",
    "rasainginberak.asia",
    "komikindo.sh",
    "www.komikindo.sh",
    "komikindo.ch",
    "www.komikindo.ch",
];

pub fn proxy_client() -> &'static Client {
    static CLIENT: std::sync::OnceLock<Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(Policy::limited(5))
            .user_agent(UA)
            .local_address(Some(std::net::IpAddr::from(std::net::Ipv4Addr::UNSPECIFIED)))
            .build()
            .expect("komikindo image proxy client")
    })
}

async fn image_proxy(
    State(state): State<KomikIndoState>,
    Query(params): Query<ImageProxyQuery>,
) -> Result<axum::response::Response, (StatusCode, Json<Value>)> {
    let parsed = url::Url::parse(&params.url).map_err(|_| err(StatusCode::BAD_REQUEST, "invalid url"))?;
    let host = parsed.host_str().unwrap_or("").to_string();
    if !ALLOWED_IMAGE_HOSTS.iter().any(|h| host == *h || host.ends_with(&format!(".{h}"))) {
        return Err(err(StatusCode::FORBIDDEN, "host not allowed"));
    }
    let _ = &state;
    // Upstream image host rate-limits bursts with transient 403 — retry.
    let mut fetched = None;
    for attempt in 0..3u64 {
        let r = proxy_client().get(parsed.clone()).send().await;
        match r {
            Ok(resp) if resp.status().is_success() => { fetched = Some(resp); break; }
            Ok(resp) if resp.status() == 403 || resp.status() == 429 => {
                if attempt == 2 {
                    return Err(err(StatusCode::BAD_GATEWAY, "upstream rate limited"));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400 * (attempt + 1))).await;
            }
            Ok(_) => return Err(err(StatusCode::BAD_GATEWAY, "upstream image unavailable")),
            Err(_) => {
                if attempt == 2 {
                    return Err(err(StatusCode::BAD_GATEWAY, "upstream image fetch failed"));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        }
    }
    let response = fetched.unwrap();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();
    if !content_type.starts_with("image/") {
        return Err(err(StatusCode::BAD_GATEWAY, "not an image"));
    }
    let bytes = response.bytes().await.map_err(|_| err(StatusCode::BAD_GATEWAY, "image read failed"))?;
    Ok((
        [
            (axum::http::header::CONTENT_TYPE, content_type),
            (axum::http::header::CACHE_CONTROL, "public, max-age=86400".to_string()),
        ],
        bytes,
    )
        .into_response())
}
