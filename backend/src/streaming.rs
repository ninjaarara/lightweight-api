use crate::api_keys::ApiKeyPolicy;
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    routing::get,
};
use reqwest::Client;
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{
    collections::HashMap,
    sync::Arc,
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;
use tokio::sync::Mutex;
#[derive(Clone)]
struct StreamingState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
    base: String,
    cache: Arc<Mutex<HashMap<String, (Instant, Value)>>>,
}
type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;
pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let state = StreamingState {
        http: Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .expect("streaming client"),
        cache: Arc::new(Mutex::new(HashMap::new())),
        token,
        db,
        policy,
        base: std::env::var("STREAMING_BASE_URL")
            .unwrap_or_else(|_| "http://127.0.0.1:3000".into())
            .trim_end_matches('/')
            .into(),
    };
    Router::new()
        .route("/api/v1/streaming/search", get(search))
        .route("/api/v1/streaming/trending", get(trending))
        .route("/api/v1/streaming/sources", get(sources))
        .route("/api/v1/streaming/movie/{id}", get(movie))
        .route("/api/v1/streaming/movie/{id}/stream", get(movie_stream))
        .route("/api/v1/streaming/tv/{id}", get(tv))
        .route("/api/v1/streaming/tv/{id}/season/{season}", get(season))
        .route(
            "/api/v1/streaming/tv/{id}/season/{season}/episode/{episode}/stream",
            get(tv_stream),
        )
        .with_state(state)
        .layer(tower_http::compression::CompressionLayer::new())
}
fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

async fn authorize(headers: &HeaderMap, state: &StreamingState) -> ApiResult<()> {
    let required = state.policy.required(&state.db).await.map_err(|_| {
        err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "security policy unavailable",
        )
    })?;
    if !required {
        return Ok(());
    }
    let presented = headers
        .get(AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .unwrap_or("");
    if presented.is_empty() {
        return Err(err(StatusCode::UNAUTHORIZED, "missing bearer token"));
    }
    if presented.as_bytes().ct_eq(state.token.as_bytes()).into() {
        return Ok(());
    }
    let hash = crate::auth::digest(presented);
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
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "auth check failed"))?;
    if valid {
        Ok(())
    } else {
        Err(err(StatusCode::UNAUTHORIZED, "invalid api key"))
    }
}

fn normalize_metadata(path: &str, data: &mut Value) {
    fn normalize(item: &mut Value, default_kind: Option<&str>) {
        let Some(obj) = item.as_object_mut() else {
            return;
        };
        let kind = obj
            .get("media_type")
            .and_then(Value::as_str)
            .or(default_kind)
            .map(str::to_owned);
        if let Some(kind) = kind {
            obj.insert("type".into(), json!(kind));
        }
        if !obj.contains_key("title") {
            if let Some(name) = obj.get("name").cloned() {
                obj.insert("title".into(), name);
            }
        }
        if let Some(date) = obj
            .get("release_date")
            .or_else(|| obj.get("first_air_date"))
            .and_then(Value::as_str)
        {
            if let Ok(year) = date.get(..4).unwrap_or("").parse::<u32>() {
                obj.insert("year".into(), json!(year));
            }
        }
        for (source, target) in [("poster_path", "poster"), ("backdrop_path", "backdrop")] {
            if let Some(path) = obj.get(source).and_then(Value::as_str) {
                obj.insert(
                    target.into(),
                    json!(format!("https://image.tmdb.org/t/p/original{path}")),
                );
            }
        }
        if let Some(rating) = obj.get("vote_average").cloned() {
            obj.insert("rating".into(), rating);
        }
    }
    let default_kind = if path.starts_with("/api/movie/") || path.starts_with("/api/search/movie") {
        Some("movie")
    } else if path.starts_with("/api/tv/") || path.starts_with("/api/search/tv") {
        Some("tv")
    } else {
        None
    };
    if path.starts_with("/api/search/") || path.starts_with("/api/trending/") {
        if let Some(items) = data.get_mut("results").and_then(Value::as_array_mut) {
            for item in items {
                normalize(item, default_kind);
            }
        }
    } else if path.starts_with("/api/movie/")
        || (path.starts_with("/api/tv/") && !path.contains("/season/"))
    {
        normalize(data, default_kind);
    }
}

async fn fetch(
    s: &StreamingState,
    path: &str,
    params: &[(&str, String)],
) -> ApiResult<Json<Value>> {
    let key = format!("{path}{params:?}");
    let ttl = if path.starts_with("/api/stream/") {
        0
    } else if path.starts_with("/api/search/") {
        300
    } else if path.starts_with("/api/trending/") {
        900
    } else {
        3600
    };
    if ttl > 0 {
        if let Some((expires, value)) = s.cache.lock().await.get(&key) {
            if *expires > Instant::now() {
                return Ok(Json(json!({"success":true,"data":value})));
            }
        }
    }
    let response = s
        .http
        .get(format!("{}{}", s.base, path))
        .query(params)
        .send()
        .await
        .map_err(|_| err(StatusCode::BAD_GATEWAY, "streaming engine unavailable"))?;
    let status = response.status();
    let mut data: Value = response
        .json()
        .await
        .map_err(|_| err(StatusCode::BAD_GATEWAY, "invalid streaming engine response"))?;
    if !status.is_success() {
        return Err(err(status, "streaming engine request failed"));
    }
    normalize_metadata(path, &mut data);
    if !path.starts_with("/api/stream/") && path != "/api/sources" {
        crate::media::rewrite_media(&mut data);
    }
    if path == "/api/sources" {
        let count = data
            .as_object()
            .map(|obj| {
                obj.values()
                    .filter_map(Value::as_array)
                    .map(Vec::len)
                    .sum::<usize>()
            })
            .unwrap_or(0);
        data = json!({"sources": (1..=count).map(|i| json!({"name":format!("Source {i}")})).collect::<Vec<_>>()});
    }
    if path.starts_with("/api/stream/") {
        if let Some(subtitles) = data.get_mut("subtitles").and_then(Value::as_array_mut) {
            let mut output = Vec::with_capacity(subtitles.len());
            for item in subtitles.iter() {
                let Some(url) = item.get("url").and_then(Value::as_str) else {
                    continue;
                };
                let language = item
                    .get("language")
                    .and_then(Value::as_str)
                    .unwrap_or("und");
                let label = item
                    .get("label")
                    .and_then(Value::as_str)
                    .unwrap_or(language);
                let encoding = item
                    .get("encoding")
                    .and_then(Value::as_str)
                    .unwrap_or("UTF-8");
                let token = crate::media::subtitle_media_url(url, encoding).map_err(|_| {
                    err(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "media token capacity exhausted",
                    )
                })?;
                output.push(
                    json!({"language": language, "label": label, "format": "vtt", "url": token, "releases": item.get("releases").cloned().unwrap_or_else(|| json!([])), "fps": item.get("fps").cloned().unwrap_or(Value::Null)}),
                );
            }
            *subtitles = output;
        }
        let shared_subtitles = data.get("subtitles").cloned().unwrap_or_else(|| json!([]));
        let subtitle_status = data
            .get("subtitles_status")
            .cloned()
            .unwrap_or_else(|| json!("unavailable"));
        if let Some(streams) = data.get_mut("streams").and_then(Value::as_array_mut) {
            streams.retain(|stream| stream.get("url").and_then(Value::as_str).is_some());
            for (index, stream) in streams.iter_mut().enumerate() {
                let Some(obj) = stream.as_object() else {
                    continue;
                };
                let Some(url) = obj.get("url").and_then(Value::as_str) else {
                    continue;
                };
                let headers = obj
                    .get("headers")
                    .filter(|v| v.is_object())
                    .map(Value::to_string)
                    .unwrap_or_else(|| "{}".into());
                let relative = crate::media::streaming_media_url(url, &headers).map_err(|_| {
                    err(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "media token capacity exhausted",
                    )
                })?;
                let mut result = serde_json::Map::new();
                result.insert("provider".into(), json!(format!("Source {}", index + 1)));
                result.insert("url".into(), json!(relative));
                let mut ranked = shared_subtitles.as_array().cloned().unwrap_or_default();
                let source_release: String = obj.get("release_name").or_else(|| obj.get("releaseName")).and_then(Value::as_str).unwrap_or("").chars().filter(|c| c.is_ascii_alphanumeric()).flat_map(char::to_lowercase).collect();
                let source_fps = obj.get("fps").and_then(Value::as_f64).filter(|fps| *fps > 0.0);
                for subtitle in &mut ranked {
                    let release_match = !source_release.is_empty() && subtitle.get("releases").and_then(Value::as_array).map(|names| names.iter().filter_map(Value::as_str).any(|name| name.chars().filter(|c| c.is_ascii_alphanumeric()).flat_map(char::to_lowercase).collect::<String>() == source_release)).unwrap_or(false);
                    let fps = subtitle.get("fps").and_then(Value::as_f64);
                    let fps_match = source_fps.zip(fps).map(|(a,b)| (a-b).abs() < 0.03);
                    let status = if fps_match == Some(false) { "fps_mismatch" } else if release_match { "release_match" } else if fps_match == Some(true) { "fps_match" } else { "unknown" };
                    if let Some(entry) = subtitle.as_object_mut() { entry.insert("match".into(), json!(status)); }
                }
                ranked.sort_by_key(|subtitle| {
                    let language = if subtitle.get("language").and_then(Value::as_str) == Some("id") { 0 } else { 1 };
                    let score = match subtitle.get("match").and_then(Value::as_str) { Some("release_match") => 0, Some("fps_match") => 1, Some("unknown") => 2, _ => 3 };
                    (language, score)
                });
                result.insert("subtitles".into(), json!(ranked));
                result.insert("subtitles_status".into(), subtitle_status.clone());
                result.insert(
                    "quality".into(),
                    obj.get("quality").cloned().unwrap_or(Value::Null),
                );
                result.insert(
                    "qualities".into(),
                    obj.get("qualities").cloned().unwrap_or_else(|| json!([])),
                );
                for key in ["type"] {
                    if let Some(value) = obj.get(key) {
                        result.insert(key.into(), value.clone());
                    }
                }
                *stream = Value::Object(result);
            }
        }
        if let Some(obj) = data.as_object_mut() {
            obj.remove("subtitles");
            obj.remove("subtitles_status");
        }
        crate::media::rewrite_media(&mut data);
    } else if ttl > 0 {
        let mut cache = s.cache.lock().await;
        cache.retain(|_, (expires, _)| *expires > Instant::now());
        if cache.len() >= 500 {
            cache.clear();
        }
        cache.insert(
            key,
            (Instant::now() + Duration::from_secs(ttl), data.clone()),
        );
    }
    Ok(Json(json!({"success":true,"data":data})))
}
#[derive(Deserialize)]
struct Search {
    q: String,
    #[serde(rename = "type")]
    kind: Option<String>,
    page: Option<u32>,
}
async fn search(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Query(q): Query<Search>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    let kind = q.kind.as_deref().unwrap_or("multi");
    if !["multi", "movie", "tv"].contains(&kind) || q.q.trim().is_empty() || q.q.len() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "invalid search"));
    }
    fetch(
        &s,
        &format!("/api/search/{kind}"),
        &[("query", q.q), ("page", q.page.unwrap_or(1).to_string())],
    )
    .await
}
#[derive(Deserialize)]
struct Trending {
    region: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    window: Option<String>,
    page: Option<u32>,
}
async fn trending(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Query(q): Query<Trending>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    let kind = q.kind.as_deref().unwrap_or("all");
    let window = q.window.as_deref().unwrap_or("day");
    if !["all", "movie", "tv"].contains(&kind) || !["day", "week"].contains(&window) {
        return Err(err(StatusCode::BAD_REQUEST, "invalid trending parameters"));
    }
    let mut params = vec![("page", q.page.unwrap_or(1).to_string())];
    if let Some(raw_region) = q.region.as_deref().map(str::trim).filter(|r| !r.is_empty()) {
        let upper = raw_region.to_ascii_uppercase();
        if upper != "GLOBAL" {
            if upper.len() != 2 || !upper.chars().all(|c| c.is_ascii_uppercase()) {
                return Err(err(
                    StatusCode::BAD_REQUEST,
                    "invalid region (use ISO 3166-1 code like ID, US, KR, JP or global)",
                ));
            }
            params.push(("region", upper));
        }
    }
    fetch(&s, &format!("/api/trending/{kind}/{window}"), &params).await
}
async fn sources(State(s): State<StreamingState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    fetch(&s, "/api/sources", &[]).await
}
async fn movie(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Path(id): Path<u64>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    fetch(&s, &format!("/api/movie/{id}"), &[]).await
}
async fn movie_stream(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Path(id): Path<u64>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    fetch(&s, &format!("/api/stream/movie/{id}"), &[]).await
}
async fn tv(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Path(id): Path<u64>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    fetch(&s, &format!("/api/tv/{id}"), &[]).await
}
async fn season(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Path((id, season)): Path<(u64, u32)>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    fetch(&s, &format!("/api/tv/{id}/season/{season}"), &[]).await
}
async fn tv_stream(
    State(s): State<StreamingState>,
    h: HeaderMap,
    Path((id, season, episode)): Path<(u64, u32, u32)>,
) -> ApiResult<Json<Value>> {
    authorize(&h, &s).await?;
    fetch(&s, &format!("/api/stream/tv/{id}/{season}/{episode}"), &[]).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{extract::State as AxumState, routing::get};
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test]
    async fn metadata_is_cached_but_stream_results_are_refreshed() {
        let calls = Arc::new(AtomicUsize::new(0));
        let app = Router::new().route("/{*path}", get(|AxumState(calls): AxumState<Arc<AtomicUsize>>, uri: axum::http::Uri| async move {
            calls.fetch_add(1, Ordering::SeqCst);
            if uri.path() == "/api/sources" { Json(json!({"custom":[{"id":"secret-provider", "name":"Secret Provider"}],"sources":[{"id":"other"}]})) }
            else { Json(json!({"streams":[{"url":"https://example.com/master.m3u8","headers":{"Referer":"https://example.com/"}}],"subtitles":[{"url":"https://subs5.strem.io/secret.srt","language":"en","label":"English","encoding":"CP1252"}],"subtitles_status":"ok"})) }
        })).with_state(calls.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let state = StreamingState {
            http: Client::new(),
            token: Arc::new("test".into()),
            db: sqlx::postgres::PgPoolOptions::new()
                .connect_lazy("postgres://test:test@localhost/test")
                .unwrap(),
            policy: ApiKeyPolicy::new(),
            base: format!("http://{addr}"),
            cache: Arc::new(Mutex::new(HashMap::new())),
        };
        let _ = fetch(&state, "/api/movie/550", &[]).await.unwrap();
        let _ = fetch(&state, "/api/movie/550", &[]).await.unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        let result = fetch(&state, "/api/stream/movie/550", &[]).await.unwrap().0;
        assert_eq!(
            result["data"]["streams"][0]["subtitles"][0]["language"],
            "en"
        );
        assert_eq!(
            result["data"]["streams"][0]["subtitles"][0]["format"],
            "vtt"
        );
        assert!(
            result["data"]["streams"][0]["subtitles"][0]["url"]
                .as_str()
                .unwrap()
                .starts_with("/media?token=")
        );
        assert!(!result.to_string().contains("subs5.strem.io"));
        assert_eq!(result["data"]["streams"][0]["provider"], "Source 1");
        assert!(result["data"]["streams"][0].get("headers").is_none());
        assert!(
            result["data"]["streams"][0]["url"]
                .as_str()
                .unwrap()
                .starts_with("/media?")
        );
        assert!(
            result["data"]["streams"][0]["url"]
                .as_str()
                .unwrap()
                .contains("token=")
        );
        let _ = fetch(&state, "/api/stream/movie/550", &[]).await.unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 3);
        let sources = fetch(&state, "/api/sources", &[]).await.unwrap().0;
        assert_eq!(sources["data"]["sources"][0]["name"], "Source 1");
        assert_eq!(sources["data"]["sources"][1]["name"], "Source 2");
        assert!(!sources.to_string().contains("secret-provider"));
        server.abort();
    }
}
