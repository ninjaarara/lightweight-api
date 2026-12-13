use axum::{
    Json, Router,
    extract::{MatchedPath, Request, State},
    http::{
        HeaderMap, Method, StatusCode,
        header::{AUTHORIZATION, COOKIE},
    },
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, patch, post},
};
use prometheus::{HistogramOpts, HistogramVec, IntCounterVec, IntGauge, Opts, Registry};
use serde::Serialize;
use sqlx::{PgPool, postgres::PgPoolOptions};
use std::{
    env,
    net::SocketAddr,
    sync::Arc,
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;
use tower_http::{cors::{CorsLayer, Any}, limit::RequestBodyLimitLayer, trace::TraceLayer};
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

mod api_keys;
mod audit;
mod auth;
mod downloader;
mod dramabox;
mod flickreels;
mod goodshort;
mod komikcast;
mod komikindo;
mod komiku;
mod mangaku;
mod mangatoon;
mod melolo;
mod mydrama;
mod netshort;
mod pinedrama;
mod portal;
mod reelshort;
mod repositories;
mod resources;
mod services;
mod shortmax;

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
            Opts::new(
                "http_requests_total",
                "Total HTTP requests by method, normalized route and status.",
            ),
            &["method", "route", "status"],
        )?;
        let duration = HistogramVec::new(
            HistogramOpts::new(
                "http_request_duration_seconds",
                "HTTP request duration in seconds.",
            )
            .buckets(vec![
                0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0,
            ]),
            &["method", "route"],
        )?;
        let in_flight = IntGauge::new(
            "http_requests_in_flight",
            "Number of HTTP requests currently being processed.",
        )?;
        let api_up = IntGauge::new("api_up", "API process health indicator.")?;
        api_up.set(1);
        registry.register(Box::new(requests.clone()))?;
        registry.register(Box::new(duration.clone()))?;
        registry.register(Box::new(in_flight.clone()))?;
        registry.register(Box::new(api_up))?;
        Ok(Self {
            registry,
            requests,
            duration,
            in_flight,
        })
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
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" => {
            request.method().as_str().to_owned()
        }
        _ => "OTHER".to_owned(),
    };
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(|matched| matched.as_str().to_owned())
        .unwrap_or_else(|| "unmatched".to_owned());
    metrics.in_flight.inc();
    let _in_flight = InFlightGuard(metrics.in_flight.clone());
    let started = Instant::now();
    let response = next.run(request).await;
    let status = response.status().as_u16().to_string();
    metrics
        .requests
        .with_label_values(&[&method, &route, &status])
        .inc();
    metrics
        .duration
        .with_label_values(&[&method, &route])
        .observe(started.elapsed().as_secs_f64());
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
    api_key_policy: api_keys::ApiKeyPolicy,
}

/// Administrator identity derived from the validated server-side session by
/// `require_internal_admin`. Handlers behind that middleware can rely on it
/// instead of re-querying the session table.
#[derive(Clone)]
struct AdminContext {
    admin_id: Uuid,
    session_hash: String,
}

#[derive(Serialize)]
struct ApiError {
    error: String,
}
type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

fn err(status: StatusCode, message: impl Into<String>) -> (StatusCode, Json<ApiError>) {
    (
        status,
        Json(ApiError {
            error: message.into(),
        }),
    )
}
fn authorized(headers: &HeaderMap, expected: &str) -> bool {
    let Some(value) = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let Some(token) = value.strip_prefix("Bearer ") else {
        return false;
    };
    token.as_bytes().ct_eq(expected.as_bytes()).into()
}
async fn require_internal_admin(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Response {
    let headers = request.headers();
    if !authorized(headers, state.admin_token.as_str()) {
        return err(StatusCode::UNAUTHORIZED, "unauthorized").into_response();
    }
    let session = headers
        .get(COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|cookies| {
            cookies.split(';').find_map(|part| {
                let (name, value) = part.trim().split_once('=')?;
                (name == "lapi_session").then(|| value.to_owned())
            })
        });
    let Some(session) = session else {
        return err(StatusCode::UNAUTHORIZED, "unauthorized").into_response();
    };
    let session_hash = auth::digest(&session);
    let admin_id = if request.method() == Method::GET
        || request.method() == Method::HEAD
        || request.method() == Method::OPTIONS
    {
        sqlx::query_scalar::<_, Uuid>(
            "SELECT admin_id FROM ops.admin_sessions WHERE token_hash=$1 AND expires_at > now()",
        )
        .bind(&session_hash)
        .fetch_optional(&state.db)
        .await
    } else {
        let csrf_cookie = headers
            .get(COOKIE)
            .and_then(|value| value.to_str().ok())
            .and_then(|cookies| {
                cookies.split(';').find_map(|part| {
                    let (name, value) = part.trim().split_once('=')?;
                    (name == "lapi_csrf").then(|| value.to_owned())
                })
            });
        let csrf_header = headers
            .get("x-csrf-token")
            .and_then(|value| value.to_str().ok());
        let (Some(csrf_cookie), Some(csrf_header)) = (csrf_cookie, csrf_header) else {
            return err(StatusCode::FORBIDDEN, "csrf validation failed").into_response();
        };
        if csrf_cookie
            .as_bytes()
            .ct_eq(csrf_header.as_bytes())
            .unwrap_u8()
            != 1
        {
            return err(StatusCode::FORBIDDEN, "csrf validation failed").into_response();
        }
        let csrf_hash = auth::digest(&csrf_cookie);
        sqlx::query_scalar::<_, Uuid>("SELECT admin_id FROM ops.admin_sessions WHERE token_hash=$1 AND csrf_hash=$2 AND expires_at > now()")
            .bind(&session_hash).bind(&csrf_hash).fetch_optional(&state.db).await
    };
    match admin_id {
        Ok(Some(admin_id)) => {
            // Overwrite any client-supplied actor header with the identity
            // derived from the validated server-side session.
            request.headers_mut().insert(
                "x-admin-actor",
                admin_id
                    .to_string()
                    .parse()
                    .expect("UUID is a valid header value"),
            );
            request.extensions_mut().insert(AdminContext {
                admin_id,
                session_hash,
            });
            next.run(request).await
        }
        Ok(None) => err(StatusCode::UNAUTHORIZED, "unauthorized").into_response(),
        Err(_) => err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "session validation unavailable",
        )
        .into_response(),
    }
}
fn require_admin(headers: &HeaderMap, state: &AppState) -> ApiResult<()> {
    if authorized(headers, state.admin_token.as_str()) {
        Ok(())
    } else {
        Err(err(StatusCode::UNAUTHORIZED, "unauthorized"))
    }
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .expect("failed to install SIGTERM handler");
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
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    let database_url = env::var("DATABASE_URL")?;
    let admin_token = env::var("ADMIN_API_TOKEN")?;
    if admin_token.len() < 32 {
        return Err("ADMIN_API_TOKEN must be at least 32 characters".into());
    }
    let max_connections = env::var("DATABASE_MAX_CONNECTIONS")
        .unwrap_or_else(|_| "8".into())
        .parse::<u32>()?
        .clamp(1, 32);
    let db = PgPoolOptions::new()
        .max_connections(max_connections)
        .connect(&database_url)
        .await?;
    sqlx::migrate!("../database/migrations").run(&db).await?;
    auth::provision_bootstrap_admin(&db).await?;
    portal::provision_bootstrap_portal_admin(&db).await?;
    let admin_token = Arc::new(admin_token);
    let app_metrics = AppMetrics::new()?;
    let state = AppState {
        db,
        admin_token: admin_token.clone(),
        cookie_secure: env::var("COOKIE_SECURE")
            .map(|v| v != "false")
            .unwrap_or(true),
        metrics: app_metrics,
        http: reqwest::Client::new(),
        prometheus_url: env::var("PROMETHEUS_URL")
            .ok()
            .filter(|value| !value.trim().is_empty()),
        api_key_policy: api_keys::ApiKeyPolicy::new(),
    };
    let public_metrics = state.metrics.clone();
    let internal_metrics = state.metrics.clone();

    let scraper_url = env::var("MOONPAGE_SCRAPER_URL")
        .or_else(|_| env::var("SCRAPER_URL"))
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
        .or_else(|| Some(melolo::DEFAULT_MOONPAGE_SCRAPER_URL.to_owned()));

    let portal_state = portal::PortalState {
        db: state.db.clone(),
        cookie_secure: state.cookie_secure,
        limiter: portal::UsageLimiter::new(),
    };

    let cors = CorsLayer::new()
        .allow_origin([
            "http://localhost:3000".parse::<axum::http::HeaderValue>().unwrap(),
            "http://localhost:3001".parse::<axum::http::HeaderValue>().unwrap(),
        ])
        .allow_methods([
            axum::http::Method::GET,
            axum::http::Method::POST,
            axum::http::Method::PUT,
            axum::http::Method::PATCH,
            axum::http::Method::DELETE,
            axum::http::Method::OPTIONS,
        ])
        .allow_headers([
            axum::http::HeaderName::from_static("content-type"),
            axum::http::HeaderName::from_static("authorization"),
            axum::http::HeaderName::from_static("x-csrf-token"),
            axum::http::HeaderName::from_static("x-request-id"),
        ])
        .allow_credentials(true);

    let public_app = Router::new()
        .route("/health", get(resources::health))
        .route("/ready", get(resources::ready))
        .route("/metrics", get(resources::metrics))
        .route("/api/v1", get(|| async { Json(serde_json::json!({"name":"lightweight-api","version":env!("CARGO_PKG_VERSION"),"api_version":lightweight_api::API_VERSION})) }))
        .with_state(state.clone())
        .merge(melolo::router(
            admin_token.clone(),
            state.db.clone(),
            state.api_key_policy.clone(),
            scraper_url,
        ))
        .merge(mydrama::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(pinedrama::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(dramabox::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(reelshort::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(shortmax::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(goodshort::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(netshort::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(flickreels::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(downloader::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(komiku::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(komikindo::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(komikcast::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(mangaku::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(mangatoon::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
        .merge(portal::router(portal_state.clone()))
        .layer(middleware::from_fn_with_state(
            portal_state,
            portal::enforce_user_rate_limit,
        ))
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(TraceLayer::new_for_http().make_span_with(|request: &Request| {
            let route = request.extensions().get::<MatchedPath>().map(|matched| matched.as_str()).unwrap_or("unmatched");
            let request_id = request.headers().get("x-request-id").and_then(|value| value.to_str().ok()).unwrap_or("not-provided");
            tracing::info_span!("http_request", method = %request.method(), route = %route, request_id = %request_id)
        }).on_request(|_request: &Request, _span: &tracing::Span| tracing::info!("request started"))
          .on_response(|response: &Response, latency: Duration, _span: &tracing::Span| {
              tracing::info!(status = %response.status(), latency_ms = latency.as_millis(), "request completed");
          }))
        .layer(middleware::from_fn_with_state(public_metrics, track_http_metrics))
        .layer(cors);

    let internal_auth = Router::new()
        .route("/internal/admin/v1/auth/login", post(auth::login))
        .route("/internal/admin/v1/auth/me", get(auth::admin_me))
        .route("/internal/admin/v1/auth/verify", post(auth::verify_csrf))
        .route("/internal/admin/v1/auth/logout", post(auth::logout))
        .with_state(state.clone());

    let internal_admin = Router::new()
        // Password changes require the Bearer token, a session and CSRF, and
        // must record an audit actor derived from the validated session.
        .route(
            "/internal/admin/v1/auth/password",
            post(auth::change_password),
        )
        .route(
            "/internal/admin/v1/admin/sessions",
            get(auth::admin_sessions),
        )
        .route(
            "/internal/admin/v1/admin/sessions/{id}",
            axum::routing::delete(auth::revoke_admin_session),
        )
        .route(
            "/internal/admin/v1/resources",
            get(resources::list_resources).post(resources::create_resource),
        )
        .route(
            "/internal/admin/v1/resources/{id}",
            patch(resources::update_resource).delete(resources::delete_resource),
        )
        .route(
            "/internal/admin/v1/admin/overview",
            get(resources::admin_overview),
        )
        .route(
            "/internal/admin/v1/admin/audit",
            get(resources::admin_audit),
        )
        .route(
            "/internal/admin/v1/admin/monitoring",
            get(resources::admin_monitoring),
        )
        .route(
            "/internal/admin/v1/admin/host-metrics",
            get(resources::admin_host_metrics),
        )
        .route(
            "/internal/admin/v1/settings/security",
            get(api_keys::get_security).patch(api_keys::update_security),
        )
        .route(
            "/internal/admin/v1/settings/api-keys",
            get(api_keys::list_keys).post(api_keys::create_key),
        )
        .route(
            "/internal/admin/v1/settings/api-keys/{id}",
            patch(api_keys::update_key).delete(api_keys::revoke_key),
        )
        .route(
            "/internal/admin/v1/settings/api-keys/{id}/rotate",
            post(api_keys::rotate_key),
        )
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            require_internal_admin,
        ))
        .with_state(state.clone());

    let internal_app = internal_auth.merge(internal_admin)
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(TraceLayer::new_for_http().make_span_with(|request: &Request| {
            let route = request.extensions().get::<MatchedPath>().map(|matched| matched.as_str()).unwrap_or("unmatched");
            let request_id = request.headers().get("x-request-id").and_then(|value| value.to_str().ok()).unwrap_or("not-provided");
            tracing::info_span!("internal_admin_request", method = %request.method(), route = %route, request_id = %request_id)
        }).on_request(|_request: &Request, _span: &tracing::Span| tracing::info!("internal admin request started"))
          .on_response(|response: &Response, latency: Duration, _span: &tracing::Span| {
              tracing::info!(status = %response.status(), latency_ms = latency.as_millis(), "internal admin request completed");
          }))
        .layer(middleware::from_fn_with_state(internal_metrics, track_http_metrics));

    let public_host = env::var("APP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let public_port = env::var("APP_PORT")
        .unwrap_or_else(|_| "8080".into())
        .parse::<u16>()?;
    let public_addr: SocketAddr = format!("{public_host}:{public_port}").parse()?;
    if !public_addr.ip().is_loopback() {
        return Err("APP_HOST must resolve to a loopback address; the public API is expected to run behind Nginx".into());
    }
    let admin_host = env::var("ADMIN_APP_HOST").unwrap_or_else(|_| "127.0.0.1".into());
    let admin_port = env::var("ADMIN_APP_PORT")
        .unwrap_or_else(|_| "8082".into())
        .parse::<u16>()?;
    let admin_addr: SocketAddr = format!("{admin_host}:{admin_port}").parse()?;
    if !admin_addr.ip().is_loopback() {
        return Err("ADMIN_APP_HOST must resolve to a loopback address; the internal Admin API must never bind publicly".into());
    }

    let public_listener = tokio::net::TcpListener::bind(public_addr).await?;
    let admin_listener = tokio::net::TcpListener::bind(admin_addr).await?;
    tracing::info!(%public_addr, "public API listening");
    tracing::info!(%admin_addr, "private Admin API listening");

    let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
    let mut public_shutdown_rx = shutdown_rx.clone();
    let mut admin_shutdown_rx = shutdown_rx;
    let public_server =
        axum::serve(public_listener, public_app).with_graceful_shutdown(async move {
            if !*public_shutdown_rx.borrow() {
                let _ = public_shutdown_rx.changed().await;
            }
        });
    let admin_server =
        axum::serve(admin_listener, internal_app).with_graceful_shutdown(async move {
            if !*admin_shutdown_rx.borrow() {
                let _ = admin_shutdown_rx.changed().await;
            }
        });
    let signal_task = tokio::spawn(async move {
        shutdown_signal().await;
        let _ = shutdown_tx.send(true);
    });
    tokio::try_join!(public_server, admin_server)?;
    signal_task.await?;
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
        assert_eq!(auth::digest(value), auth::digest(value));
        assert_ne!(auth::digest(value), value);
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
