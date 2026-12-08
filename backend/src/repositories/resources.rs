use serde_json::Value;
use sqlx::{PgPool, Postgres, Row, Transaction};
use uuid::Uuid;

pub(crate) struct ResourceRepository;

impl ResourceRepository {
    pub(crate) async fn list(
        db: &PgPool,
        limit: i64,
        offset: i64,
    ) -> Result<Vec<Value>, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at, 'updated_at', updated_at) AS item FROM app.resources ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2"
        )
        .bind(limit)
        .bind(offset)
        .fetch_all(db)
        .await?;
        Ok(rows.into_iter().map(|row| row.get::<Value, _>("item")).collect())
    }

    pub(crate) async fn create(
        tx: &mut Transaction<'_, Postgres>,
        name: &str,
        data: Value,
    ) -> Result<Value, sqlx::Error> {
        let row = sqlx::query(
            "INSERT INTO app.resources (name, data) VALUES ($1, $2) RETURNING jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at, 'updated_at', updated_at) AS item"
        )
        .bind(name)
        .bind(data)
        .fetch_one(&mut **tx)
        .await?;
        Ok(row.get("item"))
    }

    pub(crate) async fn update(
        tx: &mut Transaction<'_, Postgres>,
        id: Uuid,
        name: Option<String>,
        data: Option<Value>,
    ) -> Result<Option<Value>, sqlx::Error> {
        let row = sqlx::query(
            "UPDATE app.resources SET name=COALESCE($2,name), data=COALESCE($3,data), updated_at=now() WHERE id=$1 RETURNING jsonb_build_object('id',id,'name',name,'data',data,'created_at',created_at,'updated_at',updated_at) AS item"
        )
        .bind(id)
        .bind(name)
        .bind(data)
        .fetch_optional(&mut **tx)
        .await?;
        Ok(row.map(|row| row.get("item")))
    }

    pub(crate) async fn delete(
        tx: &mut Transaction<'_, Postgres>,
        id: Uuid,
    ) -> Result<Option<String>, sqlx::Error> {
        let row = sqlx::query("DELETE FROM app.resources WHERE id=$1 RETURNING name")
            .bind(id)
            .fetch_optional(&mut **tx)
            .await?;
        row.map(|row| row.try_get("name")).transpose()
    }
}
