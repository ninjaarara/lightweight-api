use crate::{ApiResult, auth, err};
use axum::{
    Json, Router,
    extract::{Path, Request, State},
    http::{
        HeaderMap, HeaderValue, StatusCode,
        header::{AUTHORIZATION, COOKIE, SET_COOKIE},
    },
    middleware::Next,
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, RwLock},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;
use uuid::Uuid;

const USER_SESSION_COOKIE: &str = "lapi_user_session";
const USER_CSRF_COOKIE: &str = "lapi_user_csrf";
const USER_SESSION_TTL_SECONDS: i64 = 7 * 24 * 60 * 60; // 7 days
const MAX_KEYS_PER_USER: i32 = 1;

#[derive(Clone, Debug, Serialize)]
pub(crate) struct UsageSnapshot {
    pub(crate) used_this_minute: u32,
    pub(crate) rate_limit_per_min: u32,
    pub(crate) remaining_this_minute: u32,
    pub(crate) minute_reset_in_secs: u64,
    pub(crate) used_today: u32,
    pub(crate) daily_quota: u32,
    pub(crate) remaining_today: u32,
}

#[derive(Clone, Debug)]
pub(crate) struct RateLimitExceeded {
    pub(crate) limit_type: &'static str,
    pub(crate) message: String,
    pub(crate) retry_after_secs: u64,
    pub(crate) snapshot: UsageSnapshot,
}

async fn reserve_shared_usage(db: &PgPool, user_id: Uuid, rpm: u32, daily: u32) -> Result<Result<UsageSnapshot, RateLimitExceeded>, sqlx::Error> {
    let mut tx = db.begin().await?;
    sqlx::query("INSERT INTO telemetry.api_usage_limits (user_id, minute_epoch, day_epoch, day_count) SELECT $1, floor(extract(epoch from now()) / 60)::bigint, floor(extract(epoch from now()) / 86400)::bigint, COALESCE((SELECT sum(request_count) FROM telemetry.api_usage_daily WHERE user_id=$1 AND usage_date=(now() AT TIME ZONE 'UTC')::date),0) ON CONFLICT (user_id) DO NOTHING")
        .bind(user_id).execute(&mut *tx).await?;
    let row = sqlx::query("SELECT minute_epoch, minute_count, day_epoch, day_count, floor(extract(epoch from now()))::bigint AS epoch FROM telemetry.api_usage_limits WHERE user_id=$1 FOR UPDATE")
        .bind(user_id).fetch_one(&mut *tx).await?;
    let now: i64 = row.get("epoch");
    let minute = now / 60;
    let day = now / 86400;
    let minute_count = if row.get::<i64, _>("minute_epoch") == minute { row.get::<i64, _>("minute_count") } else { 0 };
    let day_count = if row.get::<i64, _>("day_epoch") == day { row.get::<i64, _>("day_count") } else { 0 };
    let exceeded = if minute_count >= i64::from(rpm) { Some("rate_limit_per_min") } else if day_count >= i64::from(daily) { Some("daily_quota") } else { None };
    let increment = i64::from(exceeded.is_none());
    let used_min = (minute_count + increment).min(i64::from(u32::MAX)) as u32;
    let used_day = (day_count + increment).min(i64::from(u32::MAX)) as u32;
    let snap = UsageSnapshot { used_this_minute: used_min, rate_limit_per_min: rpm, remaining_this_minute: rpm.saturating_sub(used_min), minute_reset_in_secs: (60 - now % 60) as u64, used_today: used_day, daily_quota: daily, remaining_today: daily.saturating_sub(used_day) };
    sqlx::query("UPDATE telemetry.api_usage_limits SET minute_epoch=$2, minute_count=$3, day_epoch=$4, day_count=$5 WHERE user_id=$1").bind(user_id).bind(minute).bind(minute_count + increment).bind(day).bind(day_count + increment).execute(&mut *tx).await?;
    tx.commit().await?;
    if let Some(kind) = exceeded {
        let retry = if kind == "daily_quota" { (86400 - now % 86400) as u64 } else { snap.minute_reset_in_secs };
        Ok(Err(RateLimitExceeded { limit_type: kind, message: "request quota exceeded".into(), retry_after_secs: retry, snapshot: snap }))
    } else { Ok(Ok(snap)) }
}

async fn shared_usage_snapshot(db: &PgPool, user_id: Uuid, rpm: u32, daily: u32) -> Result<UsageSnapshot, sqlx::Error> {
    let row = sqlx::query("SELECT floor(extract(epoch from now()))::bigint AS epoch, COALESCE((SELECT CASE WHEN minute_epoch = floor(extract(epoch from now())/60)::bigint THEN minute_count ELSE 0 END FROM telemetry.api_usage_limits WHERE user_id=$1), 0)::bigint AS minute_count, COALESCE((SELECT CASE WHEN day_epoch = floor(extract(epoch from now())/86400)::bigint THEN day_count ELSE 0 END FROM telemetry.api_usage_limits WHERE user_id=$1), (SELECT SUM(request_count)::bigint FROM telemetry.api_usage_daily WHERE user_id=$1 AND usage_date=(now() AT TIME ZONE 'UTC')::date), 0)::bigint AS day_count")
        .bind(user_id).fetch_one(db).await?;
    let now: i64 = row.get("epoch");
    let used_min = row.get::<i64, _>("minute_count").clamp(0, i64::from(u32::MAX)) as u32;
    let used_day = row.get::<i64, _>("day_count").clamp(0, i64::from(u32::MAX)) as u32;
    Ok(UsageSnapshot { used_this_minute: used_min, rate_limit_per_min: rpm, remaining_this_minute: rpm.saturating_sub(used_min), minute_reset_in_secs: (60 - now % 60) as u64, used_today: used_day, daily_quota: daily, remaining_today: daily.saturating_sub(used_day) })
}

#[cfg(test)]
mod shared_quota_tests {
    use super::*;

    #[tokio::test]
    async fn shared_quota_is_atomic_across_pools() {
        let Ok(url) = std::env::var("TEST_DATABASE_URL") else { return };
        let a = PgPool::connect(&url).await.unwrap();
        let b = PgPool::connect(&url).await.unwrap();
        sqlx::migrate!("../database/migrations").run(&a).await.unwrap();
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO identity.users (id,email,username,password_hash,role,status) VALUES ($1,$2,$3,'test','free','active')")
            .bind(id).bind(format!("quota-{id}@example.test")).bind(format!("quota-{id}"))
            .execute(&a).await.unwrap();
        let (first, second) = tokio::join!(reserve_shared_usage(&a,id,100,1), reserve_shared_usage(&b,id,100,1));
        let allowed = [first.unwrap().is_ok(),second.unwrap().is_ok()].into_iter().filter(|x| *x).count();
        assert_eq!(allowed, 1);
        let snapshot = shared_usage_snapshot(&b,id,100,1).await.unwrap();
        assert_eq!(snapshot.used_today, 1);
        a.close().await;
        b.close().await;
        let restarted = PgPool::connect(&url).await.unwrap();
        assert!(reserve_shared_usage(&restarted,id,100,1).await.unwrap().is_err());
        sqlx::query("DELETE FROM identity.users WHERE id=$1").bind(id).execute(&restarted).await.unwrap();
    }
}

/// Cached set of disabled public API service slugs (`ops.system_settings.disabled_services`).
#[derive(Clone, Default)]
pub(crate) struct DisabledServices {
    inner: Arc<RwLock<Option<(HashSet<String>, Instant)>>>,
}

impl DisabledServices {
    const TTL: Duration = Duration::from_secs(15);

    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) async fn get_set(&self, db: &PgPool) -> HashSet<String> {
        if let Some((ref set, loaded)) = *self
            .inner
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            && loaded.elapsed() < Self::TTL
        {
            return set.clone();
        }
        let raw: Option<Value> = sqlx::query_scalar(
            "SELECT setting_value FROM ops.system_settings WHERE setting_key = 'disabled_services'",
        )
        .fetch_optional(db)
        .await
        .ok()
        .flatten();
        let set: HashSet<String> = raw
            .and_then(|v| v.as_array().cloned())
            .unwrap_or_default()
            .into_iter()
            .filter_map(|item| item.as_str().map(|s| s.trim().to_ascii_lowercase()))
            .filter(|s| !s.is_empty())
            .collect();
        self.set(set.clone());
        set
    }

    pub(crate) fn set(&self, next: HashSet<String>) {
        let mut guard = self
            .inner
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = Some((next, Instant::now()));
    }
}

#[derive(Clone)]
pub(crate) struct PortalState {
    pub(crate) db: PgPool,
    pub(crate) cookie_secure: bool,
    pub(crate) disabled_services: DisabledServices,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct UserIdentity {
    pub(crate) id: Uuid,
    pub(crate) email: String,
    pub(crate) username: String,
    pub(crate) role: String,
    pub(crate) status: String,
    pub(crate) max_keys: i32,
    pub(crate) rate_limit_per_min: i32,
    pub(crate) daily_quota: i32,
    pub(crate) usage: UsageSnapshot,
    pub(crate) permissions: Vec<&'static str>,
}

pub(crate) fn role_permissions(role: &str) -> Vec<&'static str> {
    match role {
        "admin" => vec![
            "api:access",
            "key:manage_own",
            "users:read",
            "users:manage",
            "limits:override",
        ],
        "team" => vec!["api:access", "key:manage_own", "tier:team"],
        "pro" => vec!["api:access", "key:manage_own", "tier:pro"],
        _ => vec!["api:access", "key:manage_own", "tier:free"],
    }
}

/// Default (rate_limit_per_min, daily_quota) for each plan role.
pub(crate) fn default_limits_for_role(role: &str) -> (i32, i32) {
    match role {
        "admin" => (10_000, 1_000_000),
        "team" => (1_000, 150_000),
        "pro" => (300, 25_000),
        _ => (60, 1_000),
    }
}

fn attach_rate_limit_headers(headers: &mut HeaderMap, snap: &UsageSnapshot) {
    if let Ok(v) = HeaderValue::from_str(&snap.rate_limit_per_min.to_string()) {
        headers.insert("x-ratelimit-limit", v);
    }
    if let Ok(v) = HeaderValue::from_str(&snap.remaining_this_minute.to_string()) {
        headers.insert("x-ratelimit-remaining", v);
    }
    if let Ok(v) = HeaderValue::from_str(&snap.minute_reset_in_secs.to_string()) {
        headers.insert("x-ratelimit-reset", v);
    }
    if let Ok(v) = HeaderValue::from_str(&snap.daily_quota.to_string()) {
        headers.insert("x-quota-daily-limit", v);
    }
    if let Ok(v) = HeaderValue::from_str(&snap.remaining_today.to_string()) {
        headers.insert("x-quota-daily-remaining", v);
    }
}

/// Global middleware for `/api/v1/*` public service routes that enforces per-user
/// rate limits (requests/minute) and daily request quotas for user-owned `lapi_*` keys.
pub(crate) async fn enforce_user_rate_limit(
    State(state): State<PortalState>,
    request: Request,
    next: Next,
) -> Response {
    let path = request.uri().path();
    let is_public_service = path.starts_with("/api/v1/")
        && !path.starts_with("/api/v1/auth/")
        && !path.starts_with("/api/v1/portal/");
    if !is_public_service {
        return next.run(request).await;
    }

    // Check per-service kill-switch before serving any public service route.
    if let Some(rest) = path.strip_prefix("/api/v1/") {
        let mut segs = rest.split('/');
        let first = segs.next().unwrap_or("").to_ascii_lowercase();
        let second = segs.next().unwrap_or("").to_ascii_lowercase();
        if !first.is_empty() {
            let disabled = state.disabled_services.get_set(&state.db).await;
            let specific = if first == "downloader" && !second.is_empty() {
                Some(format!("downloader/{second}"))
            } else {
                None
            };
            let blocked = disabled.contains("all")
                || disabled.contains(&first)
                || specific.as_ref().is_some_and(|s| disabled.contains(s));
            if blocked {
                let target_name = specific.unwrap_or(first);
                return err(
                    StatusCode::SERVICE_UNAVAILABLE,
                    format!("service '{target_name}' is temporarily disabled for maintenance"),
                )
                .into_response();
            }
        }
    }

    let bearer = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim);

    let Some(token) = bearer.filter(|t| t.starts_with("lapi_")) else {
        return next.run(request).await;
    };

    let key_hash = auth::digest(token);
    let owner_row = sqlx::query(
        "SELECT u.id, u.status, u.rate_limit_per_min, u.daily_quota
         FROM identity.api_keys k
         JOIN identity.users u ON u.id = k.owner_user_id
         WHERE k.key_hash = $1 AND k.status = 'enabled'",
    )
    .bind(&key_hash)
    .fetch_optional(&state.db)
    .await;

    let row = match owner_row {
        Ok(Some(row)) => row,
        Ok(None) => return next.run(request).await,
        Err(_) => return err(StatusCode::SERVICE_UNAVAILABLE, "api key service unavailable").into_response(),
    };

    let status: String = row.get("status");
    if status != "active" {
        return err(StatusCode::FORBIDDEN, "account is suspended").into_response();
    }

    let user_id: Uuid = row.get("id");
    let rpm_limit = row.get::<i32, _>("rate_limit_per_min").max(1) as u32;
    let daily_limit = row.get::<i32, _>("daily_quota").max(1) as u32;

    let reserved = match reserve_shared_usage(&state.db, user_id, rpm_limit, daily_limit).await {
        Ok(result) => result,
        Err(_) => return err(StatusCode::SERVICE_UNAVAILABLE, "quota service unavailable").into_response(),
    };
    match reserved {
        Ok(snapshot) => {
            let service = path
                .strip_prefix("/api/v1/")
                .and_then(|rest| rest.split('/').next())
                .unwrap_or("unknown")
                .chars()
                .take(48)
                .collect::<String>();
            let mut resp = next.run(request).await;
            attach_rate_limit_headers(resp.headers_mut(), &snapshot);
            let is_err: i64 = if resp.status().is_server_error() || resp.status().is_client_error() {
                1
            } else {
                0
            };
            let db_clone = state.db.clone();
            tokio::spawn(async move {
                let _ = sqlx::query(
                    "INSERT INTO telemetry.api_usage_daily (user_id, usage_date, service, request_count, error_count, updated_at)
                     VALUES ($1, (now() AT TIME ZONE 'UTC')::date, $2, 1, $3, now())
                     ON CONFLICT (user_id, usage_date, service) DO UPDATE SET
                         request_count = telemetry.api_usage_daily.request_count + 1,
                         error_count = telemetry.api_usage_daily.error_count + EXCLUDED.error_count,
                         updated_at = now()",
                )
                .bind(user_id)
                .bind(service)
                .bind(is_err)
                .execute(&db_clone)
                .await;
            });
            resp
        }
        Err(exceeded) => {
            let body = Json(json!({
                "error": exceeded.message,
                "limit_type": exceeded.limit_type,
                "rate_limit_per_min": exceeded.snapshot.rate_limit_per_min,
                "daily_quota": exceeded.snapshot.daily_quota,
                "used_this_minute": exceeded.snapshot.used_this_minute,
                "used_today": exceeded.snapshot.used_today,
                "retry_after_seconds": exceeded.retry_after_secs,
            }));
            let mut resp = (StatusCode::TOO_MANY_REQUESTS, body).into_response();
            attach_rate_limit_headers(resp.headers_mut(), &exceeded.snapshot);
            if let Ok(v) = HeaderValue::from_str(&exceeded.retry_after_secs.to_string()) {
                resp.headers_mut().insert("retry-after", v);
            }
            resp
        }
    }
}

fn cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|part| {
            let (k, v) = part.trim().split_once('=')?;
            (k == name).then(|| v.to_owned())
        })
}

fn cookie_flags(secure: bool) -> &'static str {
    if secure { "; Secure" } else { "" }
}

fn build_session_headers(
    session_token: &str,
    csrf_token: &str,
    cookie_secure: bool,
) -> ApiResult<HeaderMap> {
    let flags = cookie_flags(cookie_secure);
    let mut out = HeaderMap::new();
    let s_cookie = format!(
        "{USER_SESSION_COOKIE}={session_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={USER_SESSION_TTL_SECONDS}{flags}"
    );
    let c_cookie = format!(
        "{USER_CSRF_COOKIE}={csrf_token}; Path=/; SameSite=Lax; Max-Age={USER_SESSION_TTL_SECONDS}{flags}"
    );
    out.append(
        SET_COOKIE,
        HeaderValue::from_str(&s_cookie)
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "cookie error"))?,
    );
    out.append(
        SET_COOKIE,
        HeaderValue::from_str(&c_cookie)
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "cookie error"))?,
    );
    Ok(out)
}

fn build_clear_headers(cookie_secure: bool) -> HeaderMap {
    let flags = cookie_flags(cookie_secure);
    let mut out = HeaderMap::new();
    let s_clear = format!(
        "{USER_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{flags}"
    );
    let c_clear = format!("{USER_CSRF_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0{flags}");
    if let Ok(v) = HeaderValue::from_str(&s_clear) {
        out.append(SET_COOKIE, v);
    }
    if let Ok(v) = HeaderValue::from_str(&c_clear) {
        out.append(SET_COOKIE, v);
    }
    out
}

async fn authenticate_user(
    state: &PortalState,
    headers: &HeaderMap,
    require_csrf: bool,
) -> ApiResult<(UserIdentity, Uuid)> {
    let raw_session = cookie_value(headers, USER_SESSION_COOKIE)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "authentication required"))?;
    let token_hash = auth::digest(&raw_session);

    let row = sqlx::query(
        "SELECT s.id AS session_id, s.csrf_token_hash,
                u.id, u.email, u.username, u.role, u.status,
                u.rate_limit_per_min, u.daily_quota
         FROM identity.user_sessions s
         JOIN identity.users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()",
    )
    .bind(&token_hash)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session lookup failed"))?
    .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "session expired or invalid"))?;

    let status: String = row.get("status");
    if status != "active" {
        return Err(err(StatusCode::FORBIDDEN, "account is suspended"));
    }

    if require_csrf {
        let header_csrf = headers
            .get("x-csrf-token")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .unwrap_or("");
        let cookie_csrf = cookie_value(headers, USER_CSRF_COOKIE).unwrap_or_default();
        if header_csrf.is_empty()
            || !bool::from(header_csrf.as_bytes().ct_eq(cookie_csrf.as_bytes()))
        {
            return Err(err(StatusCode::FORBIDDEN, "invalid csrf token"));
        }
        let stored_csrf_hash: String = row.get("csrf_token_hash");
        let presented_hash = auth::digest(header_csrf);
        if !bool::from(presented_hash.as_bytes().ct_eq(stored_csrf_hash.as_bytes())) {
            return Err(err(StatusCode::FORBIDDEN, "invalid csrf token"));
        }
    }

    let user_id: Uuid = row.get("id");
    let role: String = row.get("role");
    let rpm: i32 = row.get("rate_limit_per_min");
    let daily: i32 = row.get("daily_quota");
    let usage = shared_usage_snapshot(&state.db, user_id, rpm.max(1) as u32, daily.max(1) as u32).await.map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "quota service unavailable"))?;

    let user = UserIdentity {
        id: user_id,
        email: row.get("email"),
        username: row.get("username"),
        role: role.clone(),
        status,
        max_keys: MAX_KEYS_PER_USER,
        rate_limit_per_min: rpm,
        daily_quota: daily,
        usage,
        permissions: role_permissions(&role),
    };
    let session_id: Uuid = row.get("session_id");
    Ok((user, session_id))
}

pub(crate) async fn provision_bootstrap_portal_admin(db: &PgPool) -> Result<(), sqlx::Error> {
    let username = std::env::var("ADMIN_USERNAME")
        .unwrap_or_else(|_| "admin".to_owned())
        .trim()
        .to_ascii_lowercase();
    let password = std::env::var("ADMIN_PASSWORD").unwrap_or_default();
    if username.is_empty() || password.is_empty() {
        return Ok(());
    }
    let email = format!("{username}@lightweight-api.local");
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity.users WHERE username = $1 OR email = $2)")
            .bind(&username)
            .bind(&email)
            .fetch_one(db)
            .await?;
    if exists {
        return Ok(());
    }
    let (rpm, daily) = default_limits_for_role("admin");
    if let Ok(password_hash) = auth::hash_password(&password) {
        let _ = sqlx::query(
            "INSERT INTO identity.users (email, username, password_hash, role, status, max_keys, rate_limit_per_min, daily_quota)
             VALUES ($1, $2, $3, 'admin', 'active', 1, $4, $5)
             ON CONFLICT DO NOTHING",
        )
        .bind(&email)
        .bind(&username)
        .bind(&password_hash)
        .bind(rpm)
        .bind(daily)
        .execute(db)
        .await;
    }
    Ok(())
}

pub(crate) fn router(state: PortalState) -> Router {
    Router::new()
        .route("/api/v1/auth/register", post(register))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/verify-email", post(verify_email))
        .route("/api/v1/auth/resend-code", post(resend_code))
        .route("/api/v1/auth/forgot-password", post(forgot_password))
        .route("/api/v1/auth/reset-password", post(reset_password))
        .route("/api/v1/auth/me", get(me))
        .route("/api/v1/auth/logout", post(logout))
        .route("/api/v1/portal/keys", get(list_my_keys).post(create_my_key))
        .route(
            "/api/v1/portal/keys/{id}",
            patch(update_my_key).delete(revoke_my_key),
        )
        .route("/api/v1/portal/keys/{id}/rotate", post(rotate_my_key))
        .route("/api/v1/portal/users", get(list_users))
        .route("/api/v1/portal/users/{id}/role", patch(update_user_role))
        .route("/api/v1/portal/admin/analytics", get(admin_analytics))
        .route("/api/v1/portal/admin/plans/{code}", patch(admin_update_plan))
        .route(
            "/api/v1/portal/admin/users/{id}",
            delete(admin_delete_user),
        )
        .route(
            "/api/v1/portal/admin/users/{id}/revoke-sessions",
            post(admin_revoke_user_sessions),
        )
        .route(
            "/api/v1/portal/admin/users/{id}/key",
            post(admin_manage_user_key),
        )
        .route("/api/v1/portal/admin/services", patch(admin_toggle_service))
        .with_state(state)
}


/// Verify a Cloudflare Turnstile token. Development can run without a key.
async fn verify_turnstile(
    token: &Option<String>,
    ip: &str,
) -> Result<(), (StatusCode, Json<crate::ApiError>)> {
    let secret = std::env::var("TURNSTILE_SECRET_KEY").unwrap_or_default();
    if secret.trim().is_empty() {
        return if std::env::var("APP_ENV").map(|v| v.eq_ignore_ascii_case("development")).unwrap_or(false) {
            Ok(())
        } else {
            Err(err(StatusCode::SERVICE_UNAVAILABLE, "human verification is not configured"))
        };
    }
    let Some(token) = token.as_deref().map(str::trim).filter(|t| !t.is_empty()) else {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "human verification required (turnstile)",
        ));
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "turnstile client"))?;
    let resp = client
        .post("https://challenges.cloudflare.com/turnstile/v0/siteverify")
        .form(&[
            ("secret", secret.as_str()),
            ("response", token),
            ("remoteip", ip),
        ])
        .send()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "turnstile check failed"))?;
    let body: Value = resp
        .json()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "turnstile response"))?;
    if !body.get("success").and_then(Value::as_bool).unwrap_or(false) {
        return Err(err(
            StatusCode::FORBIDDEN,
            "human verification failed — please try again",
        ));
    }
    Ok(())
}

fn client_ip(headers: &HeaderMap) -> String {
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

#[derive(Deserialize)]
struct RegisterInput {
    email: String,
    username: String,
    password: String,
    #[serde(default)]
    turnstile_token: Option<String>,
}

async fn register(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<RegisterInput>,
) -> ApiResult<(StatusCode, HeaderMap, Json<Value>)> {
    verify_turnstile(&input.turnstile_token, &client_ip(&headers)).await?;
    let email = input.email.trim().to_ascii_lowercase();
    let username = input.username.trim().to_ascii_lowercase();
    if email.len() < 5 || email.len() > 160 || !email.contains('@') || !email.contains('.') {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "please enter a valid email address",
        ));
    }
    if username.len() < 3
        || username.len() > 40
        || !username
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
    {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "username must be 3-40 lowercase letters, digits, hyphens, or underscores",
        ));
    }
    if input.password.len() < 8 || input.password.len() > 128 {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "password must be 8-128 characters",
        ));
    }

    let password_plain = input.password;
    let password_hash = tokio::task::spawn_blocking(move || auth::hash_password(&password_plain))
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hashing failed"))?
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hashing failed"))?;

    let user_id = Uuid::new_v4();
    let role = "free";
    let (rpm, daily) = default_limits_for_role(role);

    let insert_res = sqlx::query(
        "INSERT INTO identity.users (id, email, username, password_hash, role, status, max_keys, rate_limit_per_min, daily_quota, last_login_at, email_verified)
         VALUES ($1, $2, $3, $4, $5, 'active', 1, $6, $7, now(), false)",
    )
    .bind(user_id)
    .bind(&email)
    .bind(&username)
    .bind(&password_hash)
    .bind(role)
    .bind(rpm)
    .bind(daily)
    .execute(&state.db)
    .await;

    if let Err(e) = insert_res {
        let msg = e.to_string();
        if msg.contains("duplicate key") || msg.contains("unique constraint") {
            return Err(err(
                StatusCode::CONFLICT,
                "email or username is already registered",
            ));
        }
        return Err(err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "registration failed",
        ));
    }

    let _ = sqlx::query(
        "INSERT INTO billing.subscriptions (user_id, plan_code, billing_cycle, status)
         VALUES ($1, $2, 'monthly', 'active')
         ON CONFLICT DO NOTHING",
    )
    .bind(user_id)
    .bind(role)
    .execute(&state.db)
    .await;

    crate::mailer::issue_and_send_code(&state.db, &email)
        .await
        .map_err(|e| {
            if e.starts_with("resend_throttled") {
                err(StatusCode::TOO_MANY_REQUESTS, "verification code already sent — wait a minute")
            } else {
                err(StatusCode::INTERNAL_SERVER_ERROR, "failed to send verification email")
            }
        })?;

    Ok((
        StatusCode::ACCEPTED,
        HeaderMap::new(),
        Json(json!({
            "status": "unverified",
            "email": email,
            "message": "account created — a 6-digit verification code was sent to your email"
        })),
    ))
}


#[derive(Deserialize)]
struct ForgotPasswordInput {
    email: String,
    #[serde(default)]
    turnstile_token: Option<String>,
}

/// Request a password-reset code. Always answers the same way (no user
/// enumeration); the email is only sent when the account exists.
async fn forgot_password(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<ForgotPasswordInput>,
) -> ApiResult<Json<Value>> {
    verify_turnstile(&input.turnstile_token, &client_ip(&headers)).await?;
    let email = input.email.trim().to_ascii_lowercase();
    let exists: Option<i32> = sqlx::query_scalar("SELECT 1 FROM identity.users WHERE email = $1")
        .bind(&email)
        .fetch_optional(&state.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "lookup failed"))?;
    if exists.is_some() {
        if crate::mailer::issue_and_send_reset_code(&state.db, &email).await.is_err() {
            tracing::error!("password reset email could not be sent");
        }
    }
    Ok(Json(json!({ "status": "sent" })))
}

#[derive(Deserialize)]
struct ResetPasswordInput {
    email: String,
    code: String,
    new_password: String,
    #[serde(default)]
    turnstile_token: Option<String>,
}

/// Consume the reset code and set the new password.
async fn reset_password(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<ResetPasswordInput>,
) -> ApiResult<Json<Value>> {
    verify_turnstile(&input.turnstile_token, &client_ip(&headers)).await?;
    let email = input.email.trim().to_ascii_lowercase();
    if input.new_password.len() < 12 || input.new_password.len() > 128 {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "new password must be 12-128 characters",
        ));
    }
    let password_plain = input.new_password;
    let password_hash = tokio::task::spawn_blocking(move || auth::hash_password(&password_plain))
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hashing failed"))?
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "password hashing failed"))?;
    crate::mailer::consume_reset_code(&state.db, &email, input.code.trim(), &password_hash).await?;
    Ok(Json(json!({ "status": "reset", "message": "password updated — you can sign in now" })))
}

#[derive(Deserialize)]
struct VerifyEmailInput {
    email: String,
    code: String,
    #[serde(default)]
    password: String,
}

/// Verify the emailed OTP; on success mark verified. If `password` matches the
/// account, respond with a session (auto-login) just like a normal login.
async fn verify_email(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<VerifyEmailInput>,
) -> ApiResult<(StatusCode, HeaderMap, Json<Value>)> {
    let email = input.email.trim().to_ascii_lowercase();
    crate::mailer::verify_code(&state.db, &email, input.code.trim()).await?;

    // Optional auto-login: only when the caller still knows the password.
    if !input.password.is_empty() {
        return login(
            State(state),
            headers,
            Json(LoginInput {
                identifier: email,
                password: input.password,
                turnstile_token: None, // Turnstile was already solved during register
            }),
        )
        .await;
    }

    Ok((
        StatusCode::OK,
        HeaderMap::new(),
        Json(json!({ "status": "verified" })),
    ))
}

#[derive(Deserialize)]
struct ResendCodeInput {
    email: String,
}

/// Resend the verification code (throttled server-side to 1/minute).
async fn resend_code(
    State(state): State<PortalState>,
    Json(input): Json<ResendCodeInput>,
) -> ApiResult<Json<Value>> {
    let email = input.email.trim().to_ascii_lowercase();
    let exists: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM identity.users WHERE email = $1",
    )
    .bind(&email)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "lookup failed"))?;
    if exists.is_none() {
        // Do not leak account existence.
        return Ok(Json(json!({ "status": "sent" })));
    }
    crate::mailer::issue_and_send_code(&state.db, &email)
        .await
        .map_err(|e| {
            if e.starts_with("resend_throttled") {
                err(StatusCode::TOO_MANY_REQUESTS, "please wait a minute before requesting again")
            } else {
                err(StatusCode::INTERNAL_SERVER_ERROR, "failed to send verification email")
            }
        })?;
    Ok(Json(json!({ "status": "sent" })))
}

#[derive(Deserialize)]
struct LoginInput {
    identifier: String,
    password: String,
    #[serde(default)]
    turnstile_token: Option<String>,
}

async fn login(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<LoginInput>,
) -> ApiResult<(StatusCode, HeaderMap, Json<Value>)> {
    verify_turnstile(&input.turnstile_token, &client_ip(&headers)).await?;
    let identifier = input.identifier.trim().to_ascii_lowercase();
    if identifier.is_empty()
        || identifier.len() > 160
        || input.password.is_empty()
        || input.password.len() > 1024
    {
        return Err(err(StatusCode::UNAUTHORIZED, "invalid credentials"));
    }

    let row = sqlx::query(
        "SELECT id, email, username, password_hash, role, status, rate_limit_per_min, daily_quota, email_verified
         FROM identity.users
         WHERE email = $1 OR username = $1",
    )
    .bind(&identifier)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;

    let stored_hash = row.as_ref().map(|r| r.get::<String, _>("password_hash"));

    let pw = input.password;
    let valid = tokio::task::spawn_blocking(move || {
        use argon2::{Argon2, password_hash::PasswordHash, password_hash::PasswordVerifier};
        let Some(h) = stored_hash else {
            return false;
        };
        let Ok(parsed) = PasswordHash::new(&h) else {
            return false;
        };
        Argon2::default()
            .verify_password(pw.as_bytes(), &parsed)
            .is_ok()
    })
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "authentication unavailable"))?;

    let Some(row) = row else {
        return Err(err(StatusCode::UNAUTHORIZED, "invalid credentials"));
    };
    if !valid {
        return Err(err(StatusCode::UNAUTHORIZED, "invalid credentials"));
    }

    let status: String = row.get("status");
    if status != "active" {
        return Err(err(StatusCode::FORBIDDEN, "account is suspended"));
    }
    let email_verified: bool = row.get("email_verified");
    if !email_verified {
        return Err(err(
            StatusCode::FORBIDDEN,
            "email not verified — check your inbox or request a new code",
        ));
    }

    let user_id: Uuid = row.get("id");
    let role: String = row.get("role");
    let rpm: i32 = row.get("rate_limit_per_min");
    let daily: i32 = row.get("daily_quota");
    let session_secret = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let csrf_token = Uuid::new_v4().simple().to_string();
    let ua = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .chars()
        .take(512)
        .collect::<String>();

    let _ = sqlx::query("UPDATE identity.users SET last_login_at = now() WHERE id = $1")
        .bind(user_id)
        .execute(&state.db)
        .await;

    sqlx::query(
        "INSERT INTO identity.user_sessions (user_id, token_hash, csrf_token_hash, user_agent, expires_at)
         VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))",
    )
    .bind(user_id)
    .bind(auth::digest(&session_secret))
    .bind(auth::digest(&csrf_token))
    .bind(&ua)
    .bind(USER_SESSION_TTL_SECONDS as f64)
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session creation failed"))?;

    let out_headers = build_session_headers(&session_secret, &csrf_token, state.cookie_secure)?;
    let usage = shared_usage_snapshot(&state.db, user_id, rpm.max(1) as u32, daily.max(1) as u32).await.map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "quota service unavailable"))?;
    let user = UserIdentity {
        id: user_id,
        email: row.get("email"),
        username: row.get("username"),
        role: role.clone(),
        status,
        max_keys: MAX_KEYS_PER_USER,
        rate_limit_per_min: rpm,
        daily_quota: daily,
        usage,
        permissions: role_permissions(&role),
    };
    Ok((
        StatusCode::OK,
        out_headers,
        Json(json!({ "user": user, "csrf_token": csrf_token })),
    ))
}

async fn me(State(state): State<PortalState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let (user, _) = authenticate_user(&state, &headers, false).await?;
    let csrf_cookie = cookie_value(&headers, USER_CSRF_COOKIE).unwrap_or_default();
    Ok(Json(json!({ "user": user, "csrf_token": csrf_cookie })))
}

async fn logout(
    State(state): State<PortalState>,
    headers: HeaderMap,
) -> (StatusCode, HeaderMap) {
    if let Ok((_, session_id)) = authenticate_user(&state, &headers, false).await {
        let _ = sqlx::query("UPDATE identity.user_sessions SET revoked_at = now() WHERE id = $1")
            .bind(session_id)
            .execute(&state.db)
            .await;
    }
    (StatusCode::NO_CONTENT, build_clear_headers(state.cookie_secure))
}

async fn list_my_keys(
    State(state): State<PortalState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (user, _) = authenticate_user(&state, &headers, false).await?;
    let rows = sqlx::query(
        "SELECT id, name, key_prefix, status,
                to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at,
                to_char(last_used_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS last_used_at
         FROM identity.api_keys
         WHERE owner_user_id = $1
         ORDER BY created_at DESC",
    )
    .bind(user.id)
    .fetch_all(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API keys unavailable"))?;

    let keys: Vec<Value> = rows
        .into_iter()
        .map(|row| {
            json!({
                "id": row.get::<Uuid, _>("id"),
                "name": row.get::<String, _>("name"),
                "key_prefix": row.get::<String, _>("key_prefix"),
                "status": row.get::<String, _>("status"),
                "created_at": row.get::<Option<String>, _>("created_at"),
                "last_used_at": row.get::<Option<String>, _>("last_used_at")
            })
        })
        .collect();

    Ok(Json(json!({
        "keys": keys,
        "max_keys": MAX_KEYS_PER_USER,
        "role": user.role,
        "rate_limit_per_min": user.rate_limit_per_min,
        "daily_quota": user.daily_quota,
        "usage": user.usage
    })))
}

#[derive(Deserialize)]
struct CreateMyKeyInput {
    #[serde(default)]
    name: String,
}

async fn create_my_key(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<CreateMyKeyInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (user, _) = authenticate_user(&state, &headers, true).await?;
    let trimmed = input.name.trim();
    let name = if trimmed.is_empty() {
        "Primary API Key"
    } else if trimmed.len() > 100 {
        return Err(err(StatusCode::BAD_REQUEST, "name must be 1-100 characters"));
    } else {
        trimmed
    };

    let active_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM identity.api_keys WHERE owner_user_id = $1 AND status <> 'revoked'",
    )
    .bind(user.id)
    .fetch_one(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "quota check failed"))?;

    if active_count >= i64::from(MAX_KEYS_PER_USER) {
        return Err(err(
            StatusCode::FORBIDDEN,
            "each account is limited to 1 active API key; rotate or revoke your current key first",
        ));
    }

    let secret = format!(
        "lapi_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let prefix: String = secret.chars().take(13).collect();
    let key_hash = auth::digest(&secret);
    let id = Uuid::new_v4();

    sqlx::query(
        "INSERT INTO identity.api_keys (id, name, key_prefix, key_hash, owner_user_id)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(name)
    .bind(&prefix)
    .bind(&key_hash)
    .bind(user.id)
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key creation failed"))?;

    Ok((
        StatusCode::CREATED,
        Json(json!({
            "id": id,
            "name": name,
            "key_prefix": prefix,
            "status": "enabled",
            "secret": secret
        })),
    ))
}

#[derive(Deserialize)]
struct UpdateMyKeyInput {
    enabled: bool,
}

async fn update_my_key(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateMyKeyInput>,
) -> ApiResult<StatusCode> {
    let (user, _) = authenticate_user(&state, &headers, true).await?;
    let next_status = if input.enabled { "enabled" } else { "disabled" };
    let res = sqlx::query(
        "UPDATE identity.api_keys
         SET status = $1, updated_at = now()
         WHERE id = $2 AND owner_user_id = $3 AND status <> 'revoked'",
    )
    .bind(next_status)
    .bind(id)
    .bind(user.id)
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key update failed"))?;
    if res.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "API key not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn rotate_my_key(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let (user, _) = authenticate_user(&state, &headers, true).await?;
    let secret = format!(
        "lapi_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let prefix: String = secret.chars().take(13).collect();
    let key_hash = auth::digest(&secret);

    let row = sqlx::query(
        "UPDATE identity.api_keys
         SET key_prefix = $1, key_hash = $2, updated_at = now()
         WHERE id = $3 AND owner_user_id = $4 AND status <> 'revoked'
         RETURNING name, status",
    )
    .bind(&prefix)
    .bind(&key_hash)
    .bind(id)
    .bind(user.id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key rotation failed"))?
    .ok_or_else(|| err(StatusCode::NOT_FOUND, "API key not found"))?;

    Ok(Json(json!({
        "id": id,
        "name": row.get::<String, _>("name"),
        "key_prefix": prefix,
        "status": row.get::<String, _>("status"),
        "secret": secret
    })))
}

async fn revoke_my_key(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let (user, _) = authenticate_user(&state, &headers, true).await?;
    let res = sqlx::query(
        "UPDATE identity.api_keys
         SET status = 'revoked', revoked_at = now(), updated_at = now()
         WHERE id = $1 AND owner_user_id = $2",
    )
    .bind(id)
    .bind(user.id)
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key revoke failed"))?;
    if res.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "API key not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn list_users(
    State(state): State<PortalState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (user, _) = authenticate_user(&state, &headers, false).await?;
    if !user.permissions.contains(&"users:read") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }

    let rows = sqlx::query(
        "SELECT u.id, u.email, u.username, u.role, u.status,
                u.rate_limit_per_min, u.daily_quota,
                to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at,
                to_char(u.last_login_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS last_login_at,
                (SELECT COUNT(*) FROM identity.api_keys k WHERE k.owner_user_id = u.id AND k.status <> 'revoked') AS active_keys,
                (SELECT k.id FROM identity.api_keys k WHERE k.owner_user_id = u.id AND k.status <> 'revoked' ORDER BY k.created_at DESC LIMIT 1) AS active_key_id,
                (SELECT k.key_prefix FROM identity.api_keys k WHERE k.owner_user_id = u.id AND k.status <> 'revoked' ORDER BY k.created_at DESC LIMIT 1) AS active_key_prefix,
                (SELECT k.status FROM identity.api_keys k WHERE k.owner_user_id = u.id AND k.status <> 'revoked' ORDER BY k.created_at DESC LIMIT 1) AS active_key_status
         FROM identity.users u
         ORDER BY u.created_at DESC
         LIMIT 250",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "users unavailable"))?;

    // Fetch last 7 days per-user request totals in one query
    let history_rows = sqlx::query(
        "SELECT user_id,
                to_char(usage_date, 'YYYY-MM-DD') AS day,
                COALESCE(SUM(request_count), 0)::bigint AS reqs
         FROM telemetry.api_usage_daily
         WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - 6
         GROUP BY user_id, usage_date
         ORDER BY usage_date ASC",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut history_map: HashMap<Uuid, HashMap<String, i64>> = HashMap::new();
    for hr in history_rows {
        let uid: Uuid = hr.get("user_id");
        let day: String = hr.get("day");
        let reqs: i64 = hr.get("reqs");
        history_map.entry(uid).or_default().insert(day, reqs);
    }

    let day_labels: Vec<String> = sqlx::query_scalar(
        "SELECT to_char(d::date, 'YYYY-MM-DD')
         FROM generate_series(
             (now() AT TIME ZONE 'UTC')::date - 6,
             (now() AT TIME ZONE 'UTC')::date,
             interval '1 day'
         ) AS d",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut users = Vec::with_capacity(rows.len());
    for row in rows {
            let uid: Uuid = row.get("id");
            let rpm: i32 = row.get("rate_limit_per_min");
            let daily: i32 = row.get("daily_quota");
            let usage = shared_usage_snapshot(&state.db, uid, rpm.max(1) as u32, daily.max(1) as u32).await.map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "quota service unavailable"))?;
            let user_days = history_map.get(&uid);
            let daily_history: Vec<Value> = day_labels
                .iter()
                .map(|d| {
                    let count = user_days.and_then(|m| m.get(d)).copied().unwrap_or(0);
                    json!({ "date": d, "requests": count })
                })
                .collect();
            users.push(json!({
                "id": uid,
                "email": row.get::<String, _>("email"),
                "username": row.get::<String, _>("username"),
                "role": row.get::<String, _>("role"),
                "status": row.get::<String, _>("status"),
                "rate_limit_per_min": rpm,
                "daily_quota": daily,
                "usage": usage,
                "active_keys": row.get::<i64, _>("active_keys"),
                "active_key_id": row.get::<Option<Uuid>, _>("active_key_id"),
                "active_key_prefix": row.get::<Option<String>, _>("active_key_prefix"),
                "active_key_status": row.get::<Option<String>, _>("active_key_status"),
                "daily_history": daily_history,
                "created_at": row.get::<Option<String>, _>("created_at"),
                "last_login_at": row.get::<Option<String>, _>("last_login_at")
            }));
    }

    Ok(Json(json!({ "users": users })))
}

#[derive(Deserialize)]
struct UpdateUserRoleInput {
    role: Option<String>,
    status: Option<String>,
    rate_limit_per_min: Option<i32>,
    daily_quota: Option<i32>,
    #[serde(default)]
    reset_usage: bool,
}

async fn update_user_role(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(target_id): Path<Uuid>,
    Json(input): Json<UpdateUserRoleInput>,
) -> ApiResult<Json<Value>> {
    let (actor, _) = authenticate_user(&state, &headers, true).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }

    if let Some(ref role) = input.role {
        if !matches!(role.as_str(), "free" | "pro" | "team" | "admin") {
            return Err(err(
                StatusCode::BAD_REQUEST,
                "invalid role (must be free, pro, team, or admin)",
            ));
        }
        let (def_rpm, def_daily) = default_limits_for_role(role);
        let next_rpm = input.rate_limit_per_min.unwrap_or(def_rpm);
        let next_daily = input.daily_quota.unwrap_or(def_daily);
        if !(1..=10_000_000).contains(&next_rpm) || !(1..=100_000_000).contains(&next_daily) {
            return Err(err(
                StatusCode::BAD_REQUEST,
                "rate_limit_per_min (1..10M) and daily_quota (1..100M) out of range",
            ));
        }
        sqlx::query(
            "UPDATE identity.users
             SET role = $1, rate_limit_per_min = $2, daily_quota = $3, updated_at = now()
             WHERE id = $4",
        )
        .bind(role)
        .bind(next_rpm)
        .bind(next_daily)
        .bind(target_id)
        .execute(&state.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "role update failed"))?;

        let _ = sqlx::query(
            "UPDATE billing.subscriptions
             SET plan_code = $1, updated_at = now()
             WHERE user_id = $2 AND status = 'active'",
        )
        .bind(role)
        .bind(target_id)
        .execute(&state.db)
        .await;
    } else if input.rate_limit_per_min.is_some() || input.daily_quota.is_some() {
        if let Some(rpm) = input.rate_limit_per_min {
            if !(1..=10_000_000).contains(&rpm) {
                return Err(err(
                    StatusCode::BAD_REQUEST,
                    "rate_limit_per_min must be between 1 and 10,000,000",
                ));
            }
            sqlx::query(
                "UPDATE identity.users SET rate_limit_per_min = $1, updated_at = now() WHERE id = $2",
            )
            .bind(rpm)
            .bind(target_id)
            .execute(&state.db)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "rate limit update failed"))?;
        }
        if let Some(daily) = input.daily_quota {
            if !(1..=100_000_000).contains(&daily) {
                return Err(err(
                    StatusCode::BAD_REQUEST,
                    "daily_quota must be between 1 and 100,000,000",
                ));
            }
            sqlx::query(
                "UPDATE identity.users SET daily_quota = $1, updated_at = now() WHERE id = $2",
            )
            .bind(daily)
            .bind(target_id)
            .execute(&state.db)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "daily quota update failed"))?;
        }
    }

    if let Some(ref status) = input.status {
        if !matches!(status.as_str(), "active" | "suspended") {
            return Err(err(StatusCode::BAD_REQUEST, "invalid status"));
        }
        if actor.id == target_id && status == "suspended" {
            return Err(err(
                StatusCode::BAD_REQUEST,
                "cannot suspend your own account",
            ));
        }
        sqlx::query("UPDATE identity.users SET status = $1, updated_at = now() WHERE id = $2")
            .bind(status)
            .bind(target_id)
            .execute(&state.db)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "status update failed"))?;
        if status == "suspended" {
            let _ = sqlx::query(
                "UPDATE identity.user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
            )
            .bind(target_id)
            .execute(&state.db)
            .await;
        }
    }

    if input.reset_usage {
        sqlx::query("UPDATE telemetry.api_usage_limits SET minute_count=0, day_count=0 WHERE user_id=$1")
            .bind(target_id).execute(&state.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "usage reset failed"))?;
    }

    let row = sqlx::query(
        "SELECT id, email, username, role, status, rate_limit_per_min, daily_quota
         FROM identity.users WHERE id = $1",
    )
    .bind(target_id)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "user lookup failed"))?
    .ok_or_else(|| err(StatusCode::NOT_FOUND, "user not found"))?;

    let role: String = row.get("role");
    let rpm: i32 = row.get("rate_limit_per_min");
    let daily: i32 = row.get("daily_quota");
    let usage = shared_usage_snapshot(&state.db, target_id, rpm.max(1) as u32, daily.max(1) as u32).await.map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "quota service unavailable"))?;

    Ok(Json(json!({
        "user": UserIdentity {
            id: row.get("id"),
            email: row.get("email"),
            username: row.get("username"),
            role: role.clone(),
            status: row.get("status"),
            max_keys: MAX_KEYS_PER_USER,
            rate_limit_per_min: rpm,
            daily_quota: daily,
            usage,
            permissions: role_permissions(&role),
        }
    })))
}

// ============================================================================
// ADMIN ANALYTICS, PLANS, USER SESSION/KEY ACTIONS, AND SERVICE KILL-SWITCHES
// ============================================================================

async fn admin_analytics(
    State(state): State<PortalState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (actor, _) = authenticate_user(&state, &headers, false).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }

    let counts_row = sqlx::query(
        "SELECT
            (SELECT COUNT(*) FROM identity.users) AS total_users,
            (SELECT COUNT(*) FROM identity.users WHERE status = 'active') AS active_users,
            (SELECT COUNT(*) FROM identity.users WHERE status = 'suspended') AS suspended_users,
            (SELECT COUNT(*) FROM identity.api_keys WHERE status = 'enabled') AS active_keys,
            COALESCE((SELECT SUM(request_count)::bigint FROM telemetry.api_usage_daily WHERE usage_date = (now() AT TIME ZONE 'UTC')::date), 0) AS requests_today,
            COALESCE((SELECT SUM(error_count)::bigint FROM telemetry.api_usage_daily WHERE usage_date = (now() AT TIME ZONE 'UTC')::date), 0) AS errors_today,
            COALESCE((SELECT SUM(request_count)::bigint FROM telemetry.api_usage_daily WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - 6), 0) AS requests_7d,
            COALESCE((SELECT SUM(error_count)::bigint FROM telemetry.api_usage_daily WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - 6), 0) AS errors_7d",
    )
    .fetch_one(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "analytics counts failed"))?;

    let top_services_rows = sqlx::query(
        "SELECT service,
                COALESCE(SUM(request_count), 0)::bigint AS requests,
                COALESCE(SUM(error_count), 0)::bigint AS errors
         FROM telemetry.api_usage_daily
         WHERE usage_date >= (now() AT TIME ZONE 'UTC')::date - 6
         GROUP BY service
         ORDER BY requests DESC
         LIMIT 15",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let top_services: Vec<Value> = top_services_rows
        .into_iter()
        .map(|r| {
            json!({
                "service": r.get::<String, _>("service"),
                "requests": r.get::<i64, _>("requests"),
                "errors": r.get::<i64, _>("errors"),
            })
        })
        .collect();

    let top_users_rows = sqlx::query(
        "SELECT u.id, u.username, u.email, u.role,
                COALESCE(SUM(t.request_count), 0)::bigint AS requests,
                COALESCE(SUM(t.error_count), 0)::bigint AS errors
         FROM identity.users u
         LEFT JOIN telemetry.api_usage_daily t
           ON t.user_id = u.id AND t.usage_date >= (now() AT TIME ZONE 'UTC')::date - 6
         GROUP BY u.id, u.username, u.email, u.role
         ORDER BY requests DESC, u.created_at DESC
         LIMIT 10",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let top_users: Vec<Value> = top_users_rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "username": r.get::<String, _>("username"),
                "email": r.get::<String, _>("email"),
                "role": r.get::<String, _>("role"),
                "requests": r.get::<i64, _>("requests"),
                "errors": r.get::<i64, _>("errors"),
            })
        })
        .collect();

    let daily_rows = sqlx::query(
        "SELECT to_char(d::date, 'YYYY-MM-DD') AS day,
                COALESCE(SUM(t.request_count), 0)::bigint AS requests,
                COALESCE(SUM(t.error_count), 0)::bigint AS errors
         FROM generate_series(
             (now() AT TIME ZONE 'UTC')::date - 6,
             (now() AT TIME ZONE 'UTC')::date,
             interval '1 day'
         ) AS d
         LEFT JOIN telemetry.api_usage_daily t ON t.usage_date = d::date
         GROUP BY d
         ORDER BY d ASC",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let daily_series: Vec<Value> = daily_rows
        .into_iter()
        .map(|r| {
            json!({
                "date": r.get::<String, _>("day"),
                "requests": r.get::<i64, _>("requests"),
                "errors": r.get::<i64, _>("errors"),
            })
        })
        .collect();

    let plan_rows = sqlx::query(
        "SELECT p.code, p.name, p.price_idr_monthly, p.price_usd_monthly,
                p.yearly_discount_pct, p.rate_limit_per_min, p.daily_quota, p.is_public,
                (SELECT COUNT(*) FROM identity.users u WHERE u.role = p.code) AS user_count
         FROM billing.plans p
         ORDER BY p.sort_order ASC",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let plans: Vec<Value> = plan_rows
        .into_iter()
        .map(|r| {
            json!({
                "code": r.get::<String, _>("code"),
                "name": r.get::<String, _>("name"),
                "price_idr_monthly": r.get::<i32, _>("price_idr_monthly"),
                "price_usd_monthly": r.get::<i32, _>("price_usd_monthly"),
                "yearly_discount_pct": r.get::<i16, _>("yearly_discount_pct"),
                "rate_limit_per_min": r.get::<i32, _>("rate_limit_per_min"),
                "daily_quota": r.get::<i32, _>("daily_quota"),
                "is_public": r.get::<bool, _>("is_public"),
                "user_count": r.get::<i64, _>("user_count"),
            })
        })
        .collect();

    let all_keys_rows = sqlx::query(
        "SELECT k.id, k.name, k.key_prefix, k.status,
                u.username AS owner_username, u.email AS owner_email, u.role AS owner_role,
                to_char(k.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at,
                to_char(k.last_used_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS last_used_at
         FROM identity.api_keys k
         LEFT JOIN identity.users u ON u.id = k.owner_user_id
         ORDER BY k.created_at DESC
         LIMIT 200",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let all_keys: Vec<Value> = all_keys_rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "name": r.get::<String, _>("name"),
                "key_prefix": r.get::<String, _>("key_prefix"),
                "status": r.get::<String, _>("status"),
                "owner_username": r.get::<Option<String>, _>("owner_username"),
                "owner_email": r.get::<Option<String>, _>("owner_email"),
                "owner_role": r.get::<Option<String>, _>("owner_role"),
                "created_at": r.get::<Option<String>, _>("created_at"),
                "last_used_at": r.get::<Option<String>, _>("last_used_at"),
            })
        })
        .collect();

    let mut disabled_vec: Vec<String> = state
        .disabled_services
        .get_set(&state.db)
        .await
        .into_iter()
        .collect();
    disabled_vec.sort();

    Ok(Json(json!({
        "totals": {
            "total_users": counts_row.get::<i64, _>("total_users"),
            "active_users": counts_row.get::<i64, _>("active_users"),
            "suspended_users": counts_row.get::<i64, _>("suspended_users"),
            "active_keys": counts_row.get::<i64, _>("active_keys"),
            "requests_today": counts_row.get::<i64, _>("requests_today"),
            "errors_today": counts_row.get::<i64, _>("errors_today"),
            "requests_7d": counts_row.get::<i64, _>("requests_7d"),
            "errors_7d": counts_row.get::<i64, _>("errors_7d"),
        },
        "plans": plans,
        "top_services": top_services,
        "top_users": top_users,
        "daily_series": daily_series,
        "all_keys": all_keys,
        "disabled_services": disabled_vec,
    })))
}

#[derive(Deserialize)]
struct AdminUpdatePlanInput {
    price_idr_monthly: i32,
    price_usd_monthly: i32,
    yearly_discount_pct: i16,
    rate_limit_per_min: i32,
    daily_quota: i32,
    #[serde(default)]
    sync_existing_users: bool,
}

async fn admin_update_plan(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(code): Path<String>,
    Json(input): Json<AdminUpdatePlanInput>,
) -> ApiResult<Json<Value>> {
    let (actor, _) = authenticate_user(&state, &headers, true).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }
    let code = code.trim().to_ascii_lowercase();
    if !matches!(code.as_str(), "free" | "pro" | "team" | "admin") {
        return Err(err(StatusCode::BAD_REQUEST, "invalid plan code"));
    }
    if input.price_idr_monthly < 0
        || input.price_usd_monthly < 0
        || !(0..=90).contains(&input.yearly_discount_pct)
        || !(1..=10_000_000).contains(&input.rate_limit_per_min)
        || !(1..=100_000_000).contains(&input.daily_quota)
    {
        return Err(err(StatusCode::BAD_REQUEST, "plan parameters out of range"));
    }

    let res = sqlx::query(
        "UPDATE billing.plans
         SET price_idr_monthly = $1,
             price_usd_monthly = $2,
             yearly_discount_pct = $3,
             rate_limit_per_min = $4,
             daily_quota = $5,
             updated_at = now()
         WHERE code = $6",
    )
    .bind(input.price_idr_monthly)
    .bind(input.price_usd_monthly)
    .bind(input.yearly_discount_pct)
    .bind(input.rate_limit_per_min)
    .bind(input.daily_quota)
    .bind(&code)
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "plan update failed"))?;

    if res.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "plan not found"));
    }

    if input.sync_existing_users {
        let _ = sqlx::query(
            "UPDATE identity.users
             SET rate_limit_per_min = $1, daily_quota = $2, updated_at = now()
             WHERE role = $3",
        )
        .bind(input.rate_limit_per_min)
        .bind(input.daily_quota)
        .bind(&code)
        .execute(&state.db)
        .await;
    }

    Ok(Json(json!({ "ok": true, "code": code })))
}

async fn admin_delete_user(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(target_id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let (actor, _) = authenticate_user(&state, &headers, true).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }
    if actor.id == target_id {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "cannot delete your own admin account",
        ));
    }
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    sqlx::query("DELETE FROM identity.user_sessions WHERE user_id = $1")
        .bind(target_id)
        .execute(&mut *tx)
        .await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "user deletion failed"))?;
    sqlx::query("DELETE FROM identity.api_keys WHERE owner_user_id = $1")
        .bind(target_id)
        .execute(&mut *tx)
        .await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "user deletion failed"))?;
    sqlx::query("DELETE FROM telemetry.api_usage_daily WHERE user_id = $1")
        .bind(target_id)
        .execute(&mut *tx)
        .await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "user deletion failed"))?;
    let res = sqlx::query("DELETE FROM identity.users WHERE id = $1")
        .bind(target_id)
        .execute(&mut *tx)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "user deletion failed"))?;
    if res.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "user not found"));
    }
    tx.commit()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "user deletion failed"))?;
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_revoke_user_sessions(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(target_id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let (actor, _) = authenticate_user(&state, &headers, true).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }
    let res = sqlx::query(
        "UPDATE identity.user_sessions
         SET revoked_at = now()
         WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(target_id)
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "session revocation failed"))?;

    Ok(Json(json!({ "revoked": res.rows_affected() })))
}

#[derive(Deserialize)]
struct AdminManageKeyInput {
    action: String,
    key_id: Option<Uuid>,
}

async fn admin_manage_user_key(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Path(target_id): Path<Uuid>,
    Json(input): Json<AdminManageKeyInput>,
) -> ApiResult<Json<Value>> {
    let (actor, _) = authenticate_user(&state, &headers, true).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }

    let key_row = if let Some(kid) = input.key_id {
        sqlx::query("SELECT id, status FROM identity.api_keys WHERE id = $1")
            .bind(kid)
            .fetch_optional(&state.db)
            .await
    } else {
        sqlx::query(
            "SELECT id, status FROM identity.api_keys
             WHERE owner_user_id = $1 AND status <> 'revoked'
             ORDER BY created_at DESC LIMIT 1",
        )
        .bind(target_id)
        .fetch_optional(&state.db)
        .await
    }
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "key lookup failed"))?
    .ok_or_else(|| err(StatusCode::NOT_FOUND, "active API key not found"))?;

    let kid: Uuid = key_row.get("id");
    match input.action.as_str() {
        "revoke" => {
            sqlx::query(
                "UPDATE identity.api_keys
                 SET status = 'revoked', revoked_at = now(), updated_at = now()
                 WHERE id = $1",
            )
            .bind(kid)
            .execute(&state.db)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "key revoke failed"))?;
            Ok(Json(json!({ "ok": true, "id": kid, "status": "revoked" })))
        }
        "enable" | "disable" => {
            let next = if input.action == "enable" {
                "enabled"
            } else {
                "disabled"
            };
            sqlx::query(
                "UPDATE identity.api_keys SET status = $1, updated_at = now() WHERE id = $2 AND status <> 'revoked'",
            )
            .bind(next)
            .bind(kid)
            .execute(&state.db)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "key status update failed"))?;
            Ok(Json(json!({ "ok": true, "id": kid, "status": next })))
        }
        "rotate" => {
            let secret = format!(
                "lapi_{}{}",
                Uuid::new_v4().simple(),
                Uuid::new_v4().simple()
            );
            let prefix: String = secret.chars().take(13).collect();
            let key_hash = auth::digest(&secret);
            sqlx::query(
                "UPDATE identity.api_keys
                 SET key_prefix = $1, key_hash = $2, status = 'enabled', updated_at = now()
                 WHERE id = $3 AND status <> 'revoked'",
            )
            .bind(&prefix)
            .bind(&key_hash)
            .bind(kid)
            .execute(&state.db)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "key rotation failed"))?;
            Ok(Json(json!({
                "ok": true,
                "id": kid,
                "key_prefix": prefix,
                "status": "enabled",
                "secret": secret
            })))
        }
        _ => Err(err(StatusCode::BAD_REQUEST, "invalid action")),
    }
}

#[derive(Deserialize)]
struct AdminToggleServiceInput {
    service: String,
    enabled: bool,
}

async fn admin_toggle_service(
    State(state): State<PortalState>,
    headers: HeaderMap,
    Json(input): Json<AdminToggleServiceInput>,
) -> ApiResult<Json<Value>> {
    let (actor, _) = authenticate_user(&state, &headers, true).await?;
    if !actor.permissions.contains(&"users:manage") {
        return Err(err(StatusCode::FORBIDDEN, "admin role required"));
    }
    let slug = input.service.trim().to_ascii_lowercase();
    if slug.is_empty() || slug.len() > 64 {
        return Err(err(StatusCode::BAD_REQUEST, "invalid service slug"));
    }

    let mut set = state.disabled_services.get_set(&state.db).await;
    if input.enabled {
        set.remove(&slug);
    } else {
        set.insert(slug.clone());
    }
    let mut vec: Vec<String> = set.iter().cloned().collect();
    vec.sort();

    sqlx::query(
        "INSERT INTO ops.system_settings (setting_key, setting_value, updated_at)
         VALUES ('disabled_services', $1, now())
         ON CONFLICT (setting_key) DO UPDATE SET
             setting_value = EXCLUDED.setting_value,
             updated_at = now()",
    )
    .bind(json!(vec))
    .execute(&state.db)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "service toggle failed"))?;

    state.disabled_services.set(set);
    Ok(Json(json!({ "disabled_services": vec })))
}
