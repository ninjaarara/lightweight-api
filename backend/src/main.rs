use axum::{
    extract::{Path, Query, State},
    http::{header::AUTHORIZATION, HeaderMap, StatusCode},
    routing::{get, patch},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{postgres::PgPoolOptions, PgPool};
use std::{env, net::SocketAddr, sync::Arc};
use subtle::ConstantTimeEq;
use tower_http::{limit::RequestBodyLimitLayer, trace::TraceLayer};
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

mod melolo;

#[derive(Clone)]
struct AppState {
    db: PgPool,
    admin_token: Arc<String>,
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
async fn metrics(State(s): State<AppState>) -> String {
    format!("api_up 1\ndb_pool_connections_idle {}\ndb_pool_connections_size {}\n", s.db.num_idle(), s.db.size())
}
async fn list_resources(State(s): State<AppState>, headers: HeaderMap, Query(p): Query<Pagination>) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let offset = p.offset.unwrap_or(0).max(0);
    let rows = sqlx::query("SELECT jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at) AS item FROM app.resources ORDER BY created_at DESC LIMIT $1 OFFSET $2")
        .bind(limit).bind(offset).fetch_all(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    use sqlx::Row;
    Ok(Json(rows.into_iter().map(|r| r.get::<Value, _>("item")).collect()))
}
async fn create_resource(State(s): State<AppState>, headers: HeaderMap, Json(input): Json<CreateResource>) -> ApiResult<(StatusCode, Json<Value>)> {
    require_admin(&headers, &s)?;
    let name = input.name.trim();
    if name.is_empty() || name.len() > 160 { return Err(err(StatusCode::BAD_REQUEST, "name must be 1-160 characters")); }
    let row = sqlx::query("INSERT INTO app.resources (name, data) VALUES ($1, $2) RETURNING jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at) AS item")
        .bind(name).bind(input.data).fetch_one(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    use sqlx::Row;
    Ok((StatusCode::CREATED, Json(row.get("item"))))
}
async fn update_resource(State(s): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, Json(input): Json<UpdateResource>) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    if input.name.as_ref().is_some_and(|n| n.trim().is_empty() || n.len() > 160) { return Err(err(StatusCode::BAD_REQUEST, "name must be 1-160 characters")); }
    let row = sqlx::query("UPDATE app.resources SET name=COALESCE($2,name), data=COALESCE($3,data), updated_at=now() WHERE id=$1 RETURNING jsonb_build_object('id',id,'name',name,'data',data,'created_at',created_at,'updated_at',updated_at) AS item")
        .bind(id).bind(input.name.map(|n| n.trim().to_owned())).bind(input.data).fetch_optional(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "resource not found"))?;
    use sqlx::Row;
    Ok(Json(row.get("item")))
}
async fn delete_resource(State(s): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    require_admin(&headers, &s)?;
    let result = sqlx::query("DELETE FROM app.resources WHERE id=$1").bind(id).execute(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    if result.rows_affected() == 0 { return Err(err(StatusCode::NOT_FOUND, "resource not found")); }
    Ok(StatusCode::NO_CONTENT)
}
async fn admin_overview(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM app.resources").fetch_one(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(serde_json::json!({"resources":count,"database":"connected"})))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"))).init();
    let database_url = env::var("DATABASE_URL")?;
    let admin_token = env::var("ADMIN_API_TOKEN")?;
    if admin_token.len() < 32 { return Err("ADMIN_API_TOKEN must be at least 32 characters".into()); }
    let max_connections = env::var("DATABASE_MAX_CONNECTIONS").unwrap_or_else(|_| "8".into()).parse::<u32>()?.clamp(1, 32);
    let db = PgPoolOptions::new().max_connections(max_connections).connect(&database_url).await?;
    sqlx::migrate!("../database/migrations").run(&db).await?;
    let admin_token = Arc::new(admin_token);
    let state = AppState { db, admin_token: admin_token.clone() };
    let app = Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .route("/metrics", get(metrics))
        .route("/api/v1", get(|| async { Json(serde_json::json!({"name":"lightweight-api","version":env!("CARGO_PKG_VERSION")})) }))
        .route("/api/v1/resources", get(list_resources).post(create_resource))
        .route("/api/v1/resources/{id}", patch(update_resource).delete(delete_resource))
        .route("/api/v1/admin/overview", get(admin_overview))
        .merge(melolo::router(admin_token))
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(TraceLayer::new_for_http())
        .with_state(state);
    let host = env::var("APP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let port = env::var("APP_PORT").unwrap_or_else(|_| "8080".into()).parse::<u16>()?;
    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "API listening");
    axum::serve(listener, app).with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; }).await?;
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
}
