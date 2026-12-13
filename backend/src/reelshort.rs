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
use std::{sync::Arc, time::Duration};
use subtle::ConstantTimeEq;

const BASE_URL: &str = "https://www.reelshort.com";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct ReelShortState {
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
struct SearchQuery {
    #[serde(alias = "query")]
    q: String,
    language: Option<String>,
    page: Option<u32>,
}

#[derive(Deserialize)]
struct DetailQuery {
    #[serde(alias = "bookId", alias = "id", alias = "slug")]
    book_id: String,
    language: Option<String>,
}

#[derive(Deserialize)]
struct EpisodeQuery {
    #[serde(alias = "bookId", alias = "id", alias = "slug")]
    book_id: String,
    #[serde(alias = "ep", alias = "chapter", alias = "chapterId")]
    episode: String,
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
    state: &ReelShortState,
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

/// Normalize language code into ReelShort URL locale prefix.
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
        "zh" | "zh-cn" | "zh-tw" => ("/zh", "zh"),
        _ => ("/id", "id"),
    }
}

fn valid_book_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 180
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn extract_next_data(html: &str) -> Option<Value> {
    let marker = r#"<script id="__NEXT_DATA__" type="application/json">"#;
    let start = html.find(marker)? + marker.len();
    let end = html[start..].find("</script>")? + start;
    serde_json::from_str(&html[start..end]).ok()
}

async fn fetch_next_page_props(
    s: &ReelShortState,
    url: &str,
) -> Result<Value, (StatusCode, Json<Value>)> {
    let mut response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Accept", "text/html,application/xhtml+xml")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "ReelShort upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "ReelShort resource not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "ReelShort upstream returned an error",
        ));
    }
    let mut bytes = Vec::new();
    let max_bytes = 8 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "failed reading ReelShort response"))?
    {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "ReelShort response exceeded size limit",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    let html = String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid UTF-8 from ReelShort"))?;
    let next_data = extract_next_data(&html).ok_or_else(|| {
        error(
            StatusCode::BAD_GATEWAY,
            "ReelShort page missing __NEXT_DATA__",
        )
    })?;
    next_data
        .pointer("/props/pageProps")
        .cloned()
        .ok_or_else(|| error(StatusCode::BAD_GATEWAY, "ReelShort pageProps missing"))
}

fn format_book_card(item: &Value, lang: &str) -> Option<Value> {
    let book_id = item
        .get("book_id")
        .or_else(|| item.get("_id"))
        .and_then(Value::as_str)?
        .trim();
    if !valid_book_id(book_id) {
        return None;
    }
    let title = item
        .get("book_title")
        .or_else(|| item.get("title"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or(book_id);
    Some(json!({
        "book_id": book_id,
        "title": title,
        "cover_url": item.get("book_pic").or_else(|| item.get("default_pic")).cloned().unwrap_or(Value::Null),
        "description": item.get("special_desc").cloned().unwrap_or(Value::Null),
        "chapter_count": item.get("chapter_count").cloned().unwrap_or(Value::Null),
        "paid_start": item.get("paid_start").cloned().unwrap_or(Value::Null),
        "read_count": item.get("read_count").cloned().unwrap_or(Value::Null),
        "collect_count": item.get("collect_count").cloned().unwrap_or(Value::Null),
        "tags": item.get("theme").or_else(|| item.get("tag")).cloned().unwrap_or_else(|| json!([])),
        "first_chapter_id": item.get("chapter_id").cloned().unwrap_or(Value::Null),
        "series_endpoint": format!("/api/v1/reelshort/series/{book_id}?language={lang}"),
    }))
}

async fn home(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let url = if prefix.is_empty() {
        format!("{BASE_URL}/")
    } else {
        format!("{BASE_URL}{prefix}")
    };
    let props = fetch_next_page_props(&s, &url).await?;
    let hall = props
        .pointer("/fallback/~1api~1ms~1hall~1webInfo")
        .ok_or_else(|| error(StatusCode::BAD_GATEWAY, "ReelShort hall data missing"))?;

    let banners: Vec<Value> = hall
        .get("banners")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|b| {
                    let book = b.get("jump_param").unwrap_or(b);
                    let book_id = book.get("book_id").and_then(Value::as_str)?;
                    Some(json!({
                        "book_id": book_id,
                        "title": book.get("book_title").or_else(|| b.get("title")).cloned().unwrap_or(Value::Null),
                        "banner_url": b.get("pic").or_else(|| book.get("book_pic")).cloned().unwrap_or(Value::Null),
                        "series_endpoint": format!("/api/v1/reelshort/series/{book_id}?language={lang}"),
                    }))
                })
                .take(limit)
                .collect()
        })
        .unwrap_or_default();

    let shelves: Vec<Value> = hall
        .get("bookShelfList")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|sh| {
                    let items: Vec<Value> = sh
                        .get("books")
                        .and_then(Value::as_array)
                        .map(|books| {
                            books
                                .iter()
                                .filter_map(|b| format_book_card(b, lang))
                                .take(limit)
                                .collect()
                        })
                        .unwrap_or_default();
                    if items.is_empty() {
                        return None;
                    }
                    Some(json!({
                        "name": sh.get("bookshelf_name").cloned().unwrap_or(Value::Null),
                        "total": items.len(),
                        "items": items,
                    }))
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "language": lang,
        "banners": banners,
        "shelves": shelves,
    })))
}

async fn genres(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = if prefix.is_empty() {
        format!("{BASE_URL}/")
    } else {
        format!("{BASE_URL}{prefix}")
    };
    let props = fetch_next_page_props(&s, &url).await?;
    let mut seen = std::collections::BTreeMap::<String, String>::new();
    if let Some(shelves) = props
        .pointer("/fallback/~1api~1ms~1hall~1webInfo/bookShelfList")
        .and_then(Value::as_array)
    {
        for shelf in shelves {
            if let Some(books) = shelf.get("books").and_then(Value::as_array) {
                for book in books {
                    if let Some(tags) = book.get("theme_list").and_then(Value::as_array) {
                        for tag in tags {
                            let Some(name) = tag.get("tag_name").and_then(Value::as_str).map(str::trim) else {
                                continue;
                            };
                            let id = tag
                                .get("tag_id")
                                .and_then(Value::as_str)
                                .unwrap_or("")
                                .trim();
                            if !name.is_empty() {
                                seen.entry(name.to_owned())
                                    .or_insert_with(|| id.to_owned());
                            }
                        }
                    }
                }
            }
        }
    }
    let items: Vec<Value> = seen
        .into_iter()
        .map(|(name, id)| {
            let encoded = url::form_urlencoded::byte_serialize(name.as_bytes()).collect::<String>();
            json!({
                "id": id,
                "name": name,
                "search_endpoint": format!("/api/v1/reelshort/search?q={encoded}&language={lang}&page=1"),
            })
        })
        .collect();

    Ok(Json(json!({
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn search(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let page = p.page.unwrap_or(1).clamp(1, 100);
    let mut url = reqwest::Url::parse(&format!("{BASE_URL}{prefix}/search"))
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "invalid search URL"))?;
    url.query_pairs_mut()
        .append_pair("keywords", query)
        .append_pair("page", &page.to_string());

    let props = fetch_next_page_props(&s, url.as_str()).await?;
    let items: Vec<Value> = props
        .get("books")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "query": query,
        "language": lang,
        "page": props.get("page").cloned().unwrap_or_else(|| json!(page)),
        "total_pages": props.get("totalPage").cloned().unwrap_or_else(|| json!(1)),
        "total": props.get("total").cloned().unwrap_or_else(|| json!(items.len())),
        "items": items,
    })))
}

async fn series(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Path(book_id): Path<String>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_book_id(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid ReelShort book_id (e.g. 6999c2e16563bbaa210e4fad)",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/movie/{book_id}");
    let props = fetch_next_page_props(&s, &url).await?;

    let Some(data) = props.get("data").filter(|v| v.is_object()) else {
        return Err(error(StatusCode::NOT_FOUND, "ReelShort series not found"));
    };

    let real_book_id = data
        .get("book_id")
        .and_then(Value::as_str)
        .unwrap_or(&book_id);
    let paid_start = data
        .get("paid_start")
        .and_then(Value::as_u64)
        .unwrap_or(0);

    let episodes: Vec<Value> = data
        .get("online_base")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .enumerate()
                .map(|(i, ep)| {
                    let ep_num = ep
                        .get("serial_number")
                        .and_then(Value::as_u64)
                        .unwrap_or((i + 1) as u64);
                    let cid = ep.get("chapter_id").and_then(Value::as_str).unwrap_or("");
                    let is_free = paid_start == 0 || ep_num < paid_start;
                    json!({
                        "episode": ep_num,
                        "chapter_id": cid,
                        "is_free": is_free,
                        "like_count": ep.get("like_count").cloned().unwrap_or(Value::Null),
                        "cover_url": ep.get("video_pic").cloned().unwrap_or(Value::Null),
                        "stream_endpoint": format!("/api/v1/reelshort/series/{real_book_id}/episodes/{ep_num}/stream?language={lang}"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let free_count = episodes
        .iter()
        .filter(|e| e.get("is_free").and_then(Value::as_bool).unwrap_or(false))
        .count();

    let recommends: Vec<Value> = props
        .get("recommendBooks")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "book_id": real_book_id,
        "language": lang,
        "title": data.get("book_title").cloned().unwrap_or(Value::Null),
        "cover_url": data.get("book_pic").cloned().unwrap_or(Value::Null),
        "description": data.get("special_desc").cloned().unwrap_or(Value::Null),
        "chapter_count": data.get("total").cloned().unwrap_or_else(|| json!(episodes.len())),
        "paid_start": paid_start,
        "free_episodes": free_count,
        "read_count": data.get("read_count").cloned().unwrap_or(Value::Null),
        "collect_count": data.get("collect_count").cloned().unwrap_or(Value::Null),
        "tags": data.get("tag").cloned().unwrap_or_else(|| json!([])),
        "episodes": episodes,
        "recommends": recommends,
    })))
}

async fn stream(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Path((book_id, episode)): Path<(String, String)>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_book_id(&book_id) || !valid_book_id(&episode) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid book_id or episode",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());

    // Resolve episode number -> chapter_id via /movie/{book_id} when caller passes a numeric episode.
    let (resolved_book_id, ep_num, chapter_id) = if let Ok(num) = episode.parse::<u64>() {
        if num == 0 {
            return Err(error(StatusCode::BAD_REQUEST, "episode must be >= 1"));
        }
        let movie_url = format!("{BASE_URL}{prefix}/movie/{book_id}");
        let movie_props = fetch_next_page_props(&s, &movie_url).await?;
        let data = movie_props
            .get("data")
            .filter(|v| v.is_object())
            .ok_or_else(|| error(StatusCode::NOT_FOUND, "ReelShort series not found"))?;
        let real_id = data
            .get("book_id")
            .and_then(Value::as_str)
            .unwrap_or(&book_id)
            .to_owned();
        let chapters = data
            .get("online_base")
            .and_then(Value::as_array)
            .ok_or_else(|| error(StatusCode::NOT_FOUND, "episodes not found"))?;
        let target = chapters
            .iter()
            .enumerate()
            .find(|(i, ep)| {
                ep.get("serial_number")
                    .and_then(Value::as_u64)
                    .unwrap_or((i + 1) as u64)
                    == num
            })
            .map(|(_, ep)| ep)
            .ok_or_else(|| error(StatusCode::NOT_FOUND, "episode not found"))?;
        let cid = target
            .get("chapter_id")
            .and_then(Value::as_str)
            .ok_or_else(|| error(StatusCode::NOT_FOUND, "chapter_id missing"))?
            .to_owned();
        (real_id, num, cid)
    } else {
        (book_id.clone(), 1, episode.clone())
    };

    let ep_url = format!(
        "{BASE_URL}{prefix}/episodes/episode-{ep_num}-x-{resolved_book_id}-{chapter_id}"
    );
    let ep_props = fetch_next_page_props(&s, &ep_url).await?;
    let data = ep_props
        .get("data")
        .filter(|v| v.is_object())
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "episode data not found"))?;

    let hls_url = data
        .get("video_url")
        .and_then(Value::as_str)
        .filter(|u| u.starts_with("https://"));

    let Some(hls_url) = hls_url else {
        return Err(error(
            StatusCode::FORBIDDEN,
            "episode is locked or has no public video stream",
        ));
    };

    Ok(Json(json!({
        "book_id": resolved_book_id,
        "language": lang,
        "title": data.get("book_title").cloned().unwrap_or(Value::Null),
        "episode": data.get("serial_number").cloned().unwrap_or_else(|| json!(ep_num)),
        "chapter_id": chapter_id,
        "duration": data.get("duration").cloned().unwrap_or(Value::Null),
        "cover_url": data.get("video_pic").cloned().unwrap_or(Value::Null),
        "hls_url": hls_url,
        "qualities": data.get("MultiBit").cloned().unwrap_or_else(|| json!([])),
    })))
}

async fn details_query(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Query(p): Query<DetailQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    series(
        State(s),
        headers,
        Path(p.book_id),
        Query(LangQuery {
            language: p.language,
            limit: None,
        }),
    )
    .await
}

async fn stream_query(
    State(s): State<ReelShortState>,
    headers: HeaderMap,
    Query(p): Query<EpisodeQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    stream(
        State(s),
        headers,
        Path((p.book_id, p.episode)),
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
    let state = ReelShortState {
        http,
        token,
        db,
        policy,
    };
    Router::new()
        .route("/api/v1/reelshort/home", get(home))
        .route("/api/v1/reelshort/foryou", get(home))
        .route("/api/v1/reelshort/genres", get(genres))
        .route("/api/v1/reelshort/search", get(search))
        .route("/api/v1/reelshort/detail", get(details_query))
        .route("/api/v1/reelshort/get-episode", get(stream_query))
        .route("/api/v1/reelshort/series/{book_id}", get(series))
        .route(
            "/api/v1/reelshort/series/{book_id}/episodes/{episode}/stream",
            get(stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_next_data, locale_prefix, valid_book_id};

    #[test]
    fn normalizes_reelshort_locales() {
        assert_eq!(locale_prefix(Some("id")), ("/id", "id"));
        assert_eq!(locale_prefix(Some("en")), ("", "en"));
        assert_eq!(locale_prefix(None), ("/id", "id"));
    }

    #[test]
    fn validates_reelshort_book_ids() {
        assert!(valid_book_id("6999c2e16563bbaa210e4fad"));
        assert!(!valid_book_id(""));
        assert!(!valid_book_id("bad/id"));
    }

    #[test]
    fn extracts_next_data_json() {
        let html = r#"<html><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"locale":"id"}}}</script></body></html>"#;
        let v = extract_next_data(html).expect("valid next data");
        assert_eq!(v["props"]["pageProps"]["locale"], "id");
    }
}
