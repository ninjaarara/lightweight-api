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

Nginx generates an `X-Request-ID` for each proxied request, returns it to the caller, and forwards it through the Admin BFF to Rust. Rust includes the ID, HTTP method and normalized route in its request trace span. Use the response header to correlate a client report with application logs; a request ID is a diagnostic identifier, never an authentication credential. Application traces are emitted as structured JSON with request-start and request-complete events, response status and elapsed milliseconds; raw query strings are intentionally omitted from the request span.

Prometheus can derive latency quantiles from the histogram buckets. For example, use `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])) )` for a service-wide p95 estimate.

## Scraping

The sample configuration in `infrastructure/monitoring/prometheus/prometheus.yml` assumes Prometheus runs on the same host as the API. If Prometheus runs in a container or on another host, change the target to a private address reachable from that collector. Never publish the metrics listener to the internet.

## Admin monitoring summary

The protected endpoint `GET /internal/admin/v1/admin/monitoring` returns the current process request counter total, in-flight requests, average latency, estimated p50/p95/p99 values from histogram buckets, status-class counts and PostgreSQL pool size/idle count. The Admin page refreshes this summary every 10 seconds. It is a process-lifetime view: counters reset when the API process restarts. Use Prometheus for durable time-series history, rates and alert evaluation.

## Host metrics

Install Prometheus Node Exporter using `infrastructure/systemd/node-exporter.service`. The unit binds to `127.0.0.1:9100`.

Install the API and gateway Nginx Exporters using `infrastructure/systemd/nginx-exporter.service` and `infrastructure/systemd/nginx-gateway-exporter.service`. Their environment templates are in `infrastructure/monitoring/exporters/`; they scrape the API status endpoint at `127.0.0.1:18084` and gateway status endpoint at `127.0.0.1:18085`, publishing metrics on loopback ports `9113` and `9114` respectively. Keep all status and exporter listeners private.

The Prometheus configuration scrapes the API, Node Exporter, API Nginx Exporter and gateway Nginx Exporter and loads the baseline rules in `infrastructure/monitoring/prometheus/alerts.yml`.

Set `PROMETHEUS_URL=http://127.0.0.1:9090` in the Rust API service environment to enable the authenticated `GET /internal/admin/v1/admin/host-metrics` endpoint. The Admin BFF exposes this endpoint only after validating the administrator session. It queries Prometheus for five-minute CPU/network rates, current memory/filesystem percentages, Nginx request rate and active/waiting connections. If the setting is absent or the collector has no data, the dashboard shows that telemetry is unavailable rather than inventing values.

Keep Prometheus, Node Exporter and Nginx Exporter on loopback or a private network/VPN. Do not expose either port publicly. See [host monitoring runbook](host-monitoring.md) for installation and query details.

## Alerting baseline

Recommended initial alert rules:

- API target unavailable for more than one scrape interval.
- Sustained 5xx ratio above the agreed service threshold.
- p95 request latency above the service objective for a sustained window.
- PostgreSQL connection-pool saturation (busy connections versus configured pool size).
- Node Exporter or Nginx Exporter scrape target unavailable.
- Host memory pressure, disk exhaustion or unusual network throughput.

Tune thresholds to the deployment workload; do not treat generic values as an established SLO.

## Alert rules

The baseline rules in `infrastructure/monitoring/prometheus/alerts.yml` cover target availability, sustained 5xx ratio, p95 latency, host memory and filesystem usage, plus elevated Nginx waiting connections. Load them through the provided Prometheus configuration and configure an Alertmanager receiver outside the repository. Tune thresholds to the workload before treating them as an SLO.
