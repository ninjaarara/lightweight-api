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
use tower_http::{cors::CorsLayer, limit::RequestBodyLimitLayer, trace::TraceLayer};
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
mod streaming;
mod mangaku;
mod mangatoon;
mod media;
mod mailer;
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

/// Lightweight in-process traffic accounting: unique visitors (rolling 24h),
/// total requests and bytes served since process start. Opsi A — realtime,
/// tanpa Cloudflare API.
#[derive(Default)]
pub(crate) struct TrafficStats {
    inner: std::sync::Mutex<TrafficInner>,
    bytes_since_start: std::sync::atomic::AtomicU64,
}

#[derive(Default)]
struct TrafficInner {
    /// client IP → last-seen instant (rolling 24h unique visitors)
    visitors: std::collections::HashMap<String, std::time::Instant>,
    /// hourly unique-visitor buckets, newest last (rolling 24h, 24 buckets)
    hourly: std::collections::VecDeque<(u64 /*hour epoch*/, std::collections::HashSet<String>)>,
    /// hourly series (oldest first, max 24): hour-epoch → counter
    hourly_requests: std::collections::VecDeque<(u64, u64)>,
    hourly_bytes: std::collections::VecDeque<(u64, u64)>,
    requests_since_start: u64,
    last_prune: Option<std::time::Instant>,
}

/// Append `add` to the bucket for `hour`, filling gaps with zeros, capping len.
fn hourly_bump(vdq: &mut std::collections::VecDeque<(u64, u64)>, hour: u64, add: u64) {
    match vdq.back_mut() {
        Some((h, _)) if *h == hour => {
            vdq.back_mut().unwrap().1 += add;
        }
        _ => {
            if let Some((last_h, _)) = vdq.back().copied() {
                for missing in (last_h + 1)..hour {
                    vdq.push_back((missing, 0));
                }
            }
            vdq.push_back((hour, add));
        }
    }
    while vdq.len() > 24 {
        vdq.pop_front();
    }
}

impl TrafficStats {
    fn new() -> Self {
        Self::default()
    }

    pub(crate) fn record(&self, ip: Option<&str>) {
        let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        inner.requests_since_start += 1;
        let hour = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
            / 3600;
        hourly_bump(&mut inner.hourly_requests, hour, 1);
        if let Some(ip) = ip.filter(|v| !v.is_empty()) {
            let now = std::time::Instant::now();
            inner.visitors.entry(ip.to_string()).or_insert(now);
            let hourly = &mut inner.hourly;
            match hourly.back() {
                Some((h, _)) if *h == hour => {}
                _ => hourly.push_back((hour, std::collections::HashSet::new())),
            }
            if hourly.len() > 24 {
                hourly.pop_front();
            }
            if let Some((_, set)) = hourly.back_mut() {
                set.insert(ip.to_string());
            }
            // Prune at most every 5 minutes.
            let prune = match inner.last_prune {
                Some(t) => now.duration_since(t).as_secs() >= 300,
                None => true,
            };
            if prune {
                inner.last_prune = Some(now);
                inner
                    .visitors
                    .retain(|_, seen| now.duration_since(*seen).as_secs() < 86_400);
            }
        }
    }

    pub(crate) fn count_bytes(&self, n: u64) {
        if n > 0 {
            self.bytes_since_start
                .fetch_add(n, std::sync::atomic::Ordering::Relaxed);
            let hour = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
                / 3600;
            let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
            hourly_bump(&mut inner.hourly_bytes, hour, n);
        }
    }

    pub(crate) fn snapshot(&self) -> serde_json::Value {
        let inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        let now = std::time::Instant::now();
        let unique_24h = inner
            .visitors
            .values()
            .filter(|seen| now.duration_since(**seen).as_secs() < 86_400)
            .count();
        let hourly: Vec<u64> = inner
            .hourly
            .iter()
            .map(|(_, set)| set.len() as u64)
            .collect();
        let hourly_requests: Vec<u64> = inner.hourly_requests.iter().map(|(_, v)| *v).collect();
        let hourly_bytes: Vec<u64> = inner.hourly_bytes.iter().map(|(_, v)| *v).collect();
        serde_json::json!({
            "unique_visitors_24h": unique_24h,
            "requests_since_start": inner.requests_since_start,
            "bytes_since_start": self.bytes_since_start.load(std::sync::atomic::Ordering::Relaxed),
            "visitors_hourly": hourly,
            "requests_hourly": hourly_requests,
            "bytes_hourly": hourly_bytes,
        })
    }
}

#[derive(Clone)]
struct AppMetrics {
    registry: Registry,
    requests: IntCounterVec,
    duration: HistogramVec,
    in_flight: IntGauge,
    traffic: std::sync::Arc<TrafficStats>,
    events_tx: tokio::sync::broadcast::Sender<()>,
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
        let (events_tx, _) = tokio::sync::broadcast::channel(128);
        Ok(Self {
            registry,
            requests,
            duration,
            in_flight,
            traffic: std::sync::Arc::new(TrafficStats::new()),
            events_tx,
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
    let client_ip = request
        .headers()
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|v| v.trim().to_owned());
    metrics.in_flight.inc();
    let _in_flight = InFlightGuard(metrics.in_flight.clone());
    let started = Instant::now();
    let response = next.run(request).await;
    let status = response.status().as_u16().to_string();
    let bytes = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let counter = bytes.clone();
    let traffic = metrics.traffic.clone();
    let (parts, body) = response.into_parts();
    let body = {
        use http_body_util::BodyExt;
        let counted = body.map_frame(move |frame| {
            if frame.data_ref().is_some() {
                let n = frame.data_ref().map(|d| d.len()).unwrap_or(0) as u64;
                counter.fetch_add(n, std::sync::atomic::Ordering::Relaxed);
                traffic.count_bytes(n);
            }
            frame
        });
        axum::body::Body::new(counted)
    };
    let response = http::Response::from_parts(parts, body);
    // Only count external API traffic: skip loopback/internal callers
    // (Prometheus health checks, frontend BFF localhost calls) so the
    // dashboard reflects real user requests.
    let is_internal = client_ip
        .as_deref()
        .map(|ip| ip.is_empty() || ip == "127.0.0.1" || ip == "::1")
        .unwrap_or(true);
    if !is_internal {
        metrics.traffic.record(client_ip.as_deref());
    }
    metrics
        .requests
        .with_label_values(&[&method, &route, &status])
        .inc();
    metrics
        .duration
        .with_label_values(&[&method, &route])
        .observe(started.elapsed().as_secs_f64());
    let is_admin_read = method == "GET"
        && (route.starts_with("/internal/") || route.starts_with("/api/v1/portal/admin/")
            || route.starts_with("/api/v1/auth/") || route == "/api/v1/portal/users"
            || route == "/api/v1/portal/keys" || matches!(route.as_str(), "/health" | "/ready" | "/metrics"));
    if !is_admin_read {
        let _ = metrics.events_tx.send(());
    }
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
    if session.is_none() {
        // No control-plane cookie — try the portal-session admin fallback.
        if let Some((admin_id, portal_hash)) =
            portal_admin_identity(&state, request.method(), headers).await
        {
            request.headers_mut().insert(
                "x-admin-actor",
                admin_id
                    .to_string()
                    .parse()
                    .expect("UUID is a valid header value"),
            );
            request.extensions_mut().insert(AdminContext {
                admin_id,
                session_hash: portal_hash,
            });
            return next.run(request).await;
        }
        return err(StatusCode::UNAUTHORIZED, "unauthorized").into_response();
    }
    let session = session.unwrap();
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
        Ok(None) => {
            let fallback = portal_admin_identity(&state, request.method(), request.headers()).await;
            match fallback {
                Some((admin_id, portal_hash)) => {
                    request.headers_mut().insert(
                        "x-admin-actor",
                        admin_id
                            .to_string()
                            .parse()
                            .expect("UUID is a valid header value"),
                    );
                    request.extensions_mut().insert(AdminContext {
                        admin_id,
                        session_hash: portal_hash,
                    });
                    next.run(request).await
                }
                None => err(StatusCode::UNAUTHORIZED, "unauthorized").into_response(),
            }
        }
        Err(_) => err(
            StatusCode::INTERNAL_SERVER_ERROR,
            "session validation unavailable",
        )
        .into_response(),
    }
}
/// Fallback identity check: allow dashboard users with role 'admin' to use the
/// admin console without a separate control-plane sign-in. Portal session
/// cookies are validated server-side; mutating requests additionally require
/// the portal CSRF cookie to match the X-CSRF-Token header.
async fn portal_admin_identity(
    state: &AppState,
    method: &Method,
    headers: &HeaderMap,
) -> Option<(Uuid, String)> {
    use axum::http::header::COOKIE;
    use subtle::ConstantTimeEq;

    let cookie = |name: &str| -> Option<String> {
        headers.get(COOKIE).and_then(|v| v.to_str().ok()).and_then(|cookies| {
            cookies.split(';').find_map(|part| {
                let (n, val) = part.trim().split_once('=')?;
                (n == name).then(|| val.to_owned())
            })
        })
    };
    let raw_session = cookie("lapi_user_session")?;
    let portal_hash = auth::digest(&raw_session);

    if method != &Method::GET && method != &Method::HEAD && method != &Method::OPTIONS {
        let csrf_cookie = cookie("lapi_user_csrf")?;
        let csrf_header = headers.get("x-csrf-token").and_then(|v| v.to_str().ok())?;
        if csrf_cookie.as_bytes().ct_eq(csrf_header.as_bytes()).unwrap_u8() != 1 {
            return None;
        }
    }

    sqlx::query_as::<_, (Uuid, String)>(
        "SELECT u.id, u.username FROM identity.user_sessions s \
         JOIN identity.users u ON u.id = s.user_id \
         WHERE s.token_hash = $1 AND s.expires_at > now() \
           AND s.revoked_at IS NULL AND u.status = 'active' AND u.role = 'admin' \
         LIMIT 1",
    )
    .bind(&portal_hash)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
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
    if !env::var("APP_ENV").map(|v| v.eq_ignore_ascii_case("development")).unwrap_or(false)
        && env::var("MEDIA_SIGN_KEY").map(|v| v.len() < 32).unwrap_or(true) {
        return Err("MEDIA_SIGN_KEY must be at least 32 characters outside development".into());
    }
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
        disabled_services: portal::DisabledServices::new(),
    };

    let cors_origins: Vec<axum::http::HeaderValue> = match env::var("PUBLIC_ORIGIN") {
        Ok(origin) => vec![origin.parse()?],
        Err(_) if env::var("APP_ENV").map(|v| v.eq_ignore_ascii_case("development")).unwrap_or(false) => vec![
            "http://localhost:3000".parse()?, "http://localhost:3001".parse()?,
        ],
        Err(_) => Vec::new(),
    };
    let cors = CorsLayer::new()
        .allow_origin(cors_origins)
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
        .route("/media", get(media::media_proxy))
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
        .merge(streaming::router(admin_token.clone(), state.db.clone(), state.api_key_policy.clone()))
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
        .layer(middleware::from_fn(media::rewrite_middleware))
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
            "/internal/realtime",
            get(admin_events_sse),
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

async fn admin_events_sse(
    State(state): State<AppState>,
) -> axum::response::sse::Sse<
    impl futures_util::Stream<Item = Result<axum::response::sse::Event, std::convert::Infallible>>,
> {
    let rx = state.metrics.events_tx.subscribe();
    let stream = futures_util::stream::unfold(rx, |mut rx| async move {
        loop {
            match rx.recv().await {
                Ok(()) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    return Some((
                        Ok(axum::response::sse::Event::default()
                            .event("sync")
                            .data("1")),
                        rx,
                    ));
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return None,
            }
        }
    });
    axum::response::sse::Sse::new(stream).keep_alive(
        axum::response::sse::KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )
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
