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

const BASE_URL: &str = "https://komiku.org";
const API_BASE_URL: &str = "https://api.komiku.org";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct KomikuState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct FeedQuery {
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
}

type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::limited(5))
        .user_agent(UA)
        .build()
        .expect("komiku http client");
    let state = KomikuState {
        http,
        token,
        db,
        policy,
    };

    Router::new()
        .route("/api/v1/komiku/latest", get(latest))
        .route("/api/v1/komiku/popular", get(popular))
        .route("/api/v1/komiku/genres", get(genres))
        .route("/api/v1/komiku/genre/{slug}", get(by_genre))
        .route("/api/v1/komiku/search", get(search))
        .route("/api/v1/komiku/manga/{slug}", get(manga_detail))
        .route("/api/v1/komiku/chapter/{chapter_slug}", get(chapter_pages))
        .with_state(state)
}

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

async fn authorize(headers: &HeaderMap, state: &KomikuState) -> ApiResult<()> {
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
        && s.len() <= 220
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
}

fn normalize_type(raw: Option<&str>) -> Option<&'static str> {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("manga") => Some("manga"),
        Some("manhwa") => Some("manhwa"),
        Some("manhua") => Some("manhua"),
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

fn clean_slug_from_href(href: &str) -> String {
    let path = href
        .trim()
        .trim_start_matches("https://komiku.org")
        .trim_start_matches("http://komiku.org")
        .trim_start_matches("https://api.komiku.org")
        .trim_matches('/');
    if let Some(rest) = path.strip_prefix("manga/") {
        rest.trim_matches('/').to_string()
    } else {
        path.to_string()
    }
}

fn parse_bge_cards(html: &str) -> Vec<Value> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();
    let parts: Vec<&str> = html.split("<div class=\"bge\">").collect();
    for card in parts.into_iter().skip(1) {
        let href = extract_between(card, "<a href=\"", "\"").unwrap_or("");
        let slug = clean_slug_from_href(href);
        if slug.is_empty() || !seen.insert(slug.clone()) {
            continue;
        }

        let title = extract_between(card, "<h3>", "</h3>")
            .map(strip_tags)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| slug.replace('-', " "));

        let cover = card
            .find("<img ")
            .and_then(|pos| {
                let end = card[pos..].find('>')? + pos;
                let tag = &card[pos..=end];
                extract_attr(tag, "data-src").or_else(|| extract_attr(tag, "src"))
            });

        let type_info = extract_between(card, "<div class=\"tpe1_inf\">", "</div>")
            .map(strip_tags)
            .unwrap_or_default();
        let mut type_parts = type_info.splitn(2, ' ');
        let comic_type = type_parts.next().unwrap_or("").trim().to_string();
        let genre = type_parts.next().unwrap_or("").trim().to_string();

        let description = extract_between(card, "<p>", "</p>")
            .map(strip_tags)
            .filter(|s| !s.is_empty());

        let mut first_chapter: Option<Value> = None;
        let mut latest_chapter: Option<Value> = None;
        let new1_parts: Vec<&str> = card.split("<div class=\"new1\">").collect();
        for blk in new1_parts.into_iter().skip(1) {
            let ch_href = extract_between(blk, "<a href=\"", "\"").unwrap_or("");
            let ch_slug = clean_slug_from_href(ch_href);
            let ch_title = extract_between(blk, "title=\"", "\"").map(html_decode);
            let text = strip_tags(blk.split("</div>").next().unwrap_or(blk));
            let obj = json!({
                "slug": ch_slug,
                "label": text,
                "title": ch_title,
                "endpoint": format!("/api/v1/komiku/chapter/{ch_slug}"),
            });
            if text.to_ascii_lowercase().contains("awal") {
                first_chapter = Some(obj);
            } else if text.to_ascii_lowercase().contains("terbaru") {
                latest_chapter = Some(obj);
            }
        }

        items.push(json!({
            "slug": slug,
            "title": title,
            "type": if comic_type.is_empty() { Value::Null } else { Value::String(comic_type) },
            "genre": if genre.is_empty() { Value::Null } else { Value::String(genre) },
            "cover_url": cover,
            "summary": description,
            "first_chapter": first_chapter,
            "latest_chapter": latest_chapter,
            "detail_endpoint": format!("/api/v1/komiku/manga/{slug}"),
        }));
    }
    items
}

/* ============================================================================
   Handlers
   ============================================================================ */

async fn latest(
    headers: HeaderMap,
    State(state): State<KomikuState>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let comic_type = normalize_type(q.comic_type.as_deref());
    let mut url = if page <= 1 {
        format!("{API_BASE_URL}/manga/?orderby=modified")
    } else {
        format!("{API_BASE_URL}/manga/page/{page}/?orderby=modified")
    };
    if let Some(t) = comic_type {
        url.push_str(&format!("&tipe={t}"));
    }

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku read error: {e}")))?;

    let items = parse_bge_cards(&html);
    Ok(Json(json!({
        "service": "komiku",
        "feed": "latest",
        "type": comic_type.unwrap_or("all"),
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn popular(
    headers: HeaderMap,
    State(state): State<KomikuState>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let comic_type = normalize_type(q.comic_type.as_deref());
    let mut url = if page <= 1 {
        format!("{API_BASE_URL}/manga/?orderby=meta_value_num")
    } else {
        format!("{API_BASE_URL}/manga/page/{page}/?orderby=meta_value_num")
    };
    if let Some(t) = comic_type {
        url.push_str(&format!("&tipe={t}"));
    }

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku read error: {e}")))?;

    let items = parse_bge_cards(&html);
    Ok(Json(json!({
        "service": "komiku",
        "feed": "popular",
        "type": comic_type.unwrap_or("all"),
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn genres(
    headers: HeaderMap,
    State(state): State<KomikuState>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let list = [
        ("action", "Action"),
        ("adventure", "Adventure"),
        ("comedy", "Comedy"),
        ("demons", "Demons"),
        ("drama", "Drama"),
        ("ecchi", "Ecchi"),
        ("fantasy", "Fantasy"),
        ("game", "Game"),
        ("harem", "Harem"),
        ("historical", "Historical"),
        ("horror", "Horror"),
        ("isekai", "Isekai"),
        ("josei", "Josei"),
        ("magic", "Magic"),
        ("martial-arts", "Martial Arts"),
        ("mecha", "Mecha"),
        ("military", "Military"),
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
                "endpoint": format!("/api/v1/komiku/genre/{slug}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "service": "komiku",
        "count": items.len(),
        "genres": items,
    })))
}

async fn by_genre(
    headers: HeaderMap,
    State(state): State<KomikuState>,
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
        format!("{API_BASE_URL}/genre/{slug}/")
    } else {
        format!("{API_BASE_URL}/genre/{slug}/page/{page}/")
    };

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku read error: {e}")))?;

    let items = parse_bge_cards(&html);
    Ok(Json(json!({
        "service": "komiku",
        "genre": slug,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn search(
    headers: HeaderMap,
    State(state): State<KomikuState>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let term = q.q.trim();
    if term.is_empty() || term.len() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "query parameter q (1-120 chars) is required"));
    }

    let html = state
        .http
        .get(format!("{API_BASE_URL}/"))
        .query(&[("post_type", "manga"), ("s", term)])
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku search error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku read error: {e}")))?;

    let items = parse_bge_cards(&html);
    Ok(Json(json!({
        "service": "komiku",
        "query": term,
        "count": items.len(),
        "items": items,
    })))
}

async fn manga_detail(
    headers: HeaderMap,
    State(state): State<KomikuState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().trim_matches('/').to_string();
    if !valid_slug(&slug) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid manga slug"));
    }

    let url = format!("{BASE_URL}/manga/{slug}/");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku detail error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "manga not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku read error: {e}")))?;

    let cover_url = extract_between(&html, "property=\"og:image\" content=\"", "\"")
        .map(html_decode);
    let synopsis = extract_between(&html, "class=\"desc\">", "</p>")
        .map(strip_tags)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            extract_between(&html, "property=\"og:description\" content=\"", "\"")
                .map(html_decode)
        });

    let mut title = String::new();
    let mut alt_title = String::new();
    let mut comic_type = String::new();
    let mut theme = String::new();
    let mut author = String::new();
    let mut status = String::new();
    let mut rating = String::new();
    let mut reading_direction = String::new();

    if let Some(table) = extract_between(&html, "class=\"inftable\">", "</table>") {
        for row in table.split("<tr>").skip(1) {
            let cells: Vec<&str> = row.split("<td").skip(1).collect();
            if cells.len() >= 2 {
                let k = cells[0]
                    .split_once('>')
                    .map(|(_, r)| strip_tags(r.split("</td>").next().unwrap_or(r)))
                    .unwrap_or_default();
                let v = cells[1]
                    .split_once('>')
                    .map(|(_, r)| strip_tags(r.split("</td>").next().unwrap_or(r)))
                    .unwrap_or_default();
                match k.trim_end_matches(':').to_ascii_lowercase().as_str() {
                    "judul" | "judul komik" => title = v,
                    "judul alternatif" | "judul indonesia" => alt_title = v,
                    "tipe" | "jenis komik" => comic_type = v,
                    "tema" | "konsep cerita" => theme = v,
                    "author" | "pengarang" | "komikus" => author = v,
                    "status" => status = v,
                    "rating" | "umur pembaca" => rating = v,
                    "cara baca" => reading_direction = v,
                    _ => {}
                }
            }
        }
    }

    if title.is_empty() {
        title = extract_between(&html, "property=\"og:title\" content=\"", "\"")
            .map(html_decode)
            .unwrap_or_else(|| slug.replace('-', " "));
    }

    let mut genre_list = Vec::new();
    if let Some(genre_block) = extract_between(&html, "<ul class=\"genre\">", "</ul>") {
        for li in genre_block.split("<li").skip(1) {
            let g_href = extract_between(li, "href=\"", "\"").unwrap_or("");
            let g_slug = g_href
                .trim_matches('/')
                .strip_prefix("genre/")
                .unwrap_or("")
                .trim_matches('/');
            let g_name = extract_between(li, "<span>", "</span>")
                .map(strip_tags)
                .unwrap_or_default();
            if !g_slug.is_empty() && !g_name.is_empty() {
                genre_list.push(json!({
                    "slug": g_slug,
                    "name": g_name,
                    "endpoint": format!("/api/v1/komiku/genre/{g_slug}"),
                }));
            }
        }
    }

    let mut chapters = Vec::new();
    if let Some(ch_table) = extract_between(&html, "id=\"daftarChapter\"", "</tbody>") {
        for tr in ch_table.split("<tr").skip(1) {
            if !tr.contains("class=\"judulseries\"") || !tr.contains("href=\"") {
                continue;
            }
            let ch_href = extract_between(tr, "href=\"", "\"").unwrap_or("");
            let ch_slug = clean_slug_from_href(ch_href);
            if ch_slug.is_empty() {
                continue;
            }
            let ch_name = extract_between(tr, "itemprop=\"name\"", "</span>")
                .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
                .unwrap_or_else(|| ch_slug.replace('-', " "));
            let released = extract_between(tr, "class=\"tanggalseries\">", "</td>")
                .map(strip_tags)
                .filter(|s| !s.is_empty());
            chapters.push(json!({
                "slug": ch_slug,
                "title": ch_name,
                "released": released,
                "endpoint": format!("/api/v1/komiku/chapter/{ch_slug}"),
            }));
        }
    }

    Ok(Json(json!({
        "service": "komiku",
        "slug": slug,
        "title": title,
        "alt_title": if alt_title.is_empty() { Value::Null } else { Value::String(alt_title) },
        "type": if comic_type.is_empty() { Value::Null } else { Value::String(comic_type) },
        "theme": if theme.is_empty() { Value::Null } else { Value::String(theme) },
        "author": if author.is_empty() { Value::Null } else { Value::String(author) },
        "status": if status.is_empty() { Value::Null } else { Value::String(status) },
        "rating": if rating.is_empty() { Value::Null } else { Value::String(rating) },
        "reading_direction": if reading_direction.is_empty() { Value::Null } else { Value::String(reading_direction) },
        "cover_url": cover_url,
        "synopsis": synopsis,
        "genres": genre_list,
        "chapter_count": chapters.len(),
        "chapters": chapters,
    })))
}

async fn chapter_pages(
    headers: HeaderMap,
    State(state): State<KomikuState>,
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
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku chapter error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "chapter not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komiku read error: {e}")))?;

    let title = extract_between(&html, "property=\"og:title\" content=\"", "\"")
        .map(html_decode)
        .unwrap_or_else(|| chapter_slug.replace('-', " "));

    let next_slug = extract_between(&html, "class=\"nextch\" data=\"", "\"")
        .map(clean_slug_from_href)
        .filter(|s| !s.is_empty());

    let mut images = Vec::new();
    let mut seen = HashSet::new();
    if let Some(pos) = html.rfind("id=\"Baca_Komik\"") {
        let rest = &html[pos..];
        let section_end = rest.find("</section>").unwrap_or(rest.len());
        let block = &rest[..section_end];

        let mut cursor = 0;
        while let Some(img_rel) = block[cursor..].find("<img ") {
            let start = cursor + img_rel;
            let Some(end_rel) = block[start..].find('>') else {
                break;
            };
            let end = start + end_rel;
            let tag = &block[start..=end];
            cursor = end + 1;

            let img_url = extract_attr(tag, "data-src").or_else(|| extract_attr(tag, "src"));
            let Some(img_url) = img_url else {
                continue;
            };
            if !img_url.starts_with("http")
                || img_url.contains("opening.webp")
                || img_url.contains("/asset/img/")
            {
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
        "service": "komiku",
        "chapter_slug": chapter_slug,
        "title": title,
        "page_count": images.len(),
        "next_chapter": next_slug.as_ref().map(|s| json!({
            "slug": s,
            "endpoint": format!("/api/v1/komiku/chapter/{s}"),
        })),
        "images": images,
    })))
}
