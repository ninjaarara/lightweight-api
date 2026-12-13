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

const BASE_URL: &str = "https://www.dramaboxapp.com";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct DramaBoxState {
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
    genre_id: Option<u32>,
    page: Option<u32>,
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
    state: &DramaBoxState,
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

/// Normalize caller language into DramaBox URL locale prefix.
/// DramaBox uses `/in` for Indonesian and `/` (no prefix) for English.
fn locale_prefix(language: Option<&str>) -> (&'static str, &'static str) {
    match language
        .map(str::trim)
        .unwrap_or("id")
        .to_ascii_lowercase()
        .as_str()
    {
        "id" | "in" => ("/in", "id"),
        "en" => ("", "en"),
        "es" => ("/es", "es"),
        "pt" => ("/pt", "pt"),
        "ja" => ("/ja", "ja"),
        "ko" => ("/ko", "ko"),
        "th" => ("/th", "th"),
        "fr" => ("/fr", "fr"),
        "de" => ("/de", "de"),
        "zh" | "zh-cn" | "zhhans" => ("/zhHans", "zhHans"),
        _ => ("/in", "id"),
    }
}

fn valid_book_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_digit())
}

fn extract_next_data(html: &str) -> Option<Value> {
    let marker = r#"<script id="__NEXT_DATA__" type="application/json">"#;
    let start = html.find(marker)? + marker.len();
    let end = html[start..].find("</script>")? + start;
    serde_json::from_str(&html[start..end]).ok()
}

async fn fetch_next_page_props(
    s: &DramaBoxState,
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
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "DramaBox upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "DramaBox resource not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "DramaBox upstream returned an error",
        ));
    }
    let mut bytes = Vec::new();
    let max_bytes = 6 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "failed reading DramaBox response"))?
    {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "DramaBox response exceeded size limit",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    let html = String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid UTF-8 from DramaBox"))?;
    let next_data = extract_next_data(&html).ok_or_else(|| {
        error(
            StatusCode::BAD_GATEWAY,
            "DramaBox page missing __NEXT_DATA__",
        )
    })?;
    next_data
        .pointer("/props/pageProps")
        .cloned()
        .ok_or_else(|| error(StatusCode::BAD_GATEWAY, "DramaBox pageProps missing"))
}

fn format_book_card(item: &Value, lang: &str) -> Option<Value> {
    let book_id = item
        .get("bookId")
        .and_then(|v| {
            v.as_str()
                .map(str::to_owned)
                .or_else(|| v.as_i64().map(|n| n.to_string()))
        })?;
    if !valid_book_id(&book_id) {
        return None;
    }
    let title = item
        .get("bookName")
        .or_else(|| item.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or(&book_id);
    Some(json!({
        "book_id": book_id,
        "title": title,
        "cover_url": item.get("cover").cloned().unwrap_or(Value::Null),
        "description": item.get("introduction").cloned().unwrap_or(Value::Null),
        "chapter_count": item.get("chapterCount").cloned().unwrap_or(Value::Null),
        "view_count": item.get("viewCount").cloned().unwrap_or(Value::Null),
        "view_count_display": item.get("viewCountDisplay").cloned().unwrap_or(Value::Null),
        "rating": item.get("ratings").cloned().unwrap_or(Value::Null),
        "tags": item.get("tags").cloned().unwrap_or_else(|| json!([])),
        "genres": item.get("typeTwoNames").cloned().unwrap_or_else(|| json!([])),
        "status": item.get("lastUpdateTimeDisplay").cloned().unwrap_or(Value::Null),
        "series_endpoint": format!("/api/v1/dramabox/series/{book_id}?language={lang}"),
    }))
}

async fn home(
    State(s): State<DramaBoxState>,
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

    let featured: Vec<Value> = props
        .get("bigList")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .take(limit)
                .collect()
        })
        .unwrap_or_default();

    let sections: Vec<Value> = props
        .get("smallData")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|sec| {
                    let items: Vec<Value> = sec
                        .get("items")
                        .and_then(Value::as_array)
                        .map(|list| {
                            list.iter()
                                .filter_map(|item| format_book_card(item, lang))
                                .take(limit)
                                .collect()
                        })
                        .unwrap_or_default();
                    json!({
                        "id": sec.get("id").cloned().unwrap_or(Value::Null),
                        "name": sec.get("name").cloned().unwrap_or(Value::Null),
                        "total": items.len(),
                        "items": items,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "language": lang,
        "featured": featured,
        "sections": sections,
    })))
}

async fn genres(
    State(s): State<DramaBoxState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/browse");
    let props = fetch_next_page_props(&s, &url).await?;

    let items: Vec<Value> = props
        .get("types")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|t| {
                    let id = t.get("id").and_then(Value::as_u64).unwrap_or(0);
                    json!({
                        "id": id,
                        "name": t.get("name").cloned().unwrap_or(Value::Null),
                        "slug": t.get("replaceName").cloned().unwrap_or(Value::Null),
                        "catalog_endpoint": format!("/api/v1/dramabox/catalog?language={lang}&genre_id={id}&page=1"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "language": lang,
        "total": items.len(),
        "items": items,
    })))
}

async fn catalog(
    State(s): State<DramaBoxState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let genre_id = p.genre_id.unwrap_or(0);
    let page = p.page.unwrap_or(1).clamp(1, 500);
    let url = if genre_id == 0 && page == 1 {
        format!("{BASE_URL}{prefix}/browse")
    } else if page == 1 {
        format!("{BASE_URL}{prefix}/browse/{genre_id}")
    } else {
        format!("{BASE_URL}{prefix}/browse/{genre_id}/{page}")
    };
    let props = fetch_next_page_props(&s, &url).await?;

    let items: Vec<Value> = props
        .get("bookList")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "language": lang,
        "genre_id": props.get("typeTwoId").cloned().unwrap_or_else(|| json!(genre_id)),
        "genre_name": props.get("typeTwoName").cloned().unwrap_or(Value::Null),
        "page": props.get("pageNo").cloned().unwrap_or_else(|| json!(page)),
        "total_pages": props.get("pages").cloned().unwrap_or_else(|| json!(1)),
        "total": items.len(),
        "items": items,
    })))
}

async fn search(
    State(s): State<DramaBoxState>,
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
        .append_pair("searchValue", query)
        .append_pair("page", &page.to_string());

    let props = fetch_next_page_props(&s, url.as_str()).await?;
    let items: Vec<Value> = props
        .get("bookList")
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
        "page": props.get("pageNo").cloned().unwrap_or_else(|| json!(page)),
        "total_pages": props.get("totalPage").cloned().unwrap_or_else(|| json!(1)),
        "total": props.get("totalNum").cloned().unwrap_or_else(|| json!(items.len())),
        "items": items,
    })))
}

async fn series(
    State(s): State<DramaBoxState>,
    headers: HeaderMap,
    Path(book_id): Path<String>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_book_id(&book_id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "book_id must be a numeric DramaBox ID (e.g. 41000119953)",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/film/{book_id}");
    let props = fetch_next_page_props(&s, &url).await?;

    let Some(info) = props.get("bookInfo").filter(|v| v.is_object()) else {
        return Err(error(StatusCode::NOT_FOUND, "DramaBox series not found"));
    };

    let episodes: Vec<Value> = props
        .get("chapterList")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .enumerate()
                .map(|(i, ep)| {
                    let ep_num = ep
                        .get("index")
                        .and_then(Value::as_u64)
                        .map(|n| n + 1)
                        .unwrap_or((i + 1) as u64);
                    let unlock = ep.get("unlock").and_then(Value::as_bool).unwrap_or(false);
                    let mp4 = ep
                        .get("mp4")
                        .and_then(Value::as_str)
                        .filter(|u| !u.is_empty());
                    json!({
                        "episode": ep_num,
                        "chapter_id": ep.get("id").cloned().unwrap_or(Value::Null),
                        "name": ep.get("name").cloned().unwrap_or_else(|| json!(format!("Episode {ep_num}"))),
                        "unlock": unlock,
                        "cover_url": ep.get("cover").cloned().unwrap_or(Value::Null),
                        "video_url": mp4,
                        "stream_endpoint": format!("/api/v1/dramabox/series/{book_id}/episodes/{ep_num}/stream?language={lang}"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let unlocked_count = episodes
        .iter()
        .filter(|e| e.get("unlock").and_then(Value::as_bool).unwrap_or(false))
        .count();

    let recommends: Vec<Value> = props
        .get("recommends")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "book_id": book_id,
        "language": lang,
        "title": info.get("bookName").cloned().unwrap_or(Value::Null),
        "cover_url": info.get("cover").cloned().unwrap_or(Value::Null),
        "description": info.get("introduction").cloned().unwrap_or(Value::Null),
        "chapter_count": info.get("chapterCount").cloned().unwrap_or_else(|| json!(episodes.len())),
        "unlocked_episodes": unlocked_count,
        "view_count": info.get("viewCount").cloned().unwrap_or(Value::Null),
        "follow_count": info.get("followCount").cloned().unwrap_or(Value::Null),
        "tags": info.get("tags").cloned().unwrap_or_else(|| json!([])),
        "genres": info.get("typeTwoNames").cloned().unwrap_or_else(|| json!([])),
        "available_languages": props.get("languages").cloned().unwrap_or_else(|| json!([])),
        "episodes": episodes,
        "recommends": recommends,
    })))
}

async fn stream(
    State(s): State<DramaBoxState>,
    headers: HeaderMap,
    Path((book_id, episode)): Path<(String, u64)>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_book_id(&book_id) || episode == 0 {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid book_id or episode number",
        ));
    }
    let (prefix, lang) = locale_prefix(p.language.as_deref());
    let url = format!("{BASE_URL}{prefix}/film/{book_id}");
    let props = fetch_next_page_props(&s, &url).await?;

    let title = props
        .pointer("/bookInfo/bookName")
        .cloned()
        .unwrap_or(Value::Null);
    let chapters = props
        .get("chapterList")
        .and_then(Value::as_array)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "episodes not found"))?;

    let target = chapters
        .iter()
        .enumerate()
        .find(|(i, ep)| {
            let num = ep
                .get("index")
                .and_then(Value::as_u64)
                .map(|n| n + 1)
                .unwrap_or((i + 1) as u64);
            num == episode
        })
        .map(|(_, ep)| ep)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "episode not found"))?;

    let unlock = target
        .get("unlock")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let video_url = target
        .get("mp4")
        .and_then(Value::as_str)
        .filter(|u| u.starts_with("https://"));

    let Some(video_url) = video_url else {
        return Err(error(
            StatusCode::FORBIDDEN,
            "episode is locked or has no public video stream",
        ));
    };

    Ok(Json(json!({
        "book_id": book_id,
        "language": lang,
        "title": title,
        "episode": episode,
        "chapter_id": target.get("id").cloned().unwrap_or(Value::Null),
        "unlock": unlock,
        "video_url": video_url,
    })))
}

async fn dubindo(
    State(s): State<DramaBoxState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    search(
        State(s),
        headers,
        Query(SearchQuery {
            q: "Sulih Suara".to_owned(),
            language: Some(p.language.unwrap_or_else(|| "id".to_owned())),
            page: p.page,
        }),
    )
    .await
}

async fn details_query(
    State(s): State<DramaBoxState>,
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
    State(s): State<DramaBoxState>,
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
    let state = DramaBoxState {
        http,
        token,
        db,
        policy,
    };
    Router::new()
        .route("/api/v1/dramabox/home", get(home))
        .route("/api/v1/dramabox/foryou", get(home))
        .route("/api/v1/dramabox/dubindo", get(dubindo))
        .route("/api/v1/dramabox/latest", get(catalog))
        .route("/api/v1/dramabox/genres", get(genres))
        .route("/api/v1/dramabox/catalog", get(catalog))
        .route("/api/v1/dramabox/search", get(search))
        .route("/api/v1/dramabox/detail", get(details_query))
        .route("/api/v1/dramabox/get-episode", get(stream_query))
        .route("/api/v1/dramabox/series/{book_id}", get(series))
        .route(
            "/api/v1/dramabox/series/{book_id}/episodes/{episode}/stream",
            get(stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_next_data, locale_prefix, valid_book_id};

    #[test]
    fn normalizes_dramabox_locales() {
        assert_eq!(locale_prefix(Some("id")), ("/in", "id"));
        assert_eq!(locale_prefix(Some("in")), ("/in", "id"));
        assert_eq!(locale_prefix(Some("en")), ("", "en"));
        assert_eq!(locale_prefix(None), ("/in", "id"));
    }

    #[test]
    fn validates_numeric_book_ids() {
        assert!(valid_book_id("41000119953"));
        assert!(!valid_book_id(""));
        assert!(!valid_book_id("abc-123"));
    }

    #[test]
    fn extracts_next_data_json() {
        let html = r#"<html><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"locale":"in"}}}</script></body></html>"#;
        let v = extract_next_data(html).expect("valid next data");
        assert_eq!(v["props"]["pageProps"]["locale"], "in");
    }
}
