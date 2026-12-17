//! Generic signed media proxy with Range passthrough, HLS playlist rewriting,
//! constant-time HMAC verification, and SSRF protection.

use axum::extract::Request;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::Response;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::net::IpAddr;
use subtle::ConstantTimeEq;

pub const DEFAULT_CDN_BASE: &str = "https://cdn.suraweb.tech";

fn cdn_base() -> String {
    if let Ok(base) = std::env::var("MEDIA_CDN_BASE") {
        let trimmed = base.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_owned();
        }
    }
    // In local development, keep signed media URLs same-origin (`/media?...`)
    // so Next.js rewrites forward them to the local backend with the same signing key.
    if std::env::var("APP_ENV")
        .map(|v| v.eq_ignore_ascii_case("development"))
        .unwrap_or(false)
    {
        return String::new();
    }
    DEFAULT_CDN_BASE.to_owned()
}

fn secret() -> String {
    std::env::var("MEDIA_SIGN_KEY").unwrap_or_else(|_| "lwapi-media-sign-default-v1".to_string())
}

fn sign(url: &str) -> String {
    let key = secret().into_bytes();
    let key = if key.len() > 64 {
        let mut h = Sha256::new();
        h.update(&key);
        h.finalize().to_vec()
    } else {
        key
    };
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..key.len() {
        ipad[i] ^= key[i];
        opad[i] ^= key[i];
    }
    let mut inner = Sha256::new();
    inner.update(ipad);
    inner.update(url.as_bytes());
    let inner = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(opad);
    outer.update(inner);
    let mac = outer.finalize();
    mac.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

fn verify_sig(url: &str, presented: &str) -> bool {
    let expected = sign(url);
    expected.len() == presented.len()
        && bool::from(expected.as_bytes().ct_eq(presented.as_bytes()))
}

fn urlencode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 16);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Build a signed media proxy URL for any upstream media URL.
pub fn cdn_media_url(raw: &str) -> String {
    let base = cdn_base();
    format!("{base}/media?url={}&sig={}", urlencode(raw), sign(raw))
}

fn looks_like_media(u: &str) -> bool {
    let lower = u.to_ascii_lowercase();
    let path = lower.split('?').next().unwrap_or("");
    let ext_ok = [
        ".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4", ".m4v", ".mp3", ".m4a", ".webm", ".mkv",
        ".ts", ".pdf", ".m3u8", ".vtt",
    ]
    .iter()
    .any(|e| path.ends_with(e));
    ext_ok || lower.contains("/media/") || lower.contains("video/media")
}

/// Validate that a proxy target URL uses http(s) and does not target loopback,
/// private networks, or cloud metadata endpoints (SSRF protection).
fn is_safe_upstream_url(parsed: &url::Url) -> bool {
    if !matches!(parsed.scheme(), "http" | "https") {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let lower = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if lower.is_empty()
        || lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
    {
        return false;
    }
    if let Ok(ip) = lower.parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v4) => {
                !v4.is_loopback()
                    && !v4.is_private()
                    && !v4.is_link_local()
                    && !v4.is_broadcast()
                    && !v4.is_unspecified()
                    && !v4.is_multicast()
            }
            IpAddr::V6(v6) => {
                let seg0 = v6.segments()[0];
                let is_unique_local = (seg0 & 0xfe00) == 0xfc00;
                let is_link_local = (seg0 & 0xffc0) == 0xfe80;
                !v6.is_loopback()
                    && !v6.is_unspecified()
                    && !v6.is_multicast()
                    && !is_unique_local
                    && !is_link_local
            }
        };
    }
    true
}

/// Recursively rewrite media URLs inside a JSON response to signed proxy URLs.
pub fn rewrite_media(v: &mut Value) {
    match v {
        Value::Object(map) => {
            for (k, val) in map.iter_mut() {
                match k.as_str() {
                    "images" | "downloads" => {
                        if val.is_array() {
                            for item in val.as_array_mut().unwrap() {
                                rewrite_media(item);
                            }
                            continue;
                        }
                        rewrite_media(val);
                    }
                    "hls_url" | "subtitle_url" | "subtitles" | "video_url" | "stream_url" => {
                        match val {
                            Value::String(s) => {
                                if s.starts_with("http") {
                                    *val = Value::String(cdn_media_url(s));
                                }
                            }
                            Value::Object(inner) => {
                                for v in inner.values_mut() {
                                    if let Some(s) = v.as_str()
                                        && s.starts_with("http")
                                    {
                                        *v = Value::String(cdn_media_url(s));
                                    }
                                }
                            }
                            _ => rewrite_media(val),
                        }
                    }
                    "cover_url" | "thumbnail" | "image" | "poster" | "proxy_url" => {
                        if let Some(s) = val.as_str() {
                            if s.starts_with("http") {
                                *val = Value::String(cdn_media_url(s));
                            }
                        } else if val.is_object() || val.is_array() {
                            rewrite_media(val);
                        }
                    }
                    "url" => {
                        if let Some(s) = val.as_str()
                            && s.starts_with("http")
                            && looks_like_media(s)
                        {
                            *val = Value::String(cdn_media_url(s));
                        }
                    }
                    _ => rewrite_media(val),
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                rewrite_media(item);
            }
        }
        _ => {}
    }
}

/// Axum middleware: parse JSON responses and rewrite media URLs, stripping stale Content-Length.
pub async fn rewrite_middleware(req: Request, next: axum::middleware::Next) -> Response {
    let is_api = req.uri().path().starts_with("/api/v1");
    let resp = next.run(req).await;
    if !is_api {
        return resp;
    }
    let is_json = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|c| c.starts_with("application/json"))
        .unwrap_or(false);
    if !is_json {
        return resp;
    }
    let (mut parts, body) = resp.into_parts();
    let bytes = match axum::body::to_bytes(body, 8 * 1024 * 1024).await {
        Ok(b) => b,
        Err(err) => {
            tracing::warn!(%err, "failed to buffer API JSON body for media rewrite");
            return Response::builder()
                .status(StatusCode::INTERNAL_SERVER_ERROR)
                .body(axum::body::Body::empty())
                .unwrap();
        }
    };
    let mut value: Value = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(_) => return Response::from_parts(parts, axum::body::Body::from(bytes)),
    };
    rewrite_media(&mut value);
    let out = serde_json::to_vec(&value).unwrap_or_else(|_| bytes.to_vec());
    // Rewriting URLs changes body byte length; remove stale Content-Length so Hyper recomputes it.
    parts.headers.remove(header::CONTENT_LENGTH);
    Response::from_parts(parts, axum::body::Body::from(out))
}

#[derive(serde::Deserialize)]
pub struct MediaQuery {
    url: String,
    sig: String,
}

pub async fn media_proxy(
    axum::extract::Query(q): axum::extract::Query<MediaQuery>,
    req_headers: axum::http::HeaderMap,
) -> Result<Response, (StatusCode, axum::Json<Value>)> {
    if !verify_sig(&q.url, &q.sig) {
        return Err((
            StatusCode::FORBIDDEN,
            axum::Json(serde_json::json!({"error": "invalid signature"})),
        ));
    }
    let parsed = url::Url::parse(&q.url).map_err(|_| {
        (
            StatusCode::BAD_REQUEST,
            axum::Json(serde_json::json!({"error": "invalid url"})),
        )
    })?;
    if !is_safe_upstream_url(&parsed) {
        tracing::warn!(url = %q.url, "blocked unsafe upstream host in media proxy");
        return Err((
            StatusCode::BAD_REQUEST,
            axum::Json(serde_json::json!({"error": "disallowed upstream host"})),
        ));
    }

    let client = crate::komikindo::proxy_client();
    let range = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let mut response = None;
    for attempt in 0..3u64 {
        let mut attempt_req = client.get(parsed.clone());
        if let Some(r) = &range {
            attempt_req = attempt_req.header(header::RANGE, r);
        }
        match attempt_req.send().await {
            Ok(resp) if resp.status().is_success() => {
                response = Some(resp);
                break;
            }
            Ok(resp) if resp.status() == StatusCode::TOO_MANY_REQUESTS => {
                if attempt == 2 {
                    tracing::warn!(url = %parsed, "upstream rate limited after 3 attempts");
                    return Err((
                        StatusCode::BAD_GATEWAY,
                        axum::Json(serde_json::json!({"error": "upstream rate limited"})),
                    ));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400 * (attempt + 1))).await;
            }
            Ok(resp) => {
                let st = resp.status();
                tracing::warn!(url = %parsed, status = %st, "media proxy upstream rejected request");
                return Err((
                    StatusCode::BAD_GATEWAY,
                    axum::Json(serde_json::json!({"error": format!("upstream status {st}")})),
                ));
            }
            Err(err) => {
                if attempt == 2 {
                    tracing::warn!(url = %parsed, %err, "media proxy upstream fetch failed");
                    return Err((
                        StatusCode::BAD_GATEWAY,
                        axum::Json(serde_json::json!({"error": "upstream fetch failed"})),
                    ));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        }
    }

    let response = response.ok_or_else(|| {
        (
            StatusCode::BAD_GATEWAY,
            axum::Json(serde_json::json!({"error": "upstream unavailable"})),
        )
    })?;
    let upstream_status = StatusCode::from_u16(response.status().as_u16()).unwrap_or(StatusCode::OK);
    let is_hls = {
        let ct = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        ct.contains("mpegurl") || parsed.path().to_ascii_lowercase().ends_with(".m3u8")
    };

    if is_hls {
        let hls_ct: Option<HeaderValue> = response.headers().get(header::CONTENT_TYPE).cloned();
        let bytes = response.bytes().await.map_err(|err| {
            tracing::warn!(url = %parsed, %err, "failed to read HLS playlist bytes");
            (
                StatusCode::BAD_GATEWAY,
                axum::Json(serde_json::json!({"error": "playlist read failed"})),
            )
        })?;
        let text = String::from_utf8_lossy(&bytes);
        let mut out = String::with_capacity(text.len() * 2);
        for line in text.lines() {
            let t = line.trim();
            if t.is_empty() || t.starts_with('#') {
                let mut fixed = String::new();
                let mut rest = t;
                while let Some(pos) = rest.find("URI=\"") {
                    let before = &rest[..pos + 5];
                    let after = &rest[pos + 5..];
                    let Some(end) = after.find('"') else { break };
                    let raw = &after[..end];
                    if raw.starts_with("data:") {
                        fixed.push_str(before);
                        fixed.push_str(raw);
                        fixed.push('"');
                    } else {
                        let joined = parsed.join(raw).unwrap_or_else(|_| parsed.clone());
                        fixed.push_str(before);
                        fixed.push_str(&cdn_media_url(joined.as_str()));
                        fixed.push('"');
                    }
                    rest = &after[end + 1..];
                }
                fixed.push_str(rest);
                out.push_str(&fixed);
            } else {
                let joined = parsed.join(t).unwrap_or_else(|_| parsed.clone());
                out.push_str(&cdn_media_url(joined.as_str()));
            }
            out.push('\n');
        }
        let mut builder = Response::builder()
            .status(StatusCode::OK)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "public, max-age=30");
        if let Some(v) = &hls_ct {
            builder = builder.header(header::CONTENT_TYPE, v);
        } else {
            builder = builder.header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl");
        }
        return Ok(builder.body(axum::body::Body::from(out)).unwrap());
    }

    // Preserve 200 OK or 206 Partial Content so browser <video> / <audio> seeking works cleanly.
    let mut builder = Response::builder()
        .status(upstream_status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Length, Content-Range, Accept-Ranges",
        );
    for h in [
        &header::CONTENT_TYPE,
        &header::CONTENT_LENGTH,
        &header::CONTENT_RANGE,
        &header::ACCEPT_RANGES,
        &header::ETAG,
        &header::LAST_MODIFIED,
    ] {
        if let Some(v) = response.headers().get(h) {
            builder = builder.header(h, v);
        }
    }
    builder = builder.header(header::CACHE_CONTROL, "public, max-age=86400");
    let stream = response.bytes_stream();
    Ok(builder.body(axum::body::Body::from_stream(stream)).unwrap())
}
