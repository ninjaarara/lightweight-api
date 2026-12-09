use crate::{audit::record_audit_tx, repositories::resources::ResourceRepository};
use axum::http::HeaderMap;
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

pub(crate) struct ResourceService;

impl ResourceService {
    pub(crate) async fn list(
        db: &PgPool,
        limit: i64,
        offset: i64,
        search_pattern: Option<String>,
        sort_by: &str,
        sort_order: &str,
    ) -> Result<Vec<Value>, sqlx::Error> {
        ResourceRepository::list(db, limit, offset, search_pattern, sort_by, sort_order).await
    }

    pub(crate) async fn create(
        db: &PgPool,
        headers: &HeaderMap,
        name: &str,
        data: Value,
    ) -> Result<Value, sqlx::Error> {
        let mut tx = db.begin().await?;
        let item = ResourceRepository::create(&mut tx, name, data).await?;
        record_audit_tx(
            &mut tx,
            headers,
            "resource.create",
            serde_json::json!({
                "resource_id": item.get("id"),
                "resource_name": item.get("name")
            }),
        )
        .await?;
        tx.commit().await?;
        Ok(item)
    }

    pub(crate) async fn update(
        db: &PgPool,
        headers: &HeaderMap,
        id: Uuid,
        name: Option<String>,
        data: Option<Value>,
    ) -> Result<Option<Value>, sqlx::Error> {
        let mut tx = db.begin().await?;
        let Some(item) = ResourceRepository::update(&mut tx, id, name, data).await? else {
            return Ok(None);
        };
        record_audit_tx(
            &mut tx,
            headers,
            "resource.update",
            serde_json::json!({
                "resource_id": id,
                "resource_name": item.get("name")
            }),
        )
        .await?;
        tx.commit().await?;
        Ok(Some(item))
    }

    pub(crate) async fn delete(
        db: &PgPool,
        headers: &HeaderMap,
        id: Uuid,
    ) -> Result<Option<String>, sqlx::Error> {
        let mut tx = db.begin().await?;
        let Some(name) = ResourceRepository::delete(&mut tx, id).await? else {
            return Ok(None);
        };
        record_audit_tx(
            &mut tx,
            headers,
            "resource.delete",
            serde_json::json!({
                "resource_id": id,
                "resource_name": name
            }),
        )
        .await?;
        tx.commit().await?;
        Ok(Some(name))
    }
}
