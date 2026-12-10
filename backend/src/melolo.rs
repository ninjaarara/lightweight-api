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
use serde::Deserialize;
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

#[derive(Clone)]
struct MeloloState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
    catalog_cache: CatalogCache,
}

#[derive(Deserialize)]
struct SearchQuery {
    q: String,
    offset: Option<u32>,
    limit: Option<u32>,
}

#[derive(Deserialize)]
struct CatalogQuery {
    q: Option<String>,
    limit: Option<usize>,
    dubbed_only: Option<bool>,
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

fn error(status: StatusCode, message: &'static str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({"error": message})))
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
        "WITH k AS (SELECT id, last_used_at FROM app.api_keys WHERE key_hash=$1 AND status='enabled'), \
         touched AS (UPDATE app.api_keys a SET last_used_at=now() FROM k \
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
                        "series_endpoint": format!("/api/v1/melolo/series/{slug}"),
                    }))
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    Ok((total, items))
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

    // Search Indonesian titles first, then fall back to English titles so users
    // can search by Indonesian or English drama titles without extra params.
    let (mut total, mut items) = web_search_series(&s, query, "id", page, limit).await?;
    if items.is_empty() {
        let (en_total, en_items) = web_search_series(&s, query, "en", page, limit).await?;
        if !en_items.is_empty() {
            total = en_total;
            items = en_items;
        }
    }

    Ok(Json(json!({
        "query": query,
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
    let items: Vec<Value> = all_slugs
        .iter()
        .filter(matches)
        .take(limit)
        .map(|slug| {
            json!({
                "slug": slug,
                "url": format!("{CATALOG_BASE}/dramas/{slug}")
            })
        })
        .collect();
    Ok(Json(
        json!({"items": items, "total": total, "sitemap_entries": total_before_filter}),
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
) -> Result<Response<Body>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || !valid_id(&episode_id) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid slug or episode id"));
    }

    let stream_url = resolve_stream_url(&s, &slug, &episode_id, "en").await?;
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

fn format_book_detail(item: &Value, slug: &str) -> Value {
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
    json!({
        "book_code": item.get("novels_code").cloned().unwrap_or(Value::Null),
        "slug": item.get("novels_slug").and_then(Value::as_str).unwrap_or(slug),
        "title": item.get("name").cloned().unwrap_or(Value::Null),
        "description": item.get("desc").cloned().unwrap_or(Value::Null),
        "short_description": item.get("short_desc").cloned().unwrap_or(Value::Null),
        "cover_url": item.get("cover_url").cloned().unwrap_or(Value::Null),
        "rating": item.get("rating").cloned().unwrap_or(Value::Null),
        "chapter_count": item.get("episode_num").cloned().unwrap_or(Value::Null),
        "available_languages": available_languages,
        "genres": genres,
        "directory_endpoint": format!("/api/v1/melolo/books/{slug}/directory"),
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
    let (item, _) = novel_data(&s, &book_id).await?;
    Ok(Json(format_book_detail(&item, &book_id)))
}

async fn directory(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(book_id): Path<String>,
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
    if !valid_slug(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id must be a novel slug (e.g. cinta-lima-belas-tahun) or numeric Melolo app ID",
        ));
    }
    let (item, lang) = novel_data(&s, &book_id).await?;
    Ok(Json(format_book_directory(&s, &item, &book_id, lang).await))
}

async fn video_detail(
    State(s): State<MeloloState>,
    headers: HeaderMap,
    Path(series_id): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if valid_numeric_id(&series_id) {
        let body = json!({"series_id": series_id, "content_type": 0});
        let response = s
            .http
            .post(format!("{API_BASE}/novel/player/video_detail/v1/"))
            .query(&app_params("en", "ID"))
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
    let data = series_data(&s, &series_id, "id", None).await?;
    let Some(first) = data
        .get("data")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
    else {
        return Err(error(StatusCode::NOT_FOUND, "series not found"));
    };
    let formatted = format_series_response(first, &series_id, "id");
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

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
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
    };
    Router::new()
        .route("/api/v1/melolo/genres", get(genres))
        .route("/api/v1/melolo/foryou", get(recommend))
        .route("/api/v1/melolo/trending", get(trending))
        .route("/api/v1/melolo/latest", get(latest))
        .route("/api/v1/melolo/recommend", get(recommend))
        .route("/api/v1/melolo/search", get(search))
        .route("/api/v1/melolo/catalog", get(catalog))
        .route("/api/v1/melolo/series/{slug}", get(series))
        .route(
            "/api/v1/melolo/series/{slug}/episodes/{episode_id}/stream",
            get(stream),
        )
        .route("/api/v1/melolo/books/{book_id}", get(book_detail))
        .route("/api/v1/melolo/books/{book_id}/directory", get(directory))
        .route("/api/v1/melolo/app/series/{series_id}", get(video_detail))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{
        allowed_stream_url, extract_chapter_text, extract_web_genres, parse_sitemap_slugs,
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
}
