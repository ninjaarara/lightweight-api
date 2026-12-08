use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{MatchedPath, Path, Query, Request, State},
    middleware::{self, Next},
    http::{header::{AUTHORIZATION, COOKIE, SET_COOKIE}, HeaderMap, HeaderValue, StatusCode},
    routing::{get, patch, post},
    response::Response,
    Json, Router,
};
use prometheus::{Encoder, HistogramOpts, HistogramVec, IntCounterVec, IntGauge, Opts, Registry, TextEncoder};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{postgres::PgPoolOptions, PgPool, Row};
use std::{collections::BTreeMap, env, net::SocketAddr, str::FromStr, sync::Arc, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use subtle::ConstantTimeEq;
use tower_http::{limit::RequestBodyLimitLayer, trace::TraceLayer};
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

mod melolo;

const SESSION_TTL_SECONDS: i64 = 8 * 60 * 60;
const SESSION_COOKIE: &str = "lapi_session";
const CSRF_COOKIE: &str = "lapi_csrf";

#[derive(Clone)]
struct AppMetrics {
    registry: Registry,
    requests: IntCounterVec,
    duration: HistogramVec,
    in_flight: IntGauge,
}

impl AppMetrics {
    fn new() -> Result<Self, prometheus::Error> {
        let registry = Registry::new();
        let requests = IntCounterVec::new(
            Opts::new("http_requests_total", "Total HTTP requests by method, normalized route and status."),
            &["method", "route", "status"],
        )?;
        let duration = HistogramVec::new(
            HistogramOpts::new("http_request_duration_seconds", "HTTP request duration in seconds.")
                .buckets(vec![0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0]),
            &["method", "route"],
        )?;
        let in_flight = IntGauge::new("http_requests_in_flight", "Number of HTTP requests currently being processed.")?;
        let api_up = IntGauge::new("api_up", "API process health indicator.")?;
        api_up.set(1);
        registry.register(Box::new(requests.clone()))?;
        registry.register(Box::new(duration.clone()))?;
        registry.register(Box::new(in_flight.clone()))?;
        registry.register(Box::new(api_up))?;
        Ok(Self { registry, requests, duration, in_flight })
    }
}

struct InFlightGuard(IntGauge);

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        self.0.dec();
    }
}

async fn track_http_metrics(
    State(metrics): State<AppMetrics>,
    request: Request,
    next: Next,
) -> Response {
    let method = match request.method().as_str() {
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" => request.method().as_str().to_owned(),
        _ => "OTHER".to_owned(),
    };
    let route = request.extensions().get::<MatchedPath>()
        .map(|matched| matched.as_str().to_owned())
        .unwrap_or_else(|| "unmatched".to_owned());
    metrics.in_flight.inc();
    let _in_flight = InFlightGuard(metrics.in_flight.clone());
    let started = Instant::now();
    let response = next.run(request).await;
    let status = response.status().as_u16().to_string();
    metrics.requests.with_label_values(&[&method, &route, &status]).inc();
    metrics.duration.with_label_values(&[&method, &route]).observe(started.elapsed().as_secs_f64());
    response
}

#[derive(Clone)]
struct AppState {
    db: PgPool,
    admin_token: Arc<String>,
    cookie_secure: bool,
    metrics: AppMetrics,
    http: reqwest::Client,
    prometheus_url: Option<String>,
}

#[derive(Serialize)]
struct ApiError { error: String }
type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<ApiError>) {
    (status, Json(ApiError { error: message.into() }))
}
fn authorized(headers: &HeaderMap, expected: &str) -> bool {
    let Some(value) = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) else { return false };
    let Some(token) = value.strip_prefix("Bearer ") else { return false };
    token.as_bytes().ct_eq(expected.as_bytes()).into()
}
fn require_admin(headers: &HeaderMap, state: &AppState) -> ApiResult<()> {
    if authorized(headers, state.admin_token.as_str()) { Ok(()) } else { Err(err(StatusCode::UNAUTHORIZED, "unauthorized")) }
}
fn digest(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}

async fn record_login_failure(db: &PgPool, headers: &HeaderMap, username: &str) {
    let agent = headers.get("user-agent").and_then(|value| value.to_str().ok()).unwrap_or("");
    let _ = sqlx::query("INSERT INTO app.admin_audit_events (event_type, user_agent, metadata) VALUES ('auth.login_failed', $1, $2)")
        .bind(agent.chars().take(512).collect::<String>())
        .bind(serde_json::json!({"username": username.chars().take(80).collect::<String>()}))
        .execute(db).await;
}

fn audit_actor(headers: &HeaderMap) -> Option<Uuid> {
    headers.get("x-admin-actor")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok())
}

async fn record_audit(
    db: &PgPool,
    headers: &HeaderMap,
    event_type: &str,
    metadata: Value,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO app.admin_audit_events (admin_id, event_type, metadata) VALUES ($1, $2, $3)")
        .bind(audit_actor(headers))
        .bind(event_type)
        .bind(metadata)
        .execute(db)
        .await?;
    Ok(())
}

async fn record_audit_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    headers: &HeaderMap,
    event_type: &str,
    metadata: Value,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO app.admin_audit_events (admin_id, event_type, metadata) VALUES ($1, $2, $3)")
        .bind(audit_actor(headers))
        .bind(event_type)
        .bind(metadata)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
fn cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    headers.get(COOKIE)?.to_str().ok()?.split(';').find_map(|part| {
        let (key, value) = part.trim().split_once('=')?;
        (key == name).then(|| value.to_owned())
    })
}
fn cookie_flags(secure: bool) -> &'static str {
    if secure { "; Secure" } else { "" }
}

#[derive(Deserialize)]
struct LoginInput { username: String, password: String }
#[derive(Serialize)]
struct AdminIdentity { id: Uuid, username: String, role: String }
#[derive(Serialize)]
struct LoginResponse { user: AdminIdentity, csrf_token: String }

async fn login(State(s): State<AppState>, headers: HeaderMap, Json(input): Json<LoginInput>) -> ApiResult<(StatusCode, HeaderMap, Json<LoginResponse>)> {
    let username = input.username.trim().to_ascii_lowercase();
    if username.is_empty() || username.len() > 80 || input.password.is_empty() || input.password.len() > 1024 {
        return Err(err(StatusCode::UNAUTHORIZED, "invalid credentials"));
    }
    let row = sqlx::query("SELECT id, username, password_hash, role FROM app.admin_users WHERE username = $1")
        .bind(&username).fetch_optional(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;
    let Some(row) = row else {
        record_login_failure(&s.db, &headers, &username).await;
        return Err(err(StatusCode::UNAUTHORIZED, "invalid credentials"));
    };
    let stored_hash: String = row.try_get("password_hash").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;
    let parsed = PasswordHash::new(&stored_hash).map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;
    if Argon2::default().verify_password(input.password.as_bytes(), &parsed).is_err() {
        record_login_failure(&s.db, &headers, &username).await;
        return Err(err(StatusCode::UNAUTHORIZED, "invalid credentials"));
    }
    let id: Uuid = row.try_get("id").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;
    let username: String = row.try_get("username").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;
    let role: String = row.try_get("role").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;

    sqlx::query("DELETE FROM app.admin_sessions WHERE expires_at <= now()")
        .execute(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session maintenance failed"))?;
    let session_token = Uuid::new_v4().to_string();
    let csrf_token = Uuid::new_v4().to_string();
    let agent = headers.get("user-agent").and_then(|v| v.to_str().ok()).unwrap_or("");
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    sqlx::query("INSERT INTO app.admin_sessions (admin_id, token_hash, csrf_hash, expires_at, user_agent) VALUES ($1, $2, $3, now() + ($4 * interval '1 second'), $5)")
        .bind(id).bind(digest(&session_token)).bind(digest(&csrf_token)).bind(SESSION_TTL_SECONDS)
        .bind(agent.chars().take(512).collect::<String>())
        .execute(&mut *tx).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "could not create session"))?;
    sqlx::query("UPDATE app.admin_users SET last_login_at = now() WHERE id = $1").bind(id).execute(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "could not update login timestamp"))?;
    sqlx::query("INSERT INTO app.admin_audit_events (admin_id, event_type, user_agent) VALUES ($1, 'auth.login', $2)")
        .bind(id).bind(agent.chars().take(512).collect::<String>()).execute(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "could not record audit event"))?;
    tx.commit().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;

    let flags = cookie_flags(s.cookie_secure);
    let session_cookie = format!("{SESSION_COOKIE}={session_token}; Max-Age={SESSION_TTL_SECONDS}; Path=/; HttpOnly; SameSite=Lax{flags}");
    let csrf_cookie = format!("{CSRF_COOKIE}={csrf_token}; Max-Age={SESSION_TTL_SECONDS}; Path=/; SameSite=Lax{flags}");
    let mut response_headers = HeaderMap::new();
    response_headers.append(SET_COOKIE, HeaderValue::from_str(&session_cookie).map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "cookie error"))?);
    response_headers.append(SET_COOKIE, HeaderValue::from_str(&csrf_cookie).map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "cookie error"))?);
    Ok((StatusCode::OK, response_headers, Json(LoginResponse {
        user: AdminIdentity { id, username, role }, csrf_token,
    })))
}

async fn admin_me(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<AdminIdentity>> {
    let token = cookie_value(&headers, SESSION_COOKIE).ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    let token_hash = digest(&token);
    let _ = sqlx::query("UPDATE app.admin_sessions SET last_seen_at=now() WHERE token_hash=$1 AND expires_at > now()")
        .bind(&token_hash).execute(&s.db).await;
    let row = sqlx::query("SELECT u.id, u.username, u.role FROM app.admin_sessions s JOIN app.admin_users u ON u.id=s.admin_id WHERE s.token_hash=$1 AND s.expires_at > now()")
        .bind(token_hash).fetch_optional(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session lookup failed"))?
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    Ok(Json(AdminIdentity {
        id: row.try_get("id").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session lookup failed"))?,
        username: row.try_get("username").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session lookup failed"))?,
        role: row.try_get("role").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session lookup failed"))?,
    }))
}

async fn verify_csrf(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let token = cookie_value(&headers, SESSION_COOKIE).ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    let csrf_cookie = cookie_value(&headers, CSRF_COOKIE).ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    let csrf_header = headers.get("x-csrf-token").and_then(|v| v.to_str().ok()).ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    if csrf_cookie.as_bytes().ct_eq(csrf_header.as_bytes()).unwrap_u8() != 1 {
        return Err(err(StatusCode::FORBIDDEN, "csrf validation failed"));
    }
    let valid: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM app.admin_sessions WHERE token_hash=$1 AND csrf_hash=$2 AND expires_at > now())")
        .bind(digest(&token)).bind(digest(&csrf_cookie)).fetch_one(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "csrf validation unavailable"))?;
    if !valid { return Err(err(StatusCode::FORBIDDEN, "csrf validation failed")); }
    Ok(StatusCode::NO_CONTENT)
}

async fn logout(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<(StatusCode, HeaderMap)> {
    let token = cookie_value(&headers, SESSION_COOKIE).ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    let csrf_cookie = cookie_value(&headers, CSRF_COOKIE).ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    let csrf_header = headers.get("x-csrf-token").and_then(|v| v.to_str().ok()).ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    if csrf_cookie.as_bytes().ct_eq(csrf_header.as_bytes()).unwrap_u8() != 1 {
        return Err(err(StatusCode::FORBIDDEN, "csrf validation failed"));
    }
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let session = sqlx::query("DELETE FROM app.admin_sessions WHERE token_hash=$1 AND csrf_hash=$2 RETURNING admin_id")
        .bind(digest(&token)).bind(digest(&csrf_cookie)).fetch_optional(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "could not revoke session"))?;
    let Some(row) = session else {
        return Err(err(StatusCode::UNAUTHORIZED, "unauthorized"));
    };
    let admin_id: Uuid = row.try_get("admin_id")
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit failed"))?;
    sqlx::query("INSERT INTO app.admin_audit_events (admin_id, event_type) VALUES ($1, 'auth.logout')")
        .bind(admin_id).execute(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit failed"))?;
    tx.commit().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    let flags = cookie_flags(s.cookie_secure);
    let mut response_headers = HeaderMap::new();
    response_headers.append(SET_COOKIE, HeaderValue::from_str(&format!("{SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax{flags}"))
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "cookie error"))?);
    response_headers.append(SET_COOKIE, HeaderValue::from_str(&format!("{CSRF_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax{flags}"))
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "cookie error"))?);
    Ok((StatusCode::NO_CONTENT, response_headers))
}

async fn csrf_session(s: &AppState, headers: &HeaderMap) -> ApiResult<(Uuid, String)> {
    let token = cookie_value(headers, SESSION_COOKIE)
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    let csrf_cookie = cookie_value(headers, CSRF_COOKIE)
        .ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    let csrf_header = headers.get("x-csrf-token").and_then(|v| v.to_str().ok())
        .ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    if csrf_cookie.as_bytes().ct_eq(csrf_header.as_bytes()).unwrap_u8() != 1 {
        return Err(err(StatusCode::FORBIDDEN, "csrf validation failed"));
    }
    let row = sqlx::query("SELECT admin_id FROM app.admin_sessions WHERE token_hash=$1 AND csrf_hash=$2 AND expires_at > now()")
        .bind(digest(&token)).bind(digest(&csrf_cookie)).fetch_optional(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session validation unavailable"))?
        .ok_or_else(|| err(StatusCode::FORBIDDEN, "csrf validation failed"))?;
    let admin_id: Uuid = row.try_get("admin_id")
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session validation unavailable"))?;
    Ok((admin_id, digest(&token)))
}

#[derive(Deserialize)]
struct ChangePasswordInput { current_password: String, new_password: String }

async fn change_password(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<ChangePasswordInput>,
) -> ApiResult<StatusCode> {
    require_admin(&headers, &s)?;
    if input.new_password.len() < 12 || input.new_password.len() > 1024 {
        return Err(err(StatusCode::BAD_REQUEST, "new password must be 12-1024 characters"));
    }
    let (admin_id, current_session_hash) = csrf_session(&s, &headers).await?;
    let row = sqlx::query("SELECT password_hash FROM app.admin_users WHERE id=$1")
        .bind(admin_id).fetch_one(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password lookup failed"))?;
    let current_hash: String = row.try_get("password_hash")
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password lookup failed"))?;
    let parsed = PasswordHash::new(&current_hash)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hash invalid"))?;
    if Argon2::default().verify_password(input.current_password.as_bytes(), &parsed).is_err() {
        return Err(err(StatusCode::FORBIDDEN, "current password is incorrect"));
    }
    let salt = SaltString::encode_b64(Uuid::new_v4().as_bytes())
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hashing failed"))?;
    let password_hash = Argon2::default().hash_password(input.new_password.as_bytes(), &salt)
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hashing failed"))?.to_string();
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    sqlx::query("UPDATE app.admin_users SET password_hash=$2, updated_at=now() WHERE id=$1")
        .bind(admin_id).bind(password_hash).execute(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password update failed"))?;
    sqlx::query("DELETE FROM app.admin_sessions WHERE admin_id=$1 AND token_hash<>$2")
        .bind(admin_id).bind(current_session_hash).execute(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session revocation failed"))?;
    record_audit_tx(&mut tx, &headers, "auth.password_change", serde_json::json!({"revoked_other_sessions": true}))
        .await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_sessions(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let token = cookie_value(&headers, SESSION_COOKIE)
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    let current_hash = digest(&token);
    let admin_id: Uuid = sqlx::query_scalar("SELECT admin_id FROM app.admin_sessions WHERE token_hash=$1 AND expires_at > now()")
        .bind(&current_hash).fetch_optional(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session lookup failed"))?
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "unauthorized"))?;
    let rows = sqlx::query("SELECT jsonb_build_object('id', id, 'created_at', created_at, 'expires_at', expires_at, 'last_seen_at', last_seen_at, 'user_agent', user_agent, 'current', token_hash=$2) AS item FROM app.admin_sessions WHERE admin_id=$1 AND expires_at > now() ORDER BY created_at DESC")
        .bind(admin_id).bind(current_hash).fetch_all(&s.db).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session query failed"))?;
    Ok(Json(rows.into_iter().map(|row| row.get::<Value, _>("item")).collect()))
}

async fn revoke_admin_session(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(session_id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    require_admin(&headers, &s)?;
    let (admin_id, current_session_hash) = csrf_session(&s, &headers).await?;
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let deleted = sqlx::query("DELETE FROM app.admin_sessions WHERE id=$1 AND admin_id=$2 AND token_hash<>$3 RETURNING id")
        .bind(session_id).bind(admin_id).bind(current_session_hash).fetch_optional(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session revocation failed"))?;
    if deleted.is_none() {
        return Err(err(StatusCode::NOT_FOUND, "session not found or is the current session"));
    }
    record_audit_tx(&mut tx, &headers, "auth.session_revoke", serde_json::json!({"session_id": session_id}))
        .await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct CreateResource { name: String, #[serde(default = "empty_json")] data: Value }
fn empty_json() -> Value { Value::Object(Default::default()) }
#[derive(Deserialize)]
struct UpdateResource { name: Option<String>, data: Option<Value> }
#[derive(Deserialize)]
struct Pagination { limit: Option<i64>, offset: Option<i64> }

async fn health() -> Json<Value> { Json(serde_json::json!({"status":"ok"})) }
async fn ready(State(s): State<AppState>) -> ApiResult<Json<Value>> {
    sqlx::query("SELECT 1").execute(&s.db).await.map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "database unavailable"))?;
    Ok(Json(serde_json::json!({"status":"ready","database":"ok"})))
}
async fn metrics(State(s): State<AppState>) -> (StatusCode, [(axum::http::HeaderName, &'static str); 1], String) {
    let encoder = TextEncoder::new();
    let mut output = Vec::new();
    if encoder.encode(&s.metrics.registry.gather(), &mut output).is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, [(axum::http::header::CONTENT_TYPE, "text/plain; charset=utf-8")], "metrics encoding failed".into());
    }
    let mut body = String::from_utf8(output).unwrap_or_default();
    body.push_str(&format!(
        "# HELP db_pool_connections_idle Idle PostgreSQL connections.\n# TYPE db_pool_connections_idle gauge\ndb_pool_connections_idle {}\n# HELP db_pool_connections_size Total PostgreSQL pool connections.\n# TYPE db_pool_connections_size gauge\ndb_pool_connections_size {}\n",
        s.db.num_idle(), s.db.size()
    ));
    (StatusCode::OK, [(axum::http::header::CONTENT_TYPE, "text/plain; version=0.0.4; charset=utf-8")], body)
}

async fn list_resources(State(s): State<AppState>, headers: HeaderMap, Query(p): Query<Pagination>) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let offset = p.offset.unwrap_or(0).max(0);
    let rows = sqlx::query("SELECT jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at, 'updated_at', updated_at) AS item FROM app.resources ORDER BY created_at DESC LIMIT $1 OFFSET $2")
        .bind(limit).bind(offset).fetch_all(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(rows.into_iter().map(|r| r.get::<Value, _>("item")).collect()))
}
async fn create_resource(State(s): State<AppState>, headers: HeaderMap, Json(input): Json<CreateResource>) -> ApiResult<(StatusCode, Json<Value>)> {
    require_admin(&headers, &s)?;
    let name = input.name.trim();
    if name.is_empty() || name.len() > 160 { return Err(err(StatusCode::BAD_REQUEST, "name must be 1-160 characters")); }
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let row = sqlx::query("INSERT INTO app.resources (name, data) VALUES ($1, $2) RETURNING jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at, 'updated_at', updated_at) AS item")
        .bind(name).bind(input.data).fetch_one(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    let item: Value = row.get("item");
    record_audit_tx(&mut tx, &headers, "resource.create", serde_json::json!({
        "resource_id": item.get("id"),
        "resource_name": item.get("name")
    })).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok((StatusCode::CREATED, Json(item)))
}
async fn update_resource(State(s): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, Json(input): Json<UpdateResource>) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    if input.name.is_none() && input.data.is_none() {
        return Err(err(StatusCode::BAD_REQUEST, "at least one of name or data must be provided"));
    }
    if input.name.as_ref().is_some_and(|n| n.trim().is_empty() || n.trim().len() > 160) {
        return Err(err(StatusCode::BAD_REQUEST, "name must be 1-160 characters"));
    }
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let row = sqlx::query("UPDATE app.resources SET name=COALESCE($2,name), data=COALESCE($3,data), updated_at=now() WHERE id=$1 RETURNING jsonb_build_object('id',id,'name',name,'data',data,'created_at',created_at,'updated_at',updated_at) AS item")
        .bind(id).bind(input.name.map(|n| n.trim().to_owned())).bind(input.data).fetch_optional(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "resource not found"))?;
    let item: Value = row.get("item");
    record_audit_tx(&mut tx, &headers, "resource.update", serde_json::json!({
        "resource_id": id,
        "resource_name": item.get("name")
    })).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok(Json(item))
}
async fn delete_resource(State(s): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    require_admin(&headers, &s)?;
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let deleted = sqlx::query("DELETE FROM app.resources WHERE id=$1 RETURNING name")
        .bind(id).fetch_optional(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    let Some(row) = deleted else { return Err(err(StatusCode::NOT_FOUND, "resource not found")); };
    let name: String = row.try_get("name").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    record_audit_tx(&mut tx, &headers, "resource.delete", serde_json::json!({
        "resource_id": id,
        "resource_name": name
    })).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok(StatusCode::NO_CONTENT)
}
async fn admin_overview(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM app.resources").fetch_one(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(serde_json::json!({"resources":count,"database":"connected"})))
}

async fn admin_monitoring(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let mut request_total = 0.0_f64;
    let mut requests_in_flight = 0_i64;
    let mut duration_count = 0_u64;
    let mut duration_sum = 0.0_f64;
    let mut latency_buckets: Vec<(f64, u64)> = Vec::new();
    let mut status_counts = BTreeMap::<String, u64>::new();

    for family in s.metrics.registry.gather() {
        match family.get_name() {
            "http_requests_total" => {
                for metric in family.get_metric() {
                    request_total += metric.get_counter().get_value();
                    let status = metric.get_label().iter()
                        .find(|label| label.get_name() == "status")
                        .map(|label| label.get_value().to_owned())
                        .unwrap_or_else(|| "unknown".into());
                    let class = if status.len() == 3 { format!("{}xx", &status[..1]) } else { "unknown".into() };
                    *status_counts.entry(class).or_insert(0) += metric.get_counter().get_value() as u64;
                }
            }
            "http_requests_in_flight" => {
                requests_in_flight = family.get_metric().first().map(|metric| metric.get_gauge().get_value() as i64).unwrap_or(0);
            }
            "http_request_duration_seconds" => {
                for metric in family.get_metric() {
                    let histogram = metric.get_histogram();
                    duration_count += histogram.get_sample_count();
                    duration_sum += histogram.get_sample_sum();
                    for bucket in histogram.get_bucket() {
                        let upper = bucket.get_upper_bound();
                        if let Some((_, count)) = latency_buckets.iter_mut().find(|(bound, _)| (*bound - upper).abs() < f64::EPSILON) {
                            *count += bucket.get_cumulative_count();
                        } else {
                            latency_buckets.push((upper, bucket.get_cumulative_count()));
                        }
                    }
                }
            }
            _ => {}
        }
    }

    latency_buckets.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let quantile_ms = |quantile: f64| {
        if duration_count == 0 { return None; }
        let threshold = (duration_count as f64 * quantile).ceil() as u64;
        latency_buckets.iter()
            .find(|(upper, count)| upper.is_finite() && *count >= threshold)
            .map(|(upper, _)| upper * 1000.0)
    };
    let p50_ms = quantile_ms(0.50);
    let p95_ms = quantile_ms(0.95);
    let p99_ms = quantile_ms(0.99);
    let average_ms = if duration_count > 0 { Some(duration_sum * 1000.0 / duration_count as f64) } else { None };
    let generated_at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();

    Ok(Json(serde_json::json!({
        "generated_at": generated_at,
        "request_total": request_total as u64,
        "requests_in_flight": requests_in_flight,
        "latency": {
            "average_ms": average_ms,
            "p50_ms": p50_ms,
            "p95_ms": p95_ms,
            "p99_ms": p99_ms,
            "observations": duration_count
        },
        "status_counts": status_counts,
        "database_pool": {
            "size": s.db.size(),
            "idle": s.db.num_idle()
        }
    })))
}

async fn prometheus_instant_query(client: &reqwest::Client, base: &str, query: &str) -> Option<f64> {
    let endpoint = format!("{}/api/v1/query", base.trim_end_matches('/'));
    let response = client.get(endpoint)
        .query(&[("query", query)])
        .timeout(Duration::from_secs(3))
        .send().await.ok()?
        .error_for_status().ok()?;
    let payload: Value = response.json().await.ok()?;
    payload.pointer("/data/result/0/value/1")?
        .as_str()?
        .parse::<f64>().ok()
}

async fn admin_host_metrics(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let generated_at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let Some(base) = s.prometheus_url.as_deref() else {
        return Ok(Json(serde_json::json!({
            "configured": false,
            "generated_at": generated_at,
            "message": "PROMETHEUS_URL is not configured"
        })));
    };

    let (cpu, memory, disk, receive, transmit, nginx_rps, nginx_active, nginx_waiting) = tokio::join!(
        prometheus_instant_query(&s.http, base, "100 * (1 - avg(rate(node_cpu_seconds_total{mode=\"idle\"}[5m])))"),
        prometheus_instant_query(&s.http, base, "100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)"),
        prometheus_instant_query(&s.http, base, "max(100 * (1 - node_filesystem_avail_bytes{fstype!~\"tmpfs|overlay|squashfs\"} / node_filesystem_size_bytes{fstype!~\"tmpfs|overlay|squashfs\"}))"),
        prometheus_instant_query(&s.http, base, "sum(rate(node_network_receive_bytes_total{device!~\"lo|veth.*|docker.*|br-.*\"}[5m]))"),
        prometheus_instant_query(&s.http, base, "sum(rate(node_network_transmit_bytes_total{device!~\"lo|veth.*|docker.*|br-.*\"}[5m]))"),
        prometheus_instant_query(&s.http, base, "sum(rate(nginx_http_requests_total[1m]))"),
        prometheus_instant_query(&s.http, base, "nginx_connections_active"),
        prometheus_instant_query(&s.http, base, "nginx_connections_waiting")
    );

    let available = cpu.is_some() || memory.is_some() || disk.is_some() || receive.is_some() || transmit.is_some() || nginx_rps.is_some() || nginx_active.is_some() || nginx_waiting.is_some();
    Ok(Json(serde_json::json!({
        "configured": true,
        "available": available,
        "generated_at": generated_at,
        "cpu_usage_percent": cpu,
        "memory_used_percent": memory,
        "filesystem_used_percent": disk,
        "network_receive_bytes_per_second": receive,
        "network_transmit_bytes_per_second": transmit,
        "nginx_requests_per_second": nginx_rps,
        "nginx_connections_active": nginx_active,
        "nginx_connections_waiting": nginx_waiting
    })))
}

async fn admin_audit(State(s): State<AppState>, headers: HeaderMap, Query(p): Query<Pagination>) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let rows = sqlx::query("SELECT jsonb_build_object('id', e.id, 'event_type', e.event_type, 'created_at', e.created_at, 'username', u.username, 'metadata', e.metadata) AS item FROM app.admin_audit_events e LEFT JOIN app.admin_users u ON u.id=e.admin_id ORDER BY e.created_at DESC LIMIT $1")
        .bind(limit).fetch_all(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit query failed"))?;
    Ok(Json(rows.into_iter().map(|r| r.get::<Value, _>("item")).collect()))
}

async fn provision_bootstrap_admin(db: &PgPool) -> Result<(), Box<dyn std::error::Error>> {
    let (username, password) = match (env::var("ADMIN_USERNAME"), env::var("ADMIN_PASSWORD")) {
        (Ok(username), Ok(password)) => (username, password),
        (Err(_), Err(_)) => {
            tracing::warn!("bootstrap credentials not configured; first-admin provisioning skipped");
            return Ok(());
        }
        _ => return Err("set both ADMIN_USERNAME and ADMIN_PASSWORD, or neither".into()),
    };
    let username = username.trim().to_ascii_lowercase();
    if username.is_empty() || username.len() > 80 || password.len() < 12 {
        return Err("ADMIN_USERNAME must be 1-80 chars and ADMIN_PASSWORD at least 12 chars".into());
    }
    let mut tx = db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(74829103)")
        .execute(&mut *tx).await?;
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM app.admin_users)")
        .fetch_one(&mut *tx).await?;
    if exists {
        tx.commit().await?;
        tracing::info!("administrator already provisioned; bootstrap credentials were not reapplied");
        return Ok(());
    }
    let salt = SaltString::encode_b64(Uuid::new_v4().as_bytes())?;
    let password_hash = Argon2::default().hash_password(password.as_bytes(), &salt)?.to_string();
    sqlx::query("INSERT INTO app.admin_users (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING")
        .bind(username).bind(password_hash).execute(&mut *tx).await?;
    tx.commit().await?;
    tracing::info!("initial administrator provisioned");
    Ok(())
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut terminate = tokio::signal::unix::signal(
            tokio::signal::unix::SignalKind::terminate(),
        ).expect("failed to install SIGTERM handler");
        tokio::select! {
            result = tokio::signal::ctrl_c() => {
                if let Err(error) = result {
                    tracing::error!(%error, "failed to listen for Ctrl-C");
                }
            }
            _ = terminate.recv() => {}
        }
    }

    #[cfg(not(unix))]
    {
        if let Err(error) = tokio::signal::ctrl_c().await {
            tracing::error!(%error, "failed to listen for Ctrl-C");
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .json()
        .with_current_span(true)
        .with_span_list(true)
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .init();
    let database_url = env::var("DATABASE_URL")?;
    let admin_token = env::var("ADMIN_API_TOKEN")?;
    if admin_token.len() < 32 { return Err("ADMIN_API_TOKEN must be at least 32 characters".into()); }
    let max_connections = env::var("DATABASE_MAX_CONNECTIONS").unwrap_or_else(|_| "8".into()).parse::<u32>()?.clamp(1, 32);
    let db = PgPoolOptions::new().max_connections(max_connections).connect(&database_url).await?;
    sqlx::migrate!("../database/migrations").run(&db).await?;
    provision_bootstrap_admin(&db).await?;
    let admin_token = Arc::new(admin_token);
    let app_metrics = AppMetrics::new()?;
    let state = AppState {
        db,
        admin_token: admin_token.clone(),
        cookie_secure: env::var("COOKIE_SECURE").map(|v| v != "false").unwrap_or(true),
        metrics: app_metrics,
        http: reqwest::Client::new(),
        prometheus_url: env::var("PROMETHEUS_URL").ok().filter(|value| !value.trim().is_empty()),
    };
    let request_metrics = state.metrics.clone();
    let app = Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .route("/metrics", get(metrics))
        .route("/api/v1", get(|| async { Json(serde_json::json!({"name":"lightweight-api","version":env!("CARGO_PKG_VERSION")})) }))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/me", get(admin_me))
        .route("/api/v1/auth/verify", post(verify_csrf))
        .route("/api/v1/auth/logout", post(logout))
        .route("/api/v1/auth/password", post(change_password))
        .route("/api/v1/admin/sessions", get(admin_sessions))
        .route("/api/v1/admin/sessions/{id}", axum::routing::delete(revoke_admin_session))
        .route("/api/v1/resources", get(list_resources).post(create_resource))
        .route("/api/v1/resources/{id}", patch(update_resource).delete(delete_resource))
        .route("/api/v1/admin/overview", get(admin_overview))
        .route("/api/v1/admin/audit", get(admin_audit))
        .route("/api/v1/admin/monitoring", get(admin_monitoring))
        .route("/api/v1/admin/host-metrics", get(admin_host_metrics))
        .with_state(state)
        .merge(melolo::router(admin_token))
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(
            TraceLayer::new_for_http()
                .make_span_with(|request: &Request| {
                    let route = request.extensions().get::<MatchedPath>()
                        .map(|matched| matched.as_str())
                        .unwrap_or("unmatched");
                    let request_id = request.headers().get("x-request-id")
                        .and_then(|value| value.to_str().ok())
                        .unwrap_or("not-provided");
                    tracing::info_span!(
                        "http_request",
                        method = %request.method(),
                        route = %route,
                        request_id = %request_id
                    )
                })
                .on_request(|_request: &Request, _span: &tracing::Span| {
                    tracing::info!("request started");
                })
                .on_response(|response: &Response, latency: Duration, _span: &tracing::Span| {
                    tracing::info!(
                        status = %response.status(),
                        latency_ms = latency.as_millis(),
                        "request completed"
                    );
                })
        )
        .layer(middleware::from_fn_with_state(request_metrics, track_http_metrics));
    let host = env::var("APP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let port = env::var("APP_PORT").unwrap_or_else(|_| "8080".into()).parse::<u16>()?;
    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "API listening");
    axum::serve(listener, app).with_graceful_shutdown(shutdown_signal()).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bearer_token_must_match_exactly() {
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, "Bearer unit-test-secret".parse().unwrap());
        assert!(authorized(&headers, "unit-test-secret"));
        assert!(!authorized(&headers, "different-secret"));
    }

    #[test]
    fn missing_or_malformed_authorization_is_rejected() {
        let headers = HeaderMap::new();
        assert!(!authorized(&headers, "unit-test-secret"));
        let mut malformed = HeaderMap::new();
        malformed.insert(AUTHORIZATION, "Basic abc".parse().unwrap());
        assert!(!authorized(&malformed, "unit-test-secret"));
    }

    #[test]
    fn session_digests_are_deterministic_and_not_plaintext() {
        let value = "a-session-secret";
        assert_eq!(digest(value), digest(value));
        assert_ne!(digest(value), value);
    }

    #[test]
    fn in_flight_guard_decrements_when_dropped() {
        let gauge = IntGauge::new("test_in_flight", "test gauge").unwrap();
        gauge.inc();
        {
            let _guard = InFlightGuard(gauge.clone());
            assert_eq!(gauge.get(), 1);
        }
        assert_eq!(gauge.get(), 0);
    }
}
