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

const BASE_URL: &str = "https://netshort.com";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct NetShortState {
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
    limit: Option<usize>,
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
    state: &NetShortState,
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

fn locale_code(language: Option<&str>) -> &'static str {
    match language
        .map(str::trim)
        .unwrap_or("id")
        .to_ascii_lowercase()
        .as_str()
    {
        "id" | "in" => "id",
        "en" => "en",
        "es" => "es",
        "pt" => "pt",
        "ja" => "ja",
        "ko" => "ko",
        "th" => "th",
        "fr" => "fr",
        "de" => "de",
        "ar" => "ar",
        "zh" | "zh-cn" | "zh-tw" => "zh",
        _ => "id",
    }
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 220
        && slug
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'%')
}

async fn fetch_html(s: &NetShortState, url: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let mut response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Accept", "text/html,application/xhtml+xml")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "NetShort upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "NetShort resource not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "NetShort upstream returned an error",
        ));
    }
    let mut bytes = Vec::new();
    let max_bytes = 6 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "failed reading NetShort response"))?
    {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "NetShort response exceeded size limit",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid UTF-8 from NetShort"))
}

/// Unescape Next.js RSC inline string payloads (`\"` -> `"`, `\u0026` -> `&`, `\\` -> `\`).
fn unescape_rsc(html: &str) -> String {
    html.replace("\\\"", "\"")
        .replace("\\u0026", "&")
        .replace("\\u003c", "<")
        .replace("\\u003e", ">")
}

/// Extract a JSON object or array starting at `start` (which must point at `{` or `[`)
/// using balanced brace/bracket scanning while respecting quoted strings.
fn extract_balanced_json(text: &str, start: usize) -> Option<&str> {
    let bytes = text.as_bytes();
    let open = *bytes.get(start)?;
    let close = match open {
        b'{' => b'}',
        b'[' => b']',
        _ => return None,
    };
    let mut depth: i32 = 0;
    let mut in_str = false;
    let mut escaped = false;
    for (offset, &b) in bytes[start..].iter().enumerate() {
        if in_str {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_str = false;
            }
            continue;
        }
        match b {
            b'"' => in_str = true,
            c if c == open => depth += 1,
            c if c == close => {
                depth -= 1;
                if depth == 0 {
                    return Some(&text[start..=start + offset]);
                }
            }
            _ => {}
        }
    }
    None
}

/// Extract all unique NetShort drama objects (`{"shortPlayLibraryId": ..., "shortPlayId": ...}`)
/// embedded in the unescaped Next.js RSC stream.
fn extract_rsc_dramas(unescaped: &str, lang: &str) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let needle = r#""shortPlayId":""#;
    let mut search_from = 0;

    while let Some(rel) = unescaped[search_from..].find(needle) {
        let pos = search_from + rel;
        search_from = pos + needle.len();
        // Walk backward to find the nearest `{` that opens this object.
        let Some(obj_start) = unescaped[..pos].rfind('{') else {
            continue;
        };
        let Some(slice) = extract_balanced_json(unescaped, obj_start) else {
            continue;
        };
        let Ok(obj) = serde_json::from_str::<Value>(slice) else {
            continue;
        };
        let Some(id) = obj.get("shortPlayId").and_then(Value::as_str) else {
            continue;
        };
        if id.is_empty() || !seen.insert(id.to_owned()) {
            continue;
        }
        let Some(title) = obj
            .get("shortPlayName")
            .or_else(|| obj.get("shortPlayNameNoHL"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|t| !t.is_empty())
        else {
            continue;
        };
        let ep_url = obj
            .get("shortPlayNameUrl")
            .or_else(|| obj.get("fullEpisodeNameUrl"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let slug = ep_url
            .rsplit('/')
            .next()
            .filter(|s| !s.is_empty())
            .unwrap_or(id);
        out.push(json!({
            "short_play_id": id,
            "slug": slug,
            "title": title,
            "cover_url": obj.get("shortPlayCover").cloned().unwrap_or(Value::Null),
            "description": obj.get("shotIntroduce").cloned().unwrap_or(Value::Null),
            "heat": obj.get("heatScoreShow").or_else(|| obj.get("totalChaseNums")).cloned().unwrap_or(Value::Null),
            "tags": obj.get("labelArray").cloned().unwrap_or_else(|| json!([])),
            "series_endpoint": format!("/api/v1/netshort/series/{slug}?language={lang}"),
        }));
    }
    out
}

fn extract_genres(html: &str, lang: &str) -> Vec<Value> {
    let needle = format!("href=\"/{lang}/drama/");
    let mut seen = BTreeMap::<String, String>::new();

    for part in html.split(&needle).skip(1) {
        let Some(raw_slug) = part.split('"').next() else {
            continue;
        };
        let slug = raw_slug.trim_end_matches('/');
        if slug.is_empty() || slug == "all-plots" {
            continue;
        }
        // Display name is the part before the trailing `-{numeric_id}`
        let decoded = url::form_urlencoded::parse(format!("x={slug}").as_bytes())
            .next()
            .map(|(_, v)| v.into_owned())
            .unwrap_or_else(|| slug.to_owned());
        let name = decoded
            .rsplit_once('-')
            .map(|(head, _)| head.trim().to_owned())
            .filter(|n| !n.is_empty())
            .unwrap_or(decoded);
        seen.entry(name).or_insert_with(|| slug.to_owned());
    }

    seen.into_iter()
        .map(|(name, slug)| {
            json!({
                "name": name,
                "slug": slug,
                "catalog_endpoint": format!("/api/v1/netshort/catalog?language={lang}&genre={slug}"),
            })
        })
        .collect()
}

async fn home(
    State(s): State<NetShortState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = locale_code(p.language.as_deref());
    let limit = p.limit.unwrap_or(30).clamp(1, 100);
    let url = format!("{BASE_URL}/{lang}");
    let html = fetch_html(&s, &url).await?;
    let unescaped = unescape_rsc(&html);
    let mut items = extract_rsc_dramas(&unescaped, lang);
    let total = items.len();
    items.truncate(limit);

    Ok(Json(json!({
        "language": lang,
        "total": total,
        "items": items,
    })))
}

async fn genres(
    State(s): State<NetShortState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = locale_code(p.language.as_deref());
    let url = format!("{BASE_URL}/{lang}");
    let html = fetch_html(&s, &url).await?;
    let items = extract_genres(&html, lang);

    Ok(Json(json!({
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn catalog(
    State(s): State<NetShortState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let lang = locale_code(p.language.as_deref());
    let limit = p.limit.unwrap_or(30).clamp(1, 100);
    let genre = p
        .genre
        .as_deref()
        .map(str::trim)
        .filter(|g| !g.is_empty());
    let url = match genre {
        Some(g) => format!("{BASE_URL}/{lang}/drama/{g}"),
        None => format!("{BASE_URL}/{lang}/drama/all-plots"),
    };
    let html = fetch_html(&s, &url).await?;
    let unescaped = unescape_rsc(&html);
    let mut items = extract_rsc_dramas(&unescaped, lang);
    let total = items.len();
    items.truncate(limit);

    Ok(Json(json!({
        "language": lang,
        "genre": genre.unwrap_or("all-plots"),
        "total": total,
        "items": items,
    })))
}

async fn search(
    State(s): State<NetShortState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let lang = locale_code(p.language.as_deref());
    let mut url = reqwest::Url::parse(&format!("{BASE_URL}/{lang}/search"))
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "invalid search URL"))?;
    url.query_pairs_mut().append_pair("q", query);

    let html = fetch_html(&s, url.as_str()).await?;
    let unescaped = unescape_rsc(&html);
    let items = extract_rsc_dramas(&unescaped, lang);

    Ok(Json(json!({
        "query": query,
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

fn extract_play_voucher(unescaped: &str) -> Option<String> {
    let needle = r#""playVoucher":""#;
    let pos = unescaped.find(needle)? + needle.len();
    let end = unescaped[pos..].find('"')?;
    let url = &unescaped[pos..pos + end];
    url.starts_with("https://").then(|| url.to_owned())
}

fn extract_episode_list(unescaped: &str) -> Vec<Value> {
    let needle = r#""videoEpisodeInfos":["#;
    let Some(pos) = unescaped.find(needle) else {
        return Vec::new();
    };
    let arr_start = pos + needle.len() - 1;
    let Some(slice) = extract_balanced_json(unescaped, arr_start) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<Value>>(slice).unwrap_or_default()
}

fn extract_string_field(unescaped: &str, key: &str) -> Option<String> {
    let needle = format!(r#""{key}":""#);
    let pos = unescaped.find(&needle)? + needle.len();
    let end = unescaped[pos..].find('"')?;
    let val = &unescaped[pos..pos + end];
    (!val.is_empty()).then(|| val.to_owned())
}

async fn series(
    State(s): State<NetShortState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid NetShort drama slug (e.g. batal-nikah-bongkar-sahabat-2126583679798124545)",
        ));
    }
    let lang = locale_code(p.language.as_deref());
    let url = format!("{BASE_URL}/{lang}/episode/{slug}");
    let html = fetch_html(&s, &url).await?;
    let unescaped = unescape_rsc(&html);

    let raw_eps = extract_episode_list(&unescaped);
    if raw_eps.is_empty() {
        return Err(error(StatusCode::NOT_FOUND, "NetShort series not found"));
    }
    let ep1_video = extract_play_voucher(&unescaped);

    let episodes: Vec<Value> = raw_eps
        .into_iter()
        .enumerate()
        .map(|(i, ep)| {
            let num = ep
                .get("episodeNo")
                .and_then(Value::as_u64)
                .unwrap_or((i + 1) as u64);
            let is_lock = ep.get("isLock").and_then(Value::as_bool).unwrap_or(true);
            let video_url = if num == 1 { ep1_video.clone() } else { None };
            json!({
                "episode": num,
                "episode_id": ep.get("episodeId").cloned().unwrap_or(Value::Null),
                "is_free": !is_lock,
                "cover_url": ep.get("episodeCover").cloned().unwrap_or(Value::Null),
                "video_url": video_url,
                "stream_endpoint": format!("/api/v1/netshort/series/{slug}/episodes/{num}/stream?language={lang}"),
            })
        })
        .collect();

    let free_count = episodes
        .iter()
        .filter(|e| e.get("is_free").and_then(Value::as_bool).unwrap_or(false))
        .count();

    let recommends: Vec<Value> = extract_rsc_dramas(&unescaped, lang)
        .into_iter()
        .filter(|c| c.get("slug").and_then(Value::as_str) != Some(slug.as_str()))
        .take(12)
        .collect();

    Ok(Json(json!({
        "slug": slug,
        "language": lang,
        "short_play_id": extract_string_field(&unescaped, "shortPlayId"),
        "title": extract_string_field(&unescaped, "shortPlayName"),
        "description": extract_string_field(&unescaped, "shotIntroduce"),
        "cover_url": extract_string_field(&unescaped, "shortPlayCover"),
        "likes": extract_string_field(&unescaped, "totalLikeNums"),
        "followers": extract_string_field(&unescaped, "totalChaseNums"),
        "episode_count": episodes.len(),
        "free_episodes": free_count,
        "episodes": episodes,
        "recommends": recommends,
    })))
}

async fn stream(
    State(s): State<NetShortState>,
    headers: HeaderMap,
    Path((slug, episode)): Path<(String, u64)>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || episode == 0 {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid NetShort slug or episode number",
        ));
    }
    let lang = locale_code(p.language.as_deref());
    let url = format!("{BASE_URL}/{lang}/episode/{slug}");
    let html = fetch_html(&s, &url).await?;
    let unescaped = unescape_rsc(&html);

    let video_url = if episode == 1 {
        extract_play_voucher(&unescaped)
    } else {
        None
    };

    let Some(video_url) = video_url else {
        return Err(error(
            StatusCode::FORBIDDEN,
            "only episode 1 has a public SSR stream URL on NetShort web",
        ));
    };

    Ok(Json(json!({
        "slug": slug,
        "language": lang,
        "title": extract_string_field(&unescaped, "shortPlayName"),
        "episode": episode,
        "video_url": video_url,
    })))
}

async fn details_query(
    State(s): State<NetShortState>,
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
    State(s): State<NetShortState>,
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
    let state = NetShortState {
        http,
        token,
        db,
        policy,
    };
    Router::new()
        .route("/api/v1/netshort/home", get(home))
        .route("/api/v1/netshort/foryou", get(home))
        .route("/api/v1/netshort/genres", get(genres))
        .route("/api/v1/netshort/catalog", get(catalog))
        .route("/api/v1/netshort/search", get(search))
        .route("/api/v1/netshort/detail", get(details_query))
        .route("/api/v1/netshort/get-episode", get(stream_query))
        .route("/api/v1/netshort/series/{slug}", get(series))
        .route(
            "/api/v1/netshort/series/{slug}/episodes/{episode}/stream",
            get(stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_play_voucher, extract_rsc_dramas, locale_code, unescape_rsc};

    #[test]
    fn normalizes_netshort_locales() {
        assert_eq!(locale_code(Some("id")), "id");
        assert_eq!(locale_code(Some("en")), "en");
        assert_eq!(locale_code(None), "id");
    }

    #[test]
    fn extracts_rsc_dramas_and_play_voucher() {
        let raw = r#"{\"shortPlayId\":\"12345\",\"shortPlayName\":\"Test Drama\",\"shortPlayNameUrl\":\"/id/episode/test-drama-12345\",\"shortPlayCover\":\"https://awscover.netshort.com/a.jpg\",\"playVoucher\":\"https://cfcdn.netshort.com/v?a=0\u0026b=1\"}"#;
        let unescaped = unescape_rsc(raw);
        let dramas = extract_rsc_dramas(&unescaped, "id");
        assert_eq!(dramas.len(), 1);
        assert_eq!(dramas[0]["title"], "Test Drama");
        assert_eq!(
            extract_play_voucher(&unescaped).as_deref(),
            Some("https://cfcdn.netshort.com/v?a=0&b=1")
        );
    }
}
