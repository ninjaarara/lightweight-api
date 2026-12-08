# Architecture overview

## Runtime topology

```text
Browser / API client
        |
        v
Provider edge / CDN (optional)
        |
        v
Nginx
  |-- public pages and /admin/* ------> Next.js :3000
  |-- /api/admin/* -------------------> Next.js BFF :3000
  |-- /api/v1/* ----------------------> Rust public listener :8080
  |-- /health, /ready, /metrics ------> Rust public listener :8080
  |-- /internal/admin/* --------------> denied (404)
  |
  +--------------------------------------+
                                         |
                                         v
                              Rust private Admin :8082
                              (127.0.0.1 only; BFF upstream)
                                |-- auth and sessions
                                |-- resources and audit
                                |-- admin monitoring
                                         |
                                         v
                                    PostgreSQL

Rust public listener :8080
  |-- API identity and public integrations (Melolo)
  |-- health, readiness and Prometheus metrics

Prometheus <--- private scrape --- Rust /metrics, Node Exporter, Nginx Exporter
```

The public Rust listener and Next.js listener bind to loopback by default. The separate Admin Rust listener is hard-enforced to loopback (`ADMIN_APP_HOST=127.0.0.1`, `ADMIN_APP_PORT=8082`). It is not exposed through Nginx. PostgreSQL, Prometheus and exporters remain private. Provider/edge protection is required for volumetric DDoS; host firewall and Nginx limits are not substitutes for upstream capacity.

## Backend module boundaries

| Module | Responsibility |
|---|---|
| **backend/src/main.rs** | Process bootstrap, configuration, shared application state, router composition, request metrics/tracing and graceful shutdown |
| **backend/src/auth.rs** | Bootstrap administrator provisioning, login, session lifecycle, CSRF validation, password rotation and session revocation |
| **backend/src/audit.rs** | Shared transactional audit writer and actor attribution |
| **backend/src/resources.rs** | Health/readiness/metrics endpoints, resource and admin HTTP handlers |
| **backend/src/services/resources.rs** | Resource workflows, transaction boundaries and atomic audit orchestration |
| **backend/src/repositories/resources.rs** | PostgreSQL persistence operations for generic resources |
| **backend/src/melolo.rs** | Isolated unofficial upstream integration, bounded metadata reads, stream URL allowlisting and byte-range relay |
| **backend/src/lib.rs** | Shared crate-level API version constant |

The backend is organized by capability modules. Resource HTTP handlers delegate to a service, which coordinates repository operations and audit writes in a single transaction. Authentication and admin telemetry still contain focused SQL queries in their owning modules; expand those boundaries as domain models, multiple persistence backends, or broader business workflows justify it.

## Frontend and authentication boundary

- Public pages and the Admin workspace are served by Next.js.
- Browser code calls same-origin `/api/admin/*` routes only. The BFF targets `http://127.0.0.1:8082/internal/admin/v1/*`.
- **frontend/src/app/api/admin/[...path]/route.ts** is the BFF route dispatcher.
- **frontend/src/lib/admin-bff.ts** validates sessions and CSRF, then forwards allowed operations to the private Rust API.
- ADMIN_API_TOKEN is server-only and must never be exposed through a NEXT_PUBLIC_* variable or browser bundle.
- The Rust Admin API is served only at `/internal/admin/v1/*` on the separate loopback listener. It is not registered on the public listener, and the BFF is the only intended caller.

The current identity model is deliberately single-administrator. It is not a multi-user RBAC or multi-tenant platform.

## Persistence and consistency

PostgreSQL migrations create the application schema. Resource mutations and their audit events share a transaction. Login session creation, password changes, logout and session revocation also commit their security state and corresponding audit event atomically.

Backups use PostgreSQL custom-format dumps, age encryption, optional rclone off-host copies and a fail-fast single-transaction restore path. A successful backup job is not a recovery guarantee until a staging restore has been completed.

## Observability

- Rust exports Prometheus request counters, normalized-route latency histograms, in-flight request gauge and SQLx pool gauges.
- Nginx generates X-Request-ID, returns it to clients, and forwards it through the BFF and Rust service.
- Rust request lifecycle logs are structured JSON and include method, normalized route, request ID, status and elapsed time.
- Prometheus supplies durable time-series history and alert evaluation; the Admin summary is process-lifetime telemetry.
- Node Exporter and Nginx Exporter supply private host and reverse-proxy telemetry.

## Current scaling boundaries

Before operating multiple public replicas or tenants, plan and implement:

- A shared distributed rate-limit and account lockout policy rather than relying only on per-host Nginx limits.
- Explicit RBAC and tenant/ownership authorization at the service/repository boundary.
- Cursor pagination for very large collections; the current API uses bounded offset pagination with supporting indexes.
- Shared session revocation semantics and coordinated secret rotation across replicas.
- Centralized log aggregation and an Alertmanager receiver.
- Database connection budgeting across all replicas and background workers.

Do not infer that a feature is production-enabled merely because a configuration template exists in the repository. Complete the [production readiness checklist](operations/production-readiness.md) against the target host.
