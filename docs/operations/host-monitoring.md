# Host monitoring with Prometheus

Application metrics and host metrics are separate:

- Rust API: request volume, latency, in-flight requests and SQLx pool gauges.
- Node Exporter: host CPU, memory, filesystem and network counters.
- Nginx Exporter: reverse-proxy request totals and connection gauges.

All monitoring listeners should remain on loopback unless a private monitoring network is explicitly designed.

## Install Node Exporter

1. Create a dedicated unprivileged `node_exporter` user.
2. Install a pinned official release binary at `/usr/local/bin/node_exporter`.
3. Install `infrastructure/monitoring/node-exporter.service` as `/etc/systemd/system/node-exporter.service`.

The unit listens on `127.0.0.1:9100`.

## Install Nginx Exporter

1. Ensure the active Nginx instance exposes a loopback-only `stub_status` endpoint.
2. Create a dedicated unprivileged `nginx-exporter` user.
3. Install a pinned official exporter binary at `/usr/local/bin/nginx-prometheus-exporter`.
4. Copy `infrastructure/monitoring/nginx-exporter.service` to `/etc/systemd/system/nginx-exporter.service`.
5. Copy `infrastructure/monitoring/nginx-exporter.env.example` to `/etc/default/nginx-prometheus-exporter` and edit the two values for the host.

Example for a host whose Nginx status endpoint is `127.0.0.1:18081/nginx_status`:

```ini
NGINX_SCRAPE_URI=http://127.0.0.1:18081/nginx_status
EXPORTER_LISTEN_ADDRESS=127.0.0.1:9113
```

The service is intentionally independent of a distro-specific Nginx unit name. This supports hosts using `nginx.service`, a custom systemd unit, or a separately managed Nginx instance. Do not expose the status endpoint or exporter publicly.

## Install Prometheus

1. Create a dedicated unprivileged `prometheus` user.
2. Install a pinned Prometheus release at `/usr/local/bin/prometheus`.
3. Create `/etc/prometheus` and `/var/lib/prometheus`, owned by the Prometheus service user.
4. Copy `infrastructure/monitoring/prometheus.yml` and `infrastructure/monitoring/alerts.yml` into `/etc/prometheus/`.
5. Install `infrastructure/monitoring/prometheus.service` as `/etc/systemd/system/prometheus.service`.

Prometheus listens on `127.0.0.1:9090` and retains 15 days of time-series data.

## Enable services

After installing the binaries, environment file and systemd units:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now node-exporter.service nginx-exporter.service prometheus.service
```

Set `PROMETHEUS_URL=http://127.0.0.1:9090` in the Rust API environment file (for this deployment: `/etc/lightweight-api/api.env`). Restart the Rust API only if this environment value was added or changed.

## Scrape targets

The sample `infrastructure/monitoring/prometheus.yml` expects:

- `lightweight-api` → `127.0.0.1:8080/metrics`
- `node` → `127.0.0.1:9100/metrics`
- `nginx` → `127.0.0.1:9113/metrics`

These are exporter/API scrape addresses, not the Nginx `stub_status` address. Configure the latter independently through `/etc/default/nginx-prometheus-exporter`.

If Prometheus runs in a container or on another host, change targets to private addresses reachable from that collector and update `PROMETHEUS_URL`. Never expose Prometheus, exporters, PostgreSQL, the Admin listener or application `/metrics` publicly.

Configure an Alertmanager receiver separately. Keep credentials and webhook URLs outside Git.

## Useful queries

- CPU busy: `100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))`
- Memory used: `100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)`
- Filesystem used: `100 * (1 - node_filesystem_avail_bytes / node_filesystem_size_bytes)`
- Network receive rate: `rate(node_network_receive_bytes_total[5m])`
- Network transmit rate: `rate(node_network_transmit_bytes_total[5m])`
- Nginx HTTP request rate: `sum(rate(nginx_http_requests_total[1m]))`
- Nginx active connections: `nginx_connections_active`
- Nginx waiting connections: `nginx_connections_waiting`

Use `rate()` for counters; raw counter values are cumulative totals, not current throughput.
