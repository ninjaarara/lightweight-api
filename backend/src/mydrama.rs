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
    collections::{BTreeMap, HashSet},
    sync::{Arc, RwLock},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const BASE_URL: &str = "https://my-drama.com";
const UA: &str = "Mozilla/5.0 (compatible; LightweightAPI/0.1; MyDramaIntegration)";
const CACHE_TTL: Duration = Duration::from_secs(10 * 60);

type ListCache = Arc<RwLock<Option<(Instant, Arc<Vec<String>>)>>>;

#[derive(Clone)]
struct MyDramaState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
    catalog_cache: ListCache,
    genres_cache: ListCache,
}

#[derive(Deserialize)]
struct CatalogQuery {
    q: Option<String>,
    limit: Option<usize>,
    offset: Option<usize>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
    limit: Option<usize>,
    offset: Option<usize>,
    language: Option<String>,
}

#[derive(Deserialize)]
struct DetailQuery {
    #[serde(alias = "bookId", alias = "book_id", alias = "id")]
    slug: String,
    language: Option<String>,
    all_subtitles: Option<bool>,
}

#[derive(Deserialize)]
struct EpisodeQuery {
    #[serde(alias = "bookId", alias = "book_id", alias = "id")]
    slug: String,
    #[serde(alias = "ep", alias = "chapter")]
    episode: u32,
    language: Option<String>,
    all_subtitles: Option<bool>,
}

#[derive(Deserialize)]
struct LanguageQuery {
    language: Option<String>,
    all_subtitles: Option<bool>,
}

fn error(status: StatusCode, message: &'static str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message })))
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
    state: &MyDramaState,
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
    if !valid {
        return Err(error(StatusCode::UNAUTHORIZED, "unauthorized"));
    }
    Ok(())
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 200
        && slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn valid_language(lang: &str) -> bool {
    !lang.is_empty() && lang.len() <= 8 && lang.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
}

async fn read_text_limited(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<String, (StatusCode, Json<Value>)> {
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
    String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid upstream response"))
}

fn parse_sitemap_segment(xml: &str, marker: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for loc in xml
        .split("<loc>")
        .skip(1)
        .filter_map(|x| x.split("</loc>").next())
    {
        if let Some(part) = loc.split(marker).nth(1) {
            let slug = part.trim_end_matches('/').split('?').next().unwrap_or("");
            if valid_slug(slug) && seen.insert(slug) {
                items.push(slug.to_owned());
            }
        }
    }
    items
}

async fn fetch_cached_sitemap(
    s: &MyDramaState,
    cache: &ListCache,
    sitemap_path: &str,
    marker: &str,
) -> Result<Arc<Vec<String>>, (StatusCode, Json<Value>)> {
    if let Some((loaded_at, items)) = cache.read().ok().and_then(|g| g.clone())
        && loaded_at.elapsed() < CACHE_TTL
    {
        return Ok(items);
    }
    let response = s
        .http
        .get(format!("{BASE_URL}{sitemap_path}"))
        .header("User-Agent", UA)
        .timeout(Duration::from_secs(25))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "MyDrama sitemap unavailable"))?;
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "MyDrama sitemap returned an error",
        ));
    }
    let xml = read_text_limited(response, 16 * 1024 * 1024).await?;
    let items = Arc::new(parse_sitemap_segment(&xml, marker));
    if let Ok(mut guard) = cache.write() {
        *guard = Some((Instant::now(), items.clone()));
    }
    Ok(items)
}

fn humanize_slug(slug: &str) -> String {
    // Strip trailing UUID or random ID suffix when deriving a readable title.
    let parts: Vec<&str> = slug.split('-').filter(|p| !p.is_empty()).collect();
    let cut = if parts.len() > 5
        && parts[parts.len() - 5..]
            .iter()
            .all(|p| p.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        parts.len() - 5
    } else if parts.len() > 1 && parts.last().is_some_and(|p| p.len() >= 16) {
        parts.len() - 1
    } else {
        parts.len()
    };
    parts[..cut]
        .iter()
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

async fn catalog(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let all = fetch_cached_sitemap(&s, &s.catalog_cache, "/sitemap-series.xml", "/series/").await?;
    let sitemap_entries = all.len();
    let term =
        p.q.as_deref()
            .map(str::trim)
            .filter(|x| !x.is_empty())
            .map(str::to_ascii_lowercase);
    let matches = |slug: &&String| {
        term.as_deref().is_none_or(|t| {
            let lower = slug.to_ascii_lowercase();
            lower.contains(t) || lower.replace('-', " ").contains(t)
        })
    };
    let total = all.iter().filter(matches).count();
    let offset = p.offset.unwrap_or(0).min(10_000);
    let limit = p.limit.unwrap_or(20).clamp(1, 100);
    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    let items: Vec<Value> = all
        .iter()
        .filter(matches)
        .skip(offset)
        .take(limit)
        .map(|slug| {
            json!({
                "slug": slug,
                "title": humanize_slug(slug),
                "url": format!("{BASE_URL}/{lang}/series/{slug}"),
                "series_endpoint": format!("/api/v1/mydrama/series/{slug}?language={lang}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "language": lang,
        "items": items,
        "total": total,
        "offset": offset,
        "limit": limit,
        "sitemap_entries": sitemap_entries,
    })))
}

async fn search(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let all = fetch_cached_sitemap(&s, &s.catalog_cache, "/sitemap-series.xml", "/series/").await?;
    let term = query.to_ascii_lowercase();
    let terms: Vec<&str> = term.split_whitespace().collect();
    let matches = |slug: &&String| {
        let lower = slug.to_ascii_lowercase();
        let normalized = lower.replace('-', " ");
        terms
            .iter()
            .all(|t| normalized.contains(t) || lower.contains(t))
    };
    let total = all.iter().filter(matches).count();
    let offset = p.offset.unwrap_or(0).min(10_000);
    let limit = p.limit.unwrap_or(10).clamp(1, 50);
    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    let items: Vec<Value> = all
        .iter()
        .filter(matches)
        .skip(offset)
        .take(limit)
        .map(|slug| {
            json!({
                "slug": slug,
                "title": humanize_slug(slug),
                "url": format!("{BASE_URL}/{lang}/series/{slug}"),
                "series_endpoint": format!("/api/v1/mydrama/series/{slug}?language={lang}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "query": query,
        "language": lang,
        "total": total,
        "offset": offset,
        "limit": limit,
        "items": items,
    })))
}

#[derive(Deserialize)]
struct FeedQuery {
    language: Option<String>,
    limit: Option<usize>,
}

fn decode_html_attr(raw: &str) -> String {
    raw.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

fn extract_home_section_cards(
    html: &str,
    section_heading: &str,
    all_slugs: &[String],
    language: &str,
) -> Vec<Value> {
    let marker = format!(">{section_heading}</h2>");
    let Some(start) = html.find(&marker) else {
        return Vec::new();
    };
    let after = &html[start + marker.len()..];
    let section = match after.find("<h2") {
        Some(next_h2) => &after[..next_h2],
        None => after,
    };

    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut rest = section;
    while let Some(pos) = rest.find("aria-label=\"") {
        let after_label = &rest[pos + "aria-label=\"".len()..];
        let Some(label_end) = after_label.find('"') else {
            break;
        };
        let raw_title = &after_label[..label_end];
        let after_title = &after_label[label_end + 1..];
        rest = after_title;
        let Some(anchor_end) = after_title.find("</a>") else {
            continue;
        };
        let card = &after_title[..anchor_end];
        let Some(vid_pos) = card.find("/video/") else {
            continue;
        };
        let after_vid = &card[vid_pos + "/video/".len()..];
        let id_end = after_vid
            .find(['?', '"', '/', '&'])
            .unwrap_or(after_vid.len());
        let uuid = &after_vid[..id_end];
        if uuid.len() < 8 || !seen.insert(uuid.to_string()) {
            continue;
        }
        let cover_url = card
            .split("src=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .map(decode_html_attr);
        let title = decode_html_attr(raw_title.trim());
        let matched_slug = all_slugs.iter().find(|s| s.ends_with(uuid)).cloned();
        let series_endpoint = matched_slug
            .as_ref()
            .map(|slug| format!("/api/v1/mydrama/series/{slug}?language={language}"));
        let rank = out.len() + 1;
        out.push(json!({
            "rank": rank,
            "id": uuid,
            "slug": matched_slug,
            "title": title,
            "cover_url": cover_url,
            "series_endpoint": series_endpoint,
        }));
    }
    out
}

async fn fetch_mydrama_home(
    s: &MyDramaState,
    language: &str,
) -> Result<String, (StatusCode, Json<Value>)> {
    let url = format!("{BASE_URL}/{language}/");
    let response = s
        .http
        .get(&url)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "MyDrama upstream unavailable"))?;
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "MyDrama upstream returned an error",
        ));
    }
    read_text_limited(response, 4 * 1024 * 1024).await
}

fn validate_feed_lang(language: Option<&str>) -> Result<&str, (StatusCode, Json<Value>)> {
    match language.map(str::trim) {
        Some(l)
            if !l.is_empty()
                && l.len() <= 8
                && l.bytes().all(|b| b.is_ascii_alphabetic() || b == b'-') =>
        {
            Ok(l)
        }
        None | Some("") => Ok("id"),
        _ => Err(error(StatusCode::BAD_REQUEST, "invalid language")),
    }
}

async fn populer(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<FeedQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = validate_feed_lang(p.language.as_deref())?;
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let (html_res, slugs_res) = tokio::join!(
        fetch_mydrama_home(&s, lang),
        fetch_cached_sitemap(&s, &s.catalog_cache, "/sitemap-series.xml", "/series/")
    );
    let html = html_res?;
    let slugs = slugs_res?;
    let mut items = extract_home_section_cards(&html, "Pilihan Teratas", &slugs, lang);
    let mut seen: HashSet<String> = items
        .iter()
        .filter_map(|v| v.get("id").and_then(Value::as_str).map(str::to_string))
        .collect();
    for card in extract_home_section_cards(&html, "Eksklusif My Drama", &slugs, lang) {
        if let Some(id) = card.get("id").and_then(Value::as_str)
            && seen.insert(id.to_string())
        {
            items.push(card);
        }
    }
    let total = items.len();
    items.truncate(limit);
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "language": lang,
        "total": total,
        "items": items,
    })))
}

async fn eksklusif(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<FeedQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = validate_feed_lang(p.language.as_deref())?;
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let (html_res, slugs_res) = tokio::join!(
        fetch_mydrama_home(&s, lang),
        fetch_cached_sitemap(&s, &s.catalog_cache, "/sitemap-series.xml", "/series/")
    );
    let html = html_res?;
    let slugs = slugs_res?;
    let mut items = extract_home_section_cards(&html, "Eksklusif My Drama", &slugs, lang);
    let total = items.len();
    items.truncate(limit);
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "language": lang,
        "total": total,
        "items": items,
    })))
}

async fn rank(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<FeedQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = validate_feed_lang(p.language.as_deref())?;
    let limit = p.limit.unwrap_or(10).clamp(1, 50);
    let (html_res, slugs_res) = tokio::join!(
        fetch_mydrama_home(&s, lang),
        fetch_cached_sitemap(&s, &s.catalog_cache, "/sitemap-series.xml", "/series/")
    );
    let html = html_res?;
    let slugs = slugs_res?;
    let mut items = extract_home_section_cards(&html, "Pilihan Teratas", &slugs, lang);
    let total = items.len();
    items.truncate(limit);
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "language": lang,
        "total": total,
        "items": items,
    })))
}

async fn latest(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<FeedQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = validate_feed_lang(p.language.as_deref())?;
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let all = fetch_cached_sitemap(&s, &s.catalog_cache, "/sitemap-series.xml", "/series/").await?;
    let total = all.len();
    let items: Vec<Value> = all
        .iter()
        .rev()
        .take(limit)
        .map(|slug| {
            json!({
                "slug": slug,
                "title": humanize_slug(slug),
                "url": format!("{BASE_URL}/{lang}/series/{slug}"),
                "series_endpoint": format!("/api/v1/mydrama/series/{slug}?language={lang}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "code": 0,
        "message": "success",
        "language": lang,
        "total": total,
        "items": items,
    })))
}

async fn genres(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = p
        .language
        .as_deref()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.len() <= 16 && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .unwrap_or("id");
    let all = fetch_cached_sitemap(&s, &s.genres_cache, "/sitemap-genres.xml", "/genres/").await?;
    let items: Vec<Value> = all
        .iter()
        .map(|slug| {
            json!({
                "slug": slug,
                "url": format!("{BASE_URL}/{lang}/genres/{slug}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

fn extract_tvseries_jsonld(html: &str) -> Option<Value> {
    let marker = r#"<script type="application/ld+json">"#;
    for part in html.split(marker).skip(1) {
        let Some(raw) = part.split("</script>").next() else {
            continue;
        };
        let Ok(parsed) = serde_json::from_str::<Value>(raw) else {
            continue;
        };
        if parsed.get("@type").and_then(Value::as_str) == Some("TVSeries") {
            return Some(parsed);
        }
        if let Some(graph) = parsed.get("@graph").and_then(Value::as_array)
            && let Some(series) = graph
                .iter()
                .find(|node| node.get("@type").and_then(Value::as_str) == Some("TVSeries"))
        {
            return Some(series.clone());
        }
    }
    None
}

/// Extract HLS `.m3u8` and `.vtt` subtitle URLs from MyDrama's SSR payload.
fn extract_episodes_from_html(
    html: &str,
    slug: &str,
    language: &str,
    all_subtitles: bool,
) -> Vec<Value> {
    let mut hls_map: BTreeMap<u32, String> = BTreeMap::new();
    let mut vtt_map: BTreeMap<u32, BTreeMap<String, String>> = BTreeMap::new();

    for segment in html.split("https://").skip(1) {
        let end = segment
            .find(['"', '\'', '\\', '<', '>', ' ', '\n', '\r'])
            .unwrap_or(segment.len());
        let url_tail = &segment[..end];
        if url_tail.ends_with("_.m3u8") {
            if let Some(file) = url_tail.rsplit('/').next()
                && let Some(num_str) = file.strip_suffix("_.m3u8")
                && let Ok(ep_num) = num_str.parse::<u32>()
            {
                hls_map
                    .entry(ep_num)
                    .or_insert_with(|| format!("https://{url_tail}"));
            }
        } else if url_tail.ends_with("_srt.vtt") {
            let parts: Vec<&str> = url_tail.split('/').collect();
            if parts.len() >= 3
                && let Some(num_str) = parts[parts.len() - 1].strip_suffix("_srt.vtt")
                && let Ok(ep_num) = num_str.parse::<u32>()
            {
                let lang = parts[parts.len() - 3];
                if !lang.is_empty() && lang.len() <= 8 {
                    vtt_map
                        .entry(ep_num)
                        .or_default()
                        .entry(lang.to_owned())
                        .or_insert_with(|| format!("https://{url_tail}"));
                }
            }
        }
    }

    let mut all_eps: HashSet<u32> = hls_map.keys().copied().collect();
    all_eps.extend(vtt_map.keys().copied());
    let mut sorted_eps: Vec<u32> = all_eps.into_iter().collect();
    sorted_eps.sort_unstable();

    sorted_eps
        .into_iter()
        .map(|ep| {
            let hls = hls_map.remove(&ep);
            let subs = vtt_map.remove(&ep).unwrap_or_default();
            let preferred_sub = subs
                .get(language)
                .or_else(|| subs.get("id"))
                .or_else(|| subs.get("en"))
                .cloned();
            let stream_endpoint =
                format!("/api/v1/mydrama/series/{slug}/episodes/{ep}/stream?language={language}");
            if all_subtitles {
                json!({
                    "episode": ep,
                    "hls_url": hls,
                    "subtitle_url": preferred_sub,
                    "subtitles": subs,
                    "stream_endpoint": stream_endpoint,
                })
            } else {
                json!({
                    "episode": ep,
                    "hls_url": hls,
                    "subtitle_url": preferred_sub,
                    "stream_endpoint": stream_endpoint,
                })
            }
        })
        .collect()
}

async fn fetch_series_html(
    s: &MyDramaState,
    slug: &str,
    language: &str,
) -> Result<(String, String), (StatusCode, Json<Value>)> {
    let page_url = if language == "en" {
        format!("{BASE_URL}/series/{slug}")
    } else {
        format!("{BASE_URL}/{language}/series/{slug}")
    };
    let response = s
        .http
        .get(&page_url)
        .header("User-Agent", UA)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "MyDrama upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "series not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "MyDrama upstream returned an error",
        ));
    }
    let html = read_text_limited(response, 4 * 1024 * 1024).await?;
    Ok((page_url, html))
}

async fn series(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid series slug"));
    }
    let language = p.language.as_deref().map(str::trim).unwrap_or("id");
    if !valid_language(language) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid language"));
    }
    let (page_url, html) = fetch_series_html(&s, &slug, language).await?;
    let tv = extract_tvseries_jsonld(&html);
    let episodes =
        extract_episodes_from_html(&html, &slug, language, p.all_subtitles.unwrap_or(false));
    if tv.is_none() && episodes.is_empty() {
        return Err(error(StatusCode::NOT_FOUND, "series not found"));
    }
    let title = tv
        .as_ref()
        .and_then(|v| v.get("name"))
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or_else(|| humanize_slug(&slug));
    let description = tv
        .as_ref()
        .and_then(|v| v.get("description"))
        .cloned()
        .unwrap_or(Value::Null);
    let cover_url = tv
        .as_ref()
        .and_then(|v| {
            v.get("thumbnailUrl")
                .or_else(|| v.pointer("/image/url"))
                .cloned()
        })
        .unwrap_or(Value::Null);
    let published_at = tv
        .as_ref()
        .and_then(|v| v.get("datePublished"))
        .cloned()
        .unwrap_or(Value::Null);
    let episode_count = tv
        .as_ref()
        .and_then(|v| v.get("numberOfEpisodes"))
        .cloned()
        .unwrap_or_else(|| json!(episodes.len()));

    Ok(Json(json!({
        "slug": slug,
        "title": title,
        "description": description,
        "cover_url": cover_url,
        "language": language,
        "published_at": published_at,
        "episode_count": episode_count,
        "source_url": page_url,
        "episodes": episodes,
    })))
}

async fn episode_stream(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Path((slug, episode)): Path<(String, u32)>,
    Query(p): Query<LanguageQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || episode == 0 {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid slug or episode number",
        ));
    }
    let language = p.language.as_deref().map(str::trim).unwrap_or("id");
    if !valid_language(language) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid language"));
    }
    let (_page_url, html) = fetch_series_html(&s, &slug, language).await?;
    let episodes = extract_episodes_from_html(&html, &slug, language, true);
    let Some(found) = episodes
        .into_iter()
        .find(|item| item.get("episode").and_then(Value::as_u64) == Some(u64::from(episode)))
    else {
        return Err(error(StatusCode::NOT_FOUND, "episode not found"));
    };
    Ok(Json(json!({
        "slug": slug,
        "episode": episode,
        "language": language,
        "hls_url": found.get("hls_url").cloned().unwrap_or(Value::Null),
        "subtitle_url": found.get("subtitle_url").cloned().unwrap_or(Value::Null),
        "subtitles": found.get("subtitles").cloned().unwrap_or_else(|| json!({})),
    })))
}

async fn detail_query(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<DetailQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    series(
        State(s),
        headers,
        Path(p.slug),
        Query(LanguageQuery {
            language: p.language,
            all_subtitles: p.all_subtitles,
        }),
    )
    .await
}

async fn episode_query(
    State(s): State<MyDramaState>,
    headers: HeaderMap,
    Query(p): Query<EpisodeQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    episode_stream(
        State(s),
        headers,
        Path((p.slug, p.episode)),
        Query(LanguageQuery {
            language: p.language,
            all_subtitles: p.all_subtitles,
        }),
    )
    .await
}

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .redirect(Policy::limited(3))
        .user_agent(UA)
        .build()
        .expect("valid reqwest client configuration");
    let state = MyDramaState {
        http,
        token,
        db,
        policy,
        catalog_cache: Arc::new(RwLock::new(None)),
        genres_cache: Arc::new(RwLock::new(None)),
    };
    Router::new()
        .route("/api/v1/mydrama/populer", get(populer))
        .route("/api/v1/mydrama/eksklusif", get(eksklusif))
        .route("/api/v1/mydrama/rank", get(rank))
        .route("/api/v1/mydrama/latest", get(latest))
        .route("/api/v1/mydrama/search", get(search))
        .route("/api/v1/mydrama/catalog", get(catalog))
        .route("/api/v1/mydrama/genres", get(genres))
        .route("/api/v1/mydrama/detail", get(detail_query))
        .route("/api/v1/mydrama/episode", get(episode_query))
        .route("/api/v1/mydrama/series/{slug}", get(series))
        .route(
            "/api/v1/mydrama/series/{slug}/episodes/{episode}/stream",
            get(episode_stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_episodes_from_html, humanize_slug, parse_sitemap_segment};

    #[test]
    fn parses_mydrama_sitemap_series_and_genres() {
        let xml = "<urlset>\
            <url><loc>https://my-drama.com/all-series</loc></url>\
            <url><loc>https://my-drama.com/series/rescue-mission-678bf851-9358-4d45-8e8d-39754bc2995b</loc></url>\
            <url><loc>https://my-drama.com/series/married-to-the-wind-9Jj5i0NcTwpwpL5ec6sW</loc></url>\
            </urlset>";
        let slugs = parse_sitemap_segment(xml, "/series/");
        assert_eq!(slugs.len(), 2);
        assert_eq!(humanize_slug(&slugs[0]), "Rescue Mission");
        assert_eq!(humanize_slug(&slugs[1]), "Married To The Wind");
    }

    #[test]
    fn extracts_sorted_hls_and_multilang_subtitles() {
        let html = r#"
            "https://cdn.example/convert/Show/en/2026-11-10%2009:31:25/2_.m3u8"
            "https://cdn.example/convert/Show/en/2026-11-10%2009:31:25/1_.m3u8"
            "https://cdn.example/originals/Show/id/2026-11-24%2015:39:58/1_srt.vtt"
            "https://cdn.example/originals/Show/en/2026-11-24%2013:38:16/1_srt.vtt"
        "#;
        let eps = extract_episodes_from_html(html, "show", "id", true);
        assert_eq!(eps.len(), 2);
        assert_eq!(eps[0]["episode"], 1);
        assert!(eps[0]["hls_url"].as_str().unwrap().ends_with("/1_.m3u8"));
        assert!(
            eps[0]["subtitle_url"]
                .as_str()
                .unwrap()
                .ends_with("/1_srt.vtt")
        );
        assert!(
            eps[0]["subtitles"]["id"]
                .as_str()
                .unwrap()
                .ends_with("/1_srt.vtt")
        );
        assert!(
            eps[0]["subtitles"]["en"]
                .as_str()
                .unwrap()
                .ends_with("/1_srt.vtt")
        );
        assert_eq!(eps[1]["episode"], 2);
    }
}
