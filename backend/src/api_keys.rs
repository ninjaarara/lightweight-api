use crate::{ApiResult, AppState, audit::record_audit_tx, auth, err};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use std::{
    sync::{Arc, RwLock},
    time::{Duration, Instant},
};
use uuid::Uuid;

const API_KEY_REQUIRED_SQL: &str = "SELECT COALESCE((SELECT (setting_value #>> '{}')::boolean FROM ops.system_settings WHERE setting_key='api_key_required'), true)";

/// In-process cache of the `api_key_required` policy.
///
/// The public Melolo routes consult this on every request (including each
/// video byte-range request), so reading it from PostgreSQL every time adds
/// avoidable load. Admin updates refresh the cache immediately; the TTL only
/// bounds staleness if the setting is changed directly in the database.
#[derive(Clone)]
pub(crate) struct ApiKeyPolicy {
    inner: Arc<RwLock<Option<(bool, Instant)>>>,
}

impl ApiKeyPolicy {
    const TTL: Duration = Duration::from_secs(30);

    pub(crate) fn new() -> Self {
        Self {
            inner: Arc::new(RwLock::new(None)),
        }
    }

    pub(crate) async fn required(&self, db: &PgPool) -> Result<bool, sqlx::Error> {
        if let Some((value, loaded_at)) = self.inner.read().ok().and_then(|guard| *guard)
            && loaded_at.elapsed() < Self::TTL
        {
            return Ok(value);
        }
        let value = sqlx::query_scalar::<_, bool>(API_KEY_REQUIRED_SQL)
            .fetch_one(db)
            .await?;
        self.set(value);
        Ok(value)
    }

    pub(crate) fn set(&self, value: bool) {
        if let Ok(mut guard) = self.inner.write() {
            *guard = Some((value, Instant::now()));
        }
    }
}

#[derive(Deserialize)]
pub(crate) struct UpdateSecuritySettings {
    api_key_required: bool,
}

#[derive(Deserialize)]
pub(crate) struct CreateApiKey {
    name: String,
}

#[derive(Deserialize)]
pub(crate) struct UpdateApiKey {
    enabled: bool,
}

pub(crate) async fn get_security(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let required = sqlx::query_scalar::<_, bool>(API_KEY_REQUIRED_SQL)
        .fetch_one(&state.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "settings unavailable"))?;
    state.api_key_policy.set(required);
    Ok(Json(json!({ "api_key_required": required })))
}

pub(crate) async fn update_security(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<UpdateSecuritySettings>,
) -> ApiResult<StatusCode> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    sqlx::query(
        "INSERT INTO ops.system_settings(setting_key, setting_value, updated_at, updated_by) VALUES ('api_key_required', to_jsonb($1::boolean), now(), (SELECT id FROM ops.admin_users WHERE id = $2)) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value, updated_at=now(), updated_by=EXCLUDED.updated_by"
    ).bind(input.api_key_required).bind(
        headers.get("x-admin-actor").and_then(|v| v.to_str().ok()).and_then(|v| Uuid::parse_str(v).ok())
    ).execute(&mut *tx).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "settings update failed"))?;
    record_audit_tx(
        &mut tx,
        &headers,
        "api_keys.requirement_updated",
        json!({"api_key_required": input.api_key_required}),
    )
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "settings update failed"))?;
    state.api_key_policy.set(input.api_key_required);
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn list_keys(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(
        "SELECT id, name, key_prefix, status, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at, to_char(last_used_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS last_used_at FROM identity.api_keys ORDER BY created_at DESC"
    ).fetch_all(&state.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API keys unavailable"))?;
    let keys = rows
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
        .collect::<Vec<_>>();
    Ok(Json(json!(keys)))
}

pub(crate) async fn create_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CreateApiKey>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let name = input.name.trim();
    if name.is_empty() || name.len() > 100 {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "name must be 1-100 characters",
        ));
    }
    let secret = format!(
        "lapi_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let prefix = secret.chars().take(13).collect::<String>();
    let hash = auth::digest(&secret);
    let id = Uuid::new_v4();
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    sqlx::query("INSERT INTO identity.api_keys(id, name, key_prefix, key_hash) VALUES ($1, $2, $3, $4)")
        .bind(id)
        .bind(name)
        .bind(&prefix)
        .bind(&hash)
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "API key could not be created",
            )
        })?;
    record_audit_tx(
        &mut tx,
        &headers,
        "api_keys.created",
        json!({"id": id, "name": name, "key_prefix": prefix}),
    )
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| {
        err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "API key could not be created",
        )
    })?;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "id": id, "name": name, "key_prefix": prefix, "status": "enabled", "api_key": secret
        })),
    ))
}

pub(crate) async fn update_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateApiKey>,
) -> ApiResult<StatusCode> {
    let status = if input.enabled { "enabled" } else { "disabled" };
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    let result = sqlx::query(
        "UPDATE identity.api_keys SET status=$2, updated_at=now() WHERE id=$1 AND status <> 'revoked'",
    )
    .bind(id)
    .bind(status)
    .execute(&mut *tx)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key update failed"))?;
    if result.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "API key not found or revoked"));
    }
    record_audit_tx(
        &mut tx,
        &headers,
        "api_keys.status_updated",
        json!({"id": id, "status": status}),
    )
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key update failed"))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn rotate_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let secret = format!(
        "lapi_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let prefix = secret.chars().take(13).collect::<String>();
    let hash = auth::digest(&secret);
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    let result = sqlx::query("UPDATE identity.api_keys SET key_prefix=$2, key_hash=$3, status='enabled', updated_at=now() WHERE id=$1 AND status <> 'revoked'")
        .bind(id).bind(&prefix).bind(&hash).execute(&mut *tx).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key rotation failed"))?;
    if result.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "API key not found or revoked"));
    }
    record_audit_tx(
        &mut tx,
        &headers,
        "api_keys.rotated",
        json!({"id": id, "key_prefix": prefix}),
    )
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key rotation failed"))?;
    Ok(Json(
        json!({"id": id, "key_prefix": prefix, "api_key": secret, "status": "enabled"}),
    ))
}

#[derive(Deserialize, Default)]
pub(crate) struct RevokeKeyQuery {
    pub permanent: Option<bool>,
}

pub(crate) async fn revoke_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(query): Query<RevokeKeyQuery>,
) -> ApiResult<StatusCode> {
    let mut tx = state
        .db
        .begin()
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database unavailable"))?;
    if query.permanent.unwrap_or(false) {
        let result = sqlx::query("DELETE FROM identity.api_keys WHERE id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key deletion failed"))?;
        if result.rows_affected() == 0 {
            return Err(err(StatusCode::NOT_FOUND, "API key not found"));
        }
        record_audit_tx(&mut tx, &headers, "api_keys.deleted", json!({"id": id}))
            .await
            .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
        tx.commit().await.map_err(|_| {
            err(
                StatusCode::INTERNAL_SERVER_ERROR,
                "API key deletion failed",
            )
        })?;
        return Ok(StatusCode::NO_CONTENT);
    }
    let result = sqlx::query("UPDATE identity.api_keys SET status='revoked', revoked_at=now(), updated_at=now() WHERE id=$1 AND status <> 'revoked'")
        .bind(id).execute(&mut *tx).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "API key revocation failed"))?;
    if result.rows_affected() == 0 {
        return Err(err(
            StatusCode::NOT_FOUND,
            "API key not found or already revoked",
        ));
    }
    record_audit_tx(&mut tx, &headers, "api_keys.revoked", json!({"id": id}))
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| {
        err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "API key revocation failed",
        )
    })?;
    Ok(StatusCode::NO_CONTENT)
}
