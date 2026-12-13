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
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, RwLock},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const BASE_URL: &str = "https://pine-dramas.com";
const UA: &str = "Mozilla/5.0 (compatible; LightweightAPI/0.1; PineDramaIntegration)";
const CACHE_TTL: Duration = Duration::from_secs(10 * 60);

#[derive(Clone, Debug)]
struct SitemapEntry {
    slug: String,
    title: String,
    cover_url: Option<String>,
}

type SitemapCache = Arc<RwLock<Option<(Instant, Arc<Vec<SitemapEntry>>)>>>;

#[derive(Clone)]
struct PineDramaState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
    catalog_cache: SitemapCache,
}

#[derive(Deserialize)]
struct CatalogQuery {
    q: Option<String>,
    offset: Option<usize>,
    limit: Option<usize>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
    offset: Option<usize>,
    limit: Option<usize>,
    #[allow(dead_code)]
    language: Option<String>,
}

#[derive(Deserialize)]
struct DetailQuery {
    #[serde(alias = "bookId", alias = "book_id", alias = "id")]
    slug: String,
}

#[derive(Deserialize)]
struct EpisodeQuery {
    #[serde(alias = "bookId", alias = "book_id", alias = "id")]
    slug: String,
    #[serde(alias = "ep", alias = "chapter")]
    episode: u32,
}

#[derive(Deserialize)]
struct FeedQuery {
    limit: Option<usize>,
    language: Option<String>,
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
    state: &PineDramaState,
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
    if authorized(headers, &state.token) {
        return Ok(());
    }
    let hash = crate::auth::digest(token);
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
    .map_err(|_| {
        error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "API key validation unavailable",
        )
    })?;
    if valid {
        Ok(())
    } else {
        Err(error(StatusCode::UNAUTHORIZED, "unauthorized"))
    }
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 200
        && slug
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn decode_html(raw: &str) -> String {
    raw.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace('\u{00a0}', " ")
        .trim()
        .to_string()
}

fn humanize_slug(slug: &str) -> String {
    let parts: Vec<&str> = slug.split('-').filter(|p| !p.is_empty()).collect();
    let trim_last = parts
        .last()
        .is_some_and(|p| p.len() >= 8 && p.bytes().all(|b| b.is_ascii_digit()));
    let slice = if trim_last && parts.len() > 1 {
        &parts[..parts.len() - 1]
    } else {
        &parts[..]
    };
    slice
        .iter()
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

async fn read_text_limited(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<String, (StatusCode, Json<Value>)> {
    if response
        .content_length()
        .is_some_and(|len| len > max_bytes as u64)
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
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

async fn fetch_html(s: &PineDramaState, url: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let response = s
        .http
        .get(url)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "PineDrama upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "series not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "PineDrama upstream returned an error",
        ));
    }
    read_text_limited(response, 4 * 1024 * 1024).await
}

fn parse_sitemap(xml: &str) -> Vec<SitemapEntry> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for block in xml.split("<url>").skip(1) {
        let Some(end) = block.find("</url>") else {
            continue;
        };
        let entry = &block[..end];
        let Some(loc) = entry
            .split("<loc>")
            .nth(1)
            .and_then(|s| s.split("</loc>").next())
        else {
            continue;
        };
        let Some(raw_slug) = loc.split("/drama/").nth(1) else {
            continue;
        };
        let slug = raw_slug
            .trim_end_matches('/')
            .split('?')
            .next()
            .unwrap_or("");
        if !valid_slug(slug) || !seen.insert(slug.to_string()) {
            continue;
        }
        let cover_url = entry
            .split("<image:loc>")
            .nth(1)
            .and_then(|s| s.split("</image:loc>").next())
            .map(decode_html)
            .filter(|u| !u.is_empty());
        let title = entry
            .split("<image:title>")
            .nth(1)
            .and_then(|s| s.split("</image:title>").next())
            .map(|t| {
                let decoded = decode_html(t);
                decoded
                    .strip_suffix(" poster")
                    .unwrap_or(&decoded)
                    .trim()
                    .to_string()
            })
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| humanize_slug(slug));
        out.push(SitemapEntry {
            slug: slug.to_string(),
            title,
            cover_url,
        });
    }
    out
}

async fn fetch_cached_sitemap(
    s: &PineDramaState,
) -> Result<Arc<Vec<SitemapEntry>>, (StatusCode, Json<Value>)> {
    if let Some((loaded_at, items)) = s.catalog_cache.read().ok().and_then(|g| g.clone())
        && loaded_at.elapsed() < CACHE_TTL
    {
        return Ok(items);
    }
    let xml = fetch_html(s, &format!("{BASE_URL}/sitemap.xml")).await?;
    let parsed = Arc::new(parse_sitemap(&xml));
    if let Ok(mut guard) = s.catalog_cache.write() {
        *guard = Some((Instant::now(), parsed.clone()));
    }
    Ok(parsed)
}

fn entry_to_json(entry: &SitemapEntry) -> Value {
    json!({
        "slug": entry.slug,
        "title": entry.title,
        "cover_url": entry.cover_url,
        "url": format!("{BASE_URL}/drama/{}", entry.slug),
        "series_endpoint": format!("/api/v1/pinedrama/series/{}", entry.slug),
    })
}

fn extract_section_slugs(html: &str, section_prefix: &str) -> Vec<String> {
    let Some(start) = html.find(section_prefix) else {
        return Vec::new();
    };
    let after = &html[start + section_prefix.len()..];
    let section = match after.find("<h2") {
        Some(next) => &after[..next],
        None => after,
    };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for part in section.split("/drama/").skip(1) {
        let end = part
            .find(['"', '\'', '?', '#', '<', '>', ' '])
            .unwrap_or(part.len());
        let slug = part[..end].trim_end_matches('/');
        if valid_slug(slug) && seen.insert(slug.to_string()) {
            out.push(slug.to_string());
        }
    }
    out
}

async fn home_feed(
    s: &PineDramaState,
    section_prefix: &str,
    limit: usize,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let home_url = format!("{BASE_URL}/");
    let (html_res, sitemap_res) = tokio::join!(fetch_html(s, &home_url), fetch_cached_sitemap(s));
    let html = html_res?;
    let sitemap = sitemap_res?;
    let by_slug: HashMap<&str, &SitemapEntry> =
        sitemap.iter().map(|e| (e.slug.as_str(), e)).collect();

    let section_slugs = extract_section_slugs(&html, section_prefix);
    let mut items: Vec<Value> = section_slugs
        .into_iter()
        .enumerate()
        .map(|(idx, slug)| {
            if let Some(entry) = by_slug.get(slug.as_str()) {
                json!({
                    "rank": idx + 1,
                    "slug": entry.slug,
                    "title": entry.title,
                    "cover_url": entry.cover_url,
                    "url": format!("{BASE_URL}/drama/{}", entry.slug),
                    "series_endpoint": format!("/api/v1/pinedrama/series/{}", entry.slug),
                })
            } else {
                json!({
                    "rank": idx + 1,
                    "slug": slug,
                    "title": humanize_slug(&slug),
                    "cover_url": Value::Null,
                    "url": format!("{BASE_URL}/drama/{slug}"),
                    "series_endpoint": format!("/api/v1/pinedrama/series/{slug}"),
                })
            }
        })
        .collect();

    if items.is_empty() {
        items = sitemap.iter().take(limit).map(entry_to_json).collect();
    }
    let total = items.len();
    items.truncate(limit);
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "total": total,
        "items": items,
    })))
}

async fn populer(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Query(p): Query<FeedQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    home_feed(&s, "Most Popular", limit).await
}

async fn latest(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Query(p): Query<FeedQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    home_feed(&s, "New Release", limit).await
}

async fn catalog(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let all = fetch_cached_sitemap(&s).await?;
    let filter =
        p.q.as_deref()
            .map(str::trim)
            .filter(|q| !q.is_empty())
            .map(str::to_ascii_lowercase);
    let matches = |entry: &&SitemapEntry| match &filter {
        Some(term) => {
            entry.slug.to_ascii_lowercase().contains(term)
                || entry.title.to_ascii_lowercase().contains(term)
        }
        None => true,
    };
    let total = all.iter().filter(matches).count();
    let offset = p.offset.unwrap_or(0).min(10_000);
    let limit = p.limit.unwrap_or(20).clamp(1, 100);
    let items: Vec<Value> = all
        .iter()
        .filter(matches)
        .skip(offset)
        .take(limit)
        .map(entry_to_json)
        .collect();
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "total": total,
        "sitemap_entries": all.len(),
        "offset": offset,
        "limit": limit,
        "items": items,
    })))
}

async fn search(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let all = fetch_cached_sitemap(&s).await?;
    let term = query.to_ascii_lowercase();
    let terms: Vec<&str> = term.split_whitespace().collect();
    let matches = |entry: &&SitemapEntry| {
        let lower_title = entry.title.to_ascii_lowercase();
        let lower_slug = entry.slug.to_ascii_lowercase();
        terms
            .iter()
            .all(|t| lower_title.contains(t) || lower_slug.contains(t))
    };
    let total = all.iter().filter(matches).count();
    let offset = p.offset.unwrap_or(0).min(10_000);
    let limit = p.limit.unwrap_or(10).clamp(1, 50);
    let items: Vec<Value> = all
        .iter()
        .filter(matches)
        .skip(offset)
        .take(limit)
        .map(entry_to_json)
        .collect();
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "query": query,
        "total": total,
        "offset": offset,
        "limit": limit,
        "items": items,
    })))
}

fn extract_episode_count(html: &str, slug: &str) -> u32 {
    let prefix = format!("/episode/{slug}-");
    let mut max_ep = 0u32;
    for part in html.split(&prefix).skip(1) {
        let num_str: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(ep) = num_str.parse::<u32>()
            && ep > max_ep
            && ep <= 500
        {
            max_ep = ep;
        }
    }
    max_ep
}

fn extract_public_mp4s(html: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut urls = Vec::new();
    for segment in html.split("https://").skip(1) {
        let end = segment
            .find(['"', '\'', '\\', '<', '>', ' ', '\n', '\r'])
            .unwrap_or(segment.len());
        let tail = &segment[..end];
        if tail.ends_with(".mp4") {
            let full = format!("https://{tail}");
            if seen.insert(full.clone()) {
                urls.push(full);
            }
        }
    }
    urls
}

fn extract_meta_description(html: &str) -> Option<String> {
    html.split(r#"<meta name="description" content=""#)
        .nth(1)
        .and_then(|s| s.split('"').next())
        .map(decode_html)
        .filter(|s| !s.is_empty())
}

fn extract_h1_title(html: &str) -> Option<String> {
    let after = html.split("<h1").nth(1)?;
    let inner = after.split('>').nth(1)?;
    let raw = inner.split("</h1>").next()?;
    let decoded = decode_html(raw);
    if decoded.is_empty() {
        None
    } else {
        Some(decoded)
    }
}

async fn series(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid series slug"));
    }
    let detail_url = format!("{BASE_URL}/drama/{slug}");
    let ep1_url = format!("{BASE_URL}/episode/{slug}-1");
    let (detail_res, ep1_res, sitemap_res) = tokio::join!(
        fetch_html(&s, &detail_url),
        fetch_html(&s, &ep1_url),
        fetch_cached_sitemap(&s)
    );
    let detail_html = detail_res?;
    let free_mp4s = ep1_res
        .map(|html| extract_public_mp4s(&html))
        .unwrap_or_default();
    let sitemap_entry = sitemap_res
        .ok()
        .and_then(|all| all.iter().find(|e| e.slug == slug).cloned());

    let title = extract_h1_title(&detail_html)
        .or_else(|| sitemap_entry.as_ref().map(|e| e.title.clone()))
        .unwrap_or_else(|| humanize_slug(&slug));
    let description = extract_meta_description(&detail_html);
    let cover_url = sitemap_entry.and_then(|e| e.cover_url);
    let ep_count = extract_episode_count(&detail_html, &slug).max(free_mp4s.len() as u32);

    let episodes: Vec<Value> = (1..=ep_count)
        .map(|ep| {
            let idx = (ep - 1) as usize;
            let video_url = free_mp4s.get(idx).cloned();
            let free = video_url.is_some();
            json!({
                "episode": ep,
                "free": free,
                "video_url": video_url,
                "stream_endpoint": format!("/api/v1/pinedrama/series/{slug}/episodes/{ep}/stream"),
            })
        })
        .collect();

    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "slug": slug,
        "title": title,
        "description": description,
        "cover_url": cover_url,
        "url": detail_url,
        "episode_count": ep_count,
        "free_episodes_available": free_mp4s.len(),
        "episodes": episodes,
    })))
}

async fn episode_stream(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Path((slug, episode)): Path<(String, u32)>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || episode == 0 {
        return Err(error(StatusCode::BAD_REQUEST, "invalid slug or episode"));
    }
    let ep_url = format!("{BASE_URL}/episode/{slug}-{episode}");
    let ep1_url = format!("{BASE_URL}/episode/{slug}-1");
    let html = fetch_html(&s, &ep_url).await?;
    let mut mp4s = extract_public_mp4s(&html);
    let video_url = if !mp4s.is_empty() {
        let idx = (episode as usize).saturating_sub(1);
        mp4s.get(idx).cloned().or_else(|| Some(mp4s.remove(0)))
    } else if episode > 1 {
        let ep1_html = fetch_html(&s, &ep1_url).await.ok();
        ep1_html
            .map(|h| extract_public_mp4s(&h))
            .and_then(|list| list.get((episode - 1) as usize).cloned())
    } else {
        None
    };

    let Some(video_url) = video_url else {
        return Err(error(
            StatusCode::NOT_FOUND,
            "public video stream not available for this episode (may require subscription)",
        ));
    };

    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "slug": slug,
        "episode": episode,
        "video_url": video_url,
        "url": ep_url,
    })))
}

async fn detail_query(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Query(p): Query<DetailQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    series(State(s), headers, Path(p.slug)).await
}

async fn get_episode_query(
    State(s): State<PineDramaState>,
    headers: HeaderMap,
    Query(p): Query<EpisodeQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    episode_stream(State(s), headers, Path((p.slug, p.episode))).await
}

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .redirect(Policy::limited(3))
        .user_agent(UA)
        .build()
        .expect("valid reqwest client configuration");
    let state = PineDramaState {
        http,
        token,
        db,
        policy,
        catalog_cache: Arc::new(RwLock::new(None)),
    };
    Router::new()
        .route("/api/v1/pinedrama/populer", get(populer))
        .route("/api/v1/pinedrama/foryou", get(populer))
        .route("/api/v1/pinedrama/trending", get(populer))
        .route("/api/v1/pinedrama/latest", get(latest))
        .route("/api/v1/pinedrama/search", get(search))
        .route("/api/v1/pinedrama/catalog", get(catalog))
        .route("/api/v1/pinedrama/detail", get(detail_query))
        .route("/api/v1/pinedrama/get-episode", get(get_episode_query))
        .route("/api/v1/pinedrama/series/{slug}", get(series))
        .route(
            "/api/v1/pinedrama/series/{slug}/episodes/{episode}/stream",
            get(episode_stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_episode_count, extract_public_mp4s, parse_sitemap};

    #[test]
    fn parses_pinedrama_sitemap_with_posters() {
        let xml = r#"<urlset>
            <url>
                <loc>https://pine-dramas.com/drama/test-show-31001906135</loc>
                <image:image>
                    <image:loc>https://cdn.example/poster.jpg</image:loc>
                    <image:title>Test Show poster</image:title>
                </image:image>
            </url>
        </urlset>"#;
        let items = parse_sitemap(xml);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].slug, "test-show-31001906135");
        assert_eq!(items[0].title, "Test Show");
        assert_eq!(
            items[0].cover_url.as_deref(),
            Some("https://cdn.example/poster.jpg")
        );
    }

    #[test]
    fn extracts_episode_count_and_public_mp4s() {
        let html = r#"
            <a href="/episode/show-1">Ep 1</a>
            <a href="/episode/show-57">Ep 57</a>
            "https://cdn.example/static/short-video/video/abc.mp4"
            "https://cdn.example/static/short-video/video/def.mp4"
        "#;
        assert_eq!(extract_episode_count(html, "show"), 57);
        let mp4s = extract_public_mp4s(html);
        assert_eq!(mp4s.len(), 2);
        assert!(mp4s[0].ends_with("abc.mp4"));
    }
}
