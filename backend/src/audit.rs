use axum::http::HeaderMap;
use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

fn audit_actor(headers: &HeaderMap) -> Option<Uuid> {
    headers
        .get("x-admin-actor")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok())
}

pub(crate) async fn record_audit_tx(
    tx: &mut Transaction<'_, Postgres>,
    headers: &HeaderMap,
    event_type: &str,
    metadata: Value,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO app.admin_audit_events (admin_id, event_type, metadata) VALUES ($1, $2, $3)",
    )
    .bind(audit_actor(headers))
    .bind(event_type)
    .bind(metadata)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
