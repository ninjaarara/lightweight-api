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
use std::{collections::HashSet, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;

const BASE_URL: &str = "https://mangatoon.mobi";
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Clone)]
struct MangaToonState {
    http: Client,
    token: Arc<String>,
    db: PgPool,
    policy: ApiKeyPolicy,
}

#[derive(Deserialize)]
struct FeedQuery {
    language: Option<String>,
    page: Option<u32>,
}

#[derive(Deserialize)]
struct LangQuery {
    language: Option<String>,
}

#[derive(Deserialize)]
struct SearchQuery {
    #[serde(alias = "query", alias = "word")]
    q: String,
    language: Option<String>,
}

type ApiResult<T> = Result<T, (StatusCode, Json<Value>)>;

pub fn router(token: Arc<String>, db: PgPool, policy: ApiKeyPolicy) -> Router {
    let http = Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(Policy::limited(5))
        .user_agent(UA)
        .build()
        .expect("mangatoon http client");
    let state = MangaToonState {
        http,
        token,
        db,
        policy,
    };

    Router::new()
        .route("/api/v1/mangatoon/hot", get(hot))
        .route("/api/v1/mangatoon/new", get(latest))
        .route("/api/v1/mangatoon/genres", get(genres))
        .route("/api/v1/mangatoon/genre/{tag_id}", get(by_genre))
        .route("/api/v1/mangatoon/search", get(search))
        .route("/api/v1/mangatoon/comic/{content_id}", get(comic_detail))
        .route(
            "/api/v1/mangatoon/comic/{content_id}/episodes/{episode_id}",
            get(episode_pages),
        )
        .with_state(state)
}

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": message.into() })))
}

async fn authorize(headers: &HeaderMap, state: &MangaToonState) -> ApiResult<()> {
    let required = state
        .policy
        .required(&state.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "security policy unavailable"))?;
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

fn normalize_lang(raw: Option<&str>) -> &'static str {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("en") => "en",
        Some("es") => "es",
        Some("pt") => "pt",
        Some("vi") => "vi",
        Some("th") => "th",
        Some("fr") => "fr",
        Some("ar") => "ar",
        _ => "id",
    }
}

fn valid_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_digit())
}

/* ============================================================================
   Lightweight HTML Parsing Helpers
   ============================================================================ */

fn html_decode(input: &str) -> String {
    input
        .replace("&#038;", "&")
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

fn extract_between<'a>(haystack: &'a str, start_marker: &str, end_marker: &str) -> Option<&'a str> {
    let s = haystack.find(start_marker)? + start_marker.len();
    let e = haystack[s..].find(end_marker)? + s;
    Some(&haystack[s..e])
}

fn parse_comic_cards(html: &str, lang: &str) -> Vec<Value> {
    let mut items = Vec::new();
    let mut seen = HashSet::new();

    // Cards are wrapped in <a href="https://mangatoon.mobi/{lang}/{slug}?content_id={id}"> <div class="item"> ...
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("content_id=") {
        let id_start = cursor + pos + "content_id=".len();
        let id_end = html[id_start..]
            .find(|c: char| !c.is_ascii_digit())
            .map(|o| id_start + o)
            .unwrap_or(html.len());
        let content_id = &html[id_start..id_end];
        cursor = id_end;

        if content_id.is_empty() || !seen.insert(content_id.to_string()) {
            continue;
        }

        let chunk_end = (id_end + 1400).min(html.len());
        let chunk = &html[id_end..chunk_end];

        let title = extract_between(chunk, "class=\"content-title\">", "</div>")
            .or_else(|| extract_between(chunk, "class=\"recommend-comics-title\">", "</div>"))
            .or_else(|| extract_between(chunk, "class=\"comics-title\">", "</div>"))
            .map(strip_tags)
            .filter(|s| !s.is_empty())
            .or_else(|| extract_between(chunk, "alt=\"", "\"").map(html_decode))
            .unwrap_or_else(|| format!("Comic {content_id}"));

        let cover_url = chunk.find("<img").and_then(|ip| {
            let ie = chunk[ip..].find('>')? + ip;
            let tag = &chunk[ip..=ie];
            extract_attr(tag, "data-src")
                .or_else(|| extract_attr(tag, "src"))
                .filter(|u| u.starts_with("http"))
        });

        let tags = extract_between(chunk, "class=\"content-tags\">", "</div>")
            .map(strip_tags)
            .map(|s| {
                s.split('/')
                    .map(|t| t.trim().to_string())
                    .filter(|t| !t.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        items.push(json!({
            "content_id": content_id,
            "title": title,
            "cover_url": cover_url,
            "tags": tags,
            "detail_endpoint": format!("/api/v1/mangatoon/comic/{content_id}?language={lang}"),
        }));
    }

    items
}

/* ============================================================================
   Handlers
   ============================================================================ */

async fn hot(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let lang = normalize_lang(q.language.as_deref());
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = format!("{BASE_URL}/{lang}/genre/hot?page={page}");

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/{lang}"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon read error: {e}")))?;

    let items = parse_comic_cards(&html, lang);
    Ok(Json(json!({
        "service": "mangatoon",
        "feed": "hot",
        "language": lang,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn latest(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let lang = normalize_lang(q.language.as_deref());
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = format!("{BASE_URL}/{lang}/genre/new?page={page}");

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/{lang}"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon upstream error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon read error: {e}")))?;

    let items = parse_comic_cards(&html, lang);
    Ok(Json(json!({
        "service": "mangatoon",
        "feed": "new",
        "language": lang,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn genres(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Query(q): Query<LangQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let lang = normalize_lang(q.language.as_deref());
    let list = [
        ("8", "Romance / Romantis"),
        ("10", "Fantasy / Fantasi"),
        ("7", "Action / Aksi"),
        ("2", "Comedy / Komedi"),
        ("119", "CEO"),
        ("101", "School Life"),
        ("121", "Drama"),
        ("136", "Urban"),
        ("32", "Horror / Horor"),
        ("94", "Revenge / Balas Dendam"),
        ("134", "Love / Asmara"),
        ("56", "Emotion / Perasaan"),
    ];
    let items: Vec<Value> = list
        .into_iter()
        .map(|(id, name)| {
            json!({
                "tag_id": id,
                "name": name,
                "endpoint": format!("/api/v1/mangatoon/genre/{id}?language={lang}"),
            })
        })
        .collect();
    Ok(Json(json!({
        "service": "mangatoon",
        "language": lang,
        "count": items.len(),
        "genres": items,
    })))
}

async fn by_genre(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Path(tag_id): Path<String>,
    Query(q): Query<FeedQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let tag_id = tag_id.trim().to_string();
    if !valid_id(&tag_id) {
        return Err(err(StatusCode::BAD_REQUEST, "tag_id must be numeric"));
    }
    let lang = normalize_lang(q.language.as_deref());
    let page = q.page.unwrap_or(1).clamp(1, 200);
    let url = format!("{BASE_URL}/{lang}/genre/tags/{tag_id}?page={page}");

    let html = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/{lang}"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon genre error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon read error: {e}")))?;

    let items = parse_comic_cards(&html, lang);
    Ok(Json(json!({
        "service": "mangatoon",
        "tag_id": tag_id,
        "language": lang,
        "page": page,
        "count": items.len(),
        "items": items,
    })))
}

async fn search(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Query(q): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let term = q.q.trim();
    if term.is_empty() || term.len() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "query parameter q (1-120 chars) is required"));
    }
    let lang = normalize_lang(q.language.as_deref());

    let html = state
        .http
        .get(format!("{BASE_URL}/{lang}/search"))
        .query(&[("word", term)])
        .header("Referer", format!("{BASE_URL}/{lang}"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon search error: {e}")))?
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon read error: {e}")))?;

    let items = parse_comic_cards(&html, lang);
    Ok(Json(json!({
        "service": "mangatoon",
        "language": lang,
        "query": term,
        "count": items.len(),
        "items": items,
    })))
}

async fn comic_detail(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Path(content_id): Path<String>,
    Query(q): Query<LangQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let content_id = content_id.trim().to_string();
    if !valid_id(&content_id) {
        return Err(err(StatusCode::BAD_REQUEST, "content_id must be numeric"));
    }
    let lang = normalize_lang(q.language.as_deref());
    let url = format!("{BASE_URL}/{lang}/detail/{content_id}/episodes");

    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/{lang}"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon detail error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "comic not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon read error: {e}")))?;

    let title = extract_between(&html, "class=\"detail-title", "</h1>")
        .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
        .filter(|s| !s.is_empty())
        .or_else(|| {
            extract_between(&html, "property=\"og:title\" content=\"", "\"")
                .map(html_decode)
        })
        .unwrap_or_else(|| format!("Comic {content_id}"));

    let status = extract_between(&html, "class=\"detail-status\">", "</div>")
        .map(strip_tags)
        .filter(|s| !s.is_empty());

    let cover_url = extract_between(&html, "class=\"detail-img\">", "</div>").and_then(|blk| {
        let ip = blk.find("<img")?;
        let ie = blk[ip..].find('>')? + ip;
        extract_attr(&blk[ip..=ie], "src").or_else(|| extract_attr(&blk[ip..=ie], "data-src"))
    });

    let synopsis = extract_between(&html, "class=\"detail-description-all", "</div>")
        .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
        .filter(|s| !s.is_empty())
        .or_else(|| {
            extract_between(&html, "property=\"og:description\" content=\"", "\"")
                .map(html_decode)
        });

    let mut tags = Vec::new();
    if let Some(tag_blk) = extract_between(&html, "class=\"detail-tags-info", "</div>") {
        for a in tag_blk.split("<a ").skip(1) {
            let block = a.split("</a>").next().unwrap_or(a);
            let href = extract_between(block, "href=\"", "\"").unwrap_or("");
            let tid = href.trim_end_matches('/').rsplit('/').next().unwrap_or("");
            let name = block
                .split_once('>')
                .map(|(_, r)| strip_tags(r))
                .unwrap_or_default();
            if !tid.is_empty() && !name.is_empty() {
                tags.push(json!({
                    "tag_id": tid,
                    "name": name,
                    "endpoint": format!("/api/v1/mangatoon/genre/{tid}?language={lang}"),
                }));
            }
        }
    }

    let watch_prefix = format!("/{lang}/watch/{content_id}/");
    let mut episodes = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find(&watch_prefix) {
        let ep_start = cursor + pos + watch_prefix.len();
        let ep_end = html[ep_start..]
            .find(|c: char| !c.is_ascii_digit())
            .map(|o| ep_start + o)
            .unwrap_or(html.len());
        let ep_id = &html[ep_start..ep_end];
        cursor = ep_end;
        if ep_id.is_empty() || !seen.insert(ep_id.to_string()) {
            continue;
        }
        let chunk_end = (ep_end + 450).min(html.len());
        let chunk = &html[ep_end..chunk_end];
        let ep_title = extract_between(chunk, "class=\"episode-title", "</div>")
            .and_then(|s| s.split_once('>').map(|(_, r)| strip_tags(r)))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Episode {}", episodes.len() + 1));
        let locked = chunk.contains("lock-icon") || chunk.contains("episode-lock");
        let idx = episodes.len() + 1;
        episodes.push(json!({
            "number": idx,
            "episode_id": ep_id,
            "title": ep_title,
            "locked": locked,
            "endpoint": format!("/api/v1/mangatoon/comic/{content_id}/episodes/{ep_id}?language={lang}"),
        }));
    }

    Ok(Json(json!({
        "service": "mangatoon",
        "language": lang,
        "content_id": content_id,
        "title": title,
        "status": status,
        "cover_url": cover_url,
        "synopsis": synopsis,
        "tags": tags,
        "episode_count": episodes.len(),
        "episodes": episodes,
    })))
}

async fn episode_pages(
    headers: HeaderMap,
    State(state): State<MangaToonState>,
    Path((content_id, episode_id)): Path<(String, String)>,
    Query(q): Query<LangQuery>,
) -> ApiResult<Json<Value>> {
    authorize(&headers, &state).await?;
    let content_id = content_id.trim().to_string();
    let episode_id = episode_id.trim().to_string();
    if !valid_id(&content_id) || !valid_id(&episode_id) {
        return Err(err(StatusCode::BAD_REQUEST, "content_id and episode_id must be numeric"));
    }
    let lang = normalize_lang(q.language.as_deref());
    let url = format!("{BASE_URL}/{lang}/watch/{content_id}/{episode_id}");

    let resp = state
        .http
        .get(&url)
        .header("Referer", format!("{BASE_URL}/{lang}/detail/{content_id}/episodes"))
        .send()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon episode error: {e}")))?;

    if resp.status() == StatusCode::NOT_FOUND {
        return Err(err(StatusCode::NOT_FOUND, "episode not found"));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| err(StatusCode::BAD_GATEWAY, format!("mangatoon read error: {e}")))?;

    let title = extract_between(&html, "property=\"og:title\" content=\"", "\"")
        .map(html_decode)
        .unwrap_or_else(|| format!("Comic {content_id} Episode {episode_id}"));

    let mut images = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor = 0;
    while let Some(pos) = html[cursor..].find("<img") {
        let start = cursor + pos;
        let Some(end_rel) = html[start..].find('>') else {
            break;
        };
        let tag = &html[start..=start + end_rel];
        cursor = start + end_rel + 1;

        let Some(img_url) = extract_attr(tag, "data-src").or_else(|| extract_attr(tag, "src")) else {
            continue;
        };
        let lower = img_url.to_ascii_lowercase();
        if !lower.starts_with("http")
            || lower.contains("cartoon-posters")
            || lower.contains("avatar")
            || lower.contains("logo")
            || lower.contains("icon")
            || !lower.contains("mangatoon")
            || !(lower.contains(".jpg")
                || lower.contains(".jpeg")
                || lower.contains(".png")
                || lower.contains(".webp"))
        {
            continue;
        }
        if seen.insert(img_url.clone()) {
            let page_num = images.len() + 1;
            images.push(json!({
                "page": page_num,
                "url": img_url,
            }));
        }
    }

    Ok(Json(json!({
        "service": "mangatoon",
        "language": lang,
        "content_id": content_id,
        "episode_id": episode_id,
        "title": title,
        "page_count": images.len(),
        "images": images,
    })))
}
