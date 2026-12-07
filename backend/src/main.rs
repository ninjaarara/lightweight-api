use axum::{routing::get, Json, Router};
use serde_json::{json, Value};
use std::{env, net::SocketAddr};
use tokio::net::TcpListener;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

async fn health() -> Json<Value> { Json(json!({ "status": "ok" })) }
async fn ready() -> Json<Value> { Json(json!({ "status": "ready", "checks": { "database": "not_configured" } })) }

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"))).init();
    let host = env::var("APP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let port: u16 = env::var("APP_PORT").unwrap_or_else(|_| "8080".into()).parse()?;
    let addr: SocketAddr = format!("{host}:{port}").parse()?;
    let app = Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
        .route("/api/v1", get(|| async { Json(json!({ "name": "lightweight-api", "version": env!("CARGO_PKG_VERSION") })) }))
        .layer(TraceLayer::new_for_http());
    let listener = TcpListener::bind(addr).await?;
    tracing::info!(%addr, "API listening");
    axum::serve(listener, app).with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; }).await?;
    Ok(())
}
