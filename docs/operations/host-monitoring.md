# Host monitoring with Prometheus

Application, proxy and host metrics are collected separately. Keep all exporter and collector listeners on loopback unless a private monitoring network is explicitly designed.

| Component | Listener | Purpose |
|---|---:|---|
| Rust API | `127.0.0.1:8080/metrics` | API request volume, latency, in-flight requests, SQL pool |
| API Nginx stub_status | `127.0.0.1:18084` | API reverse-proxy connections and requests |
| Gateway Nginx stub_status | `127.0.0.1:18085` | Public gateway connections and requests |
| API Nginx Exporter | `127.0.0.1:9113` | Converts API Nginx status to Prometheus metrics |
| Gateway Nginx Exporter | `127.0.0.1:9114` | Converts gateway status to Prometheus metrics |
| Node Exporter | `127.0.0.1:9100` | Host CPU, memory, filesystem and network |
| Prometheus | `127.0.0.1:9090` | Scraping, time-series storage and alert evaluation |

## Install Node Exporter

1. Create a dedicated unprivileged `node_exporter` user.
2. Install a pinned official release binary at `/usr/local/bin/node_exporter`.
3. Install `infrastructure/systemd/node-exporter.service` as `/etc/systemd/system/node-exporter.service`.

The unit listens on `127.0.0.1:9100`.

## Install the dedicated API Nginx

Install the Nginx package/binary once; the gateway and API reverse proxy are separate Nginx master processes using distinct configuration files and systemd units.

1. Create the configuration, log and cache directories. The worker user must be able to write the cache directories:

   ```sh
   sudo install -d -o root -g root -m 0755 /etc/nginx-api/snippets
   sudo install -d -o root -g root -m 0755 /var/log/nginx-api
   sudo install -d -o www-data -g www-data -m 0750 /var/cache/nginx-api/client_temp /var/cache/nginx-api/proxy_temp
   ```

2. Copy `infrastructure/nginx/api/nginx.conf` to `/etc/nginx-api/nginx.conf`.
3. Copy `infrastructure/nginx/api/snippets/proxy-headers.conf` to `/etc/nginx-api/snippets/proxy-headers.conf`.
4. Copy `infrastructure/systemd/nginx-api.service` to `/etc/systemd/system/nginx-api.service`.
5. Ensure the Next.js service is listening on `127.0.0.1:3000` and Rust is listening on `127.0.0.1:8080`.
6. Validate before starting:

   ```sh
   sudo nginx -t -c /etc/nginx-api/nginx.conf
   sudo systemctl daemon-reload
   sudo systemctl enable --now nginx-api.service
   ```

The API instance binds only to `127.0.0.1:18082`; its private status endpoint is `127.0.0.1:18084/nginx_status`. It does not bind public ports 80/443.

## Install Nginx Exporter

1. Create a dedicated unprivileged `nginx-exporter` user.
2. Install a pinned official exporter binary at `/usr/local/bin/nginx-prometheus-exporter`.
3. Install `infrastructure/systemd/nginx-exporter.service` as `/etc/systemd/system/nginx-exporter.service`.
4. Copy `infrastructure/monitoring/exporters/nginx-exporter.env.example` to `/etc/default/nginx-prometheus-exporter`.

The API exporter scrapes the dedicated API Nginx status endpoint:

```ini
NGINX_SCRAPE_URI=http://127.0.0.1:18084/nginx_status
EXPORTER_LISTEN_ADDRESS=127.0.0.1:9113
```

If you change either listener, update both the environment file and Prometheus target. Do not expose either status endpoint or exporter publicly.

## Install Prometheus

1. Create a dedicated unprivileged `prometheus` user.
2. Install a pinned Prometheus release at `/usr/local/bin/prometheus`.
3. Create `/etc/prometheus` and `/var/lib/prometheus`, owned by the Prometheus service user.
4. Copy `infrastructure/monitoring/prometheus/prometheus.yml` and `infrastructure/monitoring/prometheus/alerts.yml` into `/etc/prometheus/`.
5. Install `infrastructure/systemd/prometheus.service` as `/etc/systemd/system/prometheus.service`.

Prometheus listens on `127.0.0.1:9090` and retains 15 days of time-series data.

## Enable monitoring services

After installing the binaries, environment file and systemd units:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now node-exporter.service nginx-exporter.service nginx-gateway-exporter.service prometheus.service
```

Set `PROMETHEUS_URL=http://127.0.0.1:9090` in the Rust API environment file (for this deployment: `/etc/lightweight-api/api.env`). Restart the Rust API only if this environment value was added or changed.

## Public gateway and existing 9Router migration

The public gateway is a separate Nginx instance and is the only listener that should own public TCP ports 80 and 443. Do not enable it until the current `nginx-9router.service` configuration has been backed up and migrated.

Required migration sequence:

1. Back up the active `/etc/nginx-9router/nginx.conf` and all included files.
2. Move the existing `9router.suraweb.tech` virtual host to a loopback HTTP listener at `127.0.0.1:18083`. Preserve its existing application upstream and WebSocket settings.
3. Remove the API virtual host from the 9Router Nginx config; the dedicated API Nginx now owns that routing.
4. Ensure the existing 9Router Nginx no longer binds public `:80` or `:443`.
5. Confirm both certificate files referenced by `infrastructure/nginx/gateway/nginx.conf` exist.
6. Create its configuration/log/cache directories and install the gateway config and unit:

   ```sh
   sudo install -d -o root -g root -m 0755 /etc/nginx-gateway
   sudo install -d -o root -g root -m 0755 /var/log/nginx-gateway
   sudo install -d -o www-data -g www-data -m 0750 /var/cache/nginx-gateway/client_temp /var/cache/nginx-gateway/proxy_temp
   ```

   Copy `infrastructure/nginx/gateway/nginx.conf` to `/etc/nginx-gateway/nginx.conf` and `infrastructure/systemd/nginx-gateway.service` to `/etc/systemd/system/nginx-gateway.service`. Run `sudo nginx -t -c /etc/nginx-gateway/nginx.conf`; do not start the gateway until the existing Nginx has released public ports 80/443.
7. Validate the 9Router config and gateway config independently. Only after both pass should you schedule a controlled cutover of public port ownership.

Copy `infrastructure/monitoring/exporters/nginx-gateway-exporter.env.example` to `/etc/default/nginx-gateway-prometheus-exporter` and install `infrastructure/systemd/nginx-gateway-exporter.service` as `/etc/systemd/system/nginx-gateway-exporter.service`. The gateway exporter scrapes `127.0.0.1:18085/nginx_status` and publishes metrics on `127.0.0.1:9114`.

Before enabling the gateway behind Cloudflare or another reverse proxy, configure trusted proxy CIDRs and the corresponding `real_ip_header` in the gateway configuration. Do not trust arbitrary forwarded-IP headers; otherwise per-IP rate limits may group users under the edge proxy address. The gateway unit expects the existing host unit name `nginx-9router.service`. If the host uses a different unit name, adjust the `After=` and `Wants=` dependencies before enabling it. The gateway configuration is a deployment template, not permission to overwrite the live 9Router configuration. Keep a rollback copy and maintenance window available.

## Scrape targets

The sample `infrastructure/monitoring/prometheus/prometheus.yml` expects:

- `lightweight-api` → `127.0.0.1:8080/metrics`
- `node` → `127.0.0.1:9100/metrics`
- `nginx-api` → `127.0.0.1:9113/metrics`
- `nginx-gateway` → `127.0.0.1:9114/metrics`

These are API/exporter scrape addresses, not the Nginx `stub_status` address. Configure the latter through `/etc/default/nginx-prometheus-exporter`.

If Prometheus runs in a container or on another host, change targets to private addresses reachable from that collector and update `PROMETHEUS_URL`. Never expose Prometheus, exporters, PostgreSQL, the Admin listener or application `/metrics` publicly.

Configure an Alertmanager receiver separately. Keep credentials and webhook URLs outside Git.

## Useful queries

- CPU busy: `100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))`
- Memory used: `100 * (1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes)`
- Filesystem used: `100 * (1 - node_filesystem_avail_bytes / node_filesystem_size_bytes)`
- Network receive rate: `rate(node_network_receive_bytes_total[5m])`
- Network transmit rate: `rate(node_network_transmit_bytes_total[5m])`
- API Nginx HTTP request rate (gateway + API): `sum(rate(nginx_http_requests_total[1m]))`
- Nginx active connections (gateway + API): `sum(nginx_connections_active)`
- Nginx waiting connections (gateway + API): `sum(nginx_connections_waiting)`

Use `rate()` for counters; raw counter values are cumulative totals, not current throughput.
