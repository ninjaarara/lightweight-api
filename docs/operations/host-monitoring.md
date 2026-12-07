# Host monitoring with Prometheus

Application metrics and host metrics are separate. The Rust API reports request volume, latency, in-flight requests and SQLx pool gauges. Node Exporter reports operating-system CPU, memory, filesystem and network counters. Nginx Exporter reports HTTP request totals and connection gauges from the loopback-only Nginx status endpoint.

## Install Node Exporter

Create a dedicated unprivileged `node_exporter` user, install a pinned official release binary at `/usr/local/bin/node_exporter`, and install `infrastructure/monitoring/node-exporter.service` as a systemd unit. The provided unit binds to `127.0.0.1:9100`; do not expose it publicly.

## Install Nginx Exporter

The Nginx site configuration includes a separate loopback-only status listener at `127.0.0.1:8081/nginx_status`. Ensure the Nginx build includes `stub_status`. Create an unprivileged `nginx-exporter` user, install a pinned official exporter binary at `/usr/local/bin/nginx-prometheus-exporter`, and install `infrastructure/monitoring/nginx-exporter.service`. The exporter binds to `127.0.0.1:9113`; the status page is not exposed publicly.

## Install Prometheus

Install a pinned Prometheus release at `/usr/local/bin/prometheus`, create a dedicated `prometheus` user and directories, and install `infrastructure/monitoring/prometheus.service`. Copy `infrastructure/monitoring/prometheus.yml` and `infrastructure/monitoring/alerts.yml` into `/etc/prometheus/`. The provided service binds its web API to `127.0.0.1:9090` and stores time-series data under `/var/lib/prometheus`.

After installing the three service files, reload systemd and enable the exporters and Prometheus:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now node-exporter.service nginx-exporter.service prometheus.service
```

Set `PROMETHEUS_URL=http://127.0.0.1:9090` in `/etc/lightweight-api/api.env` (the environment file read by `api.service`) to let the authenticated Admin dashboard query host and Nginx metrics. Restart the Rust API after changing its environment.

## Scrape targets

The repository's `prometheus.yml` includes all three jobs:

- `lightweight-api` → `127.0.0.1:8080/metrics`
- `node` → `127.0.0.1:9100/metrics`
- `nginx` → `127.0.0.1:9113/metrics`

If Prometheus runs in a container or on another host, change all scrape targets to private addresses reachable from that collector, and update `PROMETHEUS_URL` for the Rust API. Keep the Prometheus API and exporters on loopback or a private network/VPN; never expose them publicly.

Configure an Alertmanager receiver separately. Store credentials and webhook URLs outside Git.

## Useful queries

- CPU busy: `100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))`
- Memory used: `100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)`
- Filesystem used: `100 * (1 - node_filesystem_avail_bytes / node_filesystem_size_bytes)`
- Network receive rate: `rate(node_network_receive_bytes_total[5m])`
- Network transmit rate: `rate(node_network_transmit_bytes_total[5m])`
- Nginx HTTP request rate: `sum(rate(nginx_http_requests_total[1m]))`
- Nginx active connections: `nginx_connections_active`
- Nginx waiting connections: `nginx_connections_waiting`

Network and CPU values are counters; use Prometheus `rate()` over a time window. Do not interpret raw counter values as current throughput.
