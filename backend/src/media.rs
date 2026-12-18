//! Generic signed media proxy with Range passthrough, HLS playlist rewriting,
//! constant-time HMAC verification, and SSRF protection.

use axum::extract::Request;
use axum::http::{StatusCode, header};
use axum::response::Response;
use futures_util::StreamExt;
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
    expected.len() == presented.len() && bool::from(expected.as_bytes().ct_eq(presented.as_bytes()))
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
pub fn cdn_media_url_with_headers(raw: &str, headers: &str) -> String {
    let base = cdn_base();
    let payload = format!("{raw}\n{headers}");
    format!(
        "{base}/media?url={}&headers={}&sig={}",
        urlencode(raw),
        urlencode(headers),
        sign(&payload)
    )
}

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
    let is_api = req.uri().path().starts_with("/api/v1")
        && !req.uri().path().starts_with("/api/v1/streaming/");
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

// Opaque, process-local capabilities for streaming sources. Entries share the
// original expiry across playlists and segments, so a playlist cannot extend it.
#[derive(Clone)]
struct StreamTarget {
    url: String,
    headers: String,
    expires: std::time::Instant,
    subtitle_encoding: Option<String>,
}
fn stream_targets() -> &'static std::sync::Mutex<std::collections::HashMap<String, StreamTarget>> {
    static TARGETS: std::sync::OnceLock<
        std::sync::Mutex<std::collections::HashMap<String, StreamTarget>>,
    > = std::sync::OnceLock::new();
    TARGETS.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}
fn issue_stream_token(url: &str, headers: &str, expires: std::time::Instant) -> Result<String, ()> {
    issue_media_token(url, headers, expires, None)
}
fn issue_media_token(
    url: &str,
    headers: &str,
    expires: std::time::Instant,
    subtitle_encoding: Option<&str>,
) -> Result<String, ()> {
    if expires <= std::time::Instant::now() {
        return Err(());
    }
    use sha2::{Digest, Sha256};
    static REVERSE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<[u8; 32], String>>> = std::sync::OnceLock::new();
    let reverse = REVERSE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()));
    let key: [u8; 32] = Sha256::digest(format!("{}\n{}\n{}", url, headers, subtitle_encoding.unwrap_or(""))).into();
    let mut targets = stream_targets().lock().map_err(|_| ())?;
    let mut reverse = reverse.lock().map_err(|_| ())?;
    if let Some(existing) = reverse.get(&key) {
        let required_remaining = expires.saturating_duration_since(std::time::Instant::now()).min(std::time::Duration::from_secs(300));
        if targets.get(existing).is_some_and(|target| target.expires.saturating_duration_since(std::time::Instant::now()) >= required_remaining) {
            return Ok(format!("/media?token={existing}"));
        }
    }
    if targets.len() >= 100_000 {
        targets.retain(|_, value| value.expires > std::time::Instant::now());
        reverse.retain(|_, token| targets.contains_key(token));
        if targets.len() >= 100_000 {
            return Err(());
        }
    }
    let token = uuid::Uuid::new_v4().simple().to_string();
    targets.insert(
        token.clone(),
        StreamTarget {
            url: url.to_owned(),
            headers: headers.to_owned(),
            expires,
            subtitle_encoding: subtitle_encoding.map(str::to_owned),
        },
    );
    reverse.insert(key, token.clone());
    Ok(format!("/media?token={token}"))
}
pub fn streaming_media_url(url: &str, headers: &str) -> Result<String, ()> {
    issue_stream_token(
        url,
        headers,
        std::time::Instant::now() + std::time::Duration::from_secs(7200),
    )
}
pub fn subtitle_media_url(url: &str, encoding: &str) -> Result<String, ()> {
    issue_media_token(
        url,
        "{}",
        std::time::Instant::now() + std::time::Duration::from_secs(7200),
        Some(encoding),
    )
}

fn subtitle_cache() -> &'static std::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, String)>> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, String)>>> = std::sync::OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}
fn subtitle_response(vtt: String) -> Response {
    Response::builder().status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/vtt; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "private, max-age=300")
        .body(axum::body::Body::from(vtt)).unwrap()
}

fn subtitle_to_vtt(bytes: &[u8], encoding: &str) -> Result<String, ()> {
    let encoding = match encoding.to_ascii_lowercase().as_str() {
        "macroman" | "mac-roman" => "macintosh".to_string(),
        value if value.starts_with("cp") && value[2..].chars().all(|c| c.is_ascii_digit()) => {
            format!("windows-{}", &value[2..])
        }
        value => value.to_owned(),
    };
    let charset = encoding_rs::Encoding::for_label(encoding.as_bytes()).ok_or(())?;
    let (text, _, had_errors) = charset.decode(bytes);
    if had_errors {
        return Err(());
    }
    let text = text
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    if text.trim_start().starts_with("WEBVTT") {
        return Ok(text);
    }
    if text.lines().any(|line| line.trim().eq_ignore_ascii_case("[Events]")) {
        return ass_to_vtt(&text);
    }
    static TIME: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let regex = TIME.get_or_init(|| regex::Regex::new(r"(\d{2,})\s*:\s*(\d{2})\s*:\s*(\d{2})\s*[,\.]\s*(\d{3})").unwrap());
    if !text.contains("-->") || !regex.is_match(&text) {
        return Err(());
    }
    Ok(format!("WEBVTT\n\n{}", regex.replace_all(&text, "$1:$2:$3.$4")))
}


// ASS override tags describe presentation. Preserve dialogue and timing as VTT;
// positioned drawings and karaoke styling cannot be represented faithfully.
fn ass_to_vtt(text: &str) -> Result<String, ()> {
    fn timestamp(value: &str) -> Option<String> {
        let fields: Vec<&str> = value.trim().split(':').collect();
        if fields.len() != 3 { return None; }
        let hours: u64 = fields[0].parse().ok()?;
        let minutes: u64 = fields[1].parse().ok()?;
        let (seconds, fraction) = fields[2].split_once('.')?;
        let seconds: u64 = seconds.parse().ok()?;
        if minutes >= 60 || seconds >= 60 || fraction.is_empty() || fraction.len() > 3 || !fraction.bytes().all(|b| b.is_ascii_digit()) { return None; }
        let millis: u64 = format!("{fraction:0<3}").parse().ok()?;
        Some(format!("{hours:02}:{minutes:02}:{seconds:02}.{millis:03}"))
    }
    static OVERRIDES: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let overrides = OVERRIDES.get_or_init(|| regex::Regex::new(r"\{[^}]*\}").unwrap());
    let mut events = false;
    let mut format: Vec<String> = Vec::new();
    let mut out = String::from("WEBVTT\n\n");
    let mut count = 0;
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with('[') { events = line.eq_ignore_ascii_case("[Events]"); continue; }
        if !events { continue; }
        let Some((key, value)) = line.split_once(':') else { continue; };
        if key.eq_ignore_ascii_case("Format") {
            format = value.split(',').map(|v| v.trim().to_ascii_lowercase()).collect();
        } else if key.eq_ignore_ascii_case("Dialogue") && !format.is_empty() {
            let (Some(start), Some(end), Some(body)) = (format.iter().position(|x| x == "start"), format.iter().position(|x| x == "end"), format.iter().position(|x| x == "text")) else { continue; };
            if body + 1 != format.len() { continue; }
            let fields: Vec<&str> = value.splitn(format.len(), ',').collect();
            if fields.len() != format.len() { continue; }
            let (Some(start), Some(end)) = (timestamp(fields[start]), timestamp(fields[end])) else { continue; };
            let raw = fields[body];
            if raw.contains("\\p1") || raw.contains("\\p2") { continue; }
            let body = overrides.replace_all(raw, "").replace("\\N", "\n").replace("\\n", "\n").replace("\\h", " ");
            let body = body.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
            if body.trim().is_empty() { continue; }
            out.push_str(&format!("{start} --> {end}\n{}\n\n", body.trim()));
            count += 1;
        }
    }
    if count == 0 { Err(()) } else { Ok(out) }
}

fn resolve_stream_token(token: &str) -> Option<StreamTarget> {
    if token.len() != 32 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut targets = stream_targets().lock().ok()?;
    let target = targets.get(token)?.clone();
    if target.expires <= std::time::Instant::now() {
        targets.remove(token);
        return None;
    }
    Some(target)
}

#[derive(serde::Deserialize)]
pub struct MediaQuery {
    url: Option<String>,
    sig: Option<String>,
    headers: Option<String>,
    token: Option<String>,
}

fn rewrite_playlist(
    text: &str,
    playlist_base: &url::Url,
    headers: Option<&str>,
    expires: Option<std::time::Instant>,
) -> Result<String, ()> {
    let child_url = |url: &str| match headers {
        Some(h) if expires.is_some() => issue_stream_token(url, h, expires.unwrap()),
        Some(h) => Ok(cdn_media_url_with_headers(url, h)),
        None => Ok(cdn_media_url(url)),
    };
    let resolve_child = |raw: &str| {
        let mut joined = playlist_base.join(raw).unwrap_or_else(|_| playlist_base.clone());
        // Some providers put their authorization token only on the master URL.
        // Never forward it across origins or replace a token supplied by the child.
        if joined.origin() == playlist_base.origin() && !joined.query_pairs().any(|(k, _)| k == "token") {
            if let Some((_, token)) = playlist_base.query_pairs().find(|(k, _)| k == "token") {
                joined.query_pairs_mut().append_pair("token", &token);
            }
        }
        joined
    };
    let mut out = String::with_capacity(text.len() * 2);
    static SUBTITLE_GROUP: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    static SUBTITLE_ATTR: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
    let subtitle_group = SUBTITLE_GROUP.get_or_init(|| {
        regex::Regex::new(r"(?i)^#EXT-X-MEDIA:(?:[^\r\n]*,)?TYPE=SUBTITLES(?:,|$)").unwrap()
    });
    let subtitle_attr =
        SUBTITLE_ATTR.get_or_init(|| regex::Regex::new(r#"(?i),SUBTITLES="[^"]*""#).unwrap());
    for line in text.lines() {
        let t = line.trim();
        if expires.is_some() && subtitle_group.is_match(t) {
            continue;
        }
        let stripped = if expires.is_some() && t.starts_with("#EXT-X-STREAM-INF:") {
            subtitle_attr.replace_all(t, "").into_owned()
        } else {
            t.to_owned()
        };
        let t = stripped.as_str();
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
                    let joined = resolve_child(raw);
                    fixed.push_str(before);
                    fixed.push_str(&child_url(joined.as_str())?);
                    fixed.push('"');
                }
                rest = &after[end + 1..];
            }
            fixed.push_str(rest);
            out.push_str(&fixed);
        } else {
            let joined = resolve_child(t);
            out.push_str(&child_url(joined.as_str())?);
        }
        out.push('\n');
    }
    Ok(out)
}

pub async fn media_proxy(
    axum::extract::Query(q): axum::extract::Query<MediaQuery>,
    req_headers: axum::http::HeaderMap,
) -> Result<Response, (StatusCode, axum::Json<Value>)> {
    let (target_url, target_headers, token_expires, subtitle_encoding) =
        if let Some(token) = q.token.as_deref() {
            let target = resolve_stream_token(token).ok_or_else(|| {
                (
                    StatusCode::FORBIDDEN,
                    axum::Json(serde_json::json!({"error":"invalid or expired media token"})),
                )
            })?;
            (
                target.url,
                Some(target.headers),
                Some(target.expires),
                target.subtitle_encoding,
            )
        } else {
            let url = q.url.ok_or_else(|| {
                (
                    StatusCode::BAD_REQUEST,
                    axum::Json(serde_json::json!({"error":"missing media url"})),
                )
            })?;
            let signed = match &q.headers {
                Some(h) => format!("{}\n{}", url, h),
                None => url.clone(),
            };
            if !verify_sig(&signed, q.sig.as_deref().unwrap_or("")) {
                return Err((
                    StatusCode::FORBIDDEN,
                    axum::Json(serde_json::json!({"error":"invalid signature"})),
                ));
            }
            (url, q.headers, None, None)
        };
    let parsed = url::Url::parse(&target_url).map_err(|_| {
        (
            StatusCode::BAD_REQUEST,
            axum::Json(serde_json::json!({"error":"invalid url"})),
        )
    })?;
    if !is_safe_upstream_url(&parsed) {
        return Err((
            StatusCode::BAD_REQUEST,
            axum::Json(serde_json::json!({"error":"disallowed upstream host"})),
        ));
    }
    let subtitle_key = subtitle_encoding.as_deref().map(|encoding| format!("{encoding}\n{target_url}"));
    if let Some(key) = &subtitle_key {
        if let Ok(mut cache) = subtitle_cache().lock() {
            if let Some((expires, vtt)) = cache.get(key) {
                if *expires > std::time::Instant::now() { return Ok(subtitle_response(vtt.clone())); }
            }
            cache.remove(key);
        }
    }
    let forwarded: serde_json::Map<String, Value> = target_headers
        .as_deref()
        .and_then(|h| serde_json::from_str(h).ok())
        .unwrap_or_default();
    let client = crate::komikindo::proxy_client();
    let range = req_headers
        .get(header::RANGE)
        .filter(|_| subtitle_encoding.is_none())
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let mut response = None;
    for attempt in 0..3u64 {
        let mut attempt_req = client.get(parsed.clone());
        // Match the streaming engine's default Referer unless the provider
        // explicitly supplied or removed it.
        if subtitle_encoding.is_none() && !forwarded.keys().any(|name| name.eq_ignore_ascii_case("referer")) {
            let referer = format!("{}/", parsed.origin().ascii_serialization());
            attempt_req = attempt_req.header(header::REFERER, referer);
        }
        for (name, value) in &forwarded {
            if matches!(
                name.to_ascii_lowercase().as_str(),
                "referer" | "origin" | "user-agent" | "accept" | "accept-language"
            ) {
                if let Some(value) = value.as_str() {
                    attempt_req = attempt_req.header(name.as_str(), value);
                }
            }
        }
        if let Some(r) = &range {
            attempt_req = attempt_req.header(header::RANGE, r);
        }
        match attempt_req.send().await {
            Ok(resp) if resp.status().is_success() => {
                response = Some(resp);
                break;
            }
            Ok(resp)
                if resp.status() == StatusCode::TOO_MANY_REQUESTS
                    || (subtitle_encoding.is_some() && resp.status().is_server_error()) =>
            {
                if attempt == 2 {
                    tracing::warn!("media upstream unavailable after 3 attempts");
                    return Err((
                        StatusCode::BAD_GATEWAY,
                        axum::Json(serde_json::json!({"error": "upstream unavailable"})),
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

    let mut response = response.ok_or_else(|| {
        (
            StatusCode::BAD_GATEWAY,
            axum::Json(serde_json::json!({"error": "upstream unavailable"})),
        )
    })?;
    if let Some(encoding) = subtitle_encoding {
        if encoding.starts_with("subsource-zip") {
            if parsed.scheme() != "https" || parsed.host_str() != Some("subsource.net") || !parsed.path().starts_with("/subtitle/") {
                return Err((StatusCode::BAD_REQUEST, axum::Json(serde_json::json!({"error":"invalid subtitle source"}))));
            }
            let html = response.text().await.map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle detail failed"}))))?;
            if html.len() > 2 * 1024 * 1024 { return Err((StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle detail too large"})))); }
            static DOWNLOAD: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
            let pattern = DOWNLOAD.get_or_init(|| regex::Regex::new(r"https://api\.subsource\.net/v1/subtitle/download/[a-fA-F0-9]+").unwrap());
            if html.contains("<title>Too Many Requests") {
                return Err((StatusCode::TOO_MANY_REQUESTS, axum::Json(serde_json::json!({"error":"subtitle provider rate limit reached; retry later"}))));
            }
            let url = pattern.find(&html).ok_or_else(|| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle download link missing"}))))?.as_str();
            response = client.get(url).send().await.map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle download failed"}))))?;
            if response.status() == StatusCode::TOO_MANY_REQUESTS {
                return Err((StatusCode::TOO_MANY_REQUESTS, axum::Json(serde_json::json!({"error":"subtitle provider rate limit reached; retry later"}))));
            }
            if !response.status().is_success() { return Err((StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle download rejected"})))); }
        }
        const MAX_SUBTITLE_BYTES: usize = 2 * 1024 * 1024;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| {
            (
                StatusCode::BAD_GATEWAY,
                axum::Json(serde_json::json!({"error":"subtitle download failed"})),
            )
        })? {
            if bytes.len().saturating_add(chunk.len()) > MAX_SUBTITLE_BYTES {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    axum::Json(serde_json::json!({"error":"subtitle too large"})),
                ));
            }
            bytes.extend_from_slice(&chunk);
        }
        if encoding.starts_with("subsource-zip") && bytes.starts_with(b"Rar!\x1a\x07") {
            let episode = encoding.strip_prefix("subsource-zip-").map(str::to_owned);
            bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, ()> {
                let mut limits = rar_reader::Limits::default();
                limits.max_memory = 32 * 1024 * 1024;
                limits.max_entry_size = MAX_SUBTITLE_BYTES as u64;
                limits.max_total_size = MAX_SUBTITLE_BYTES as u64;
                limits.max_entries = 256;
                limits.max_volumes = 1;
                let mut archive = rar_reader::Archive::with_limits(std::io::Cursor::new(bytes), limits).map_err(|_| ())?;
                let entries: Vec<(usize, String)> = archive.entries().iter().enumerate().filter(|(_, e)| e.is_file() && [".srt", ".vtt", ".ass", ".ssa"].iter().any(|ext| e.name.to_ascii_lowercase().ends_with(ext))).map(|(i,e)| (i,e.name.to_ascii_lowercase())).collect();
                let selected = if entries.len() == 1 { entries.first().map(|x| x.0) } else if let Some(ep) = episode {
                    let matches: Vec<_> = entries.iter().filter(|(_, name)| name.contains(&ep)).collect();
                    if matches.len() == 1 { Some(matches[0].0) } else { None }
                } else { entries.first().map(|x| x.0) }.ok_or(())?;
                archive.extract_to_vec(selected).map_err(|_| ())
            }).await.map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle archive extraction failed"}))))?
              .map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"unsupported or ambiguous RAR subtitle archive"}))))?;
        } else if encoding.starts_with("subsource-zip") {
            use std::io::Read;
            let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes)).map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"invalid subtitle archive"}))))?;
            let candidates: Vec<usize> = (0..archive.len()).filter(|&i| archive.by_index(i).map(|f| !f.is_dir() && [".srt", ".vtt", ".ass", ".ssa"].iter().any(|ext| f.name().to_ascii_lowercase().ends_with(ext))).unwrap_or(false)).collect();
            let selected = if candidates.len() == 1 { candidates.first().copied() } else if let Some(episode) = encoding.strip_prefix("subsource-zip-") {
                let matching: Vec<usize> = candidates.iter().copied().filter(|&i| archive.by_index(i).map(|f| f.name().to_ascii_lowercase().contains(episode)).unwrap_or(false)).collect();
                if matching.len() == 1 { matching.first().copied() } else { None }
            } else { candidates.first().copied() };
            let selected = selected.ok_or_else(|| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle archive has ambiguous files"}))))?;
            let file = archive.by_index(selected).map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"invalid subtitle archive"}))))?;
            let mut extracted = Vec::new();
            file.take((MAX_SUBTITLE_BYTES + 1) as u64).read_to_end(&mut extracted).map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle extraction failed"}))))?;
            if extracted.len() > MAX_SUBTITLE_BYTES { return Err((StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle too large"})))); }
            bytes = extracted;
        }
        let actual_encoding = if encoding.starts_with("subsource-zip") && std::str::from_utf8(&bytes).is_err() {
            let mut detector = chardetng::EncodingDetector::new();
            detector.feed(&bytes, true);
            detector.guess(None, true).name().to_owned()
        } else if encoding.starts_with("subsource-zip") { "UTF-8".to_owned() } else { encoding.clone() };
        let vtt = subtitle_to_vtt(&bytes, &actual_encoding).map_err(|_| {
            (
                StatusCode::BAD_GATEWAY,
                axum::Json(serde_json::json!({"error":"unsupported or invalid subtitle"})),
            )
        })?;
        if let Some(key) = subtitle_key {
            if let Ok(mut cache) = subtitle_cache().lock() {
                cache.retain(|_, (expires, _)| *expires > std::time::Instant::now());
                const MAX_CACHE_BYTES: usize = 16 * 1024 * 1024;
                let mut used: usize = cache.values().map(|(_, text)| text.len()).sum();
                while !cache.is_empty() && (cache.len() >= 200 || used.saturating_add(vtt.len()) > MAX_CACHE_BYTES) {
                    let Some(old_key) = cache.keys().next().cloned() else { break; };
                    if let Some((_, old)) = cache.remove(&old_key) { used = used.saturating_sub(old.len()); }
                }
                if vtt.len() <= MAX_CACHE_BYTES {
                    cache.insert(key, (std::time::Instant::now() + std::time::Duration::from_secs(3600), vtt.clone()));
                }
            }
        }
        return Ok(subtitle_response(vtt));
    }
    let upstream_status =
        StatusCode::from_u16(response.status().as_u16()).unwrap_or(StatusCode::OK);
    // Some upstreams deliberately label HLS playlists as images or serve them
    // without an m3u8 extension. Inspect the first bytes while preserving them
    // for ordinary streamed media.
    let first = response.chunk().await.map_err(|_| {
        (
            StatusCode::BAD_GATEWAY,
            axum::Json(serde_json::json!({"error":"media read failed"})),
        )
    })?;
    let is_hls = {
        let ct = response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let sniffed = first
            .as_ref()
            .map(|b| {
                b.iter()
                    .copied()
                    .skip_while(|b| b.is_ascii_whitespace())
                    .take(7)
                    .eq(b"#EXTM3U".iter().copied())
            })
            .unwrap_or(false);
        ct.contains("mpegurl") || parsed.path().to_ascii_lowercase().ends_with(".m3u8") || sniffed
    };
    if is_hls {
        let playlist_base = response.url().clone();
        let mut bytes = first.as_ref().map(|b| b.to_vec()).unwrap_or_default();
        while let Some(chunk) = response.chunk().await.map_err(|_| {
            (
                StatusCode::BAD_GATEWAY,
                axum::Json(serde_json::json!({"error":"playlist read failed"})),
            )
        })? {
            if bytes.len().saturating_add(chunk.len()) > 4 * 1024 * 1024 {
                return Err((
                    StatusCode::BAD_GATEWAY,
                    axum::Json(serde_json::json!({"error":"playlist too large"})),
                ));
            }
            bytes.extend_from_slice(&chunk);
        }
        let text = String::from_utf8_lossy(&bytes);
        let out = rewrite_playlist(
            &text,
            &playlist_base,
            target_headers.as_deref(),
            token_expires,
        )
        .map_err(|_| {
            (
                StatusCode::SERVICE_UNAVAILABLE,
                axum::Json(
                    serde_json::json!({"error":"media token capacity exhausted or expired"}),
                ),
            )
        })?;
        let mut builder = Response::builder()
            .status(StatusCode::OK)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "public, max-age=30");
        builder = builder.header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl");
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
    let stream =
        futures_util::stream::once(
            async move { Ok::<_, reqwest::Error>(first.unwrap_or_default()) },
        )
        .chain(response.bytes_stream());
    Ok(builder.body(axum::body::Body::from_stream(stream)).unwrap())
}

#[cfg(test)]
mod streaming_proxy_tests {
    use super::*;
    #[test]
    fn playlist_rewrites_segments_and_keys_with_signed_headers() {
        let base = url::Url::parse("https://cdn.example/video/master.m3u8").unwrap();
        let out = rewrite_playlist(
            "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\nsegment.ts\n",
            &base,
            Some("{}"),
            None,
        )
        .unwrap();
        assert_eq!(out.matches("headers=%7B%7D").count(), 2);
        assert!(out.contains("key.bin"));
        assert!(out.contains("segment.ts"));
    }
    #[test]
    fn opaque_playlist_uses_only_external_subtitles() {
        let base = url::Url::parse("https://example.com/master.m3u8").unwrap();
        let manifest = "#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",URI=\"sub.m3u8\"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",URI=\"audio.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=1000,SUBTITLES=\"s\",AUDIO=\"a\"\nvideo.m3u8\n";
        let expires = std::time::Instant::now() + std::time::Duration::from_secs(60);
        let out = rewrite_playlist(manifest, &base, Some("{}"), Some(expires)).unwrap();
        assert!(!out.contains("SUBTITLES"));
        assert!(out.contains("TYPE=AUDIO"));
        assert_eq!(out.matches("/media?token=").count(), 2);
    }
    #[test]
    fn subtitles_are_converted_to_vtt_with_declared_encoding() {
        let srt = b"1\r\n00:00:01,200 --> 00:00:03,450\r\nCaf\xe9\r\n";
        let converted = subtitle_to_vtt(srt, "CP1252").unwrap();
        assert!(converted.starts_with("WEBVTT\n\n"));
        assert!(converted.contains("00:00:01.200 --> 00:00:03.450"));
        assert!(converted.contains("Caf\u{e9}"));
        assert!(subtitle_to_vtt(b"not a subtitle", "utf-8").is_err());
        assert!(
            subtitle_to_vtt(b"WEBVTT\n\n", "UTF-8")
                .unwrap()
                .starts_with("WEBVTT")
        );
        assert!(subtitle_to_vtt(srt, "unknown-charset").is_err());
        let token = subtitle_media_url("https://subs5.strem.io/secret.srt", "CP1252").unwrap();
        assert!(token.starts_with("/media?token="));
        assert!(!token.contains("strem.io"));
    }
    #[test]
    fn converts_ass_dialogue_with_commas_and_linebreaks() {
        let ass = "[Script Info]\nTitle: Example\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.23,0:00:03.45,Default,{\\i1}Hello, world!\\NSecond line\nComment: 0,0:00:03.00,0:00:04.00,Default,ignore\n";
        let vtt = subtitle_to_vtt(ass.as_bytes(), "UTF-8").unwrap();
        assert!(vtt.contains("00:00:01.230 --> 00:00:03.450\nHello, world!\nSecond line"));
        assert!(!vtt.contains("ignore"));
    }
    #[test]
    fn playlist_passes_master_token_only_to_same_origin() {
        let base = url::Url::parse("https://cdn.example/master.m3u8?token=secret").unwrap();
        let expires = std::time::Instant::now() + std::time::Duration::from_secs(60);
        let out = rewrite_playlist("#EXTM3U\nchild.m3u8\nhttps://other.example/other.m3u8\n", &base, Some("{}"), Some(expires)).unwrap();
        let urls: Vec<_> = out.lines().filter_map(|line| line.strip_prefix("/media?token=")).map(|token| resolve_stream_token(token).unwrap().url).collect();
        assert_eq!(urls[0], "https://cdn.example/child.m3u8?token=secret");
        assert_eq!(urls[1], "https://other.example/other.m3u8");
    }
    #[test]
    fn repeated_playlist_targets_reuse_tokens_without_mixing_headers() {
        let expiry = std::time::Instant::now() + std::time::Duration::from_secs(600);
        let first = issue_stream_token("https://cdn.example/segment.ts", r#"{"Referer":"https://a.example"}"#, expiry).unwrap();
        let second = issue_stream_token("https://cdn.example/segment.ts", r#"{"Referer":"https://a.example"}"#, expiry).unwrap();
        let other = issue_stream_token("https://cdn.example/segment.ts", r#"{"Referer":"https://b.example"}"#, expiry).unwrap();
        assert_eq!(first, second);
        assert_ne!(first, other);
    }
    #[test]
    fn opaque_tokens_hide_url_and_headers_and_expire() {
        let url = "https://private-provider.example/playlist.m3u8";
        let headers = r#"{"Referer":"https://private-provider.example"}"#;
        let opaque = streaming_media_url(url, headers).unwrap();
        assert!(opaque.starts_with("/media?token="));
        assert!(!opaque.contains("private-provider"));
        assert!(!opaque.contains("headers"));
        let token = opaque.split('=').last().unwrap();
        let target = resolve_stream_token(token).unwrap();
        assert_eq!(target.url, url);
        assert_eq!(target.headers, headers);
        assert!(resolve_stream_token("not-a-token").is_none());
        assert!(issue_stream_token(url, headers, std::time::Instant::now()).is_err());
        let out = rewrite_playlist(
            "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\nsegment.ts\n",
            &url::Url::parse(url).unwrap(),
            Some(headers),
            Some(target.expires),
        )
        .unwrap();
        assert_eq!(out.matches("/media?token=").count(), 2);
        assert!(!out.contains("private-provider"));
        assert!(!out.contains("key.bin"));
        assert!(!out.contains("segment.ts"));
    }
    #[test]
    fn signed_provider_headers_cannot_be_changed() {
        let url = "https://example.com/master.m3u8";
        let headers = r#"{"Referer":"https://provider.example/"}"#;
        let payload = format!("{url}\n{headers}");
        let sig = sign(&payload);
        assert!(verify_sig(&payload, &sig));
        assert!(!verify_sig(&format!("{url}\n{{}}"), &sig));
        assert!(cdn_media_url_with_headers(url, headers).contains("headers="));
        assert!(!is_safe_upstream_url(
            &url::Url::parse("http://127.0.0.1/").unwrap()
        ));
    }
}
