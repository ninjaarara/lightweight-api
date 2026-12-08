use crate::{auth::record_audit_tx, err, require_admin, ApiResult, AppState};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use prometheus::{Encoder, TextEncoder};
use serde::Deserialize;
use serde_json::Value;
use sqlx::Row;
use std::{collections::BTreeMap, time::{Duration, SystemTime, UNIX_EPOCH}};
use uuid::Uuid;

#[derive(Deserialize)]
pub(super) struct CreateResource { name: String, #[serde(default = "empty_json")] data: Value }
fn empty_json() -> Value { Value::Object(Default::default()) }
#[derive(Deserialize)]
pub(super) struct UpdateResource { name: Option<String>, data: Option<Value> }
#[derive(Deserialize)]
pub(super) struct Pagination { limit: Option<i64>, offset: Option<i64> }

pub(super) async fn health() -> Json<Value> { Json(serde_json::json!({"status":"ok"})) }
pub(super) async fn ready(State(s): State<AppState>) -> ApiResult<Json<Value>> {
    sqlx::query("SELECT 1").execute(&s.db).await.map_err(|_| err(StatusCode::SERVICE_UNAVAILABLE, "database unavailable"))?;
    Ok(Json(serde_json::json!({"status":"ready","database":"ok"})))
}
pub(super) async fn metrics(State(s): State<AppState>) -> (StatusCode, [(axum::http::HeaderName, &'static str); 1], String) {
    let encoder = TextEncoder::new();
    let mut output = Vec::new();
    if encoder.encode(&s.metrics.registry.gather(), &mut output).is_err() {
        return (StatusCode::INTERNAL_SERVER_ERROR, [(axum::http::header::CONTENT_TYPE, "text/plain; charset=utf-8")], "metrics encoding failed".into());
    }
    let mut body = String::from_utf8(output).unwrap_or_default();
    body.push_str(&format!(
        "# HELP db_pool_connections_idle Idle PostgreSQL connections.\n# TYPE db_pool_connections_idle gauge\ndb_pool_connections_idle {}\n# HELP db_pool_connections_size Total PostgreSQL pool connections.\n# TYPE db_pool_connections_size gauge\ndb_pool_connections_size {}\n",
        s.db.num_idle(), s.db.size()
    ));
    (StatusCode::OK, [(axum::http::header::CONTENT_TYPE, "text/plain; version=0.0.4; charset=utf-8")], body)
}

pub(super) async fn list_resources(State(s): State<AppState>, headers: HeaderMap, Query(p): Query<Pagination>) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let offset = p.offset.unwrap_or(0).max(0);
    let rows = sqlx::query("SELECT jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at, 'updated_at', updated_at) AS item FROM app.resources ORDER BY created_at DESC LIMIT $1 OFFSET $2")
        .bind(limit).bind(offset).fetch_all(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(rows.into_iter().map(|r| r.get::<Value, _>("item")).collect()))
}
pub(super) async fn create_resource(State(s): State<AppState>, headers: HeaderMap, Json(input): Json<CreateResource>) -> ApiResult<(StatusCode, Json<Value>)> {
    require_admin(&headers, &s)?;
    let name = input.name.trim();
    if name.is_empty() || name.len() > 160 { return Err(err(StatusCode::BAD_REQUEST, "name must be 1-160 characters")); }
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let row = sqlx::query("INSERT INTO app.resources (name, data) VALUES ($1, $2) RETURNING jsonb_build_object('id', id, 'name', name, 'data', data, 'created_at', created_at, 'updated_at', updated_at) AS item")
        .bind(name).bind(input.data).fetch_one(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    let item: Value = row.get("item");
    record_audit_tx(&mut tx, &headers, "resource.create", serde_json::json!({
        "resource_id": item.get("id"),
        "resource_name": item.get("name")
    })).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok((StatusCode::CREATED, Json(item)))
}
pub(super) async fn update_resource(State(s): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>, Json(input): Json<UpdateResource>) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    if input.name.is_none() && input.data.is_none() {
        return Err(err(StatusCode::BAD_REQUEST, "at least one of name or data must be provided"));
    }
    if input.name.as_ref().is_some_and(|n| n.trim().is_empty() || n.trim().len() > 160) {
        return Err(err(StatusCode::BAD_REQUEST, "name must be 1-160 characters"));
    }
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let row = sqlx::query("UPDATE app.resources SET name=COALESCE($2,name), data=COALESCE($3,data), updated_at=now() WHERE id=$1 RETURNING jsonb_build_object('id',id,'name',name,'data',data,'created_at',created_at,'updated_at',updated_at) AS item")
        .bind(id).bind(input.name.map(|n| n.trim().to_owned())).bind(input.data).fetch_optional(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "resource not found"))?;
    let item: Value = row.get("item");
    record_audit_tx(&mut tx, &headers, "resource.update", serde_json::json!({
        "resource_id": id,
        "resource_name": item.get("name")
    })).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok(Json(item))
}
pub(super) async fn delete_resource(State(s): State<AppState>, headers: HeaderMap, Path(id): Path<Uuid>) -> ApiResult<StatusCode> {
    require_admin(&headers, &s)?;
    let mut tx = s.db.begin().await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction failed"))?;
    let deleted = sqlx::query("DELETE FROM app.resources WHERE id=$1 RETURNING name")
        .bind(id).fetch_optional(&mut *tx).await
        .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    let Some(row) = deleted else { return Err(err(StatusCode::NOT_FOUND, "resource not found")); };
    let name: String = row.try_get("name").map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    record_audit_tx(&mut tx, &headers, "resource.delete", serde_json::json!({
        "resource_id": id,
        "resource_name": name
    })).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit write failed"))?;
    tx.commit().await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database transaction commit failed"))?;
    Ok(StatusCode::NO_CONTENT)
}
pub(super) async fn admin_overview(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM app.resources").fetch_one(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "database error"))?;
    Ok(Json(serde_json::json!({"resources":count,"database":"connected"})))
}

pub(super) async fn admin_monitoring(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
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
                    let status = metric.get_label().iter()
                        .find(|label| label.get_name() == "status")
                        .map(|label| label.get_value().to_owned())
                        .unwrap_or_else(|| "unknown".into());
                    let class = if status.len() == 3 { format!("{}xx", &status[..1]) } else { "unknown".into() };
                    *status_counts.entry(class).or_insert(0) += metric.get_counter().get_value() as u64;
                }
            }
            "http_requests_in_flight" => {
                requests_in_flight = family.get_metric().first().map(|metric| metric.get_gauge().get_value() as i64).unwrap_or(0);
            }
            "http_request_duration_seconds" => {
                for metric in family.get_metric() {
                    let histogram = metric.get_histogram();
                    duration_count += histogram.get_sample_count();
                    duration_sum += histogram.get_sample_sum();
                    for bucket in histogram.get_bucket() {
                        let upper = bucket.get_upper_bound();
                        if let Some((_, count)) = latency_buckets.iter_mut().find(|(bound, _)| (*bound - upper).abs() < f64::EPSILON) {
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
        if duration_count == 0 { return None; }
        let threshold = (duration_count as f64 * quantile).ceil() as u64;
        latency_buckets.iter()
            .find(|(upper, count)| upper.is_finite() && *count >= threshold)
            .map(|(upper, _)| upper * 1000.0)
    };
    let p50_ms = quantile_ms(0.50);
    let p95_ms = quantile_ms(0.95);
    let p99_ms = quantile_ms(0.99);
    let average_ms = if duration_count > 0 { Some(duration_sum * 1000.0 / duration_count as f64) } else { None };
    let generated_at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();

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
        "database_pool": {
            "size": s.db.size(),
            "idle": s.db.num_idle()
        }
    })))
}

async fn prometheus_instant_query(client: &reqwest::Client, base: &str, query: &str) -> Option<f64> {
    let endpoint = format!("{}/api/v1/query", base.trim_end_matches('/'));
    let response = client.get(endpoint)
        .query(&[("query", query)])
        .timeout(Duration::from_secs(3))
        .send().await.ok()?
        .error_for_status().ok()?;
    let payload: Value = response.json().await.ok()?;
    payload.pointer("/data/result/0/value/1")?
        .as_str()?
        .parse::<f64>().ok()
}

pub(super) async fn admin_host_metrics(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    require_admin(&headers, &s)?;
    let generated_at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let Some(base) = s.prometheus_url.as_deref() else {
        return Ok(Json(serde_json::json!({
            "configured": false,
            "generated_at": generated_at,
            "message": "PROMETHEUS_URL is not configured"
        })));
    };

    let (cpu, memory, disk, receive, transmit, nginx_rps, nginx_active, nginx_waiting) = tokio::join!(
        prometheus_instant_query(&s.http, base, "100 * (1 - avg(rate(node_cpu_seconds_total{mode=\"idle\"}[5m])))"),
        prometheus_instant_query(&s.http, base, "100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)"),
        prometheus_instant_query(&s.http, base, "max(100 * (1 - node_filesystem_avail_bytes{fstype!~\"tmpfs|overlay|squashfs\"} / node_filesystem_size_bytes{fstype!~\"tmpfs|overlay|squashfs\"}))"),
        prometheus_instant_query(&s.http, base, "sum(rate(node_network_receive_bytes_total{device!~\"lo|veth.*|docker.*|br-.*\"}[5m]))"),
        prometheus_instant_query(&s.http, base, "sum(rate(node_network_transmit_bytes_total{device!~\"lo|veth.*|docker.*|br-.*\"}[5m]))"),
        prometheus_instant_query(&s.http, base, "sum(rate(nginx_http_requests_total[1m]))"),
        prometheus_instant_query(&s.http, base, "nginx_connections_active"),
        prometheus_instant_query(&s.http, base, "nginx_connections_waiting")
    );

    let available = cpu.is_some() || memory.is_some() || disk.is_some() || receive.is_some() || transmit.is_some() || nginx_rps.is_some() || nginx_active.is_some() || nginx_waiting.is_some();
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

pub(super) async fn admin_audit(State(s): State<AppState>, headers: HeaderMap, Query(p): Query<Pagination>) -> ApiResult<Json<Vec<Value>>> {
    require_admin(&headers, &s)?;
    let limit = p.limit.unwrap_or(50).clamp(1, 100);
    let rows = sqlx::query("SELECT jsonb_build_object('id', e.id, 'event_type', e.event_type, 'created_at', e.created_at, 'username', u.username, 'metadata', e.metadata) AS item FROM app.admin_audit_events e LEFT JOIN app.admin_users u ON u.id=e.admin_id ORDER BY e.created_at DESC LIMIT $1")
        .bind(limit).fetch_all(&s.db).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "audit query failed"))?;
    Ok(Json(rows.into_iter().map(|r| r.get::<Value, _>("item")).collect()))
}

