# Architecture

- Nginx terminates TLS, applies request and connection limits, and serves the static frontend.
- Rust/Axum owns API behavior, validation, authorization, database access and audit events.
- PostgreSQL stores transactional application data.
- Netdata monitors host and service resources; Prometheus/OpenMetrics is intended for bounded application metrics.
- CrowdSec consumes logs and coordinates decisions with a firewall or Nginx bouncer.
- Volumetric DDoS protection belongs at the provider or edge network.

Do not expose admin routes or metrics publicly. Monitoring collection must use bounded labels and retention.
