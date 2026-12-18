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
    static DEVELOPMENT_KEY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    std::env::var("MEDIA_SIGN_KEY").ok().filter(|key| key.len() >= 32).or_else(|| std::env::var("ADMIN_API_TOKEN").ok().filter(|key| key.len() >= 32)).unwrap_or_else(|| DEVELOPMENT_KEY.get_or_init(|| format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())).clone())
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
    mac.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

fn verify_sig(url: &str, presented: &str) -> bool {
    let expected = sign(url);
    expected.len() == presented.len() && bool::from(expected.as_bytes().ct_eq(presented.as_bytes()))
}

/// Issue an opaque media capability without exposing upstream URLs or headers.
pub fn cdn_media_url_with_headers(raw: &str, headers: &str) -> String {
    streaming_media_url(raw, headers).map(|path| format!("{}{path}", cdn_base())).unwrap_or_default()
}

pub fn cdn_media_url(raw: &str) -> String {
    cdn_media_url_with_headers(raw, "{}")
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
        return match ip.to_canonical() {
            IpAddr::V4(v4) => {
                !v4.is_loopback()
                    && !v4.is_private()
                    && !v4.is_link_local()
                    && !v4.is_broadcast()
                    && !v4.is_unspecified()
                    && !v4.is_multicast()
                    && !(v4.octets()[0] == 100 && (64..=127).contains(&v4.octets()[1]))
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

async fn safe_client(parsed: &url::Url) -> Result<reqwest::Client, (StatusCode, axum::Json<Value>)> {
    let denied = || (StatusCode::BAD_REQUEST, axum::Json(serde_json::json!({"error":"disallowed upstream address"})));
    if !is_safe_upstream_url(parsed) { return Err(denied()); }
    let host = parsed.host_str().unwrap_or("").trim_matches(['[', ']']);
    let port = parsed.port_or_known_default().unwrap_or(443);
    let mut addresses: Vec<_> = tokio::net::lookup_host((host, port)).await.map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"upstream DNS lookup failed"}))))?.collect();
    if addresses.is_empty() || addresses.iter().any(|addr| {
        let check = url::Url::parse(&format!("http://{}/", addr)).ok();
        !check.as_ref().is_some_and(is_safe_upstream_url)
    }) { return Err(denied()); }
    // The movies engine validates sources over IPv4; keep the proxy on the
    // same egress family when available because some CDNs bind links to an IP.
    if addresses.iter().any(|addr| addr.is_ipv4()) { addresses.retain(|addr| addr.is_ipv4()); }
    reqwest::Client::builder().no_proxy().user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36").timeout(std::time::Duration::from_secs(20)).redirect(reqwest::redirect::Policy::none()).resolve_to_addrs(host, &addresses).build().map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"upstream client unavailable"}))))
}

/// Recursively rewrite media URLs inside a JSON response to signed proxy URLs.
pub fn rewrite_media(v: &mut Value) {
    rewrite_media_in_context(v, false);
}

fn rewrite_media_in_context(v: &mut Value, media_collection: bool) {
    if v.as_str().is_some_and(|s| !cdn_base().is_empty() && s.starts_with(&format!("{}/media?token=", cdn_base()))) { return; }
    match v {
        Value::Object(map) => {
            for (k, val) in map.iter_mut() {
                match k.as_str() {
                    "images" | "downloads" => {
                        if val.is_array() {
                            for item in val.as_array_mut().unwrap() {
                                if let Some(url) = item.as_str().filter(|url| url.starts_with("http://") || url.starts_with("https://")) {
                                    *item = Value::String(cdn_media_url(url));
                                } else {
                                    rewrite_media_in_context(item, true);
                                }
                            }
                            continue;
                        }
                        rewrite_media_in_context(val, true);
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
                    "cover" | "cover_url" | "thumbnail" | "image" | "poster" | "proxy_url" | "download_url" | "cdn_url" => {
                        if let Some(s) = val.as_str() {
                            if s.starts_with("http") {
                                *val = Value::String(cdn_media_url(s));
                            }
                        } else if val.is_object() || val.is_array() {
                            rewrite_media(val);
                        }
                    }
                    "url" => {
                        if val.as_str().is_some_and(|s| !cdn_base().is_empty() && s.starts_with(&format!("{}/media?token=", cdn_base()))) { continue; }
                        if let Some(s) = val.as_str()
                            && s.starts_with("http")
                            && (media_collection || looks_like_media(s))
                        {
                            *val = Value::String(cdn_media_url(s));
                        } else if val.as_str().is_some_and(|s| s.starts_with("http://") || s.starts_with("https://")) {
                            *val = Value::Null;
                        }
                    }
                    _ => rewrite_media(val),
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                rewrite_media_in_context(item, media_collection);
            }
        }
        Value::String(s) if s.starts_with("http://") || s.starts_with("https://") => { *v = Value::Null; }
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
// Authenticated encryption keeps upstream details confidential while allowing every
// instance with the same MEDIA_SIGN_KEY to validate tokens after a restart.
fn issue_stream_token(url: &str, headers: &str, expires: std::time::Instant) -> Result<String, ()> {
    issue_media_token(url, headers, expires, None)
}
fn issue_media_token(url: &str, headers: &str, expires: std::time::Instant, subtitle_encoding: Option<&str>) -> Result<String, ()> {
    use base64::Engine;
    use ring::{aead, rand::{SecureRandom, SystemRandom}};
    let remaining = expires.checked_duration_since(std::time::Instant::now()).ok_or(())?;
    if remaining.as_secs() == 0 || remaining > std::time::Duration::from_secs(7200) { return Err(()); }
    let deadline = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_| ())?.as_secs().checked_add(remaining.as_secs()).ok_or(())?;
    let mut data = serde_json::to_vec(&serde_json::json!({"url":url,"headers":headers,"expires":deadline,"subtitle_encoding":subtitle_encoding})).map_err(|_| ())?;
    if data.len() > 8192 { return Err(()); }
    let key_bytes = Sha256::digest(format!("lightweight-api/media/v1:{}", secret()).as_bytes());
    let key = aead::LessSafeKey::new(aead::UnboundKey::new(&aead::AES_256_GCM, &key_bytes).map_err(|_| ())?);
    let mut nonce = [0u8; 12];
    SystemRandom::new().fill(&mut nonce).map_err(|_| ())?;
    key.seal_in_place_append_tag(aead::Nonce::assume_unique_for_key(nonce), aead::Aad::from(b"media-v1"), &mut data).map_err(|_| ())?;
    let mut encoded = nonce.to_vec(); encoded.extend(data);
    Ok(format!("/media?token=v1.{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(encoded)))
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
    use base64::Engine;
    use ring::aead;
    let token = token.strip_prefix("v1.")?;
    if token.len() > 12000 { return None; }
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(token).ok()?;
    if bytes.len() < 28 { return None; }
    let (nonce, encrypted) = bytes.split_at(12);
    let mut ciphertext = encrypted.to_vec();
    let nonce: [u8; 12] = nonce.try_into().ok()?;
    let key_bytes = Sha256::digest(format!("lightweight-api/media/v1:{}", secret()).as_bytes());
    let key = aead::LessSafeKey::new(aead::UnboundKey::new(&aead::AES_256_GCM, &key_bytes).ok()?);
    let plaintext = key.open_in_place(aead::Nonce::assume_unique_for_key(nonce), aead::Aad::from(b"media-v1"), &mut ciphertext).ok()?;
    let data: Value = serde_json::from_slice(plaintext).ok()?;
    let exp = data.get("expires")?.as_u64()?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
    let remaining = exp.checked_sub(now)?;
    if remaining == 0 || remaining > 7200 { return None; }
    Some(StreamTarget { url: data.get("url")?.as_str()?.to_owned(), headers: data.get("headers")?.as_str()?.to_owned(), expires: std::time::Instant::now() + std::time::Duration::from_secs(remaining), subtitle_encoding: data.get("subtitle_encoding").and_then(Value::as_str).map(str::to_owned) })
}

#[derive(serde::Deserialize)]
pub struct MediaQuery {
    url: Option<String>,
    sig: Option<String>,
    headers: Option<String>,
    token: Option<String>,
    exp: Option<u64>,
}

fn rewrite_playlist(
    text: &str,
    playlist_base: &url::Url,
    headers: Option<&str>,
    expires: Option<std::time::Instant>,
) -> Result<String, ()> {
    let child_url = |url: &str| match headers {
        Some(h) if expires.is_some() => issue_stream_token(url, h, expires.unwrap()),
        Some(h) => issue_stream_token(url, h, std::time::Instant::now() + std::time::Duration::from_secs(7200)).map(|path| format!("{}{path}", cdn_base())),
        None => issue_stream_token(url, "{}", std::time::Instant::now() + std::time::Duration::from_secs(7200)).map(|path| format!("{}{path}", cdn_base())),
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
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();
            let exp = q.exp.filter(|exp| *exp > now && *exp <= now + 7200).ok_or_else(|| (StatusCode::FORBIDDEN, axum::Json(serde_json::json!({"error":"expired media signature"}))))?;
            let signed = match &q.headers {
                Some(h) => format!("{}\n{}\n{exp}", url, h),
                None => format!("{}\n{exp}", url),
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
    let range = req_headers
        .get(header::RANGE)
        .filter(|_| subtitle_encoding.is_none())
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let mut response = None;
    let mut current_url = parsed.clone();
    let mut redirect_count = 0;
    for attempt in 0..3u64 {
      loop {
        let client = safe_client(&current_url).await?;
        let mut attempt_req = client.get(current_url.clone());
        // Match the streaming engine's default Referer unless the provider
        // explicitly supplied or removed it.
        if subtitle_encoding.is_none() && !forwarded.keys().any(|name| name.eq_ignore_ascii_case("referer")) {
            let referer = format!("{}/", current_url.origin().ascii_serialization());
            attempt_req = attempt_req.header(header::REFERER, referer);
        }
        for (name, value) in &forwarded {
            let normalized = name.to_ascii_lowercase();
            let safe_redirect_referer = normalized == "referer" && value.as_str().and_then(|s| url::Url::parse(s).ok()).is_some_and(|u| matches!(u.scheme(), "http" | "https") && u.username().is_empty() && u.password().is_none() && u.query().is_none() && u.fragment().is_none());
            if (current_url.origin() == parsed.origin() || safe_redirect_referer) && matches!(
                normalized.as_str(), "referer" | "origin" | "user-agent" | "accept" | "accept-language"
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
            Ok(resp) if resp.status().is_redirection() => {
                redirect_count += 1;
                if redirect_count > 5 { return Err((StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"too many upstream redirects"})))); }
                let location = resp.headers().get(header::LOCATION).and_then(|value| value.to_str().ok()).ok_or_else(|| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"invalid upstream redirect"}))))?;
                current_url = current_url.join(location).map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"invalid upstream redirect"}))))?;
                continue;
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
                break;
            }
            Ok(resp) => {
                let st = resp.status();
                tracing::warn!(status = %st, "media proxy upstream rejected request");
                return Err((
                    StatusCode::BAD_GATEWAY,
                    axum::Json(serde_json::json!({"error": format!("upstream status {st}")})),
                ));
            }
            Err(err) => {
                if attempt == 2 {
                    tracing::warn!(error = %err.without_url(), "media proxy upstream fetch failed");
                    return Err((
                        StatusCode::BAD_GATEWAY,
                        axum::Json(serde_json::json!({"error": "upstream fetch failed"})),
                    ));
                }
                tokio::time::sleep(std::time::Duration::from_millis(400)).await;
                break;
            }
        }
      }
      if response.is_some() { break; }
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
            let download_url = url::Url::parse(url).map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"invalid subtitle download"}))))?;
            response = safe_client(&download_url).await?.get(download_url).send().await.map_err(|_| (StatusCode::BAD_GATEWAY, axum::Json(serde_json::json!({"error":"subtitle download failed"}))))?;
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
    builder = builder.header(header::CACHE_CONTROL, "private, max-age=60");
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
    fn generic_media_fields_and_image_arrays_hide_upstream() {
        let mut body = serde_json::json!({"data":{"video_url":"https://v.melolo.com/movie.webp", "source_url":"https://private.example/detail", "images":["https://private.example/cover.jpg", {"url":"https://private.example/page.jpg"}]}});
        rewrite_media(&mut body);
        let text = body.to_string();
        assert!(!text.contains("melolo.com"));
        assert!(!text.contains("private.example"));
        assert!(body["data"]["source_url"].is_null());
        assert_eq!(text.matches("/media?token=").count(), 3);
    }
    #[test]
    fn playlist_rewrites_segments_and_keys_with_opaque_tokens() {
        let base = url::Url::parse("https://cdn.example/video/master.m3u8").unwrap();
        let out = rewrite_playlist(
            "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\nsegment.ts\n",
            &base,
            Some("{}"),
            None,
        )
        .unwrap();
        assert_eq!(out.matches("/media?token=").count(), 2);
        assert!(!out.contains("key.bin"));
        assert!(!out.contains("segment.ts"));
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
        assert_ne!(first, second);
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
        let mut tampered = token.as_bytes().to_vec();
        let index = tampered.len() / 2;
        tampered[index] = if tampered[index] == b'A' { b'B' } else { b'A' };
        assert!(resolve_stream_token(std::str::from_utf8(&tampered).unwrap()).is_none());
        assert!(issue_stream_token(url, headers, std::time::Instant::now()).is_err());
        assert!(issue_stream_token(url, headers, std::time::Instant::now() + std::time::Duration::from_millis(500)).is_err());
        assert!(issue_stream_token(url, headers, std::time::Instant::now() + std::time::Duration::from_secs(7201)).is_err());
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
        let opaque = cdn_media_url_with_headers(url, headers);
        assert!(opaque.contains("/media?token="));
        assert!(!opaque.contains("example.com"));
        assert!(!opaque.contains("headers="));
        assert!(!is_safe_upstream_url(
            &url::Url::parse("http://127.0.0.1/").unwrap()
        ));
        assert!(!is_safe_upstream_url(&url::Url::parse("http://[::ffff:127.0.0.1]/").unwrap()));
        assert!(!is_safe_upstream_url(&url::Url::parse("http://100.64.0.1/").unwrap()));
        assert!(is_safe_upstream_url(&url::Url::parse("https://example.com/").unwrap()));
        assert!(cdn_media_url(url).contains("/media?token="));
    }
}
