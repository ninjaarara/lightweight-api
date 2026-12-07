# Host monitoring with Prometheus Node Exporter

Application metrics and host metrics are separate. The Rust API reports request volume, latency, in-flight requests and SQLx pool gauges. Node Exporter reports operating-system CPU, memory, filesystem and network counters.

## Install Node Exporter

Create a dedicated unprivileged `node_exporter` user, install a pinned release binary at `/usr/local/bin/node_exporter`, and install `infrastructure/monitoring/node-exporter.service` as a systemd unit. Review the collector flags for the target host and enable the service.

The provided unit binds to `127.0.0.1:9100`; do not change this to a public interface. Create the `node_exporter` system user and install a pinned official binary before enabling the unit. If Prometheus runs on another host, use a private network/VPN and firewall allowlisting.

## Install Prometheus

Install a pinned Prometheus release at `/usr/local/bin/prometheus`, create a dedicated `prometheus` user and directories, and install `infrastructure/monitoring/prometheus.service` as a systemd unit. Copy both `prometheus.yml` and `alerts.yml` into `/etc/prometheus/`. The provided unit binds its web API to `127.0.0.1:9090` and stores time-series data under `/var/lib/prometheus`.

Set `PROMETHEUS_URL=http://127.0.0.1:9090` in `/etc/lightweight-api/api.env` (the environment file read by `api.service`) to let the authenticated Admin dashboard query host metrics. Restart the Rust API after changing its environment.

## Nginx connection and request telemetry

The Nginx site configuration includes a separate loopback-only status listener at `127.0.0.1:8081/nginx_status`. Install a pinned official Nginx Prometheus Exporter binary at `/usr/local/bin/nginx-prometheus-exporter`, create an unprivileged `nginx-exporter` user, and enable `infrastructure/monitoring/nginx-exporter.service`. The exporter binds to `127.0.0.1:9113`; it does not expose the Nginx status page publicly.

## Prometheus scrape jobs

Add the following job to the existing Prometheus configuration:

```yaml
  - job_name: node
    static_configs:
      - targets: ["127.0.0.1:9100"]
```

Load `infrastructure/monitoring/alerts.yml` as a rule file. Configure an Alertmanager receiver separately; credentials and webhook URLs must be stored outside Git.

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

The Admin application dashboard should not display host values unless it is connected to an authenticated collector or a private Prometheus query API. Keep Prometheus and Node Exporter off public interfaces.
