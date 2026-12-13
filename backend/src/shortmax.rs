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
    sync::Arc,
    time::Duration,
};
use subtle::ConstantTimeEq;

const BASE_URL: &str = "https://www.shorttv.live";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct ShortMaxState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct LangQuery {
    language: Option<String>,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct CatalogQuery {
    language: Option<String>,
    genre: Option<String>,
    page: Option<u32>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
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
    #[serde(alias = "ep", alias = "chapter")]
    episode: u64,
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
    state: &ShortMaxState,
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

/// Normalize language code into ShortMax (shorttv.live) URL locale prefix.
/// English uses root `/` (empty prefix); Indonesian uses `/id`.
fn locale_prefix(language: Option<&str>) -> (&'static str, &'static str) {
    match language
        .map(str::trim)
        .unwrap_or("id")
        .to_ascii_lowercase()
        .as_str()
    {
        "id" | "in" => ("/id", "id"),
        "en" => ("", "en"),
        "es" => ("/es", "es"),
        "pt" => ("/pt", "pt"),
        "ja" => ("/ja", "ja"),
        "ko" => ("/ko", "ko"),
        "th" => ("/th", "th"),
        "fr" => ("/fr", "fr"),
        "de" => ("/de", "de"),
        "ar" => ("/ar", "ar"),
        "zh" | "zh-cn" | "zh-tw" => ("/zh", "zh"),
        _ => ("/id", "id"),
    }
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 200
        && slug
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn decode_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn humanize_slug(slug: &str) -> String {
    let parts: Vec<&str> = slug.split('-').collect();
    let trimmed = if parts.len() > 1
        && parts
            .last()
            .map(|p| p.bytes().all(|b| b.is_ascii_digit()))
            .unwrap_or(false)
    {
        &parts[..parts.len() - 1]
    } else {
        &parts[..]
    };
    trimmed
        .iter()
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

async fn fetch_html(s: &ShortMaxState, url: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let mut response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Accept", "text/html,application/xhtml+xml")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "ShortMax upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "ShortMax resource not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "ShortMax upstream returned an error",
        ));
    }
    let mut bytes = Vec::new();
    let max_bytes = 6 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "failed reading ShortMax response"))?
    {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "ShortMax response exceeded size limit",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid UTF-8 from ShortMax"))
}

/// Extract unique drama cards from SSR HTML anchor tags pointing to `/{prefix}/drama/{slug}`.
fn extract_drama_cards(html: &str, prefix: &str, lang: &str) -> Vec<Value> {
    let needle = format!("href=\"{prefix}/drama/");
    let mut seen = HashSet::new();
    let mut cards = Vec::new();

    for part in html.split(&needle).skip(1) {
        let Some(raw_slug) = part.split('"').next() else {
            continue;
        };
        let slug = raw_slug.trim_end_matches('/');
        if !valid_slug(slug) || !seen.insert(slug.to_owned()) {
            continue;
        }
        // Inspect the anchor inner chunk (up to </a> or 2500 chars) for cover image & alt/title.
        let chunk_end = part
            .find("</a>")
            .unwrap_or_else(|| part.len().min(2500))
            .min(2500);
        let chunk = &part[..chunk_end];

        let cover_url = chunk
            .split("https://akamai-static.shorttv.live/images/")
            .nth(1)
            .and_then(|rest| rest.split(['"', '\'', ' ']).next())
            .map(|rest| {
                decode_html_entities(&format!(
                    "https://akamai-static.shorttv.live/images/{rest}"
                ))
            });

        let title = chunk
            .split("alt=\"")
            .nth(1)
            .and_then(|rest| rest.split('"').next())
            .map(|t| decode_html_entities(t.trim()))
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| humanize_slug(slug));

        cards.push(json!({
            "slug": slug,
            "title": title,
            "cover_url": cover_url,
            "series_endpoint": format!("/api/v1/shortmax/series/{slug}?language={lang}"),
        }));
    }
    cards
}

/// Extract genre links `/{prefix}/dramas/{genre_slug}` (excluding numeric pagination links).
fn extract_genres(html: &str, prefix: &str, lang: &str) -> Vec<Value> {
    let needle = format!("href=\"{prefix}/dramas/");
    let mut seen = BTreeMap::<String, String>::new();

    for part in html.split(&needle).skip(1) {
        let Some(raw_slug) = part.split('"').next() else {
            continue;
        };
        let slug = raw_slug.trim_end_matches('/');
        if !valid_slug(slug) || slug.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let label = part
            .find('>')
            .and_then(|gt| {
                let after = &part[gt + 1..];
                let end = after.find("</a>")?;
                let inner = &after[..end];
                // Strip any nested tags cleanly
                let mut text = String::new();
                let mut in_tag = false;
                for ch in inner.chars() {
                    match ch {
                        '<' => in_tag = true,
                        '>' => in_tag = false,
                        _ if !in_tag => text.push(ch),
                        _ => {}
                    }
                }
                let cleaned = decode_html_entities(text.trim());
                (!cleaned.is_empty()).then_some(cleaned)
            })
            .unwrap_or_else(|| humanize_slug(slug));

        seen.entry(slug.to_owned()).or_insert(label);
    }

    seen.into_iter()
        .map(|(slug, name)| {
            json!({
                "slug": slug,
                "name": name,
                "catalog_endpoint": format!("/api/v1/shortmax/catalog?language={lang}&genre={slug}&page=1"),
            })
        })
        .collect()
}

fn extract_jsonld_objects(html: &str) -> Vec<Value> {
    let mut out = Vec::new();
    let marker = r#"type="application/ld+json""#;
    for part in html.split(marker).skip(1) {
        let Some(gt) = part.find('>') else { continue };
        let after = &part[gt + 1..];
        let Some(end) = after.find("</script>") else {
            continue;
        };
        if let Ok(val) = serde_json::from_str::<Value>(after[..end].trim()) {
            out.push(val);
        }
    }
    out
}

/// Extract all `{"video_720": ..., "video_1080": ..., "video_480": ...}` HLS stream objects
/// embedded in Nuxt 3's `__NUXT_DATA__` payload (ordered by episode 1..=N).
fn extract_nuxt_video_streams(html: &str) -> Vec<Value> {
    let marker = r#"id="__NUXT_DATA__""#;
    let Some(pos) = html.find(marker) else {
        return Vec::new();
    };
    let after = &html[pos + marker.len()..];
    let Some(gt) = after.find('>') else {
        return Vec::new();
    };
    let body = &after[gt + 1..];
    let Some(end) = body.find("</script>") else {
        return Vec::new();
    };
    let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&body[..end]) else {
        return Vec::new();
    };
    let mut streams = Vec::new();
    for item in arr {
        if let Value::String(s) = item
            && s.contains("\"video_720\"")
            && let Ok(parsed) = serde_json::from_str::<Value>(&s)
            && parsed.is_object()
        {
            streams.push(parsed);
        }
    }
    streams
}

async fn home(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let limit = p.limit.unwrap_or(30).clamp(1, 100);
    let url = if prefix.is_empty() {
        format!("{BASE_URL}/")
    } else {
        format!("{BASE_URL}{prefix}")
    };
    let html = fetch_html(&s, &url).await?;
    let mut items = extract_drama_cards(&html, prefix, lang);
    let total = items.len();
    items.truncate(limit);

    Ok(Json(json!({
        "language": lang,
        "total": total,
        "items": items,
    })))
}

async fn genres(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/dramas");
    let html = fetch_html(&s, &url).await?;
    let items = extract_genres(&html, prefix, lang);

    Ok(Json(json!({
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn catalog(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let page = p.page.unwrap_or(1).clamp(1, 200);
    let genre = p
        .genre
        .as_deref()
        .map(str::trim)
        .filter(|g| !g.is_empty());
    if let Some(g) = genre
        && !valid_slug(g)
    {
        return Err(error(StatusCode::BAD_REQUEST, "invalid genre slug"));
    }

    let url = match (genre, page) {
        (None, 1) => format!("{BASE_URL}{prefix}/dramas"),
        (None, pg) => format!("{BASE_URL}{prefix}/dramas/{pg}"),
        (Some(g), 1) => format!("{BASE_URL}{prefix}/dramas/{g}"),
        (Some(g), pg) => format!("{BASE_URL}{prefix}/dramas/{g}/{pg}"),
    };
    let html = fetch_html(&s, &url).await?;
    let items = extract_drama_cards(&html, prefix, lang);

    Ok(Json(json!({
        "language": lang,
        "genre": genre,
        "page": page,
        "total": items.len(),
        "items": items,
    })))
}

async fn search(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let encoded: String = url::form_urlencoded::byte_serialize(query.as_bytes()).collect();
    let url = format!("{BASE_URL}{prefix}/search/{encoded}");
    let html = fetch_html(&s, &url).await?;
    let items = extract_drama_cards(&html, prefix, lang);

    Ok(Json(json!({
        "query": query,
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn series(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid ShortMax drama slug (e.g. airmata-terakhir-34525)",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let drama_url = format!("{BASE_URL}{prefix}/drama/{slug}");
    let ep1_url = format!("{BASE_URL}{prefix}/episode/{slug}-1");

    let (drama_html, ep1_html) = tokio::join!(fetch_html(&s, &drama_url), fetch_html(&s, &ep1_url));
    let drama_html = drama_html?;
    let ep1_html = ep1_html.ok();

    let jsonlds = extract_jsonld_objects(&drama_html);
    let mut title = humanize_slug(&slug);
    let mut genre_name: Option<String> = None;
    for obj in &jsonlds {
        if obj.get("@type").and_then(Value::as_str) == Some("BreadcrumbList")
            && let Some(items) = obj.get("itemListElement").and_then(Value::as_array)
        {
            if let Some(g) = items
                .get(2)
                .and_then(|v| v.get("name"))
                .and_then(Value::as_str)
            {
                genre_name = Some(g.to_owned());
            }
            if let Some(t) = items
                .last()
                .and_then(|v| v.get("name"))
                .and_then(Value::as_str)
            {
                title = t.to_owned();
            }
        }
    }

    let mut description: Option<String> = None;
    let mut cover_url: Option<String> = None;
    let mut unlocked_streams: Vec<Value> = Vec::new();
    if let Some(ref ep_html) = ep1_html {
        for obj in extract_jsonld_objects(ep_html) {
            if obj.get("@type").and_then(Value::as_str) == Some("VideoObject") {
                description = obj
                    .get("description")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                cover_url = obj
                    .get("thumbnailUrl")
                    .and_then(Value::as_array)
                    .and_then(|a| a.first())
                    .and_then(Value::as_str)
                    .map(str::to_owned);
            }
        }
        unlocked_streams = extract_nuxt_video_streams(ep_html);
    }

    // Collect episode numbers linked on the drama page (`href="{prefix}/episode/{slug}-{N}"`)
    let ep_needle = format!("href=\"{prefix}/episode/{slug}-");
    let mut max_ep: u64 = unlocked_streams.len() as u64;
    for part in drama_html.split(&ep_needle).skip(1) {
        if let Some(num_str) = part.split('"').next()
            && let Ok(n) = num_str.parse::<u64>()
        {
            max_ep = max_ep.max(n);
        }
    }

    let episodes: Vec<Value> = (1..=max_ep)
        .map(|ep| {
            let stream_obj = unlocked_streams.get((ep - 1) as usize);
            let is_free = stream_obj.is_some();
            json!({
                "episode": ep,
                "is_free": is_free,
                "hls_720": stream_obj.and_then(|v| v.get("video_720")).cloned().unwrap_or(Value::Null),
                "hls_1080": stream_obj.and_then(|v| v.get("video_1080")).cloned().unwrap_or(Value::Null),
                "stream_endpoint": format!("/api/v1/shortmax/series/{slug}/episodes/{ep}/stream?language={lang}"),
            })
        })
        .collect();

    let recommends: Vec<Value> = extract_drama_cards(&drama_html, prefix, lang)
        .into_iter()
        .filter(|c| c.get("slug").and_then(Value::as_str) != Some(slug.as_str()))
        .take(12)
        .collect();

    Ok(Json(json!({
        "slug": slug,
        "language": lang,
        "title": title,
        "genre": genre_name,
        "description": description,
        "cover_url": cover_url,
        "episode_count": max_ep,
        "free_episodes": unlocked_streams.len(),
        "episodes": episodes,
        "recommends": recommends,
    })))
}

async fn stream(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Path((slug, episode)): Path<(String, u64)>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || episode == 0 {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid ShortMax slug or episode number",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let ep_url = format!("{BASE_URL}{prefix}/episode/{slug}-{episode}");
    let html = fetch_html(&s, &ep_url).await?;

    let streams = extract_nuxt_video_streams(&html);
    let target = streams.get((episode - 1) as usize).ok_or_else(|| {
        error(
            StatusCode::FORBIDDEN,
            "episode is locked or has no public HLS stream",
        )
    })?;

    let hls_720 = target.get("video_720").and_then(Value::as_str);
    let hls_1080 = target.get("video_1080").and_then(Value::as_str);
    let hls_480 = target.get("video_480").and_then(Value::as_str);
    let primary = hls_720.or(hls_1080).or(hls_480).ok_or_else(|| {
        error(
            StatusCode::BAD_GATEWAY,
            "ShortMax stream URL missing for episode",
        )
    })?;

    let mut title = format!("Episode {episode} - {}", humanize_slug(&slug));
    let mut duration: Option<String> = None;
    let mut cover_url: Option<String> = None;
    for obj in extract_jsonld_objects(&html) {
        if obj.get("@type").and_then(Value::as_str) == Some("VideoObject") {
            if let Some(n) = obj.get("name").and_then(Value::as_str) {
                title = n.to_owned();
            }
            duration = obj.get("duration").and_then(Value::as_str).map(str::to_owned);
            cover_url = obj
                .get("thumbnailUrl")
                .and_then(Value::as_array)
                .and_then(|a| a.first())
                .and_then(Value::as_str)
                .map(str::to_owned);
        }
    }

    Ok(Json(json!({
        "slug": slug,
        "language": lang,
        "title": title,
        "episode": episode,
        "duration": duration,
        "cover_url": cover_url,
        "hls_url": primary,
        "qualities": {
            "480p": hls_480,
            "720p": hls_720,
            "1080p": hls_1080,
        },
    })))
}

async fn details_query(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Query(p): Query<DetailQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    series(
        State(s),
        headers,
        Path(p.slug),
        Query(LangQuery {
            language: p.language,
            limit: None,
        }),
    )
    .await
}

async fn stream_query(
    State(s): State<ShortMaxState>,
    headers: HeaderMap,
    Query(p): Query<EpisodeQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    stream(
        State(s),
        headers,
        Path((p.slug, p.episode)),
        Query(LangQuery {
            language: p.language,
            limit: None,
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
    let state = ShortMaxState {
        http,
        token,
        db,
        policy,
    };
    Router::new()
        .route("/api/v1/shortmax/home", get(home))
        .route("/api/v1/shortmax/foryou", get(home))
        .route("/api/v1/shortmax/latest", get(catalog))
        .route("/api/v1/shortmax/genres", get(genres))
        .route("/api/v1/shortmax/catalog", get(catalog))
        .route("/api/v1/shortmax/search", get(search))
        .route("/api/v1/shortmax/detail", get(details_query))
        .route("/api/v1/shortmax/get-episode", get(stream_query))
        .route("/api/v1/shortmax/series/{slug}", get(series))
        .route(
            "/api/v1/shortmax/series/{slug}/episodes/{episode}/stream",
            get(stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_drama_cards, extract_genres, locale_prefix, valid_slug};

    #[test]
    fn normalizes_shortmax_locales() {
        assert_eq!(locale_prefix(Some("id")), ("/id", "id"));
        assert_eq!(locale_prefix(Some("en")), ("", "en"));
        assert_eq!(locale_prefix(None), ("/id", "id"));
    }

    #[test]
    fn extracts_cards_and_genres_from_html() {
        let html = r#"
            <a href="/id/dramas/cinta-modern-200056">Cinta Modern</a>
            <a href="/id/dramas/2">2</a>
            <a href="/id/drama/airmata-terakhir-34525"><img src="https://akamai-static.shorttv.live/images/cover/a.jpg" alt="Airmata Terakhir" /></a>
        "#;
        let genres = extract_genres(html, "/id", "id");
        assert_eq!(genres.len(), 1);
        assert_eq!(genres[0]["slug"], "cinta-modern-200056");
        let cards = extract_drama_cards(html, "/id", "id");
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0]["title"], "Airmata Terakhir");
        assert!(valid_slug("airmata-terakhir-34525"));
    }
}
