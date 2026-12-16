use crate::{ApiResult, AppState, err, require_admin, services::resources::ResourceService};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use prometheus::{Encoder, TextEncoder};
use serde::Deserialize;
use serde_json::Value;
use sqlx::Row;
use std::{
    collections::BTreeMap,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

#[derive(Deserialize)]
pub(super) struct CreateResource {
    name: String,
    #[serde(default = "empty_json")]
    data: Value,
}
fn empty_json() -> Value {
    Value::Object(Default::default())
}
#[derive(Deserialize)]
pub(super) struct UpdateResource {
    name: Option<String>,
    data: Option<Value>,
}
#[derive(Deserialize)]
pub(super) struct Pagination {
    limit: Option<i64>,
    offset: Option<i64>,
    q: Option<String>,
    sort_by: Option<String>,
    sort_order: Option<String>,
}

pub(super) async fn health() -> Json<Value> {
    Json(serde_json::json!({"status":"ok"}))
}
pub(super) async fn ready(State(s): State<AppState>) -> ApiResult<Json<Value>> {
    sqlx::query("SELECT 1")
        .execute(&s.db)
        .await
        .map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "database unavailable"))?;
    Ok(Json(serde_json::json!({"status":"ready","database":"ok"})))
}
pub(super) async fn metrics(
    State(s): State<AppState>,
) -> (
    StatusCode,
    [(axum::http::HeaderName, &'static str); 1],
    String,
) {
    let encoder = TextEncoder::new();
    let mut output = Vec::new();
    if encoder
        .encode(&s.metrics.registry.gather(), &mut output)
        .is_err()
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            [(
                axum::http::header::CONTENT_TYPE,
                "text/plain; charset=utf-8",
            )],
            "metrics encoding failed".into(),
        );
    }
    let mut body = String::from_utf8(output).unwrap_or_default();
    body.push_str(&format!(
        "# HELP db_pool_connections_idle Idle PostgreSQL connections.\n# TYPE db_pool_connections_idle gauge\ndb_pool_connections_idle {}\n# HELP db_pool_connections_size Total PostgreSQL pool connections.\n# TYPE db_pool_connections_size gauge\ndb_pool_connections_size {}\n",
        s.db.num_idle(), s.db.size()
    ));
    (
        StatusCode::OK,
        [(
            axum::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4; charset=utf-8",
        )],
        body,
    )
}

pub(super) async fn list_resources(
    State(s): State<AppState>,
    headers: HeaderMap,
    Query(p): Query<Pagination>,
) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let offset = p.offset.unwrap_or(0).max(0);
    let search =
        p.q.map(|value| value.trim().to_lowercase())
            .filter(|value| !value.is_empty());
    if search.as_ref().is_some_and(|value| {
        value.chars().count() > 160
            || value.contains('%')
            || value.contains('_')
            || value.contains('\\')
    }) {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "q must be at most 160 characters and cannot contain wildcard characters",
        ));
    }
    let sort_by = match p.sort_by.as_deref() {
        None | Some("created_at") => "created_at",
        Some("name") => "name",
        _ => {
            return Err(err(
                StatusCode::BAD_REQUEST,
                "sort_by must be name or created_at",
            ));
        }
    };
    let sort_order = match p.sort_order.as_deref() {
        None | Some("desc") => "DESC",
        Some("asc") => "ASC",
        _ => {
            return Err(err(
                StatusCode::BAD_REQUEST,
                "sort_order must be asc or desc",
            ));
        }
    };
    let search_pattern = search.map(|value| format!("{value}%"));
    let items = ResourceService::list(&s.db, limit, offset, search_pattern, sort_by, sort_order)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(items))
}
pub(super) async fn create_resource(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CreateResource>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    require_admin(&headers, &s)?;
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > 160 {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "name must be 1-160 characters",
        ));
    }
    let item = ResourceService::create(&s.db, &headers, name, input.data)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "resource create failed"))?;
    Ok((StatusCode::CREATED, Json(item)))
}
pub(super) async fn update_resource(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateResource>,
) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    if input.name.is_none() && input.data.is_none() {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "at least one of name or data must be provided",
        ));
    }
    if input
        .name
        .as_ref()
        .is_some_and(|n| n.trim().is_empty() || n.trim().chars().count() > 160)
    {
        return Err(err(
            StatusCode::BAD_REQUEST,
            "name must be 1-160 characters",
        ));
    }
    let item = ResourceService::update(
        &s.db,
        &headers,
        id,
        input.name.map(|name| name.trim().to_owned()),
        input.data,
    )
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "resource update failed"))?
    .ok_or_else(|| err(StatusCode::NOT_FOUND, "resource not found"))?;
    Ok(Json(item))
}
pub(super) async fn delete_resource(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    require_admin(&headers, &s)?;
    ResourceService::delete(&s.db, &headers, id)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "resource delete failed"))?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "resource not found"))?;
    Ok(StatusCode::NO_CONTENT)
}
pub(super) async fn admin_overview(
    State(s): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM ops.resources")
        .fetch_one(&s.db)
        .await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(
        serde_json::json!({"resources":count,"database":"connected"}),
    ))
}

pub(super) async fn admin_monitoring(
    State(s): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let mut request_total = 0.0_f64;
    let mut requests_in_flight = 0_i64;
    let mut duration_count = 0_u64;
    let mut duration_sum = 0.0_f64;
    let mut latency_buckets: Vec<(f64, u64)> = Vec::new();
    let mut status_counts = BTreeMap::<String, u64>::new();

    for family in s.metrics.registry.gather() {
        match family.get_name() {
            "http_requests_total" => {
                for metric in family.get_metric() {
                    request_total += metric.get_counter().get_value();
                    let status = metric
                        .get_label()
                        .iter()
                        .find(|label| label.get_name() == "status")
                        .map(|label| label.get_value().to_owned())
                        .unwrap_or_else(|| "unknown".into());
                    let class = if status.len() == 3 {
                        format!("{}xx", &status[..1])
                    } else {
                        "unknown".into()
                    };
                    *status_counts.entry(class).or_insert(0) +=
                        metric.get_counter().get_value() as u64;
                }
            }
            "http_requests_in_flight" => {
                requests_in_flight = family
                    .get_metric()
                    .first()
                    .map(|metric| metric.get_gauge().get_value() as i64)
                    .unwrap_or(0);
            }
            "http_request_duration_seconds" => {
                for metric in family.get_metric() {
                    let histogram = metric.get_histogram();
                    duration_count += histogram.get_sample_count();
                    duration_sum += histogram.get_sample_sum();
                    for bucket in histogram.get_bucket() {
                        let upper = bucket.get_upper_bound();
                        if let Some((_, count)) = latency_buckets
                            .iter_mut()
                            .find(|(bound, _)| (*bound - upper).abs() < f64::EPSILON)
                        {
                            *count += bucket.get_cumulative_count();
                        } else {
                            latency_buckets.push((upper, bucket.get_cumulative_count()));
                        }
                    }
                }
            }
            _ => {}
        }
    }

    latency_buckets.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let quantile_ms = |quantile: f64| {
        if duration_count == 0 {
            return None;
        }
        let threshold = (duration_count as f64 * quantile).ceil() as u64;
        latency_buckets
            .iter()
            .find(|(upper, count)| upper.is_finite() && *count >= threshold)
            .map(|(upper, _)| upper * 1000.0)
    };
    let p50_ms = quantile_ms(0.50);
    let p95_ms = quantile_ms(0.95);
    let p99_ms = quantile_ms(0.99);
    let average_ms = if duration_count > 0 {
        Some(duration_sum * 1000.0 / duration_count as f64)
    } else {
        None
    };
    let generated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    Ok(Json(serde_json::json!({
        "generated_at": generated_at,
        "request_total": request_total as u64,
        "requests_in_flight": requests_in_flight,
        "latency": {
            "average_ms": average_ms,
            "p50_ms": p50_ms,
            "p95_ms": p95_ms,
            "p99_ms": p99_ms,
            "observations": duration_count
        },
        "status_counts": status_counts,
        "traffic": s.metrics.traffic.snapshot(),
        "database_pool": {
            "size": s.db.size(),
            "idle": s.db.num_idle()
        }
    })))
}

async fn prometheus_instant_query(
    client: &reqwest::Client,
    base: &str,
    query: &str,
) -> Option<f64> {
    let endpoint = format!("{}/api/v1/query", base.trim_end_matches('/'));
    let response = match client
        .get(endpoint)
        .query(&[("query", query)])
        .timeout(Duration::from_secs(3))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
    {
        Ok(response) => response,
        Err(error) => {
            tracing::warn!(%error, query, "Prometheus instant query failed");
            return None;
        }
    };
    let payload: Value = match response.json().await {
        Ok(payload) => payload,
        Err(error) => {
            tracing::warn!(%error, query, "Prometheus returned an invalid payload");
            return None;
        }
    };
    // An empty result vector is normal when an exporter is not deployed.
    payload
        .pointer("/data/result/0/value/1")?
        .as_str()?
        .parse::<f64>()
        .ok()
}

pub(super) async fn admin_host_metrics(
    State(s): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let generated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let Some(base) = s.prometheus_url.as_deref() else {
        return Ok(Json(serde_json::json!({
            "configured": false,
            "generated_at": generated_at,
            "message": "PROMETHEUS_URL is not configured"
        })));
    };

    let (cpu, memory, disk, receive, transmit, nginx_rps, nginx_active, nginx_waiting) = tokio::join!(
        prometheus_instant_query(
            &s.http,
            base,
            "100 * (1 - avg(rate(node_cpu_seconds_total{mode=\"idle\"}[5m])))"
        ),
        prometheus_instant_query(
            &s.http,
            base,
            "100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)"
        ),
        prometheus_instant_query(
            &s.http,
            base,
            "max(100 * (1 - node_filesystem_avail_bytes{fstype!~\"tmpfs|overlay|squashfs\"} / node_filesystem_size_bytes{fstype!~\"tmpfs|overlay|squashfs\"}))"
        ),
        prometheus_instant_query(
            &s.http,
            base,
            "sum(rate(node_network_receive_bytes_total{device!~\"lo|veth.*|docker.*|br-.*\"}[5m]))"
        ),
        prometheus_instant_query(
            &s.http,
            base,
            "sum(rate(node_network_transmit_bytes_total{device!~\"lo|veth.*|docker.*|br-.*\"}[5m]))"
        ),
        prometheus_instant_query(&s.http, base, "sum(rate(nginx_http_requests_total[1m]))"),
        prometheus_instant_query(&s.http, base, "sum(nginx_connections_active)"),
        prometheus_instant_query(&s.http, base, "sum(nginx_connections_waiting)")
    );

    let available = cpu.is_some()
        || memory.is_some()
        || disk.is_some()
        || receive.is_some()
        || transmit.is_some()
        || nginx_rps.is_some()
        || nginx_active.is_some()
        || nginx_waiting.is_some();
    Ok(Json(serde_json::json!({
        "configured": true,
        "available": available,
        "generated_at": generated_at,
        "cpu_usage_percent": cpu,
        "memory_used_percent": memory,
        "filesystem_used_percent": disk,
        "network_receive_bytes_per_second": receive,
        "network_transmit_bytes_per_second": transmit,
        "nginx_requests_per_second": nginx_rps,
        "nginx_connections_active": nginx_active,
        "nginx_connections_waiting": nginx_waiting
    })))
}

pub(super) async fn admin_audit(
    State(s): State<AppState>,
    headers: HeaderMap,
    Query(p): Query<Pagination>,
) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let rows = sqlx::query("SELECT jsonb_build_object('id', e.id, 'event_type', e.event_type, 'created_at', e.created_at, 'username', u.username, 'metadata', e.metadata) AS item FROM ops.admin_audit_events e LEFT JOIN ops.admin_users u ON u.id=e.admin_id ORDER BY e.created_at DESC, e.id DESC LIMIT $1")
        .bind(limit).fetch_all(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit query failed"))?;
    Ok(Json(
        rows.into_iter()
            .map(|r| r.get::<Value, _>("item"))
            .collect(),
    ))
}
