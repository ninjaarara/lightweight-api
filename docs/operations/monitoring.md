# Monitoring and observability

## Application metrics

The Rust service exposes Prometheus text exposition at `/metrics`. The Nginx site denies public access to this path; scrape it from a local or private Prometheus collector only.

Current application metrics:

| Metric | Type | Labels | Meaning |
|---|---|---|---|
| `api_up` | Gauge | — | API process is running |
| `http_requests_total` | Counter | method, normalized route, status | Total HTTP requests |
| `http_request_duration_seconds` | Histogram | method, normalized route | Request duration distribution |
| `http_requests_in_flight` | Gauge | — | Requests currently being processed |
| `db_pool_connections_idle` | Gauge | — | Idle SQLx pool connections |
| `db_pool_connections_size` | Gauge | — | Total SQLx pool connections |

Routes use Axum's matched route template, not raw URL paths. Do not add user IDs, IP addresses, tokens, query strings or other unbounded values as metric labels.

Prometheus can derive latency quantiles from the histogram buckets. For example, use `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])) )` for a service-wide p95 estimate.

## Scraping

The sample configuration in `infrastructure/monitoring/prometheus.yml` assumes Prometheus runs on the same host as the API. If Prometheus runs in a container or on another host, change the target to a private address reachable from that collector. Never publish the metrics listener to the internet.

## Admin monitoring summary

The protected endpoint `GET /api/v1/admin/monitoring` returns the current process request counter total, in-flight requests, average latency, estimated p50/p95/p99 values from histogram buckets, status-class counts and PostgreSQL pool size/idle count. The Admin page refreshes this summary every 10 seconds. It is a process-lifetime view: counters reset when the API process restarts. Use Prometheus for durable time-series history, rates and alert evaluation.

## Host metrics

Application metrics do not include host CPU, RAM, filesystem or network throughput. Collect those through Netdata or a Prometheus-compatible node exporter. Keep the monitoring UI behind authentication and a private network/VPN. The Admin UI must display host telemetry as unavailable until a real collector is configured; never substitute zeros or sample values.

## Alerting baseline

Recommended initial alert rules:

- API target unavailable for more than one scrape interval.
- Sustained 5xx ratio above the agreed service threshold.
- p95 request latency above the service objective for a sustained window.
- PostgreSQL pool saturation.
- Host memory pressure, disk exhaustion or unusual network throughput.

Tune thresholds to the deployment workload; do not treat generic values as an established SLO.
