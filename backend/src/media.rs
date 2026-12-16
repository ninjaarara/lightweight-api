//! Generic media proxy served from cdn.suraweb.tech.
//!
//! Any media URL (image / video / audio / file) returned by the API is
//! rewritten to https://cdn.suraweb.tech/media?url=<enc>&sig=<hex>. The sig is
//! HMAC-SHA256(secret, url) truncated to 16 hex chars so the proxy cannot be
//! used as an open relay by third parties. Supports HTTP Range passthrough
//! so video/audio streaming can seek.

use axum::extract::{Request, State};
use axum::response::Response;
use serde_json::Value;
use sha2::{Digest, Sha256};

pub const CDN_BASE: &str = "https://cdn.suraweb.tech";

fn secret() -> String {
    std::env::var("MEDIA_SIGN_KEY").unwrap_or_else(|_| "lwapi-media-sign-default-v1".to_string())
}

fn sign(url: &str) -> String {
    // HMAC-SHA256 (hand-rolled, key longer than block → hash key first).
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

/// Build a cdn.suraweb.tech media URL for any upstream media URL.
pub fn cdn_media_url(raw: &str) -> String {
    format!("{CDN_BASE}/media?url={}&sig={}", urlencode(raw), sign(raw))
}

const MEDIA_KEYS: &[&str] = &["cover_url", "thumbnail", "image", "proxy_url", "poster", "cover", "hls_url", "subtitle_url", "video_url", "stream_url"];

fn looks_like_media(u: &str) -> bool {
    let lower = u.to_ascii_lowercase();
    let path = lower.split('?').next().unwrap_or("");
    let ext_ok = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".mp4", ".m4v", ".mp3", ".m4a", ".webm", ".mkv", ".ts", ".pdf", ".m3u8"]
        .iter()
        .any(|e| path.ends_with(e));
    ext_ok || lower.contains("/media/") || lower.contains("video/media")
}

/// Recursively rewrite media URLs inside a JSON response to cdn URLs.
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
                    "hls_url" | "subtitle_url" | "subtitles" => {
                        match val {
                            Value::String(s) => {
                                if s.starts_with("http") {
                                    *val = Value::String(cdn_media_url(s));
                                }
                            }
                            Value::Object(inner) => {
                                for v in inner.values_mut() {
                                    if let Some(s) = v.as_str() {
                                        if s.starts_with("http") {
                                            *v = Value::String(cdn_media_url(s));
                                        }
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
                        if let Some(s) = val.as_str() {
                            if s.starts_with("http") && looks_like_media(s) {
                                *val = Value::String(cdn_media_url(s));
                            }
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

/// Axum middleware: parse JSON responses and rewrite media URLs, then pass on.
pub async fn rewrite_middleware(req: Request, next: axum::middleware::Next) -> Response {
    let is_api = req.uri().path().starts_with("/api/v1");
    let resp = next.run(req).await;
    if !is_api {
        return resp;
    }
    let is_json = resp
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|c| c.starts_with("application/json"))
        .unwrap_or(false);
    if !is_json {
        return resp;
    }
    let (parts, body) = resp.into_parts();
    let bytes = match axum::body::to_bytes(body, 8 * 1024 * 1024).await {
        Ok(b) => b,
        Err(_) => return Response::builder().status(500).body(axum::body::Body::empty()).unwrap(),
    };
    let mut value: Value = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(_) => return Response::from_parts(parts, axum::body::Body::from(bytes)),
    };
    rewrite_media(&mut value);
    let out = serde_json::to_vec(&value).unwrap_or_else(|_| bytes.to_vec());
    Response::from_parts(
        parts,
        axum::body::Body::from(out),
    )
}

#[derive(serde::Deserialize)]
pub struct MediaQuery {
    url: String,
    sig: String,
}


pub async fn media_proxy(
    axum::extract::Query(q): axum::extract::Query<MediaQuery>,
    req_headers: axum::http::HeaderMap,
) -> Result<Response, (axum::http::StatusCode, axum::Json<Value>)> {
    if q.sig != sign(&q.url) {
        return Err((axum::http::StatusCode::FORBIDDEN, axum::Json(serde_json::json!({"error": "invalid signature"}))));
    }
    let parsed = url::Url::parse(&q.url)
        .map_err(|_| (axum::http::StatusCode::BAD_REQUEST, axum::Json(serde_json::json!({"error": "invalid url"}))))?;
    let client = crate::komikindo::proxy_client();
    let range = req_headers.get(axum::http::header::RANGE).and_then(|v| v.to_str().ok()).map(|s| s.to_string());
    // Upstream image CDNs rate-limit bursts with transient 403/429 — retry.
    let mut response = None;
    for attempt in 0..3u64 {
        let mut attempt_req = client.get(parsed.clone());
        if let Some(r) = &range {
            attempt_req = attempt_req.header(axum::http::header::RANGE, r);
        }
        let r = attempt_req.send().await;
        match r {
            Ok(resp) if resp.status().is_success() => { response = Some(resp); break; }
            Ok(resp) if resp.status() == 403 || resp.status() == 429 => {
                if attempt == 2 {
                    return Err((axum::http::StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error": "upstream rate limited"}))));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400 * (attempt + 1))).await;
            }
            Ok(resp) => {
                return Err((axum::http::StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error": format!("upstream status {}", resp.status())}))));
            }
            Err(_) => {
                if attempt == 2 {
                    return Err((axum::http::StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error": "upstream fetch failed"}))));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
            }
        }
    }
    let response = response.unwrap();
    let is_hls = {
        let ct = response.headers().get(axum::http::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
        ct.contains("mpegurl") || parsed.path().to_ascii_lowercase().ends_with(".m3u8")
    };
    if is_hls {
        // Playlist: rewrite every segment/variant URI (absolute or relative) to
        // signed cdn URLs so the player streams everything through cdn.suraweb.tech.
        let hls_ct: Option<axum::http::HeaderValue> = response.headers().get(axum::http::header::CONTENT_TYPE).cloned();
        let hls_ct: Option<axum::http::HeaderValue> = response.headers().get(axum::http::header::CONTENT_TYPE).cloned();
        let bytes = response
            .bytes()
            .await
            .map_err(|_| (axum::http::StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error": "playlist read failed"}))))?;
        let text = String::from_utf8_lossy(&bytes);
        let mut out = String::with_capacity(text.len() * 2);
        for line in text.lines() {
            let t = line.trim();
            if t.is_empty() || t.starts_with('#') {
                // attribute URIs (e.g. #EXT-X-KEY:...URI="https://...") get rewritten too
                let mut fixed = String::new();
                let mut rest = t;
                loop {
                    match rest.find("URI=\"") {
                        Some(pos) => {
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
                        None => break,
                    }
                }
                fixed.push_str(rest);
                out.push_str(&fixed);
            } else {
                let joined = parsed.join(t).unwrap_or_else(|_| parsed.clone());
                out.push_str(&cdn_media_url(joined.as_str()));
            }
            out.push('\n');
        }
        let mut builder = Response::builder().status(axum::http::StatusCode::OK);
        if let Some(v) = &hls_ct {
            builder = builder.header(axum::http::header::CONTENT_TYPE, v);
        }
        builder = builder.header(axum::http::header::CACHE_CONTROL, "public, max-age=86400");
        return Ok(builder.body(axum::body::Body::from(out)).unwrap());
    }
    let mut builder = Response::builder().status(axum::http::StatusCode::OK);
    for h in [&axum::http::header::CONTENT_TYPE, &axum::http::header::CONTENT_LENGTH, &axum::http::header::CONTENT_RANGE, &axum::http::header::ACCEPT_RANGES, &axum::http::header::ETAG, &axum::http::header::LAST_MODIFIED] {
        if let Some(v) = response.headers().get(h) {
            builder = builder.header(h, v);
        }
    }
    builder = builder.header(axum::http::header::CACHE_CONTROL, "public, max-age=86400");
    let stream = response.bytes_stream();
    Ok(builder.body(axum::body::Body::from_stream(stream)).unwrap())
}
