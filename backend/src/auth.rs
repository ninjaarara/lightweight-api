use crate::{err, require_admin, ApiResult, AppState};
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{Path, State},
    http::{header::{COOKIE, SET_COOKIE}, HeaderMap, HeaderValue, StatusCode},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use subtle::ConstantTimeEq;
use std::env;
use uuid::Uuid;

const SESSION_TTL_SECONDS: i64 = 8 * 60 * 60;
const SESSION_COOKIE: &str = "lapi_session";
const CSRF_COOKIE: &str = "lapi_csrf";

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

pub(crate) async fn record_audit_tx(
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

pub(super) async fn login(State(s): State<AppState>, headers: HeaderMap, Json(input): Json<LoginInput>) -> ApiResult<(StatusCode, HeaderMap, Json<LoginResponse>)> {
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

pub(super) async fn admin_me(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<AdminIdentity>> {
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

pub(super) async fn verify_csrf(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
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

pub(super) async fn logout(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<(StatusCode, HeaderMap)> {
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

pub(super) async fn change_password(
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

pub(super) async fn admin_sessions(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Vec<Value>>> {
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

pub(super) async fn revoke_admin_session(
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

