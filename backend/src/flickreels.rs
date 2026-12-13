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

const BASE_URL: &str = "https://www.flickreels.net";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct FlickReelsState {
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
    state: &FlickReelsState,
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

/// Normalize caller language into `(url_prefix, canonical_lang)`.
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
        "zh" | "tc" | "zh-tw" => ("/tc", "zh"),
        _ => ("/id", "id"),
    }
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 220
        && slug
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn valid_genre_path(genre: &str) -> bool {
    !genre.is_empty()
        && genre.len() <= 120
        && genre
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'/')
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

/// Split `godaan-di-malam-hari-4009` into `("godaan-di-malam-hari", "4009")`.
fn split_playlet_slug(slug: &str) -> Option<(&str, &str)> {
    let (name, id) = slug.rsplit_once('-')?;
    if !name.is_empty() && !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()) {
        Some((name, id))
    } else {
        None
    }
}

async fn fetch_html(s: &FlickReelsState, url: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let mut response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Accept", "text/html,application/xhtml+xml")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "FlickReels upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "FlickReels resource not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "FlickReels upstream returned an error",
        ));
    }
    let mut bytes = Vec::new();
    let max_bytes = 6 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "failed reading FlickReels response"))?
    {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "FlickReels response exceeded size limit",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid UTF-8 from FlickReels"))
}

fn extract_drama_cards(html: &str, prefix: &str, lang: &str) -> Vec<Value> {
    let needle = format!("href=\"{prefix}/episodes-list/");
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
        let chunk_end = part
            .find("</a>")
            .unwrap_or_else(|| part.len().min(2000))
            .min(2000);
        let chunk = &part[..chunk_end];

        let cover_url = chunk
            .split("src=\"https://")
            .nth(1)
            .and_then(|rest| rest.split('"').next())
            .map(|rest| decode_html_entities(&format!("https://{rest}")));

        let title = chunk
            .split("alt=\"")
            .nth(1)
            .and_then(|rest| rest.split('"').next())
            .map(|t| decode_html_entities(t.trim()))
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| humanize_slug(slug));

        let playlet_id = split_playlet_slug(slug).map(|(_, id)| id);
        cards.push(json!({
            "playlet_id": playlet_id,
            "slug": slug,
            "title": title,
            "cover_url": cover_url,
            "series_endpoint": format!("/api/v1/flickreels/series/{slug}?language={lang}"),
        }));
    }
    cards
}

fn extract_genres(html: &str, prefix: &str, lang: &str) -> Vec<Value> {
    let needle = format!("href=\"{prefix}/classify/");
    let mut seen = BTreeMap::<String, String>::new();

    for part in html.split(&needle).skip(1) {
        let Some(raw) = part.split('"').next() else {
            continue;
        };
        let trimmed = raw.trim_end_matches('/');
        let segs: Vec<&str> = trimmed.split('/').collect();
        if segs.len() < 2 {
            continue;
        }
        let genre_path = format!("{}/{}", segs[0], segs[1]);
        if !valid_genre_path(&genre_path) {
            continue;
        }
        let name = humanize_slug(segs[0]);
        seen.entry(genre_path).or_insert(name);
    }

    seen.into_iter()
        .map(|(genre_path, name)| {
            json!({
                "genre": genre_path,
                "name": name,
                "catalog_endpoint": format!("/api/v1/flickreels/catalog?language={lang}&genre={genre_path}&page=1"),
            })
        })
        .collect()
}

fn extract_hls_url(html: &str) -> Option<String> {
    let unescaped = html.replace("\\u002F", "/").replace("\\u0026", "&");
    for part in unescaped.split("https://").skip(1) {
        let candidate = part
            .split(['"', '\'', '<', '>', ' ', '\\'])
            .next()
            .unwrap_or("");
        if candidate.contains(".m3u8") {
            return Some(format!("https://{candidate}"));
        }
    }
    None
}

fn extract_meta_content(html: &str, name: &str) -> Option<String> {
    for pattern in [
        format!("name=\"{name}\" content=\""),
        format!("property=\"{name}\" content=\""),
    ] {
        if let Some(pos) = html.find(&pattern) {
            let after = &html[pos + pattern.len()..];
            if let Some(end) = after.find('"') {
                let val = decode_html_entities(after[..end].trim());
                if !val.is_empty() {
                    return Some(val);
                }
            }
        }
    }
    None
}

async fn home(
    State(s): State<FlickReelsState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let limit = p.limit.unwrap_or(30).clamp(1, 100);
    let url = format!("{BASE_URL}{prefix}/");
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
    State(s): State<FlickReelsState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/");
    let html = fetch_html(&s, &url).await?;
    let items = extract_genres(&html, prefix, lang);

    Ok(Json(json!({
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn catalog(
    State(s): State<FlickReelsState>,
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
        && !valid_genre_path(g)
    {
        return Err(error(StatusCode::BAD_REQUEST, "invalid genre path"));
    }

    let url = match genre {
        Some(g) => format!("{BASE_URL}{prefix}/classify/{g}/{page}"),
        None => format!("{BASE_URL}{prefix}/classify"),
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
    State(s): State<FlickReelsState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let home_url = format!("{BASE_URL}{prefix}/");
    let classify_url = format!("{BASE_URL}{prefix}/classify");
    let (h1, h2) = tokio::join!(fetch_html(&s, &home_url), fetch_html(&s, &classify_url));

    let terms: Vec<String> = query
        .to_ascii_lowercase()
        .split_whitespace()
        .map(str::to_owned)
        .collect();
    let mut seen = HashSet::new();
    let mut items = Vec::new();
    for html in [h1.ok(), h2.ok()].into_iter().flatten() {
        for card in extract_drama_cards(&html, prefix, lang) {
            let slug = card
                .get("slug")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_ascii_lowercase();
            let title = card
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_ascii_lowercase();
            if terms
                .iter()
                .all(|t| title.contains(t) || slug.contains(t))
                && seen.insert(slug)
            {
                items.push(card);
            }
        }
    }

    Ok(Json(json!({
        "query": query,
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn series(
    State(s): State<FlickReelsState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid FlickReels slug (e.g. godaan-di-malam-hari-4009)",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/episodes-list/{slug}");
    let html = fetch_html(&s, &url).await?;

    let title = extract_meta_content(&html, "og:title").unwrap_or_else(|| humanize_slug(&slug));
    let description = extract_meta_content(&html, "description")
        .or_else(|| extract_meta_content(&html, "og:description"));
    let cover_url = extract_meta_content(&html, "og:image");

    let mut max_ep: u64 = 0;
    for part in html.split("/episode-").skip(1) {
        let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(n) = digits.parse::<u64>() {
            max_ep = max_ep.max(n);
        }
    }

    let episodes: Vec<Value> = (1..=max_ep)
        .map(|ep| {
            json!({
                "episode": ep,
                "stream_endpoint": format!("/api/v1/flickreels/series/{slug}/episodes/{ep}/stream?language={lang}"),
            })
        })
        .collect();

    let recommends: Vec<Value> = extract_drama_cards(&html, prefix, lang)
        .into_iter()
        .filter(|c| c.get("slug").and_then(Value::as_str) != Some(slug.as_str()))
        .take(12)
        .collect();

    Ok(Json(json!({
        "playlet_id": split_playlet_slug(&slug).map(|(_, id)| id),
        "slug": slug,
        "language": lang,
        "title": title,
        "description": description,
        "cover_url": cover_url,
        "episode_count": max_ep,
        "episodes": episodes,
        "recommends": recommends,
    })))
}

async fn stream(
    State(s): State<FlickReelsState>,
    headers: HeaderMap,
    Path((slug, episode)): Path<(String, u64)>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || episode == 0 {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid FlickReels slug or episode number",
        ));
    }
    let Some((name, playlet_id)) = split_playlet_slug(&slug) else {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "slug must end with numeric playlet ID (e.g. godaan-di-malam-hari-4009)",
        ));
    };
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/playlist/{name}/{playlet_id}/episode-{episode}");
    let html = fetch_html(&s, &url).await?;

    let Some(hls_url) = extract_hls_url(&html) else {
        return Err(error(
            StatusCode::FORBIDDEN,
            "episode is locked or has no public HLS stream",
        ));
    };

    Ok(Json(json!({
        "playlet_id": playlet_id,
        "slug": slug,
        "language": lang,
        "title": extract_meta_content(&html, "og:title").unwrap_or_else(|| humanize_slug(&slug)),
        "episode": episode,
        "cover_url": extract_meta_content(&html, "og:image"),
        "hls_url": hls_url,
    })))
}

async fn details_query(
    State(s): State<FlickReelsState>,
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
    State(s): State<FlickReelsState>,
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
    let state = FlickReelsState {
        http,
        token,
        db,
        policy,
    };
    Router::new()
        .route("/api/v1/flickreels/home", get(home))
        .route("/api/v1/flickreels/foryou", get(home))
        .route("/api/v1/flickreels/latest", get(catalog))
        .route("/api/v1/flickreels/genres", get(genres))
        .route("/api/v1/flickreels/catalog", get(catalog))
        .route("/api/v1/flickreels/search", get(search))
        .route("/api/v1/flickreels/detail", get(details_query))
        .route("/api/v1/flickreels/get-episode", get(stream_query))
        .route("/api/v1/flickreels/series/{slug}", get(series))
        .route(
            "/api/v1/flickreels/series/{slug}/episodes/{episode}/stream",
            get(stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_hls_url, locale_prefix, split_playlet_slug};

    #[test]
    fn splits_playlet_slugs_and_locales() {
        assert_eq!(
            split_playlet_slug("godaan-di-malam-hari-4009"),
            Some(("godaan-di-malam-hari", "4009"))
        );
        assert_eq!(locale_prefix(Some("id")), ("/id", "id"));
        assert_eq!(locale_prefix(Some("en")), ("", "en"));
    }

    #[test]
    fn extracts_unescaped_hls_url() {
        let html = r#"{"hls_url":"https:\u002F\u002Fzshipricf.farsunpteltd.net\u002Fplaylet-hls\u002F1781663800_hls_48145.m3u8?verify=abc"}"#;
        assert_eq!(
            extract_hls_url(html).as_deref(),
            Some("https://zshipricf.farsunpteltd.net/playlet-hls/1781663800_hls_48145.m3u8?verify=abc")
        );
    }
}
