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

const BASE_URL: &str = "https://komikcast.app";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct KomikcastState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct FeedQuery {
    #[serde(rename = "type", alias = "tipe")]
    comic_type: Option<String>,
    status: Option<String>,
    page: Option<u32>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
    #[serde(rename = "type")]
    item_type: Option<String>,
}

type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::limited(5))
        .user_agent(UA)
        .build()
        .expect("komikcast http client");
    let state = KomikcastState {
        http,
        token,
        db,
        policy,
    };

    Router::new()
        .route("/api/v1/komikcast/latest", get(latest))
        .route("/api/v1/komikcast/popular", get(popular))
        .route("/api/v1/komikcast/search", get(search))
        .route("/api/v1/komikcast/manga/{slug}", get(manga_detail))
        .route(
            "/api/v1/komikcast/manga/{slug}/chapter/{chapter}",
            get(chapter_pages),
        )
        .with_state(state)
}

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

async fn authorize(headers: &HeaderMap, state: &KomikcastState) -> ApiResult<()> {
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
        Some("manga") => Some("manga"),
        Some("manhwa") => Some("manhwa"),
        Some("manhua") => Some("manhua"),
        _ => None,
    }
}

/* ============================================================================
   Lightweight HTML & JSON-LD Parsing Helpers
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

fn extract_json_ld(html: &str) -> Vec<Value> {
    let mut out = Vec::new();
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("application/ld+json") {
        let start = cursor + pos;
        let Some(gt_rel) = html[start..].find('>') else {
            break;
        };
        let body_start = start + gt_rel + 1;
        let Some(end_rel) = html[body_start..].find("</script>") else {
            break;
        };
        let body = html[body_start..body_start + end_rel].trim();
        cursor = body_start + end_rel + 9;
        if let Ok(val) = serde_json::from_str::<Value>(body) {
            out.push(val);
        }
    }
    out
}

fn parse_catalog_cards(html: &str) -> Vec<Value> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();

    // Parse poster cards: <a href="https://komikcast.app/manga/{slug}" aria-label="{title}"> ... <img src="..." class="system-cover__image"> ... <span class="system-badge ...">Manhwa</span>
    let marker = "href=\"https://komikcast.app/manga/";
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find(marker) {
        let start = cursor + pos + marker.len();
        let Some(end_quote) = html[start..].find('"') else {
            break;
        };
        let raw_path = &html[start..start + end_quote];
        cursor = start + end_quote + 1;

        if raw_path.contains('/') || raw_path.is_empty() {
            continue;
        }
        let slug = raw_path.to_string();

        // Inspect nearby chunk (~1200 chars) for cover image & badge
        let chunk_end = (cursor + 1200).min(html.len());
        let chunk = &html[cursor..chunk_end];
        if !chunk.contains("system-cover__image") {
            continue;
        }
        if !seen.insert(slug.clone()) {
            continue;
        }

        let title = extract_between(chunk, "alt=\"", "\"")
            .map(html_decode)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| slug.replace('-', " "));

        let cover_url = chunk.find("<img").and_then(|ip| {
            let ie = chunk[ip..].find('>')? + ip;
            let tag = &chunk[ip..=ie];
            extract_attr(tag, "src").or_else(|| extract_attr(tag, "data-src"))
        });

        let comic_type = extract_between(chunk, "class=\"system-badge system-badge--", "</span>")
            .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
            .filter(|s| !s.is_empty());

        items.push(json!({
            "slug": slug,
            "title": title,
            "type": comic_type,
            "cover_url": cover_url,
            "detail_endpoint": format!("/api/v1/komikcast/manga/{slug}"),
        }));
    }

    // Fallback to JSON-LD ItemList if HTML cards ever change
    if items.is_empty() {
        for ld in extract_json_ld(html) {
            if let Some(arr) = ld.get("itemListElement").and_then(Value::as_array) {
                for el in arr {
                    let Some(url) = el.get("url").and_then(Value::as_str) else {
                        continue;
                    };
                    let slug = url
                        .trim_end_matches('/')
                        .rsplit('/')
                        .next()
                        .unwrap_or("")
                        .to_string();
                    if slug.is_empty() || !seen.insert(slug.clone()) {
                        continue;
                    }
                    items.push(json!({
                        "slug": slug,
                        "title": el.get("name").and_then(Value::as_str).unwrap_or(&slug),
                        "type": Value::Null,
                        "cover_url": Value::Null,
                        "detail_endpoint": format!("/api/v1/komikcast/manga/{slug}"),
                    }));
                }
            }
        }
    }

    items
}

/* ============================================================================
   Handlers
   ============================================================================ */

async fn fetch_catalog(
    state: &KomikcastState,
    sort: &str,
    q: FeedQuery,
) -> ApiResult<Json<Value>> {
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let comic_type = normalize_type(q.comic_type.as_deref());
    let mut req = state
        .http
        .get(format!("{BASE_URL}/manga"))
        .header("Referer", format!("{BASE_URL}/"))
        .query(&[("sort", sort), ("page", &page.to_string())]);
    if let Some(t) = comic_type {
        req = req.query(&[("type", t)]);
    }
    if let Some(st) = q.status.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        req = req.query(&[("status", st)]);
    }

    let html = req
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast read error: {e}")))?;

    let items = parse_catalog_cards(&html);
    Ok(Json(json!({
        "service": "komikcast",
        "feed": sort,
        "type": comic_type.unwrap_or("all"),
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn latest(
    headers: HeaderMap,
    State(state): State<KomikcastState>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    fetch_catalog(&state, "latest", q).await
}

async fn popular(
    headers: HeaderMap,
    State(state): State<KomikcastState>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    fetch_catalog(&state, "popular", q).await
}

async fn search(
    headers: HeaderMap,
    State(state): State<KomikcastState>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let term = q.q.trim();
    if term.is_empty() || term.len() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "query parameter q (1-120 chars) is required"));
    }
    let filter_type = q
        .item_type
        .as_deref()
        .map(str::trim)
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| "manga".to_string());

    let data: Value = state
        .http
        .get(format!("{BASE_URL}/api/search"))
        .query(&[("q", term)])
        .header("Accept", "application/json")
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast search error: {e}")))?
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast invalid json: {e}")))?;

    let mut items = Vec::new();
    if let Some(results) = data.get("results").and_then(Value::as_array) {
        for r in results {
            let rtype = r.get("type").and_then(Value::as_str).unwrap_or("");
            if filter_type != "all" && rtype != filter_type {
                continue;
            }
            let url = r.get("url").and_then(Value::as_str).unwrap_or("");
            let slug = url
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or("")
                .to_string();
            items.push(json!({
                "slug": slug,
                "type": rtype,
                "format": r.get("subtitle"),
                "title": r.get("title"),
                "cover_url": r.get("image"),
                "source_path": url,
                "detail_endpoint": if rtype == "manga" && !slug.is_empty() {
                    Value::String(format!("/api/v1/komikcast/manga/{slug}"))
                } else {
                    Value::Null
                },
            }));
        }
    }

    Ok(Json(json!({
        "service": "komikcast",
        "query": term,
        "type": filter_type,
        "count": items.len(),
        "items": items,
    })))
}

async fn manga_detail(
    headers: HeaderMap,
    State(state): State<KomikcastState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().trim_matches('/').to_string();
    if !valid_slug(&slug) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid manga slug"));
    }

    let url = format!("{BASE_URL}/manga/{slug}");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast detail error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "manga not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast read error: {e}")))?;

    let ld = extract_json_ld(&html).into_iter().next().unwrap_or(Value::Null);
    let title = ld
        .get("name")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| {
            extract_between(&html, "property=\"og:title\" content=\"", "\"")
                .map(html_decode)
        })
        .unwrap_or_else(|| slug.replace('-', " "));
    let synopsis = ld
        .get("description")
        .and_then(Value::as_str)
        .map(str::to_string);
    let cover_url = ld
        .get("image")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| {
            extract_between(&html, "property=\"og:image\" content=\"", "\"")
                .map(html_decode)
        });
    let author = ld
        .pointer("/author/name")
        .and_then(Value::as_str)
        .map(str::to_string);
    let rating = ld
        .pointer("/aggregateRating/ratingValue")
        .cloned()
        .unwrap_or(Value::Null);
    let genres = ld
        .get("genre")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    // Extract all chapter links: https://komikcast.app/manga/{slug}/chapter/{chapter}
    let ch_prefix = format!("href=\"{BASE_URL}/manga/{slug}/chapter/");
    let mut chapters = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find(&ch_prefix) {
        let start = cursor + pos + ch_prefix.len();
        let Some(end_q) = html[start..].find('"') else {
            break;
        };
        let chapter_id = html[start..start + end_q].trim_matches('/').to_string();
        cursor = start + end_q + 1;
        if chapter_id.is_empty() || chapter_id.contains('/') || !seen.insert(chapter_id.clone()) {
            continue;
        }
        chapters.push(json!({
            "chapter": chapter_id,
            "title": format!("Chapter {chapter_id}"),
            "endpoint": format!("/api/v1/komikcast/manga/{slug}/chapter/{chapter_id}"),
        }));
    }

    Ok(Json(json!({
        "service": "komikcast",
        "slug": slug,
        "title": title,
        "author": author,
        "rating": rating,
        "cover_url": cover_url,
        "synopsis": synopsis,
        "genres": genres,
        "chapter_count": chapters.len(),
        "chapters": chapters,
    })))
}

async fn chapter_pages(
    headers: HeaderMap,
    State(state): State<KomikcastState>,
    Path((slug, chapter)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let slug = slug.trim().trim_matches('/').to_string();
    let chapter = chapter.trim().trim_matches('/').to_string();
    if !valid_slug(&slug) || !valid_slug(&chapter) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid manga slug or chapter"));
    }

    let url = format!("{BASE_URL}/manga/{slug}/chapter/{chapter}");
    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/manga/{slug}"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast chapter error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "chapter not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("komikcast read error: {e}")))?;

    let title = extract_between(&html, "property=\"og:title\" content=\"", "\"")
        .map(html_decode)
        .unwrap_or_else(|| format!("{slug} Chapter {chapter}"));

    // Extract page images (excluding site assets, avatars, and poster thumbnails)
    let mut images = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("<img") {
        let start = cursor + pos;
        let Some(end_rel) = html[start..].find('>') else {
            break;
        };
        let tag = &html[start..=start + end_rel];
        cursor = start + end_rel + 1;

        let Some(img_url) = extract_attr(tag, "data-src").or_else(|| extract_attr(tag, "src")) else {
            continue;
        };
        let lower = img_url.to_ascii_lowercase();
        if !lower.starts_with("http")
            || lower.contains("manga-posters")
            || lower.contains("favicon")
            || lower.contains("logo")
            || lower.contains("avatar")
            || lower.contains("banner")
            || lower.contains("anilist")
            || !(lower.contains(".jpg")
                || lower.contains(".jpeg")
                || lower.contains(".png")
                || lower.contains(".webp"))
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

    Ok(Json(json!({
        "service": "komikcast",
        "slug": slug,
        "chapter": chapter,
        "title": title,
        "page_count": images.len(),
        "images": images,
    })))
}
