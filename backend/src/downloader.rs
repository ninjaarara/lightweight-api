use crate::api_keys::ApiKeyPolicy;
use axum::{
    Json, Router,
    extract::{Query, State},
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    routing::get,
};
use reqwest::{Client, redirect::Policy};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::{sync::Arc, time::Duration};
use subtle::ConstantTimeEq;
use url::Url;

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

#[derive(Clone)]
struct DownloaderState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct UrlQuery {
    url: String,
}

type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::limited(5))
        .user_agent(UA)
        .build()
        .expect("downloader http client");
    let state = DownloaderState {
        http,
        token,
        db,
        policy,
    };

    Router::new()
        .route("/api/v1/downloader", get(auto_download))
        .route("/api/v1/downloader/platforms", get(list_platforms))
        .route("/api/v1/downloader/tiktok", get(tiktok))
        .route("/api/v1/downloader/youtube", get(youtube))
        .route("/api/v1/downloader/twitter", get(twitter))
        .route("/api/v1/downloader/instagram", get(instagram))
        .route("/api/v1/downloader/facebook", get(facebook))
        .route("/api/v1/downloader/pinterest", get(pinterest))
        .route("/api/v1/downloader/threads", get(threads))
        .route("/api/v1/downloader/bluesky", get(bluesky))
        .route("/api/v1/downloader/douyin", get(douyin))
        .route("/api/v1/downloader/kuaishou", get(kuaishou))
        .route("/api/v1/downloader/capcut", get(capcut))
        .route("/api/v1/downloader/dailymotion", get(dailymotion))
        .route("/api/v1/downloader/linkedin", get(linkedin))
        .route("/api/v1/downloader/reddit", get(reddit))
        .route("/api/v1/downloader/snapchat", get(snapchat))
        .route("/api/v1/downloader/soundcloud", get(soundcloud))
        .route("/api/v1/downloader/spotify", get(spotify))
        .route("/api/v1/downloader/terabox", get(terabox))
        .route("/api/v1/downloader/tumblr", get(tumblr))
        .with_state(state)
}

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

async fn authorize(headers: &HeaderMap, state: &DownloaderState) -> ApiResult<()> {
    let require_key = state
        .policy
        .required(&state.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "security policy unavailable"))?;
    if !require_key {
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

fn validate_url(raw: &str) -> ApiResult<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err(err(StatusCode::BAD_REQUEST, "a valid http(s) url parameter is required"));
    }
    let parsed = Url::parse(trimmed)
        .map_err(|_| err(StatusCode::BAD_REQUEST, "invalid url format"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(err(StatusCode::BAD_REQUEST, "only http and https urls are supported")),
    }
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() || host == "localhost" || host == "127.0.0.1" || host == "::1" || host.ends_with(".local") {
        return Err(err(StatusCode::BAD_REQUEST, "invalid target host"));
    }
    Ok(parsed)
}

fn detect_platform(url: &Url) -> Option<&'static str> {
    let host = url.host_str()?.to_ascii_lowercase();
    let h = host.strip_prefix("www.").unwrap_or(&host);
    if h == "tiktok.com" || h.ends_with(".tiktok.com") {
        Some("tiktok")
    } else if h == "youtube.com" || h.ends_with(".youtube.com") || h == "youtu.be" {
        Some("youtube")
    } else if h == "twitter.com" || h.ends_with(".twitter.com") || h == "x.com" || h.ends_with(".x.com") || h == "t.co" {
        Some("twitter")
    } else if h == "instagram.com" || h.ends_with(".instagram.com") || h == "instagr.am" {
        Some("instagram")
    } else if h == "facebook.com" || h.ends_with(".facebook.com") || h == "fb.watch" || h == "fb.com" {
        Some("facebook")
    } else if h == "pinterest.com" || h.ends_with(".pinterest.com") || h == "pin.it" {
        Some("pinterest")
    } else if h == "threads.net" || h == "threads.com" || h.ends_with(".threads.net") || h.ends_with(".threads.com") {
        Some("threads")
    } else if h == "bsky.app" || h.ends_with(".bsky.app") {
        Some("bluesky")
    } else if h == "douyin.com" || h.ends_with(".douyin.com") || h == "iesdouyin.com" {
        Some("douyin")
    } else if h == "kuaishou.com" || h.ends_with(".kuaishou.com") || h == "kwai.com" {
        Some("kuaishou")
    } else if h == "capcut.com" || h.ends_with(".capcut.com") {
        Some("capcut")
    } else if h == "dailymotion.com" || h.ends_with(".dailymotion.com") || h == "dai.ly" {
        Some("dailymotion")
    } else if h == "linkedin.com" || h.ends_with(".linkedin.com") {
        Some("linkedin")
    } else if h == "reddit.com" || h.ends_with(".reddit.com") || h == "redd.it" {
        Some("reddit")
    } else if h == "snapchat.com" || h.ends_with(".snapchat.com") {
        Some("snapchat")
    } else if h == "soundcloud.com" || h.ends_with(".soundcloud.com") || h == "on.soundcloud.com" {
        Some("soundcloud")
    } else if h == "spotify.com" || h.ends_with(".spotify.com") || h == "spotify.link" {
        Some("spotify")
    } else if h.contains("terabox") || h == "1024tera.com" || h.ends_with(".1024tera.com") || h == "4funbox.com" || h == "mirrobox.com" {
        Some("terabox")
    } else if h == "tumblr.com" || h.ends_with(".tumblr.com") {
        Some("tumblr")
    } else {
        None
    }
}

async fn list_platforms(
    headers: HeaderMap,
    State(state): State<DownloaderState>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    Ok(Json(json!({
        "service": "Universal Downloader",
        "auto_endpoint": "/api/v1/downloader?url={media_url}",
        "platform_count": 19,
        "platforms": [
            { "id": "tiktok", "name": "TikTok", "endpoint": "/api/v1/downloader/tiktok?url=" },
            { "id": "youtube", "name": "YouTube", "endpoint": "/api/v1/downloader/youtube?url=" },
            { "id": "twitter", "name": "Twitter / X", "endpoint": "/api/v1/downloader/twitter?url=" },
            { "id": "instagram", "name": "Instagram", "endpoint": "/api/v1/downloader/instagram?url=" },
            { "id": "facebook", "name": "Facebook", "endpoint": "/api/v1/downloader/facebook?url=" },
            { "id": "pinterest", "name": "Pinterest", "endpoint": "/api/v1/downloader/pinterest?url=" },
            { "id": "threads", "name": "Threads", "endpoint": "/api/v1/downloader/threads?url=" },
            { "id": "bluesky", "name": "Bluesky", "endpoint": "/api/v1/downloader/bluesky?url=" },
            { "id": "douyin", "name": "Douyin", "endpoint": "/api/v1/downloader/douyin?url=" },
            { "id": "kuaishou", "name": "Kuaishou", "endpoint": "/api/v1/downloader/kuaishou?url=" },
            { "id": "capcut", "name": "CapCut", "endpoint": "/api/v1/downloader/capcut?url=" },
            { "id": "dailymotion", "name": "Dailymotion", "endpoint": "/api/v1/downloader/dailymotion?url=" },
            { "id": "linkedin", "name": "LinkedIn", "endpoint": "/api/v1/downloader/linkedin?url=" },
            { "id": "reddit", "name": "Reddit", "endpoint": "/api/v1/downloader/reddit?url=" },
            { "id": "snapchat", "name": "Snapchat", "endpoint": "/api/v1/downloader/snapchat?url=" },
            { "id": "soundcloud", "name": "SoundCloud", "endpoint": "/api/v1/downloader/soundcloud?url=" },
            { "id": "spotify", "name": "Spotify", "endpoint": "/api/v1/downloader/spotify?url=" },
            { "id": "terabox", "name": "Terabox", "endpoint": "/api/v1/downloader/terabox?url=" },
            { "id": "tumblr", "name": "Tumblr", "endpoint": "/api/v1/downloader/tumblr?url=" }
        ]
    })))
}

async fn auto_download(
    headers: HeaderMap,
    State(state): State<DownloaderState>,
    Query(q): Query<UrlQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let parsed = validate_url(&q.url)?;
    let platform = detect_platform(&parsed).ok_or_else(|| {
        err(
            StatusCode::BAD_REQUEST,
            "unsupported url domain; check /api/v1/downloader/platforms for supported services",
        )
    })?;
    let url = parsed.as_str();
    let result = match platform {
        "tiktok" => fetch_tiktok(&state.http, url).await?,
        "youtube" => fetch_youtube(&state.http, url).await?,
        "twitter" => fetch_twitter(&state.http, url).await?,
        "instagram" => fetch_meta_social(&state.http, "instagram", url).await?,
        "facebook" => fetch_meta_social(&state.http, "facebook", url).await?,
        "pinterest" => fetch_pinterest(&state.http, url).await?,
        "threads" => fetch_threads(&state.http, url).await?,
        "bluesky" => fetch_bluesky(&state.http, url).await?,
        "douyin" => fetch_douyin(&state.http, url).await?,
        "kuaishou" => fetch_kuaishou(&state.http, url).await?,
        "capcut" => fetch_capcut(&state.http, url).await?,
        "dailymotion" => fetch_dailymotion(&state.http, url).await?,
        "linkedin" => fetch_linkedin(&state.http, url).await?,
        "reddit" => fetch_reddit(&state.http, url).await?,
        "snapchat" => fetch_snapchat(&state.http, url).await?,
        "soundcloud" => fetch_soundcloud(&state.http, url).await?,
        "spotify" => fetch_spotify(&state.http, url).await?,
        "terabox" => fetch_terabox(&state.http, url).await?,
        "tumblr" => fetch_tumblr(&state.http, url).await?,
        _ => return Err(err(StatusCode::BAD_REQUEST, "unsupported platform")),
    };
    Ok(Json(result))
}

async fn tiktok(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_tiktok(&s.http, u.as_str()).await?))
}

async fn youtube(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_youtube(&s.http, u.as_str()).await?))
}

async fn twitter(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_twitter(&s.http, u.as_str()).await?))
}

async fn instagram(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_meta_social(&s.http, "instagram", u.as_str()).await?))
}

async fn facebook(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_meta_social(&s.http, "facebook", u.as_str()).await?))
}

async fn pinterest(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_pinterest(&s.http, u.as_str()).await?))
}

async fn threads(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_threads(&s.http, u.as_str()).await?))
}

async fn bluesky(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_bluesky(&s.http, u.as_str()).await?))
}

async fn douyin(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_douyin(&s.http, u.as_str()).await?))
}

async fn kuaishou(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_kuaishou(&s.http, u.as_str()).await?))
}

async fn capcut(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_capcut(&s.http, u.as_str()).await?))
}

async fn dailymotion(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_dailymotion(&s.http, u.as_str()).await?))
}

async fn linkedin(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_linkedin(&s.http, u.as_str()).await?))
}

async fn reddit(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_reddit(&s.http, u.as_str()).await?))
}

async fn snapchat(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_snapchat(&s.http, u.as_str()).await?))
}

async fn soundcloud(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_soundcloud(&s.http, u.as_str()).await?))
}

async fn spotify(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_spotify(&s.http, u.as_str()).await?))
}

async fn terabox(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_terabox(&s.http, u.as_str()).await?))
}

async fn tumblr(headers: HeaderMap, State(s): State<DownloaderState>, Query(q): Query<UrlQuery>) -> ApiResult<Json<Value>> {
    authorize(&headers, &s).await?;
    let u = validate_url(&q.url)?;
    Ok(Json(fetch_tumblr(&s.http, u.as_str()).await?))
}

/* ============================================================================
   Lightweight HTML & Text Helpers (zero extra crate dependencies)
   ============================================================================ */

fn html_decode(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
}

fn strip_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    html_decode(&out)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_attr(tag: &str, attr: &str) -> Option<String> {
    for quote in ['"', '\''] {
        let needle = format!("{attr}={quote}");
        if let Some(pos) = tag.find(&needle) {
            let rest = &tag[pos + needle.len()..];
            if let Some(end) = rest.find(quote) {
                return Some(html_decode(&rest[..end]));
            }
        }
    }
    None
}

fn find_anchor_links(html: &str, class_hint: Option<&str>) -> Vec<(String, String)> {
    let mut results = Vec::new();
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("<a ") {
        let start = cursor + pos;
        let Some(tag_end_rel) = html[start..].find('>') else {
            break;
        };
        let tag_end = start + tag_end_rel;
        let open_tag = &html[start..=tag_end];
        let close_pos = html[tag_end + 1..]
            .find("</a>")
            .map(|p| tag_end + 1 + p)
            .unwrap_or(tag_end + 1);
        let inner = &html[tag_end + 1..close_pos];
        cursor = close_pos.min(html.len());

        if let Some(hint) = class_hint {
            if !open_tag.contains(hint) {
                continue;
            }
        }
        if let Some(href) = extract_attr(open_tag, "href") {
            let href = href.trim().to_string();
            if !href.is_empty() && href != "#" && !href.starts_with("javascript:") {
                results.push((strip_tags(inner), href));
            }
        }
    }
    results
}

fn find_first_tag_text(html: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}");
    let close = format!("</{tag}>");
    let start = html.find(&open)?;
    let gt = html[start..].find('>')? + start + 1;
    let end = html[gt..].find(&close)? + gt;
    let text = strip_tags(&html[gt..end]);
    if text.is_empty() { None } else { Some(text) }
}

fn find_first_img_src(html: &str) -> Option<String> {
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("<img ") {
        let start = cursor + pos;
        let end = html[start..].find('>')? + start;
        let tag = &html[start..=end];
        cursor = end + 1;
        if let Some(src) = extract_attr(tag, "src") {
            if src.starts_with("http") {
                return Some(src);
            }
        }
    }
    None
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn extract_between<'a>(haystack: &'a str, start_marker: &str, end_marker: &str) -> Option<&'a str> {
    let s = haystack.find(start_marker)? + start_marker.len();
    let e = haystack[s..].find(end_marker)? + s;
    Some(&haystack[s..e])
}

/* ============================================================================
   1. TikTok (ssstik.io + tikwm.com fallback)
   ============================================================================ */
async fn fetch_tiktok(http: &Client, video_url: &str) -> ApiResult<Value> {
    // Try tikwm.com public JSON API first (fast, reliable, structured)
    if let Ok(resp) = http
        .post("https://www.tikwm.com/api/")
        .header("Accept", "application/json")
        .header("Referer", "https://www.tikwm.com/")
        .form(&[("url", video_url), ("hd", "1")])
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json_body) = resp.json::<Value>().await {
                if json_body.get("code").and_then(Value::as_i64) == Some(0) {
                    if let Some(d) = json_body.get("data") {
                        let mut downloads = Vec::new();
                        if let Some(hd) = d.get("hdplay").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                            downloads.push(json!({ "text": "Video HD (No Watermark)", "url": hd }));
                        }
                        if let Some(play) = d.get("play").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                            downloads.push(json!({ "text": "Video SD (No Watermark)", "url": play }));
                        }
                        if let Some(wm) = d.get("wmplay").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                            downloads.push(json!({ "text": "Video (Watermark)", "url": wm }));
                        }
                        if let Some(music) = d.get("music").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                            downloads.push(json!({ "text": "Audio MP3", "url": music }));
                        }
                        if let Some(images) = d.get("images").and_then(Value::as_array) {
                            for (idx, img) in images.iter().enumerate() {
                                if let Some(u) = img.as_str() {
                                    downloads.push(json!({ "text": format!("Slide {}", idx + 1), "url": u }));
                                }
                            }
                        }
                        if !downloads.is_empty() {
                            return Ok(json!({
                                "status": true,
                                "platform": "tiktok",
                                "provider": "tikwm",
                                "source_url": video_url,
                                "title": d.get("title").and_then(Value::as_str),
                                "author": d.pointer("/author/nickname").and_then(Value::as_str),
                                "thumbnail": d.get("cover").and_then(Value::as_str),
                                "duration": d.get("duration").and_then(Value::as_u64),
                                "downloads": downloads,
                            }));
                        }
                    }
                }
            }
        }
    }

    // Fallback: ssstik.io (from universalDownloader/tiktokService.js)
    let resp = http
        .post("https://ssstik.io/abc?url=dl")
        .header("Accept", "*/*")
        .header("Referer", "https://ssstik.io/en-1")
        .header("hx-request", "true")
        .header("hx-target", "target")
        .header("hx-trigger", "_gcaptcha_pt")
        .form(&[("id", video_url), ("locale", "en"), ("tt", "dHl6Ylg4")])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("tiktok upstream error: {e}")))?;

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("tiktok read error: {e}")))?;

    let title = find_first_tag_text(&html, "h2");
    let thumbnail = find_first_img_src(&html);
    let downloads: Vec<Value> = find_anchor_links(&html, Some("download_link"))
        .into_iter()
        .map(|(text, url)| json!({ "text": text, "url": url }))
        .collect();

    if downloads.is_empty() {
        return Err(err(StatusCode::BAD_GATEWAY, "no TikTok download links found from upstream"));
    }

    Ok(json!({
        "status": true,
        "platform": "tiktok",
        "provider": "ssstik",
        "source_url": video_url,
        "title": title,
        "thumbnail": thumbnail,
        "downloads": downloads,
    }))
}

/* ============================================================================
   2. YouTube (api.vidssave.com)
   ============================================================================ */
async fn fetch_youtube(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://api.vidssave.com/api/contentsite_api/media/parse")
        .header("Accept", "application/json, text/plain, */*")
        .header("Origin", "https://vidssave.com")
        .header("Referer", "https://vidssave.com/")
        .header("X-Requested-With", "XMLHttpRequest")
        .form(&[
            ("auth", "20250901majwlqo"),
            ("domain", "api-ak.vidssave.com"),
            ("origin", "cache"),
            ("link", url),
        ])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("youtube upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("youtube invalid json: {e}")))?;

    if data.get("status").and_then(Value::as_i64) != Some(1) {
        return Err(err(StatusCode::BAD_GATEWAY, "youtube upstream returned invalid status"));
    }
    let Some(video) = data.get("data") else {
        return Err(err(StatusCode::BAD_GATEWAY, "youtube upstream returned empty data"));
    };

    let mut videos = Vec::new();
    let mut audios = Vec::new();
    if let Some(resources) = video.get("resources").and_then(Value::as_array) {
        for r in resources {
            let size = r.get("size").and_then(Value::as_f64).unwrap_or(0.0);
            let size_mb = ((size / 1024.0 / 1024.0) * 100.0).round() / 100.0;
            let item = json!({
                "format": r.get("format"),
                "quality": r.get("quality"),
                "url": r.get("download_url"),
                "size_mb": size_mb,
            });
            match r.get("type").and_then(Value::as_str) {
                Some("video") => videos.push(item),
                Some("audio") => audios.push(item),
                _ => {}
            }
        }
    }

    Ok(json!({
        "status": true,
        "platform": "youtube",
        "source_url": url,
        "title": video.get("title"),
        "thumbnail": video.get("thumbnail"),
        "duration": video.get("duration"),
        "videos": videos,
        "audios": audios,
    }))
}

/* ============================================================================
   3. Twitter / X (savetwitter.net)
   ============================================================================ */
async fn fetch_twitter(http: &Client, tweet_url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://savetwitter.net/api/ajaxSearch")
        .header("Origin", "https://savetwitter.net")
        .header("Referer", "https://savetwitter.net/en4")
        .header("X-Requested-With", "XMLHttpRequest")
        .form(&[("q", tweet_url), ("lang", "en"), ("cftoken", "")])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("twitter upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("twitter invalid json: {e}")))?;

    if data.get("status").and_then(Value::as_str) != Some("ok") {
        return Err(err(StatusCode::BAD_GATEWAY, "failed to fetch twitter media"));
    }
    let html = data.get("data").and_then(Value::as_str).unwrap_or("");
    let title = find_first_tag_text(html, "h3");
    let thumbnail = find_first_img_src(html);
    let mut videos = Vec::new();
    let mut images = Vec::new();

    for (text, href) in find_anchor_links(html, Some("tw-button-dl")) {
        if text.contains("MP4") || href.contains("dl.snapcdn.app") {
            let quality = extract_between(&text, "(", ")")
                .unwrap_or("unknown")
                .to_string();
            if text.contains("MP4") {
                videos.push(json!({ "quality": quality, "url": href }));
            } else {
                images.push(json!({ "url": href }));
            }
        }
    }

    Ok(json!({
        "status": true,
        "platform": "twitter",
        "source_url": tweet_url,
        "type": if !videos.is_empty() { "video" } else { "photo" },
        "title": title,
        "thumbnail": thumbnail,
        "videos": videos,
        "images": images,
    }))
}

/* ============================================================================
   4 & 5. Instagram & Facebook (public snapsave-family ajaxSearch)
   ============================================================================ */
async fn fetch_meta_social(http: &Client, platform: &str, media_url: &str) -> ApiResult<Value> {
    let (endpoint, origin, referer) = if platform == "facebook" {
        (
            "https://v3.fdownloader.net/api/ajaxSearch",
            "https://fdownloader.net",
            "https://fdownloader.net/en",
        )
    } else {
        (
            "https://v3.saveig.app/api/ajaxSearch",
            "https://saveig.app",
            "https://saveig.app/en",
        )
    };

    let resp = http
        .post(endpoint)
        .header("Origin", origin)
        .header("Referer", referer)
        .header("X-Requested-With", "XMLHttpRequest")
        .form(&[("q", media_url), ("t", "media"), ("lang", "en")])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("{platform} upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("{platform} invalid json: {e}")))?;

    let html = data.get("data").and_then(Value::as_str).unwrap_or("");
    let thumbnail = find_first_img_src(html);
    let downloads: Vec<Value> = find_anchor_links(html, None)
        .into_iter()
        .filter(|(_, href)| href.starts_with("http"))
        .map(|(text, url)| json!({ "text": if text.is_empty() { "Download".to_string() } else { text }, "url": url }))
        .collect();

    if downloads.is_empty() {
        return Err(err(StatusCode::BAD_GATEWAY, format!("no {platform} media links found")));
    }

    Ok(json!({
        "status": true,
        "platform": platform,
        "source_url": media_url,
        "thumbnail": thumbnail,
        "downloads": downloads,
    }))
}

/* ============================================================================
   6. Pinterest (savepin.app)
   ============================================================================ */
async fn fetch_pinterest(http: &Client, pin_url: &str) -> ApiResult<Value> {
    let resp = http
        .get("https://www.savepin.app/download.php")
        .query(&[("url", pin_url), ("lang", "en"), ("type", "redirect")])
        .header("Referer", "https://www.savepin.app/")
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("pinterest upstream error: {e}")))?;

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("pinterest read error: {e}")))?;

    let title = find_first_tag_text(&html, "h1");
    let thumbnail = find_first_img_src(&html);
    let mut downloads = Vec::new();

    for (text, href) in find_anchor_links(&html, None) {
        if let Some((_, encoded)) = href.split_once("url=") {
            let direct = percent_decode(encoded);
            if direct.starts_with("http") {
                downloads.push(json!({
                    "label": if text.is_empty() { "Download".to_string() } else { text },
                    "url": direct,
                }));
            }
        }
    }

    if downloads.is_empty() {
        return Err(err(StatusCode::BAD_GATEWAY, "no Pinterest media found"));
    }

    Ok(json!({
        "status": true,
        "platform": "pinterest",
        "source_url": pin_url,
        "title": title,
        "thumbnail": thumbnail,
        "downloads": downloads,
    }))
}

/* ============================================================================
   7. Threads (lovethreads.net)
   ============================================================================ */
async fn fetch_threads(http: &Client, post_url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://lovethreads.net/api/ajaxSearch")
        .header("Origin", "https://lovethreads.net")
        .header("Referer", "https://lovethreads.net/en")
        .header("X-Requested-With", "XMLHttpRequest")
        .form(&[("q", post_url), ("t", "media"), ("lang", "en")])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("threads upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("threads invalid json: {e}")))?;

    if data.get("status").and_then(Value::as_str) != Some("ok") {
        return Err(err(StatusCode::BAD_GATEWAY, "failed to fetch threads media"));
    }
    let html = data.get("data").and_then(Value::as_str).unwrap_or("");
    let thumbnail = find_first_img_src(html);
    let downloads: Vec<Value> = find_anchor_links(html, None)
        .into_iter()
        .filter(|(_, href)| href.starts_with("http"))
        .map(|(text, url)| json!({ "label": text, "url": url }))
        .collect();

    Ok(json!({
        "status": true,
        "platform": "threads",
        "source_url": post_url,
        "thumbnail": thumbnail,
        "downloads": downloads,
    }))
}

/* ============================================================================
   8. Bluesky (bskysaver.com)
   ============================================================================ */
async fn fetch_bluesky(http: &Client, post_url: &str) -> ApiResult<Value> {
    let resp = http
        .get("https://bskysaver.com/download")
        .query(&[("url", post_url)])
        .header("Referer", "https://bskysaver.com/")
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("bluesky upstream error: {e}")))?;

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("bluesky read error: {e}")))?;

    let thumbnail = find_first_img_src(&html);
    let mut downloads: Vec<Value> = find_anchor_links(&html, Some("download__item__info__actions__button"))
        .into_iter()
        .map(|(text, url)| json!({ "type": "photo", "label": text, "url": url }))
        .collect();

    if let Some(vpos) = html.find("<video ") {
        if let Some(vend) = html[vpos..].find('>') {
            let vtag = &html[vpos..=vpos + vend];
            if let Some(src) = extract_attr(vtag, "src") {
                downloads.push(json!({ "type": "video", "format": "mp4", "url": src }));
            }
        }
    }

    if downloads.is_empty() {
        return Err(err(StatusCode::BAD_GATEWAY, "no Bluesky media found"));
    }

    Ok(json!({
        "status": true,
        "platform": "bluesky",
        "source_url": post_url,
        "thumbnail": thumbnail,
        "downloads": downloads,
    }))
}

/* ============================================================================
   9. Douyin (tikvideo.app)
   ============================================================================ */
async fn fetch_douyin(http: &Client, douyin_url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://tikvideo.app/api/ajaxSearch")
        .header("Referer", "https://tikvideo.app/en/download-douyin-video")
        .header("X-Requested-With", "XMLHttpRequest")
        .form(&[("q", douyin_url), ("lang", "en"), ("cftoken", "")])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("douyin upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("douyin invalid json: {e}")))?;

    if data.get("status").and_then(Value::as_str) != Some("ok") {
        return Err(err(StatusCode::BAD_GATEWAY, "tikvideo returned invalid response"));
    }
    let html = data.get("data").and_then(Value::as_str).unwrap_or("");
    let title = find_first_tag_text(html, "h3");
    let thumbnail = find_first_img_src(html);
    let links: Vec<Value> = find_anchor_links(html, Some("tik-button-dl"))
        .into_iter()
        .filter(|(label, _)| !label.to_ascii_lowercase().contains("profile"))
        .map(|(label, url)| json!({ "label": label, "url": url }))
        .collect();

    Ok(json!({
        "status": true,
        "platform": "douyin",
        "source_url": douyin_url,
        "title": title,
        "thumbnail": thumbnail,
        "downloads": links,
    }))
}

/* ============================================================================
   10. Kuaishou (kuaishouvideodownloader.net)
   ============================================================================ */
async fn fetch_kuaishou(http: &Client, video_url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://kuaishouvideodownloader.net/api/fetch-video-info")
        .header("Referer", "https://kuaishouvideodownloader.net/")
        .json(&json!({ "videoUrl": video_url }))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("kuaishou upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("kuaishou invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "kuaishou",
        "source_url": video_url,
        "data": data,
    }))
}

/* ============================================================================
   11. CapCut (genviral.io)
   ============================================================================ */
async fn fetch_capcut(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://www.genviral.io/api/tools/social-downloader")
        .header("Origin", "https://www.genviral.io")
        .header("Referer", "https://www.genviral.io/tools/download/capcut")
        .json(&json!({ "url": url }))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("capcut upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("capcut invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "capcut",
        "source_url": url,
        "data": data,
    }))
}

/* ============================================================================
   12. Dailymotion (ssdown.app)
   ============================================================================ */
async fn fetch_dailymotion(http: &Client, video_url: &str) -> ApiResult<Value> {
    let resp = http
        .get("https://ssdown.app/api/dailymotion")
        .query(&[("url", video_url)])
        .header("Referer", "https://ssdown.app/dailymotion")
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("dailymotion upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("dailymotion invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "dailymotion",
        "source_url": video_url,
        "data": data,
    }))
}

/* ============================================================================
   13. LinkedIn (saywhat.ai)
   ============================================================================ */
async fn fetch_linkedin(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://saywhat.ai/api/fetch-linkedin-page/")
        .header("Referer", "https://saywhat.ai/tools/linkedin-video-downloader/")
        .json(&json!({ "url": url }))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("linkedin upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("linkedin invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "linkedin",
        "source_url": url,
        "data": data,
    }))
}

/* ============================================================================
   14. Reddit (rapidsave.com)
   ============================================================================ */
async fn fetch_reddit(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .get("https://rapidsave.com/info")
        .query(&[("url", url)])
        .header("Accept", "text/html")
        .header("Referer", "https://rapidsave.com/")
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("reddit upstream error: {e}")))?;

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("reddit read error: {e}")))?;

    let links = find_anchor_links(&html, Some("downloadbutton"));
    let Some((_, download_url)) = links.into_iter().next() else {
        return Err(err(StatusCode::BAD_GATEWAY, "reddit download link not found"));
    };

    Ok(json!({
        "status": true,
        "platform": "reddit",
        "source_url": url,
        "download_url": download_url,
    }))
}

/* ============================================================================
   15. Snapchat (solyptube.com)
   ============================================================================ */
async fn fetch_snapchat(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://solyptube.com/findsnapchatvideo")
        .header("Origin", "https://spotlight.how2shout.com")
        .header("Referer", "https://spotlight.how2shout.com/")
        .json(&json!({ "url": url }))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("snapchat upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("snapchat invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "snapchat",
        "source_url": url,
        "data": data,
    }))
}

/* ============================================================================
   16. SoundCloud (urlmp4.com)
   ============================================================================ */
async fn fetch_soundcloud(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://urlmp4.com/wp-json/aio-dl/video-data/")
        .header("Referer", "https://urlmp4.com/en/soundcloud-downloader/")
        .header("Cookie", "pll_language=en")
        .form(&[
            ("url", url),
            ("token", "8b6e170975d92939bb67d8db567f82e43fa2da91e00a84f258af77c1186c5e8a"),
            ("hash", "aHR0cHM6Ly9zb3VuZGNsb3VkLmNvbS9zb21icnNvbmdzL3VuZHJlc3NlZA==1043YWlvLWRs"),
        ])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("soundcloud upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("soundcloud invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "soundcloud",
        "source_url": url,
        "data": data,
    }))
}

/* ============================================================================
   17. Spotify (musicfab.io)
   ============================================================================ */
async fn fetch_spotify(http: &Client, url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://musicfab.io/api/spotify")
        .header("Origin", "https://musicfab.io")
        .header("Referer", "https://musicfab.io/")
        .json(&json!({ "url": url }))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("spotify upstream error: {e}")))?;

    if !resp.status().is_success() {
        return Err(err(
            StatusCode::BAD_GATEWAY,
            format!("spotify upstream returned {}", resp.status()),
        ));
    }

    let mut data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("spotify invalid json: {e}")))?;

    let absolutize = |raw: &str| -> String {
        if raw.starts_with('/') {
            format!("https://musicfab.io{raw}")
        } else {
            raw.to_string()
        }
    };

    if let Some(meta) = data.pointer_mut("/data/metadata") {
        if let Some(dl) = meta.get("download").and_then(Value::as_str).map(&absolutize) {
            meta["download"] = Value::String(dl);
        }
    }
    if let Some(track) = data.pointer_mut("/data/track") {
        if let Some(dl) = track.get("downloadUrl").and_then(Value::as_str).map(&absolutize) {
            track["downloadUrl"] = Value::String(dl);
        }
    }

    let track = data.pointer("/data/track");
    let meta = data.pointer("/data/metadata");
    let download_url = track
        .and_then(|t| t.get("downloadUrl"))
        .or_else(|| meta.and_then(|m| m.get("download")))
        .and_then(Value::as_str)
        .map(&absolutize);

    Ok(json!({
        "status": true,
        "platform": "spotify",
        "source_url": url,
        "title": track.and_then(|t| t.get("title")).or_else(|| meta.and_then(|m| m.get("name"))),
        "artist": track.and_then(|t| t.get("artist")).or_else(|| meta.and_then(|m| m.get("artist"))),
        "duration": track.and_then(|t| t.get("duration")).or_else(|| meta.and_then(|m| m.get("duration"))),
        "extension": track.and_then(|t| t.get("extension")).or_else(|| meta.and_then(|m| m.get("extension"))),
        "cover": track.and_then(|t| t.get("cover")).or_else(|| meta.and_then(|m| m.get("image"))),
        "download_url": download_url,
        "data": data,
    }))
}

/* ============================================================================
   18. Terabox (teradownloaderz.com)
   ============================================================================ */
async fn fetch_terabox(http: &Client, terabox_url: &str) -> ApiResult<Value> {
    let page_html = http
        .get("https://teradownloaderz.com")
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("terabox nonce page error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("terabox read error: {e}")))?;

    let nonce = extract_between(&page_html, "\"nonce\":\"", "\"")
        .ok_or_else(|| err(StatusCode::BAD_GATEWAY, "terabox nonce not found"))?;

    let resp = http
        .post("https://teradownloaderz.com/wp-admin/admin-ajax.php")
        .header("Origin", "https://teradownloaderz.com")
        .header("Referer", "https://teradownloaderz.com/")
        .header("X-Requested-With", "XMLHttpRequest")
        .form(&[
            ("action", "terabox_fetch"),
            ("url", terabox_url),
            ("nonce", nonce),
        ])
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("terabox upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("terabox invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "terabox",
        "source_url": terabox_url,
        "data": data,
    }))
}

/* ============================================================================
   19. Tumblr (tumbleclip.com)
   ============================================================================ */
async fn fetch_tumblr(http: &Client, tumblr_url: &str) -> ApiResult<Value> {
    let resp = http
        .post("https://tumbleclip.com/api/tumblr")
        .header("Referer", "https://tumbleclip.com/en")
        .json(&json!({ "url": tumblr_url }))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("tumblr upstream error: {e}")))?;

    let data: Value = resp
        .json()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("tumblr invalid json: {e}")))?;

    Ok(json!({
        "status": true,
        "platform": "tumblr",
        "source_url": tumblr_url,
        "data": data,
    }))
}
