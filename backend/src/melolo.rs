use crate::api_keys::ApiKeyPolicy;
use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{
        HeaderMap, HeaderValue, Response, StatusCode,
        header::{
            ACCEPT_RANGES, AUTHORIZATION, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_RANGE,
            CONTENT_TYPE, ETAG, LAST_MODIFIED, RANGE,
        },
    },
    routing::get,
};
use reqwest::{Client, redirect::Policy};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{
    collections::HashSet,
    sync::{Arc, RwLock},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const API_BASE: &str = "https://api.tmtreader.com";
const CATALOG_BASE: &str = "https://melolo.com";
const APP_AID: &str = "645713";
const APP_VERSION: &str = "55418";
const UA: &str = "Mozilla/5.0 (compatible; LightweightAPI/0.1; MeloloIntegration)";
/// The sitemap is several megabytes and changes rarely; reuse parsed slugs.
const CATALOG_CACHE_TTL: Duration = Duration::from_secs(10 * 60);

type CatalogCache = Arc<RwLock<Option<(Instant, Arc<Vec<String>>)>>>;

// ============================================================================
// Moonpage Novel Scraper client (https://moonpage-scraper.onrender.com)
// ============================================================================

pub const DEFAULT_MOONPAGE_SCRAPER_URL: &str = "https://moonpage-scraper.onrender.com";

#[derive(Debug, Clone, Deserialize, Serialize)]
struct ScraperChapter {
    #[serde(rename = "chapterNumber", default)]
    chapter_number: u32,
    #[serde(rename = "chapterName", default)]
    chapter_name: String,
    #[serde(rename = "chapterId", default)]
    chapter_id: Option<String>,
    #[serde(rename = "isFree", default)]
    is_free: bool,
    #[serde(default)]
    price: Option<Value>,
    #[serde(rename = "cdnUrl", default)]
    cdn_url: Option<String>,
    #[serde(rename = "contentLength", default)]
    content_length: usize,
    #[serde(rename = "contentPreview", default)]
    content_preview: Option<String>,
    #[serde(default)]
    content: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct ScrapeResult {
    #[serde(rename = "contentId")]
    content_id: String,
    #[serde(rename = "pId")]
    p_id: String,
    #[serde(rename = "totalChapters")]
    total_chapters: usize,
    chapters: Vec<ScraperChapter>,
}

#[derive(Clone)]
struct ScraperClient {
    http: Client,
    base_url: String,
}

impl ScraperClient {
    fn new(base_url: String) -> Self {
        let http = Client::builder()
            // Scrape 100+ chapter bisa 1-3 menit; beri kelonggaran.
            .timeout(Duration::from_secs(300))
            .connect_timeout(Duration::from_secs(15))
            .build()
            .expect("valid reqwest client");
        Self {
            http,
            base_url: base_url.trim_end_matches('/').to_owned(),
        }
    }

    /// 1. Full novel (chapters + konten): POST /scrape
    async fn scrape_full(&self, content_id: &str, p_id: &str) -> Result<ScrapeResult, String> {
        let url = format!("{}/scrape", self.base_url);
        let resp = self
            .http
            .post(&url)
            .json(&json!({ "contentId": content_id, "pId": p_id }))
            .send()
            .await
            .map_err(|e| format!("scraper service unreachable: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("scraper error {status}: {body}"));
        }
        resp.json::<ScrapeResult>()
            .await
            .map_err(|e| format!("invalid scraper response: {e}"))
    }

    /// 2. Hanya daftar chapter (lebih cepat): POST /scrape/chapters
    async fn scrape_chapters(
        &self,
        content_id: &str,
        p_id: &str,
    ) -> Result<Vec<ScraperChapter>, String> {
        let url = format!("{}/scrape/chapters", self.base_url);
        let resp = self
            .http
            .post(&url)
            .json(&json!({ "contentId": content_id, "pId": p_id }))
            .send()
            .await
            .map_err(|e| format!("scraper service unreachable: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("scraper error {status}: {body}"));
        }
        resp.json::<Vec<ScraperChapter>>()
            .await
            .map_err(|e| format!("invalid scraper response: {e}"))
    }

    /// 3. Single chapter: POST /scrape/chapter/{content_id}/{chapter_id}?p_id={p_id}
    async fn scrape_single_chapter(
        &self,
        content_id: &str,
        chapter_id: &str,
        p_id: &str,
    ) -> Result<Value, String> {
        let url = format!("{}/scrape/chapter/{content_id}/{chapter_id}", self.base_url);
        let resp = self
            .http
            .post(&url)
            .query(&[("p_id", p_id)])
            .send()
            .await
            .map_err(|e| format!("scraper service unreachable: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("scraper error {status}: {body}"));
        }
        resp.json::<Value>()
            .await
            .map_err(|e| format!("invalid scraper response: {e}"))
    }
}

// ============================================================================
// Shared state
// ============================================================================

#[derive(Clone)]
struct MeloloState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
    catalog_cache: CatalogCache,
    scraper: Option<ScraperClient>,
}

#[derive(Deserialize)]
struct NovelSearchQuery {
    q: Option<String>,
    offset: Option<u32>,
    limit: Option<u32>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
    offset: Option<u32>,
    limit: Option<u32>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct DetailQuery {
    #[serde(alias = "bookId", alias = "book_id", alias = "id")]
    slug: String,
    language: Option<String>,
}

#[derive(Deserialize)]
struct EpisodeQuery {
    #[serde(alias = "bookId", alias = "book_id", alias = "id")]
    slug: String,
    #[serde(alias = "ep", alias = "chapter", alias = "episode_id")]
    episode: String,
    language: Option<String>,
}

#[derive(Deserialize)]
struct CatalogQuery {
    q: Option<String>,
    limit: Option<usize>,
    dubbed_only: Option<bool>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct LanguageQuery {
    language: Option<String>,
}

#[derive(Deserialize)]
struct RecommendQuery {
    language: Option<String>,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct MoonpageQuery {
    content_id: Option<String>,
    p_id: Option<String>,
    full: Option<bool>,
    language: Option<String>,
}

// `impl Into<String>` allows both &'static str and formatted Strings so we
// never need Box::leak for dynamic error messages.
fn error(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({"error": message.into()})))
}

fn authorized(headers: &HeaderMap, expected: &str) -> bool {
    let Some(value) = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let Some(token) = value.strip_prefix("Bearer ") else {
        return false;
    };
    token.as_bytes().ct_eq(expected.as_bytes()).into()
}

async fn check_auth(
    headers: &HeaderMap,
    state: &MeloloState,
) -> Result<(), (StatusCode, Json<Value>)> {
    let required = state.policy.required(&state.db).await.map_err(|_| {
        error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "authentication settings unavailable",
        )
    })?;
    if !required {
        return Ok(());
    }

    let Some(value) = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) else {
        return Err(error(StatusCode::UNAUTHORIZED, "unauthorized"));
    };
    let Some(token) = value.strip_prefix("Bearer ") else {
        return Err(error(StatusCode::UNAUTHORIZED, "unauthorized"));
    };
    // Keep the existing ADMIN_API_TOKEN valid during the migration to managed keys.
    if authorized(headers, &state.token) {
        return Ok(());
    }
    let hash = crate::auth::digest(token);
    // Validate the key on every request, but write last_used_at at most once
    // per minute per key. Updating the same row on every request (each video
    // byte-range request included) causes row-lock contention and WAL churn.
    let valid = sqlx::query_scalar::<_, bool>(
        "WITH k AS (SELECT id, last_used_at FROM identity.api_keys WHERE key_hash=$1 AND status='enabled'), \
         touched AS (UPDATE identity.api_keys a SET last_used_at=now() FROM k \
                     WHERE a.id=k.id AND a.status='enabled' \
                       AND (k.last_used_at IS NULL OR k.last_used_at < now() - interval '60 seconds') \
                     RETURNING a.id) \
         SELECT EXISTS(SELECT 1 FROM k)"
    ).bind(&hash).fetch_one(&state.db).await
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "API key validation unavailable"))?;
    if !valid {
        return Err(error(StatusCode::UNAUTHORIZED, "unauthorized"));
    }
    Ok(())
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 180
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn valid_numeric_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_digit())
}

fn app_params(language: &str, region: &str) -> Vec<(&'static str, String)> {
    vec![
        ("aid", APP_AID.into()),
        ("device_platform", "android".into()),
        ("version_code", APP_VERSION.into()),
        ("app_language", language.into()),
        ("app_region", region.into()),
        ("region", region.into()),
        ("current_region", region.into()),
        ("sys_region", region.into()),
        ("language", language.into()),
        ("sys_language", language.into()),
    ]
}

async fn read_json_limited(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<Value, (StatusCode, Json<Value>)> {
    if response
        .content_length()
        .is_some_and(|length| length > max_bytes as u64)
    {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "upstream response is too large",
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid upstream response"))?
    {
        if bytes.len().saturating_add(chunk.len()) > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "upstream response is too large",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid upstream response"))
}

async fn upstream_json(
    state: &MeloloState,
    url: &str,
    query: &[(&str, String)],
    referer: bool,
) -> Result<Value, (StatusCode, Json<Value>)> {
    let mut request = state
        .http
        .get(url)
        .query(query)
        .timeout(std::time::Duration::from_secs(20));
    if referer {
        request = request.header("Referer", format!("{CATALOG_BASE}/"));
    }
    let response = request
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "Melolo upstream unavailable"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "Melolo upstream returned an error",
        ));
    }
    read_json_limited(response, 4 * 1024 * 1024).await
}

fn extract_ranking_cards(html: &str, href_prefix: &str) -> Vec<Value> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let needle = format!("href=\"{href_prefix}");
    let mut rest = html;
    while let Some(pos) = rest.find(&needle) {
        let after_prefix = &rest[pos + needle.len()..];
        let Some(quote_end) = after_prefix.find('"') else {
            break;
        };
        let slug = &after_prefix[..quote_end];
        let after_href = &after_prefix[quote_end + 1..];
        rest = after_href;
        if !valid_slug(slug) || !seen.insert(slug.to_string()) {
            continue;
        }
        let Some(anchor_end) = after_href.find("</a>") else {
            continue;
        };
        let snippet = &after_href[..anchor_end];
        let title = snippet
            .split("aria-label=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .or_else(|| {
                snippet
                    .split("alt=\"")
                    .nth(1)
                    .and_then(|s| s.split('"').next())
            })
            .map(|t| {
                t.replace("&amp;", "&")
                    .replace("&quot;", "\"")
                    .replace("&#39;", "'")
                    .trim()
                    .to_string()
            })
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| slug.replace('-', " "));
        let cover_url = snippet
            .split("src=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .map(|u| u.replace("&amp;", "&"));
        let rank = out.len() + 1;
        out.push(json!({
            "rank": rank,
            "slug": slug,
            "title": title,
            "cover_url": cover_url,
            "url": format!("{href_prefix}{slug}"),
            "series_endpoint": format!("/api/v1/melolo/series/{slug}"),
        }));
    }
    out
}

async fn trending(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<RecommendQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let language = match p.language.as_deref().map(str::trim) {
        Some(lang)
            if !lang.is_empty()
                && lang.len() <= 16
                && lang.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') =>
        {
            lang
        }
        None | Some("") => "id",
        _ => return Err(error(StatusCode::BAD_REQUEST, "invalid language")),
    };
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let lang_prefix = if language.eq_ignore_ascii_case("en") {
        String::new()
    } else {
        format!("{language}/")
    };
    let ranking_url = format!("{CATALOG_BASE}/{lang_prefix}ranking");
    let href_prefix = format!("{CATALOG_BASE}/{lang_prefix}dramas/");
    let html = fetch_web_html(&s, &ranking_url).await?;
    let mut items = extract_ranking_cards(&html, &href_prefix);
    let total = items.len();
    items.truncate(limit);
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "language": language,
        "total": total,
        "items": items,
    })))
}

async fn latest(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<RecommendQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let language = match p.language.as_deref().map(str::trim) {
        Some(lang)
            if !lang.is_empty()
                && lang.len() <= 16
                && lang.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') =>
        {
            lang
        }
        None | Some("") => "id",
        _ => return Err(error(StatusCode::BAD_REQUEST, "invalid language")),
    };
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let slugs = fetch_sitemap_slugs(&s).await?;
    let total = slugs.len();
    let lang_prefix = if language.eq_ignore_ascii_case("en") {
        String::new()
    } else {
        format!("{language}/")
    };
    let items: Vec<Value> = slugs
        .iter()
        .rev()
        .take(limit)
        .map(|slug| {
            let title = slug
                .split('-')
                .filter(|w| !w.is_empty())
                .map(|w| {
                    let mut chars = w.chars();
                    match chars.next() {
                        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                        None => String::new(),
                    }
                })
                .collect::<Vec<_>>()
                .join(" ");
            json!({
                "slug": slug,
                "title": title,
                "url": format!("{CATALOG_BASE}/{lang_prefix}dramas/{slug}"),
                "series_endpoint": format!("/api/v1/melolo/series/{slug}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "language": language,
        "total": total,
        "items": items,
    })))
}

async fn recommend(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<RecommendQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let language = match p.language.as_deref().map(str::trim) {
        Some(lang)
            if !lang.is_empty()
                && lang.len() <= 16
                && lang.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') =>
        {
            lang
        }
        None | Some("") => "id",
        _ => return Err(error(StatusCode::BAD_REQUEST, "invalid language")),
    };
    let limit = p.limit.unwrap_or(10).clamp(1, 20);
    // Fetch live trending/recommended series from Melolo's web play feed.
    let data = series_data(&s, "becoming-the-wolf", language, None).await?;
    let raw_list = data
        .pointer("/data/0/recommend_series_slugs_play")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut items: Vec<Value> = raw_list
        .into_iter()
        .filter_map(|item| {
            let slug = item.get("series_slug").and_then(Value::as_str)?;
            if !valid_slug(slug) {
                return None;
            }
            let genres: Vec<Value> = item
                .get("genre_list")
                .and_then(Value::as_array)
                .map(|gs| {
                    gs.iter()
                        .map(|g| {
                            json!({
                                "slug": g.get("genre_slug").cloned().unwrap_or(Value::Null),
                                "name": g.get("name").cloned().unwrap_or(Value::Null),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            Some(json!({
                "slug": slug,
                "title": item.get("name").and_then(Value::as_str).map(str::trim).unwrap_or(slug),
                "short_description": item.get("short_desc").cloned().unwrap_or(Value::Null),
                "cover_url": item.get("cover_url").cloned().unwrap_or(Value::Null),
                "rating": item.get("rating").cloned().unwrap_or(Value::Null),
                "episode_count": item.get("episode_num").cloned().unwrap_or(Value::Null),
                "genres": genres,
                "series_endpoint": format!("/api/v1/melolo/series/{slug}"),
            }))
        })
        .collect();
    let total = items.len();
    items.truncate(limit);
    Ok(Json(json!({
        "language": language,
        "total": total,
        "items": items,
    })))
}

fn extract_web_genres(html: &str, href_prefix: &str) -> Vec<(String, String, String)> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let needle = format!("href=\"{href_prefix}");
    let mut rest = html;
    while let Some(pos) = rest.find(&needle) {
        let after_prefix = &rest[pos + needle.len()..];
        let Some(quote_end) = after_prefix.find('"') else {
            break;
        };
        let raw_slug = &after_prefix[..quote_end];
        let after_href = &after_prefix[quote_end + 1..];
        rest = after_href;
        // Skip empty, nested paths, or purely numeric pagination links (e.g. /novels/category/2)
        if raw_slug.is_empty()
            || raw_slug.contains('/')
            || raw_slug.contains('?')
            || !raw_slug.as_bytes()[0].is_ascii_alphabetic()
            || !valid_slug(raw_slug)
        {
            continue;
        }
        let Some(tag_close) = after_href.find('>') else {
            continue;
        };
        let inner = &after_href[tag_close + 1..];
        let Some(close_anchor) = inner.find('<') else {
            continue;
        };
        let raw_name = inner[..close_anchor].trim();
        if raw_name.is_empty() || raw_name.len() > 80 {
            continue;
        }
        let name = raw_name
            .replace("&amp;", "&")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'");
        if seen.insert(raw_slug.to_string()) {
            out.push((
                raw_slug.to_string(),
                name,
                format!("{href_prefix}{raw_slug}"),
            ));
        }
    }
    out
}

async fn fetch_web_html(s: &MeloloState, url: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let response = s
        .http
        .get(url)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "Melolo upstream unavailable"))?;
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "Melolo upstream returned an error",
        ));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid upstream response"))?;
    if bytes.len() > 4 * 1024 * 1024 {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "upstream response is too large",
        ));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

async fn genres(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let language = match p.language.as_deref().map(str::trim) {
        Some(lang)
            if !lang.is_empty()
                && lang.len() <= 16
                && lang.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') =>
        {
            lang
        }
        None | Some("") => "id",
        _ => return Err(error(StatusCode::BAD_REQUEST, "invalid language")),
    };
    let lang_prefix = if language.eq_ignore_ascii_case("en") {
        String::new()
    } else {
        format!("{language}/")
    };
    let drama_url = format!("{CATALOG_BASE}/{lang_prefix}category");
    let novel_url = format!("{CATALOG_BASE}/{lang_prefix}novels/category");
    let drama_prefix = format!("{CATALOG_BASE}/{lang_prefix}category/");
    let novel_prefix = format!("{CATALOG_BASE}/{lang_prefix}novels/category/");

    let (drama_res, novel_res) = tokio::join!(
        fetch_web_html(&s, &drama_url),
        fetch_web_html(&s, &novel_url)
    );
    let drama_list = drama_res
        .map(|html| extract_web_genres(&html, &drama_prefix))
        .unwrap_or_default();
    let novel_list = novel_res
        .map(|html| extract_web_genres(&html, &novel_prefix))
        .unwrap_or_default();
    if drama_list.is_empty() && novel_list.is_empty() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "Melolo genres upstream unavailable",
        ));
    }

    let drama_count = drama_list.len();
    let novel_count = novel_list.len();
    let mut merged: Vec<(String, String, Vec<&'static str>, String)> = Vec::new();
    for (slug, name, url) in drama_list {
        merged.push((slug, name, vec!["drama"], url));
    }
    for (slug, name, url) in novel_list {
        if let Some(existing) = merged.iter_mut().find(|item| item.0 == slug) {
            if !existing.2.contains(&"novel") {
                existing.2.push("novel");
            }
        } else {
            merged.push((slug, name, vec!["novel"], url));
        }
    }

    let items: Vec<Value> = merged
        .into_iter()
        .map(|(slug, name, types, url)| {
            json!({
                "slug": slug,
                "name": name,
                "types": types,
                "url": url,
            })
        })
        .collect();

    Ok(Json(json!({
        "language": language,
        "total": items.len(),
        "drama_count": drama_count,
        "novel_count": novel_count,
        "items": items,
    })))
}

async fn web_search_series(
    s: &MeloloState,
    query: &str,
    language: &str,
    page: u32,
    page_size: u32,
) -> Result<(u64, Vec<Value>), (StatusCode, Json<Value>)> {
    let url = format!("{CATALOG_BASE}/api/novels/searchNovelsByQuery");
    let params = [
        ("language", language.to_owned()),
        ("query", query.to_owned()),
        ("type", "series".to_owned()),
        ("page", page.to_string()),
        ("page_size", page_size.to_string()),
    ];
    let payload = upstream_json(s, &url, &params, true).await?;
    let total = payload
        .pointer("/data/total_count")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let items = payload
        .pointer("/data/page_data")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|item| {
                    let slug = item.get("series_slug").and_then(Value::as_str)?;
                    if !valid_slug(slug) {
                        return None;
                    }
                    Some(json!({
                        "slug": slug,
                        "title": item.get("name").and_then(Value::as_str).map(str::trim).unwrap_or(slug),
                        "short_description": item.get("short_desc").cloned().unwrap_or(Value::Null),
                        "cover_url": item.get("cover_url").cloned().unwrap_or(Value::Null),
                        "rating": item.get("rating").cloned().unwrap_or(Value::Null),
                        "episode_count": item.get("episode_num").cloned().unwrap_or(Value::Null),
                        "series_endpoint": format!("/api/v1/melolo/series/{slug}?language={language}"),
                    }))
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Ok((total, items))
}

async fn web_search_novels(
    s: &MeloloState,
    query: &str,
    language: &str,
    page: u32,
    page_size: u32,
) -> Result<(u64, Vec<Value>), (StatusCode, Json<Value>)> {
    let url = format!("{CATALOG_BASE}/api/novels/searchNovelsByQuery");
    let normalized_query = query.replace('-', " ");
    let params = [
        ("language", language.to_owned()),
        ("query", normalized_query),
        ("type", "novels".to_owned()),
        ("page", page.to_string()),
        ("page_size", page_size.to_string()),
    ];
    let payload = upstream_json(s, &url, &params, true).await?;
    let total = payload
        .pointer("/data/total_count")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let items = payload
        .pointer("/data/page_data")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|item| {
                    let slug = item.get("novels_slug").and_then(Value::as_str)?;
                    if !valid_slug(slug) {
                        return None;
                    }
                    Some(json!({
                        "slug": slug,
                        "title": item.get("name").and_then(Value::as_str).map(str::trim).unwrap_or(slug),
                        "short_description": item.get("short_desc").cloned().unwrap_or(Value::Null),
                        "cover_url": item.get("cover_url").cloned().unwrap_or(Value::Null),
                        "rating": item.get("rating").cloned().unwrap_or(Value::Null),
                        "chapter_count": item.get("episode_num").cloned().unwrap_or(Value::Null),
                        "novel_endpoint": format!("/api/v1/melolo/novel/{slug}"),
                        "chapters_endpoint": format!("/api/v1/melolo/novel/{slug}/chapters"),
                    }))
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Ok((total, items))
}

async fn search_novels(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<NovelSearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let raw_query = p.q.as_deref().unwrap_or("").trim();
    if raw_query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let effective_query = if raw_query.is_empty() { "a" } else { raw_query };
    let offset = p.offset.unwrap_or(0).min(10000);
    let limit = p.limit.unwrap_or(10).clamp(1, 30);
    let page = (offset / limit) + 1;
    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| matches!(*l, "id" | "en"))
        .unwrap_or("id");

    let (mut total, mut items) = web_search_novels(&s, effective_query, lang, page, limit).await?;
    if items.is_empty() && p.language.is_none() {
        let fallback_lang = if lang == "id" { "en" } else { "id" };
        let (fb_total, fb_items) =
            web_search_novels(&s, effective_query, fallback_lang, page, limit).await?;
        if !fb_items.is_empty() {
            total = fb_total;
            items = fb_items;
        }
    }

    Ok(Json(json!({
        "query": raw_query,
        "type": "novels",
        "total": total,
        "offset": offset,
        "limit": limit,
        "items": items,
    })))
}

async fn search(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let offset = p.offset.unwrap_or(0).min(10000);
    let limit = p.limit.unwrap_or(10).clamp(1, 30);
    let page = (offset / limit) + 1;

    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");

    let (mut total, mut items) = web_search_series(&s, query, lang, page, limit).await?;
    let mut resolved_lang = lang;
    if items.is_empty() && p.language.is_none() {
        let fallback_lang = if lang == "id" { "en" } else { "id" };
        let (en_total, en_items) = web_search_series(&s, query, fallback_lang, page, limit).await?;
        if !en_items.is_empty() {
            total = en_total;
            items = en_items;
            resolved_lang = fallback_lang;
        }
    }

    Ok(Json(json!({
        "query": query,
        "language": resolved_lang,
        "total": total,
        "offset": offset,
        "limit": limit,
        "items": items,
    })))
}

/// Extract unique, valid drama slugs from the sitemap XML in O(n).
fn parse_sitemap_slugs(xml: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut slugs = Vec::new();
    for loc in xml
        .split("<loc>")
        .skip(1)
        .filter_map(|x| x.split("</loc>").next())
    {
        if let Some(part) = loc.split("/dramas/").nth(1) {
            let slug = part.trim_end_matches('/').split('?').next().unwrap_or("");
            if valid_slug(slug) && seen.insert(slug) {
                slugs.push(slug.to_owned());
            }
        }
    }
    slugs
}

async fn fetch_sitemap_slugs(
    s: &MeloloState,
) -> Result<Arc<Vec<String>>, (StatusCode, Json<Value>)> {
    if let Some((loaded_at, slugs)) = s.catalog_cache.read().ok().and_then(|guard| guard.clone())
        && loaded_at.elapsed() < CATALOG_CACHE_TTL
    {
        return Ok(slugs);
    }
    let response = s
        .http
        .get(format!("{CATALOG_BASE}/sitemap/movie.xml"))
        .header("User-Agent", UA)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "Melolo catalog unavailable"))?;
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "Melolo catalog returned an error",
        ));
    }
    // Melolo's movie sitemap exceeds 9 MiB as the catalog grows; keep a safe cap.
    const MAX_CATALOG_BYTES: usize = 32 * 1024 * 1024;
    if response
        .content_length()
        .is_some_and(|length| length > MAX_CATALOG_BYTES as u64)
    {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "Melolo catalog response is too large",
        ));
    }
    let mut response = response;
    let mut xml_bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid catalog response"))?
    {
        if xml_bytes.len().saturating_add(chunk.len()) > MAX_CATALOG_BYTES {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "Melolo catalog response is too large",
            ));
        }
        xml_bytes.extend_from_slice(&chunk);
    }
    let xml = String::from_utf8(xml_bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid catalog response"))?;
    let slugs = Arc::new(parse_sitemap_slugs(&xml));
    if let Ok(mut guard) = s.catalog_cache.write() {
        *guard = Some((Instant::now(), slugs.clone()));
    }
    Ok(slugs)
}

async fn catalog(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let all_slugs = fetch_sitemap_slugs(&s).await?;
    let total_before_filter = all_slugs.len();
    let dubbed_only = p.dubbed_only.unwrap_or(false);
    let term =
        p.q.as_deref()
            .map(str::trim)
            .filter(|x| !x.is_empty())
            .map(str::to_ascii_lowercase);
    let matches = |slug: &&String| {
        (!dubbed_only || slug.contains("dub"))
            && term
                .as_deref()
                .is_none_or(|t| slug.to_ascii_lowercase().contains(t))
    };
    let total = all_slugs.iter().filter(matches).count();
    let limit = p.limit.unwrap_or(40).clamp(1, 100);
    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    let items: Vec<Value> = all_slugs
        .iter()
        .filter(matches)
        .take(limit)
        .map(|slug| {
            let lang_prefix = if lang == "en" { "" } else { lang };
            let url = if lang_prefix.is_empty() {
                format!("{CATALOG_BASE}/dramas/{slug}")
            } else {
                format!("{CATALOG_BASE}/{lang_prefix}/dramas/{slug}")
            };
            json!({
                "slug": slug,
                "url": url,
                "series_endpoint": format!("/api/v1/melolo/series/{slug}?language={lang}")
            })
        })
        .collect();
    Ok(Json(
        json!({"language": lang, "items": items, "total": total, "sitemap_entries": total_before_filter}),
    ))
}

fn series_url(slug: &str, language: &str, episode_id: Option<&str>) -> String {
    let mut url = format!(
        "{CATALOG_BASE}/api/series/getSeriesBySlug?language={}&series_slug={}&pageType=play",
        url::form_urlencoded::byte_serialize(language.as_bytes()).collect::<String>(),
        url::form_urlencoded::byte_serialize(slug.as_bytes()).collect::<String>()
    );
    if let Some(id) = episode_id {
        url.push_str("&episode_id=");
        url.push_str(&url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>());
    }
    url
}

async fn series_data(
    s: &MeloloState,
    slug: &str,
    language: &str,
    episode_id: Option<&str>,
) -> Result<Value, (StatusCode, Json<Value>)> {
    let url = series_url(slug, language, episode_id);
    let response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Referer", format!("{CATALOG_BASE}/"))
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "Melolo series API unavailable"))?;
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "Melolo series API returned an error",
        ));
    }
    read_json_limited(response, 4 * 1024 * 1024).await
}

/// Build a clean, self-contained series payload containing only metadata and
/// episode stream links for the requested series (stripping unrelated upstream
/// recommendations, novels, articles and external watch links).
fn format_series_response(item: &Value, slug: &str, language: &str) -> Value {
    let episodes: Vec<Value> = item
        .get("episode_list")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|ep| {
                    let raw_id = ep.get("episode_id")?;
                    let id_str = raw_id
                        .as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| raw_id.to_string());
                    if !valid_id(&id_str) {
                        return None;
                    }
                    Some(json!({
                        "episode_id": raw_id,
                        "stream_url": format!(
                            "/api/v1/melolo/series/{slug}/episodes/{id_str}/stream"
                        ),
                    }))
                })
                .collect()
        })
        .unwrap_or_default();

    let genres: Vec<Value> = item
        .get("genre_list")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .map(|g| {
                    json!({
                        "slug": g.get("genre_slug").cloned().unwrap_or(Value::Null),
                        "name": g.get("name").cloned().unwrap_or(Value::Null),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let available_languages: Vec<&str> = item
        .get("langs")
        .and_then(Value::as_str)
        .map(|s| {
            s.split(',')
                .map(str::trim)
                .filter(|x| !x.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let photos: Vec<&str> = item
        .get("photo_list")
        .and_then(Value::as_str)
        .map(|s| {
            s.split(',')
                .map(str::trim)
                .filter(|x| !x.is_empty())
                .collect()
        })
        .unwrap_or_default();

    json!({
        "series_id": item.get("series_id").cloned().unwrap_or(Value::Null),
        "slug": item.get("series_slug").and_then(Value::as_str).unwrap_or(slug),
        "title": item.get("name").cloned().unwrap_or(Value::Null),
        "description": item.get("desc").cloned().unwrap_or(Value::Null),
        "short_description": item.get("short_desc").cloned().unwrap_or(Value::Null),
        "cover_url": item.get("cover_url").cloned().unwrap_or(Value::Null),
        "rating": item.get("rating").cloned().unwrap_or(Value::Null),
        "reviewers_num": item.get("reviewers_num").cloned().unwrap_or(Value::Null),
        "episode_count": item.get("episode_num").cloned().unwrap_or_else(|| json!(episodes.len())),
        "language": language,
        "available_languages": available_languages,
        "genres": genres,
        "photos": photos,
        "created_at": item.get("create_time").cloned().unwrap_or(Value::Null),
        "episodes": episodes,
    })
}

async fn series(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid series slug"));
    }
    let language = p.language.as_deref().unwrap_or("id");
    let data = series_data(&s, &slug, language, None).await?;
    let Some(first) = data
        .get("data")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
    else {
        return Err(error(StatusCode::NOT_FOUND, "series not found"));
    };
    Ok(Json(format_series_response(first, &slug, language)))
}

fn allowed_stream_url(raw: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(raw) else {
        return false;
    };
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    const ALLOWED: &[&str] = &[
        "melolo.com",
        "tmtreader.com",
        "byteoversea.com",
        "ibytedtos.com",
        "tiktokcdn.com",
        "tiktokv.com",
        "bytecdn.cn",
        "bytedance.com",
        "snssdk.com",
    ];
    ALLOWED
        .iter()
        .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
}

async fn resolve_stream_url(
    s: &MeloloState,
    slug: &str,
    episode_id: &str,
    language: &str,
) -> Result<String, (StatusCode, Json<Value>)> {
    let data = series_data(s, slug, language, Some(episode_id)).await?;
    let list = data
        .get("data")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
        .and_then(|x| x.get("episode_list"))
        .and_then(Value::as_array);
    let item = list.and_then(|xs| {
        xs.iter().find(|x| {
            x.get("episode_id")
                .map(|v| {
                    v.as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| v.to_string())
                })
                .as_deref()
                == Some(episode_id)
        })
    });
    let Some(item) = item else {
        return Err(error(StatusCode::NOT_FOUND, "episode not found"));
    };
    let stream_url = item.get("url").and_then(Value::as_str).unwrap_or("");
    if stream_url.is_empty() {
        return Err(error(StatusCode::NOT_FOUND, "stream URL unavailable"));
    }
    if !allowed_stream_url(stream_url) {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "upstream stream host is not allowlisted",
        ));
    }
    Ok(stream_url.to_owned())
}

async fn stream(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path((slug, episode_id)): Path<(String, String)>,
    Query(p): Query<LanguageQuery>,
) -> Result<Response<Body>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || !valid_id(&episode_id) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid slug or episode id"));
    }

    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    let stream_url = resolve_stream_url(&s, &slug, &episode_id, lang).await?;
    let mut current_url = reqwest::Url::parse(&stream_url)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid upstream stream URL"))?;
    let upstream = {
        let mut final_response = None;
        for _ in 0..=5 {
            if !allowed_stream_url(current_url.as_str()) {
                return Err(error(
                    StatusCode::BAD_GATEWAY,
                    "redirected stream host is not allowlisted",
                ));
            }
            let mut request = s
                .http
                .get(current_url.clone())
                .header("Referer", format!("{CATALOG_BASE}/"))
                .header("User-Agent", UA);
            if let Some(range) = headers.get(RANGE) {
                request = request.header(RANGE, range);
            }
            let response = request
                .send()
                .await
                .map_err(|_| error(StatusCode::BAD_GATEWAY, "stream upstream unavailable"))?;
            if response.status().is_redirection() {
                let location = response
                    .headers()
                    .get(reqwest::header::LOCATION)
                    .and_then(|v| v.to_str().ok())
                    .ok_or_else(|| {
                        error(
                            StatusCode::BAD_GATEWAY,
                            "upstream redirect missing location",
                        )
                    })?;
                current_url = current_url
                    .join(location)
                    .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid upstream redirect"))?;
                continue;
            }
            final_response = Some(response);
            break;
        }
        final_response
            .ok_or_else(|| error(StatusCode::BAD_GATEWAY, "too many upstream redirects"))?
    };
    let status = upstream.status();
    if !(status.is_success() || status == StatusCode::RANGE_NOT_SATISFIABLE) {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "stream upstream rejected the request",
        ));
    }

    let mut builder = Response::builder().status(status);
    for name in [
        CONTENT_TYPE,
        CONTENT_LENGTH,
        CONTENT_RANGE,
        ACCEPT_RANGES,
        ETAG,
        LAST_MODIFIED,
        CACHE_CONTROL,
    ] {
        if let Some(value) = upstream.headers().get(&name)
            && let Ok(value) = HeaderValue::from_bytes(value.as_bytes())
        {
            builder = builder.header(name, value);
        }
    }
    builder = builder.header("X-Content-Type-Options", "nosniff");
    let body = Body::from_stream(upstream.bytes_stream());
    builder.body(body).map_err(|_| {
        error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "could not build stream response",
        )
    })
}

async fn novel_data(
    s: &MeloloState,
    slug: &str,
) -> Result<(Value, &'static str), (StatusCode, Json<Value>)> {
    for lang in ["id", "en"] {
        let url = format!("{CATALOG_BASE}/api/novels/getNovelsBySlug");
        let params = [
            ("language", lang.to_owned()),
            ("novels_slug", slug.to_owned()),
        ];
        let payload = upstream_json(s, &url, &params, true).await?;
        if let Some(first) = payload
            .get("data")
            .and_then(Value::as_array)
            .and_then(|a| a.first())
        {
            return Ok((first.clone(), lang));
        }
    }
    Err(error(StatusCode::NOT_FOUND, "book not found"))
}

fn decode_html_entities(input: &str) -> String {
    input
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
}

/// Extract chapter paragraphs from Melolo's public chapter page `<div class="text-cont ...">`.
fn extract_chapter_text(html: &str) -> Option<String> {
    let start_marker = "class=\"text-cont";
    let start = html.find(start_marker)?;
    let after_open = html[start..].find('>')? + start + 1;
    let end = html[after_open..].find("</div>")? + after_open;
    let body = &html[after_open..end];
    let paragraphs: Vec<String> = body
        .split("<p>")
        .skip(1)
        .filter_map(|part| {
            let text = part.split("</p>").next()?.trim();
            if text.is_empty() {
                None
            } else {
                Some(decode_html_entities(text))
            }
        })
        .collect();
    if paragraphs.is_empty() {
        None
    } else {
        Some(paragraphs.join("\n"))
    }
}

async fn fetch_public_chapter(
    s: &MeloloState,
    slug: &str,
    lang: &str,
    chapter: u32,
) -> Option<String> {
    let url = if lang == "en" {
        format!("{CATALOG_BASE}/novels/{slug}/chapter-{chapter}")
    } else {
        format!("{CATALOG_BASE}/{lang}/novels/{slug}/chapter-{chapter}")
    };
    let response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Referer", format!("{CATALOG_BASE}/"))
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    const MAX_CHAPTER_HTML_BYTES: usize = 2 * 1024 * 1024;
    if response
        .content_length()
        .is_some_and(|length| length > MAX_CHAPTER_HTML_BYTES as u64)
    {
        return None;
    }
    let mut response = response;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len().saturating_add(chunk.len()) > MAX_CHAPTER_HTML_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    let html = String::from_utf8(bytes).ok()?;
    extract_chapter_text(&html)
}

// ============================================================================
// GoodNovel public web API helpers (for supplier == "goodnovel")
// ============================================================================

const GOODNOVEL_BASE: &str = "https://www.goodnovel.com";

async fn goodnovel_post(s: &MeloloState, path: &str, body: Value) -> Option<Value> {
    let url = format!("{GOODNOVEL_BASE}{path}");
    for attempt in 0..3 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(750 * attempt as u64)).await;
        }
        let Ok(resp) = s
            .http
            .post(&url)
            .header("User-Agent", UA)
            .json(&body)
            .timeout(Duration::from_secs(15))
            .send()
            .await
        else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(json) = resp.json::<Value>().await else {
            continue;
        };
        let status = json.get("status").and_then(Value::as_i64).unwrap_or(-1);
        if status == 0 {
            return Some(json);
        }
        if status == 8 {
            // GoodNovel short per-IP rate limit; retry after brief backoff.
            continue;
        }
        return None;
    }
    None
}

async fn goodnovel_find_book(
    s: &MeloloState,
    title: &str,
    lang: &str,
) -> Option<(String, Option<String>)> {
    let gn_lang = if lang == "en" {
        "ENGLISH"
    } else {
        "BAHASA_INDONESIA"
    };
    let langs_to_try = if gn_lang == "BAHASA_INDONESIA" {
        ["BAHASA_INDONESIA", "ENGLISH"]
    } else {
        ["ENGLISH", "BAHASA_INDONESIA"]
    };
    let title_lower = title.trim().to_lowercase();
    for language in langs_to_try {
        let Some(resp) = goodnovel_post(
            s,
            "/hwyc/book/search/suggest",
            json!({ "keyword": title.trim(), "language": language }),
        )
        .await
        else {
            continue;
        };
        let Some(suggest) = resp.pointer("/data/suggest").and_then(Value::as_array) else {
            continue;
        };
        if suggest.is_empty() {
            continue;
        }
        let chosen = suggest
            .iter()
            .find(|b| {
                b.get("bookName")
                    .and_then(Value::as_str)
                    .map(|n| n.trim().to_lowercase() == title_lower)
                    .unwrap_or(false)
            })
            .or_else(|| suggest.first())?;
        let book_id = chosen
            .get("bookId")
            .and_then(Value::as_str)
            .or_else(|| chosen.get("sourceId").and_then(Value::as_str))?
            .to_owned();
        let resource_url = chosen
            .get("bookResourceUrl")
            .and_then(Value::as_str)
            .map(str::to_owned);
        return Some((book_id, resource_url));
    }
    None
}

async fn goodnovel_fetch_chapters(
    s: &MeloloState,
    slug: &str,
    item: &Value,
    lang: &str,
) -> Option<Value> {
    let title = item.get("name").and_then(Value::as_str)?.trim();
    let (gn_book_id, resource_url) = goodnovel_find_book(s, title, lang).await?;

    let mut all_records: Vec<Value> = Vec::new();
    let mut total_reported: u64 = 0;
    let mut page: u32 = 1;
    let max_pages: u32 = 5;

    while page <= max_pages {
        if page > 1 {
            tokio::time::sleep(Duration::from_millis(400)).await;
        }
        let resp = goodnovel_post(
            s,
            "/hwyc/chapter/list/preview",
            json!({ "bookId": gn_book_id, "page": page, "pageSize": 20 }),
        )
        .await?;
        let data = resp.get("data")?;
        total_reported = data.get("total").and_then(Value::as_u64).unwrap_or(0);
        let pages = data.get("pages").and_then(Value::as_u64).unwrap_or(1) as u32;
        if let Some(records) = data.get("records").and_then(Value::as_array) {
            all_records.extend(records.iter().cloned());
        }
        if page >= pages {
            break;
        }
        page += 1;
    }

    if all_records.is_empty() {
        return None;
    }

    let chapters: Vec<Value> = all_records
        .into_iter()
        .enumerate()
        .map(|(idx, rec)| {
            let cid = rec
                .get("id")
                .and_then(|v| {
                    v.as_i64()
                        .map(|n| n.to_string())
                        .or_else(|| v.as_str().map(str::to_owned))
                })
                .unwrap_or_default();
            let charge = rec.get("charge").and_then(Value::as_bool).unwrap_or(false);
            let unlock = rec.get("unlock").and_then(Value::as_bool).unwrap_or(!charge);
            let preview = rec
                .get("previewContent")
                .and_then(Value::as_str)
                .map(str::to_owned);
            let content_len = preview.as_ref().map(|t| t.len()).unwrap_or(0);
            json!({
                "chapter": idx + 1,
                "title": rec.get("chapterName").cloned().unwrap_or_else(|| Value::String(format!("Bab {}", idx + 1))),
                "chapter_id": cid,
                "is_free": !charge,
                "unlock": unlock,
                "content_length": content_len,
                "content_preview": preview,
                "published_at": rec.get("publishTime").cloned().unwrap_or(Value::Null),
                "chapter_endpoint": format!("/api/v1/melolo/novel/{slug}/chapters/{cid}"),
            })
        })
        .collect();

    let free_count = chapters
        .iter()
        .filter(|c| c.get("is_free").and_then(Value::as_bool).unwrap_or(false))
        .count();

    Some(json!({
        "source": "goodnovel",
        "supplier": "goodnovel",
        "book_code": item.get("novels_code").cloned().unwrap_or(Value::Null),
        "slug": item.get("novels_slug").and_then(Value::as_str).unwrap_or(slug),
        "title": title,
        "goodnovel_book_id": gn_book_id,
        "goodnovel_url": resource_url.map(|u| format!("{GOODNOVEL_BASE}/book/{u}")).unwrap_or_else(|| format!("{GOODNOVEL_BASE}/book/{gn_book_id}")),
        "total_chapters": if total_reported > 0 { total_reported } else { chapters.len() as u64 },
        "free_chapters": free_count,
        "chapters": chapters,
    }))
}

async fn goodnovel_fetch_single_chapter(
    s: &MeloloState,
    slug: &str,
    item: &Value,
    lang: &str,
    chapter_id: &str,
) -> Option<Value> {
    let title = item.get("name").and_then(Value::as_str)?.trim();
    let (gn_book_id, _) = goodnovel_find_book(s, title, lang).await?;
    let cid_val: Value = chapter_id
        .parse::<i64>()
        .map(Value::from)
        .unwrap_or_else(|_| Value::String(chapter_id.to_owned()));

    let resp = goodnovel_post(
        s,
        "/hwyc/chapter/detail",
        json!({ "bookId": gn_book_id, "chapterId": cid_val }),
    )
    .await?;
    let data = resp.get("data")?;
    let content = data.get("content").and_then(Value::as_str);
    let preview = data.get("previewContent").and_then(Value::as_str);
    let price = data.get("price").and_then(Value::as_i64).unwrap_or(0);

    Some(json!({
        "source": "goodnovel",
        "supplier": "goodnovel",
        "book_code": item.get("novels_code").cloned().unwrap_or(Value::Null),
        "slug": item.get("novels_slug").and_then(Value::as_str).unwrap_or(slug),
        "title": title,
        "goodnovel_book_id": gn_book_id,
        "chapter_id": chapter_id,
        "chapter": {
            "chapter_id": chapter_id,
            "title": data.get("chapterName").cloned().unwrap_or(Value::Null),
            "is_free": content.is_some() && price == 0,
            "price": price,
            "word_count": data.get("wordNum").cloned().unwrap_or(Value::Null),
            "content": content,
            "content_preview": preview,
            "published_at": data.get("ctime").cloned().unwrap_or(Value::Null),
            "prev": data.get("prev").cloned().unwrap_or(Value::Null),
            "next": data.get("next").cloned().unwrap_or(Value::Null),
        }
    }))
}

fn format_book_detail(
    item: &Value,
    slug: &str,
    moonpage: Option<&(String, String)>,
    goodnovel_book_id: Option<&str>,
) -> Value {
    let genres: Vec<Value> = item
        .get("genre_list")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .map(|g| {
                    json!({
                        "slug": g.get("genre_slug").cloned().unwrap_or(Value::Null),
                        "name": g.get("name").cloned().unwrap_or(Value::Null),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let available_languages: Vec<&str> = item
        .get("langs")
        .and_then(Value::as_str)
        .map(|s| {
            s.split(',')
                .map(str::trim)
                .filter(|x| !x.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let mp_query = moonpage
        .map(|(cid, pid)| format!("?content_id={cid}&p_id={pid}"))
        .unwrap_or_default();
    json!({
        "book_code": item.get("novels_code").cloned().unwrap_or(Value::Null),
        "slug": item.get("novels_slug").and_then(Value::as_str).unwrap_or(slug),
        "title": item.get("name").cloned().unwrap_or(Value::Null),
        "description": item.get("desc").cloned().unwrap_or(Value::Null),
        "short_description": item.get("short_desc").cloned().unwrap_or(Value::Null),
        "cover_url": item.get("cover_url").cloned().unwrap_or(Value::Null),
        "rating": item.get("rating").cloned().unwrap_or(Value::Null),
        "chapter_count": item.get("episode_num").cloned().unwrap_or(Value::Null),
        "supplier": item.get("supplier").cloned().unwrap_or(Value::Null),
        "goodnovel_book_id": goodnovel_book_id.map(|id| Value::String(id.to_owned())).unwrap_or(Value::Null),
        "moonpage_content_id": moonpage.map(|(cid, _)| Value::String(cid.clone())).unwrap_or(Value::Null),
        "moonpage_p_id": moonpage.map(|(_, pid)| Value::String(pid.clone())).unwrap_or(Value::Null),
        "available_languages": available_languages,
        "genres": genres,
        "directory_endpoint": format!("/api/v1/melolo/novel/{slug}/directory{mp_query}"),
        "full_chapters_endpoint": format!("/api/v1/melolo/novel/{slug}/chapters{mp_query}"),
        "chapter_endpoint": format!("/api/v1/melolo/novel/{slug}/chapters/{{chapter_id}}{mp_query}"),
    })
}

async fn format_book_directory(s: &MeloloState, item: &Value, slug: &str, lang: &str) -> Value {
    let mut chapters: Vec<(u32, Value)> = Vec::new();
    let mut preview_total = 0_u64;
    if let Some(ep_obj) = item.get("episode").and_then(Value::as_object) {
        preview_total = ep_obj.get("total").and_then(Value::as_u64).unwrap_or(0);
        for (key, value) in ep_obj {
            if let Some(num_str) = key.strip_prefix("episode_")
                && let Ok(num) = num_str.parse::<u32>()
            {
                chapters.push((
                    num,
                    json!({
                        "chapter": num,
                        "title": format!("Chapter {num}"),
                        "content": value,
                    }),
                ));
            }
        }
    }
    // Fetch remaining publicly available free chapters (e.g. chapters 2..=4)
    // concurrently from Melolo's public chapter pages.
    let target_total = (preview_total as u32).min(20);
    let existing: HashSet<u32> = chapters.iter().map(|(n, _)| *n).collect();
    let mut join_set = tokio::task::JoinSet::new();
    for num in 1..=target_total {
        if !existing.contains(&num) {
            let state = s.clone();
            let slug_owned = slug.to_owned();
            let lang_owned = lang.to_owned();
            join_set.spawn(async move {
                let text = fetch_public_chapter(&state, &slug_owned, &lang_owned, num).await;
                (num, text)
            });
        }
    }
    while let Some(joined) = join_set.join_next().await {
        if let Ok((num, Some(content))) = joined {
            chapters.push((
                num,
                json!({
                    "chapter": num,
                    "title": format!("Chapter {num}"),
                    "content": content,
                }),
            ));
        }
    }
    chapters.sort_by_key(|(num, _)| *num);
    let chapter_list: Vec<Value> = chapters.into_iter().map(|(_, v)| v).collect();
    json!({
        "book_code": item.get("novels_code").cloned().unwrap_or(Value::Null),
        "slug": item.get("novels_slug").and_then(Value::as_str).unwrap_or(slug),
        "title": item.get("name").cloned().unwrap_or(Value::Null),
        "chapter_count": item.get("episode_num").cloned().unwrap_or(Value::Null),
        "preview_chapters_available": if preview_total > 0 { preview_total } else { chapter_list.len() as u64 },
        "chapters": chapter_list,
    })
}

async fn book_detail(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(book_id): Path<String>,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let req_lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    if valid_numeric_id(&book_id) {
        let q = app_params(req_lang, "ID")
            .into_iter()
            .chain([("book_ids", book_id.clone()), ("book_id", book_id)])
            .collect::<Vec<_>>();
        return Ok(Json(
            upstream_json(
                &s,
                &format!("{API_BASE}/i18n_novel/book/books/detail/"),
                &q,
                false,
            )
            .await?,
        ));
    }
    if !valid_slug(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id must be a novel slug (e.g. cinta-lima-belas-tahun) or numeric Melolo app ID",
        ));
    }
    let (item, lang) = novel_data(&s, &book_id).await?;
    let supplier = item.get("supplier").and_then(Value::as_str).unwrap_or("");
    let goodnovel_book_id = if supplier.eq_ignore_ascii_case("goodnovel") {
        if let Some(title) = item.get("name").and_then(Value::as_str) {
            goodnovel_find_book(&s, title, lang).await.map(|(id, _)| id)
        } else {
            None
        }
    } else {
        None
    };
    let moonpage = if goodnovel_book_id.is_none() {
        resolve_moonpage_ids(&s, &book_id).await.ok()
    } else {
        None
    };
    Ok(Json(format_book_detail(
        &item,
        &book_id,
        moonpage.as_ref(),
        goodnovel_book_id.as_deref(),
    )))
}

fn format_scraper_chapters(book_id: &str, chapters: Vec<ScraperChapter>) -> Vec<Value> {
    chapters
        .into_iter()
        .map(|c| {
            let chapter_endpoint = c
                .chapter_id
                .as_deref()
                .map(|cid| format!("/api/v1/melolo/books/{book_id}/chapters/{cid}"));
            json!({
                "chapter": c.chapter_number,
                "title": c.chapter_name,
                "chapter_id": c.chapter_id,
                "is_free": c.is_free,
                "price": c.price,
                "cdn_url": c.cdn_url,
                "content_length": c.content_length,
                "content_preview": c.content_preview,
                "content": c.content,
                "chapter_endpoint": chapter_endpoint,
            })
        })
        .collect()
}

async fn resolve_book_moonpage_ids(
    s: &MeloloState,
    book_id: &str,
    content_id: Option<String>,
    p_id: Option<String>,
) -> Result<(String, String), (StatusCode, Json<Value>)> {
    match (content_id, p_id) {
        (Some(cid), Some(pid)) => {
            if !valid_moonpage_cid(&cid) || !valid_moonpage_pid(&pid) {
                return Err(error(
                    StatusCode::BAD_REQUEST,
                    "content_id atau p_id tidak valid",
                ));
            }
            Ok((cid, pid))
        }
        (None, Some(pid)) => {
            if !valid_moonpage_cid(book_id) || !valid_moonpage_pid(&pid) {
                return Err(error(
                    StatusCode::BAD_REQUEST,
                    "book_id (sebagai content_id) atau p_id tidak valid",
                ));
            }
            Ok((book_id.to_owned(), pid))
        }
        (Some(_), None) => Err(error(
            StatusCode::BAD_REQUEST,
            "sertakan juga parameter query p_id saat menggunakan content_id",
        )),
        (None, None) => resolve_moonpage_ids(s, book_id).await,
    }
}

async fn directory(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(book_id): Path<String>,
    Query(p): Query<MoonpageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if valid_numeric_id(&book_id) {
        let q = app_params("en", "ID")
            .into_iter()
            .chain([("book_ids", book_id.clone()), ("book_id", book_id)])
            .collect::<Vec<_>>();
        return Ok(Json(
            upstream_json(
                &s,
                &format!("{API_BASE}/i18n_novel/book/directory/info/v1/"),
                &q,
                false,
            )
            .await?,
        ));
    }
    if !valid_slug(&book_id) && !valid_moonpage_cid(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id must be a novel slug (e.g. cinta-lima-belas-tahun), Moonpage contentId, or numeric Melolo app ID",
        ));
    }

    let explicit_moonpage = p.content_id.is_some() || p.p_id.is_some();
    if let Some(scraper) = s.scraper.as_ref() {
        let resolved = if explicit_moonpage {
            Some(resolve_book_moonpage_ids(&s, &book_id, p.content_id, p.p_id).await?)
        } else {
            resolve_moonpage_ids(&s, &book_id).await.ok()
        };
        if let Some((content_id, p_id)) = resolved {
            let book_meta = if valid_slug(&book_id) {
                novel_data(&s, &book_id).await.ok().map(|(item, _)| item)
            } else {
                None
            };
            let raw_chapters = scraper
                .scrape_chapters(&content_id, &p_id)
                .await
                .map_err(|e| error(StatusCode::BAD_GATEWAY, format!("scraper gagal: {e}")))?;
            let total_chapters = raw_chapters.len();
            let chapters = format_scraper_chapters(&book_id, raw_chapters);
            let free_count = chapters
                .iter()
                .filter(|c| c.get("is_free").and_then(Value::as_bool).unwrap_or(false))
                .count();
            return Ok(Json(json!({
                "source": "moonpage-scraper",
                "book_code": book_meta.as_ref().and_then(|m| m.get("novels_code").cloned()).unwrap_or(Value::Null),
                "slug": book_id,
                "title": book_meta.as_ref().and_then(|m| m.get("name").cloned()).unwrap_or(Value::Null),
                "content_id": content_id,
                "p_id": p_id,
                "total_chapters": total_chapters,
                "free_chapters": free_count,
                "chapters": chapters,
            })));
        }
    } else if explicit_moonpage {
        return Err(error(
            StatusCode::SERVICE_UNAVAILABLE,
            "scraper service tidak dikonfigurasi (set MOONPAGE_SCRAPER_URL)",
        ));
    }

    if !valid_slug(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id must be a novel slug or include ?p_id=... for Moonpage contentId",
        ));
    }
    let (item, lang) = novel_data(&s, &book_id).await?;
    if item
        .get("supplier")
        .and_then(Value::as_str)
        .map(|v| v.eq_ignore_ascii_case("goodnovel"))
        .unwrap_or(false)
    {
        if let Some(gn_resp) = goodnovel_fetch_chapters(&s, &book_id, &item, lang).await {
            return Ok(Json(gn_resp));
        }
    }
    Ok(Json(format_book_directory(&s, &item, &book_id, lang).await))
}

// ============================================================================
// Full chapters endpoint (moonpage sidecar)
// ============================================================================

fn valid_moonpage_cid(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn valid_moonpage_pid(s: &str) -> bool {
    !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_digit())
}

/// Cari pasangan (contentId, pId) di dalam teks HTML / header Location.
/// Dua pola yang didukung:
///   1. URL moonpage:   ".../content/{cid}/{pid}..."
///   2. Query string:   "contentId=...&...&pId=..."
fn extract_moonpage_ids(text: &str) -> Option<(String, String)> {
    // Pola 1: /content/{cid}/{pid}
    for marker in ["moonpage.top/content/", "/content/"] {
        if let Some(pos) = text.find(marker) {
            let after = &text[pos + marker.len()..];
            let url_part = after
                .split(|c: char| {
                    c == '"'
                        || c == '\''
                        || c == '?'
                        || c == '&'
                        || c == '#'
                        || c == '<'
                        || c == '>'
                        || c.is_whitespace()
                })
                .next()
                .unwrap_or("");
            let mut parts = url_part.split('/');
            if let (Some(cid), Some(pid)) = (parts.next(), parts.next()) {
                if valid_moonpage_cid(cid) && valid_moonpage_pid(pid) {
                    return Some((cid.to_string(), pid.to_string()));
                }
            }
        }
    }
    // Pola 2: contentId=...&pId=...
    let find_param = |name: &str| -> Option<String> {
        let needle = format!("{name}=");
        let mut haystack = text;
        while let Some(pos) = haystack.find(&needle) {
            let after = &haystack[pos + needle.len()..];
            let value: String = after
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if !value.is_empty() {
                return Some(value);
            }
            haystack = after;
        }
        None
    };
    let cid = find_param("contentId")?;
    let pid = find_param("pId")?;
    if valid_moonpage_cid(&cid) && valid_moonpage_pid(&pid) {
        Some((cid, pid))
    } else {
        None
    }
}

async fn resolve_moonpage_ids(
    s: &MeloloState,
    slug: &str,
) -> Result<(String, String), (StatusCode, Json<Value>)> {
    // (1) Cek field `shortlink` dari Melolo novel metadata (dan ikuti maksimal 3 redirect)
    if let Ok((item, _)) = novel_data(s, slug).await {
        if let Some(shortlink) = item.get("shortlink").and_then(Value::as_str) {
            let trimmed = shortlink.trim();
            if let Some(ids) = extract_moonpage_ids(trimmed) {
                return Ok(ids);
            }
            if trimmed.starts_with("https://") {
                let mut current = trimmed.to_owned();
                for _ in 0..3 {
                    let Ok(resp) = s
                        .http
                        .get(&current)
                        .header("User-Agent", UA)
                        .timeout(Duration::from_secs(10))
                        .send()
                        .await
                    else {
                        break;
                    };
                    if let Some(loc) = resp
                        .headers()
                        .get(reqwest::header::LOCATION)
                        .and_then(|v| v.to_str().ok())
                    {
                        if let Some(ids) = extract_moonpage_ids(loc) {
                            return Ok(ids);
                        }
                        if loc.starts_with("https://") {
                            current = loc.to_owned();
                            continue;
                        }
                    }
                    if let Ok(html) = resp.text().await {
                        if let Some(ids) = extract_moonpage_ids(&html) {
                            return Ok(ids);
                        }
                    }
                    break;
                }
            }
        }
    }

    // (2) Cek halaman web novel Melolo (/id/novels/{slug} dan /novels/{slug})
    for path in [format!("/id/novels/{slug}"), format!("/novels/{slug}")] {
        let url = format!("{CATALOG_BASE}{path}");
        let Ok(resp) = s
            .http
            .get(&url)
            .header("User-Agent", UA)
            .timeout(Duration::from_secs(15))
            .send()
            .await
        else {
            continue;
        };

        if let Some(loc) = resp
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
        {
            if let Some(ids) = extract_moonpage_ids(loc) {
                return Ok(ids);
            }
        }

        if resp.status().is_success() {
            if let Ok(html) = resp.text().await {
                if let Some(ids) = extract_moonpage_ids(&html) {
                    return Ok(ids);
                }
            }
        }
    }

    Err(error(
        StatusCode::UNPROCESSABLE_ENTITY,
        "contentId/pId tidak dapat ditentukan otomatis; sertakan ?content_id=..&p_id=..",
    ))
}

async fn full_chapters(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(book_id): Path<String>,
    Query(p): Query<MoonpageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;

    if !valid_slug(&book_id) && !valid_moonpage_cid(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id harus slug novel (mis. cinta-lima-belas-tahun) atau Moonpage contentId",
        ));
    }

    let scraper = s.scraper.as_ref().ok_or_else(|| {
        error(
            StatusCode::SERVICE_UNAVAILABLE,
            "scraper service tidak dikonfigurasi (set MOONPAGE_SCRAPER_URL)",
        )
    })?;

    // Metadata buku supaya response konsisten dengan /directory.
    let book_meta_lang = if valid_slug(&book_id) {
        novel_data(&s, &book_id).await.ok()
    } else {
        None
    };

    let explicit_moonpage = p.content_id.is_some() || p.p_id.is_some();
    let resolved = if explicit_moonpage {
        Some(resolve_book_moonpage_ids(&s, &book_id, p.content_id, p.p_id).await?)
    } else {
        resolve_moonpage_ids(&s, &book_id).await.ok()
    };

    let Some((content_id, p_id)) = resolved else {
        if let Some((item, lang)) = book_meta_lang {
            if item
                .get("supplier")
                .and_then(Value::as_str)
                .map(|v| v.eq_ignore_ascii_case("goodnovel"))
                .unwrap_or(false)
            {
                if let Some(gn_resp) = goodnovel_fetch_chapters(&s, &book_id, &item, lang).await {
                    return Ok(Json(gn_resp));
                }
            }
            let mut fallback = format_book_directory(&s, &item, &book_id, lang).await;
            if let Some(obj) = fallback.as_object_mut() {
                obj.insert("source".into(), Value::String("melolo-web".into()));
                obj.insert(
                    "supplier".into(),
                    item.get("supplier").cloned().unwrap_or(Value::Null),
                );
            }
            return Ok(Json(fallback));
        }
        return Err(error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "contentId/pId tidak dapat ditentukan otomatis; sertakan ?content_id=..&p_id=..",
        ));
    };

    let book_meta = book_meta_lang.map(|(item, _)| item);

    let (res_cid, res_pid, total_chapters, raw_chapters) = if p.full == Some(false) {
        let list = scraper
            .scrape_chapters(&content_id, &p_id)
            .await
            .map_err(|e| error(StatusCode::BAD_GATEWAY, format!("scraper gagal: {e}")))?;
        let total = list.len();
        (content_id, p_id, total, list)
    } else {
        let result = scraper
            .scrape_full(&content_id, &p_id)
            .await
            .map_err(|e| error(StatusCode::BAD_GATEWAY, format!("scraper gagal: {e}")))?;
        (
            result.content_id,
            result.p_id,
            result.total_chapters,
            result.chapters,
        )
    };

    let chapters = format_scraper_chapters(&book_id, raw_chapters);

    let free_count = chapters
        .iter()
        .filter(|c| c.get("is_free").and_then(Value::as_bool).unwrap_or(false))
        .count();

    Ok(Json(json!({
        "source": "moonpage-scraper",
        "book_code": book_meta.as_ref().and_then(|m| m.get("novels_code").cloned()).unwrap_or(Value::Null),
        "slug": book_id,
        "title": book_meta.as_ref().and_then(|m| m.get("name").cloned()).unwrap_or(Value::Null),
        "content_id": res_cid,
        "p_id": res_pid,
        "total_chapters": total_chapters,
        "free_chapters": free_count,
        "chapters": chapters,
    })))
}

async fn single_chapter(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path((book_id, chapter_id)): Path<(String, String)>,
    Query(p): Query<MoonpageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;

    if !valid_slug(&book_id) && !valid_moonpage_cid(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id harus slug novel atau Moonpage contentId",
        ));
    }
    if !valid_moonpage_cid(&chapter_id) {
        return Err(error(StatusCode::BAD_REQUEST, "chapter_id tidak valid"));
    }

    let scraper = s.scraper.as_ref().ok_or_else(|| {
        error(
            StatusCode::SERVICE_UNAVAILABLE,
            "scraper service tidak dikonfigurasi (set MOONPAGE_SCRAPER_URL)",
        )
    })?;

    let book_meta_lang = if valid_slug(&book_id) {
        novel_data(&s, &book_id).await.ok()
    } else {
        None
    };

    let explicit_moonpage = p.content_id.is_some() || p.p_id.is_some();
    if !explicit_moonpage {
        if let Some((ref item, lang)) = book_meta_lang {
            if item
                .get("supplier")
                .and_then(Value::as_str)
                .map(|v| v.eq_ignore_ascii_case("goodnovel"))
                .unwrap_or(false)
            {
                if let Some(gn_chapter) =
                    goodnovel_fetch_single_chapter(&s, &book_id, item, lang, &chapter_id).await
                {
                    return Ok(Json(gn_chapter));
                }
            }
        }
    }

    let book_meta = book_meta_lang.map(|(item, _)| item);

    let (content_id, p_id) =
        resolve_book_moonpage_ids(&s, &book_id, p.content_id, p.p_id).await?;

    let chapter = scraper
        .scrape_single_chapter(&content_id, &chapter_id, &p_id)
        .await
        .map_err(|e| error(StatusCode::BAD_GATEWAY, format!("scraper gagal: {e}")))?;

    Ok(Json(json!({
        "source": "moonpage-scraper",
        "book_code": book_meta.as_ref().and_then(|m| m.get("novels_code").cloned()).unwrap_or(Value::Null),
        "slug": book_id,
        "title": book_meta.as_ref().and_then(|m| m.get("name").cloned()).unwrap_or(Value::Null),
        "content_id": content_id,
        "p_id": p_id,
        "chapter_id": chapter_id,
        "chapter": chapter,
    })))
}

async fn video_detail(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    if valid_numeric_id(&series_id) {
        let body = json!({"series_id": series_id, "content_type": 0});
        let response = s
            .http
            .post(format!("{API_BASE}/novel/player/video_detail/v1/"))
            .query(&app_params(lang, "ID"))
            .json(&body)
            .timeout(std::time::Duration::from_secs(20))
            .send()
            .await
            .map_err(|_| error(StatusCode::BAD_GATEWAY, "Melolo app API unavailable"))?;
        if !response.status().is_success() {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "Melolo app API returned an error",
            ));
        }
        return Ok(Json(read_json_limited(response, 4 * 1024 * 1024).await?));
    }
    if !valid_slug(&series_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "series_id must be a series slug (e.g. married-by-fate-feared-by-all) or numeric Melolo app ID",
        ));
    }
    let data = series_data(&s, &series_id, lang, None).await?;
    let Some(first) = data
        .get("data")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
    else {
        return Err(error(StatusCode::NOT_FOUND, "series not found"));
    };
    let formatted = format_series_response(first, &series_id, lang);
    Ok(Json(json!({
        "series_id": formatted.get("series_id").cloned().unwrap_or(Value::Null),
        "slug": formatted.get("slug").cloned().unwrap_or(Value::Null),
        "title": formatted.get("title").cloned().unwrap_or(Value::Null),
        "cover_url": formatted.get("cover_url").cloned().unwrap_or(Value::Null),
        "rating": formatted.get("rating").cloned().unwrap_or(Value::Null),
        "episode_count": formatted.get("episode_count").cloned().unwrap_or(Value::Null),
        "episodes": formatted.get("episodes").cloned().unwrap_or_else(|| json!([])),
    })))
}

async fn detail_query(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<DetailQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    series(
        State(s),
        headers,
        Path(p.slug),
        Query(LanguageQuery {
            language: p.language,
        }),
    )
    .await
}

async fn stream_query(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Query(p): Query<EpisodeQuery>,
) -> Result<Response<Body>, (StatusCode, Json<Value>)> {
    stream(
        State(s),
        headers,
        Path((p.slug, p.episode)),
        Query(LanguageQuery {
            language: p.language,
        }),
    )
    .await
}

pub fn router(
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
    scraper_url: Option<String>,
) -> Router {
    let http = Client::builder()
        .connect_timeout(std::time::Duration::from_secs(10))
        .redirect(Policy::none())
        .user_agent(UA)
        .build()
        .expect("valid reqwest client configuration");
    let state = MeloloState {
        http,
        token,
        db,
        policy,
        catalog_cache: Arc::new(RwLock::new(None)),
        scraper: scraper_url.map(ScraperClient::new),
    };
    Router::new()
        .route("/api/v1/melolo/genres", get(genres))
        .route("/api/v1/melolo/foryou", get(recommend))
        .route("/api/v1/melolo/trending", get(trending))
        .route("/api/v1/melolo/latest", get(latest))
        .route("/api/v1/melolo/recommend", get(recommend))
        .route("/api/v1/melolo/search", get(search))
        .route("/api/v1/melolo/detail", get(detail_query))
        .route("/api/v1/melolo/get-episode", get(stream_query))
        .route("/api/v1/melolo/catalog", get(catalog))
        .route("/api/v1/melolo/series/{slug}", get(series))
        .route(
            "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream",
            get(stream),
        )
        .route("/api/v1/melolo/novel", get(search_novels))
        .route("/api/v1/melolo/novel/search", get(search_novels))
        .route("/api/v1/melolo/novel/{book_id}", get(book_detail))
        .route("/api/v1/melolo/novel/{book_id}/directory", get(directory))
        .route("/api/v1/melolo/novel/{book_id}/chapters", get(full_chapters))
        .route(
            "/api/v1/melolo/novel/{book_id}/chapters/{chapter_id}",
            get(single_chapter),
        )
        .route("/api/v1/melolo/books/{book_id}", get(book_detail))
        .route("/api/v1/melolo/books/{book_id}/directory", get(directory))
        // Novel chapters via Moonpage Scraper (https://moonpage-scraper.onrender.com).
        .route("/api/v1/melolo/books/{book_id}/chapters", get(full_chapters))
        .route(
            "/api/v1/melolo/books/{book_id}/chapters/{chapter_id}",
            get(single_chapter),
        )
        .route("/api/v1/melolo/app/series/{series_id}", get(video_detail))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{
        allowed_stream_url, extract_chapter_text, extract_moonpage_ids, extract_web_genres,
        parse_sitemap_slugs,
    };

    #[test]
    fn extracts_web_genres_from_category_html() {
        let html = r#"
            <a href="https://melolo.com/id/category/fantasy" class="btn">Fantasi</a>
            <a href="https://melolo.com/id/category/revenge">Pembalasan</a>
            <a href="https://melolo.com/id/category/2">2</a>
            <a href="https://melolo.com/id/category/fantasy">Fantasi</a>
        "#;
        let items = extract_web_genres(html, "https://melolo.com/id/category/");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].0, "fantasy");
        assert_eq!(items[0].1, "Fantasi");
        assert_eq!(items[1].0, "revenge");
        assert_eq!(items[1].1, "Pembalasan");
    }

    #[test]
    fn extracts_paragraphs_from_public_chapter_html() {
        let html = r#"<div class="text-cont mt-6 gap-4"><p>Baris &quot;pertama&quot;.</p><p>Baris &amp; kedua.</p></div>"#;
        assert_eq!(
            extract_chapter_text(html).as_deref(),
            Some("Baris \"pertama\".\nBaris & kedua.")
        );
    }

    #[test]
    fn sitemap_slugs_are_unique_valid_and_ordered() {
        let xml = "<urlset>\
            <url><loc>https://melolo.com/dramas/first-show/</loc></url>\
            <url><loc>https://melolo.com/dramas/second-show-dub?x=1</loc></url>\
            <url><loc>https://melolo.com/dramas/first-show</loc></url>\
            <url><loc>https://melolo.com/dramas/Bad_Slug</loc></url>\
            <url><loc>https://melolo.com/about</loc></url>\
            </urlset>";
        assert_eq!(
            parse_sitemap_slugs(xml),
            vec!["first-show", "second-show-dub"]
        );
    }

    #[test]
    fn allows_https_melolo_and_known_cdn_hosts() {
        assert!(allowed_stream_url("https://v1.tiktokcdn.com/video.mp4"));
        assert!(allowed_stream_url(
            "https://tos-maliva.byteoversea.com/video.m3u8"
        ));
        assert!(allowed_stream_url("https://melolo.com/media/video.mp4"));
    }

    #[test]
    fn rejects_untrusted_schemes_hosts_and_ports() {
        assert!(!allowed_stream_url("http://melolo.com/video.mp4"));
        assert!(!allowed_stream_url("https://example.com/video.mp4"));
        assert!(!allowed_stream_url(
            "https://melolo.com.evil.example/video.mp4"
        ));
        assert!(!allowed_stream_url("https://127.0.0.1/video.mp4"));
        assert!(!allowed_stream_url("https://melolo.com:8443/video.mp4"));
    }

    #[test]
    fn extract_moonpage_from_url() {
        let t = r#"<script>location="https://mnovel-h5-influencer.moonpage.top/content/D27KCYROlSbJjJHO/460765910682624000?utm_source=x"</script>"#;
        assert_eq!(
            extract_moonpage_ids(t),
            Some(("D27KCYROlSbJjJHO".into(), "460765910682624000".into()))
        );
    }

    #[test]
    fn extract_moonpage_from_query() {
        let t = r#"var u="https://mnovel-h5-influencer.moonpage.top/content?contentId=AbC123&pId=999";"#;
        assert_eq!(
            extract_moonpage_ids(t),
            Some(("AbC123".into(), "999".into()))
        );
    }

    #[test]
    fn extract_moonpage_rejects_garbage() {
        assert_eq!(extract_moonpage_ids("nothing here"), None);
        assert_eq!(extract_moonpage_ids("https://evil.com/content/"), None);
    }
}