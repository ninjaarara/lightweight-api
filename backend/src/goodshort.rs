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

const BASE_URL: &str = "https://www.goodshort.com";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct GoodShortState {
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
    page: Option<u32>,
    limit: Option<u32>,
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
    state: &GoodShortState,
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

/// Normalize caller language into `(cookie_lang, home_prefix, hwyc_enum, default_genre_slug)`.
fn lang_config(language: Option<&str>) -> (&'static str, &'static str, &'static str, &'static str) {
    match language
        .map(str::trim)
        .unwrap_or("id")
        .to_ascii_lowercase()
        .as_str()
    {
        "id" | "in" => ("id", "/id", "BAHASA_INDONESIA", "lakon"),
        "en" => ("en", "", "ENGLISH", "dramas"),
        "es" => ("es", "/es", "SPANISH", "dramas"),
        "pt" => ("pt", "/pt", "PORTUGUESE", "dramas"),
        "ja" => ("ja", "/ja", "JAPANESE", "dramas"),
        "ko" => ("ko", "/ko", "KOREAN", "dramas"),
        "th" => ("th", "/th", "THAI", "dramas"),
        "fr" => ("fr", "/fr", "FRENCH", "dramas"),
        "de" => ("de", "/de", "DEUTSCH", "dramas"),
        "ar" => ("ar", "/ar", "ARAB", "dramas"),
        "zh" | "zh-tw" | "zh-cn" => ("zh-TW", "/zh-TW", "TRADITIONAL_CHINESE", "dramas"),
        _ => ("id", "/id", "BAHASA_INDONESIA", "lakon"),
    }
}

fn valid_slug(slug: &str) -> bool {
    !slug.is_empty()
        && slug.len() <= 220
        && slug
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn extract_initial_state(html: &str) -> Option<Value> {
    let marker = "__INITIAL_STATE__=";
    let pos = html.find(marker)? + marker.len();
    let after = &html[pos..];
    let end = after
        .find(";(function()")
        .or_else(|| after.find("</script>"))?;
    let raw = after[..end].trim().trim_end_matches(';');
    serde_json::from_str(raw).ok()
}

async fn fetch_initial_state(
    s: &GoodShortState,
    url: &str,
    cookie_lang: &str,
) -> Result<Value, (StatusCode, Json<Value>)> {
    let mut response = s
        .http
        .get(url)
        .header("User-Agent", UA)
        .header("Accept", "text/html,application/xhtml+xml")
        .header("Cookie", format!("currentLanguage={cookie_lang}"))
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "GoodShort upstream unavailable"))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(error(StatusCode::NOT_FOUND, "GoodShort resource not found"));
    }
    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "GoodShort upstream returned an error",
        ));
    }
    let mut bytes = Vec::new();
    let max_bytes = 6 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "failed reading GoodShort response"))?
    {
        if bytes.len() + chunk.len() > max_bytes {
            return Err(error(
                StatusCode::BAD_GATEWAY,
                "GoodShort response exceeded size limit",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    let html = String::from_utf8(bytes)
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid UTF-8 from GoodShort"))?;
    extract_initial_state(&html).ok_or_else(|| {
        error(
            StatusCode::BAD_GATEWAY,
            "GoodShort page missing __INITIAL_STATE__",
        )
    })
}

fn format_book_card(item: &Value, lang: &str) -> Option<Value> {
    let slug = item
        .get("bookResourceUrl")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            item.get("bookId")
                .or_else(|| item.get("action"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })?;
    let book_id = item
        .get("bookId")
        .or_else(|| item.get("action"))
        .and_then(|v| {
            v.as_str()
                .map(str::to_owned)
                .or_else(|| v.as_i64().map(|n| n.to_string()))
        });
    let title = item
        .get("bookName")
        .or_else(|| item.get("seoBookName"))
        .or_else(|| item.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or(slug);
    let cover = item
        .get("cover")
        .or_else(|| item.get("bannerUrl"))
        .or_else(|| item.get("cover2"))
        .cloned()
        .unwrap_or(Value::Null);
    Some(json!({
        "book_id": book_id,
        "slug": slug,
        "title": title,
        "cover_url": cover,
        "description": item.get("introduction").cloned().unwrap_or(Value::Null),
        "chapter_count": item.get("chapterCount").cloned().unwrap_or(Value::Null),
        "view_count": item.get("viewCount").cloned().unwrap_or(Value::Null),
        "view_count_display": item.get("viewCountDisplay").cloned().unwrap_or(Value::Null),
        "labels": item.get("labels").cloned().unwrap_or_else(|| json!([])),
        "genres": item.get("typeTwoNames").cloned().unwrap_or_else(|| json!([])),
        "status": item.get("writeStatusDisplay").or_else(|| item.get("lastUpdateTimeDisplay")).cloned().unwrap_or(Value::Null),
        "series_endpoint": format!("/api/v1/goodshort/series/{slug}?language={lang}"),
    }))
}

async fn home(
    State(s): State<GoodShortState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (lang, prefix, _, _) = lang_config(p.language.as_deref());
    let limit = p.limit.unwrap_or(20).clamp(1, 50);
    let url = if prefix.is_empty() {
        format!("{BASE_URL}/")
    } else {
        format!("{BASE_URL}{prefix}")
    };
    let state = fetch_initial_state(&s, &url, lang).await?;

    let sections: Vec<Value> = state
        .pointer("/HomeModule/bookList")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|sec| {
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
                    if items.is_empty() {
                        return None;
                    }
                    Some(json!({
                        "name": sec.get("name").cloned().unwrap_or(Value::Null),
                        "total": items.len(),
                        "items": items,
                    }))
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "language": lang,
        "sections": sections,
    })))
}

async fn genres(
    State(s): State<GoodShortState>,
    headers: HeaderMap,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (lang, _, _, default_genre) = lang_config(p.language.as_deref());
    let url = format!("{BASE_URL}/dramas/{default_genre}");
    let state = fetch_initial_state(&s, &url, lang).await?;

    let items: Vec<Value> = state
        .pointer("/Browse/bookTypes")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|t| {
                    let slug = t
                        .get("typeTwoResourceUrl")
                        .and_then(Value::as_str)
                        .unwrap_or(default_genre);
                    json!({
                        "id": t.get("id").cloned().unwrap_or(Value::Null),
                        "name": t.get("name").cloned().unwrap_or(Value::Null),
                        "slug": slug,
                        "catalog_endpoint": format!("/api/v1/goodshort/catalog?language={lang}&genre={slug}&page=1"),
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
    State(s): State<GoodShortState>,
    headers: HeaderMap,
    Query(p): Query<CatalogQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let (lang, _, _, default_genre) = lang_config(p.language.as_deref());
    let page = p.page.unwrap_or(1).clamp(1, 200);
    let genre = p
        .genre
        .as_deref()
        .map(str::trim)
        .filter(|g| !g.is_empty())
        .unwrap_or(default_genre);
    if !valid_slug(genre) {
        return Err(error(StatusCode::BAD_REQUEST, "invalid genre slug"));
    }
    let url = if page == 1 {
        format!("{BASE_URL}/dramas/{genre}")
    } else {
        format!("{BASE_URL}/dramas/{genre}?page={page}")
    };
    let state = fetch_initial_state(&s, &url, lang).await?;

    let items: Vec<Value> = state
        .pointer("/Browse/bookList")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "language": lang,
        "genre": genre,
        "page": page,
        "total_pages": state.pointer("/Browse/totalPage").cloned().unwrap_or_else(|| json!(1)),
        "total": state.pointer("/Browse/total").cloned().unwrap_or_else(|| json!(items.len())),
        "items": items,
    })))
}

async fn search(
    State(s): State<GoodShortState>,
    headers: HeaderMap,
    Query(p): Query<SearchQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    let query = p.q.trim();
    if query.is_empty() || query.len() > 120 {
        return Err(error(StatusCode::BAD_REQUEST, "q must be 1-120 characters"));
    }
    let (lang, _, hwyc_lang, _) = lang_config(p.language.as_deref());
    let page = p.page.unwrap_or(1).clamp(1, 100);
    let limit = p.limit.unwrap_or(12).clamp(1, 30);

    let response = s
        .http
        .post(format!("{BASE_URL}/hwycreels/book/search/seo"))
        .header("User-Agent", UA)
        .json(&json!({
            "keyword": query,
            "pageNo": page,
            "pageSize": limit,
            "language": hwyc_lang,
        }))
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "GoodShort search API unavailable"))?;

    if !response.status().is_success() {
        return Err(error(
            StatusCode::BAD_GATEWAY,
            "GoodShort search API returned an error",
        ));
    }
    let payload: Value = response
        .json()
        .await
        .map_err(|_| error(StatusCode::BAD_GATEWAY, "invalid JSON from GoodShort search"))?;

    let items: Vec<Value> = payload
        .pointer("/data/page/records")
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
        "page": payload.pointer("/data/page/current").cloned().unwrap_or_else(|| json!(page)),
        "total_pages": payload.pointer("/data/page/pages").cloned().unwrap_or_else(|| json!(1)),
        "total": payload.pointer("/data/page/total").cloned().unwrap_or_else(|| json!(items.len())),
        "items": items,
    })))
}

async fn series(
    State(s): State<GoodShortState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid GoodShort drama slug (e.g. aku-bukan-putri-cadangan-31001960915)",
        ));
    }
    let (lang, _, _, _) = lang_config(p.language.as_deref());
    let url = format!("{BASE_URL}/drama/{slug}");
    let state = fetch_initial_state(&s, &url, lang).await?;

    let Some(book) = state
        .pointer("/BookInfoModule/book")
        .filter(|v| v.is_object() && v.get("bookId").is_some())
    else {
        return Err(error(StatusCode::NOT_FOUND, "GoodShort series not found"));
    };

    let episodes: Vec<Value> = state
        .pointer("/BookInfoModule/chapterVoList")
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
                    let hls_url = ep
                        .get("m3u8Path")
                        .and_then(Value::as_str)
                        .filter(|u| u.starts_with("https://"));
                    let price = ep.get("price").and_then(Value::as_i64).unwrap_or(0);
                    json!({
                        "episode": ep_num,
                        "chapter_id": ep.get("id").cloned().unwrap_or(Value::Null),
                        "name": ep.get("chapterName").cloned().unwrap_or_else(|| json!(format!("{ep_num:03}"))),
                        "is_free": price == 0 && hls_url.is_some(),
                        "price": price,
                        "duration": ep.get("playTime").cloned().unwrap_or(Value::Null),
                        "cover_url": ep.get("image").cloned().unwrap_or(Value::Null),
                        "hls_url": hls_url,
                        "stream_endpoint": format!("/api/v1/goodshort/series/{slug}/episodes/{ep_num}/stream?language={lang}"),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let free_count = episodes
        .iter()
        .filter(|e| e.get("is_free").and_then(Value::as_bool).unwrap_or(false))
        .count();

    let recommends: Vec<Value> = state
        .pointer("/BookInfoModule/guessLike")
        .or_else(|| state.pointer("/BookInfoModule/recommends"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|item| format_book_card(item, lang))
                .take(12)
                .collect()
        })
        .unwrap_or_default();

    Ok(Json(json!({
        "book_id": book.get("bookId").cloned().unwrap_or(Value::Null),
        "slug": slug,
        "language": lang,
        "title": book.get("bookName").cloned().unwrap_or(Value::Null),
        "cover_url": book.get("cover").cloned().unwrap_or(Value::Null),
        "description": book.get("introduction").cloned().unwrap_or(Value::Null),
        "chapter_count": book.get("chapterCount").cloned().unwrap_or_else(|| json!(episodes.len())),
        "free_episodes": free_count,
        "view_count": book.get("viewCount").cloned().unwrap_or(Value::Null),
        "labels": book.get("labels").cloned().unwrap_or_else(|| json!([])),
        "genres": book.get("typeTwoNames").cloned().unwrap_or_else(|| json!([])),
        "episodes": episodes,
        "recommends": recommends,
    })))
}

async fn stream(
    State(s): State<GoodShortState>,
    headers: HeaderMap,
    Path((slug, episode)): Path<(String, u64)>,
    Query(p): Query<LangQuery>,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    check_auth(&headers, &s).await?;
    if !valid_slug(&slug) || episode == 0 {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "invalid GoodShort slug or episode number",
        ));
    }
    let (lang, _, _, _) = lang_config(p.language.as_deref());
    let url = format!("{BASE_URL}/drama/{slug}");
    let state = fetch_initial_state(&s, &url, lang).await?;

    let title = state
        .pointer("/BookInfoModule/book/bookName")
        .cloned()
        .unwrap_or(Value::Null);
    let chapters = state
        .pointer("/BookInfoModule/chapterVoList")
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

    let hls_url = target
        .get("m3u8Path")
        .and_then(Value::as_str)
        .filter(|u| u.starts_with("https://"));

    let Some(hls_url) = hls_url else {
        return Err(error(
            StatusCode::FORBIDDEN,
            "episode is locked or has no public HLS stream",
        ));
    };

    Ok(Json(json!({
        "slug": slug,
        "language": lang,
        "title": title,
        "episode": episode,
        "chapter_id": target.get("id").cloned().unwrap_or(Value::Null),
        "duration": target.get("playTime").cloned().unwrap_or(Value::Null),
        "price": target.get("price").cloned().unwrap_or_else(|| json!(0)),
        "cover_url": target.get("image").cloned().unwrap_or(Value::Null),
        "hls_url": hls_url,
    })))
}

async fn details_query(
    State(s): State<GoodShortState>,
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
    State(s): State<GoodShortState>,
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
    let state = GoodShortState {
        http,
        token,
        db,
        policy,
    };
    Router::new()
        .route("/api/v1/goodshort/home", get(home))
        .route("/api/v1/goodshort/foryou", get(home))
        .route("/api/v1/goodshort/latest", get(catalog))
        .route("/api/v1/goodshort/genres", get(genres))
        .route("/api/v1/goodshort/catalog", get(catalog))
        .route("/api/v1/goodshort/search", get(search))
        .route("/api/v1/goodshort/detail", get(details_query))
        .route("/api/v1/goodshort/get-episode", get(stream_query))
        .route("/api/v1/goodshort/series/{slug}", get(series))
        .route(
            "/api/v1/goodshort/series/{slug}/episodes/{episode}/stream",
            get(stream),
        )
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::{extract_initial_state, lang_config, valid_slug};

    #[test]
    fn normalizes_goodshort_languages() {
        assert_eq!(lang_config(Some("id")), ("id", "/id", "BAHASA_INDONESIA", "lakon"));
        assert_eq!(lang_config(Some("en")), ("en", "", "ENGLISH", "dramas"));
    }

    #[test]
    fn extracts_initial_state_json() {
        let html = r#"<script>window.__INITIAL_STATE__={"HomeModule":{"language":"id"}};(function(){})()</script>"#;
        let v = extract_initial_state(html).expect("valid initial state");
        assert_eq!(v["HomeModule"]["language"], "id");
        assert!(valid_slug("aku-bukan-putri-cadangan-31001960915"));
    }
}
