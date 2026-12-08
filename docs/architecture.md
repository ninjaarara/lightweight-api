# Architecture overview

## Runtime topology

One public IPv4 address is shared by the services. Only the gateway binds public TCP ports 80 and 443. TLS terminates at the gateway; internal Nginx instances communicate over loopback HTTP.

```text
Browser / API client
        |
        v
Provider edge / CDN (optional)
        |
        v
Public IP :80 / :443
        |
        v
nginx-gateway.service
  |-- api.suraweb.tech ------> 127.0.0.1:18082
  |                              |
  |                              v
  |                         nginx-api.service
  |                           |-- /api/v1/* ------> Rust public API :8080
  |                           |-- /api/admin/* ---> Next.js BFF :3000
  |                           |-- /admin/* -------> Next.js :3000
  |                           +-- / --------------> Next.js :3000
  |
  +-- 9router.suraweb.tech -> 127.0.0.1:18083
                                 |
                                 v
                           nginx-9router.service
                           (existing host-managed instance)

Rust private Admin :8082 (loopback only; BFF upstream)
  |-- auth and sessions
  |-- resources and audit
  +-- admin monitoring
        |
        v
    PostgreSQL

Prometheus :9090 (loopback)
  |-- Rust /metrics :8080
  |-- Node Exporter :9100
  +-- API Nginx Exporter :9113 -> API stub_status :18084
  +-- Gateway Nginx Exporter :9114 -> Gateway stub_status :18085
```

The repository owns the gateway and API Nginx templates. The existing 9Router instance remains host-managed; its public virtual host must be migrated to the loopback listener at `127.0.0.1:18083` before the gateway is enabled. The gateway configuration references the existing TLS certificate paths for both domains. Do not enable the gateway until both certificates exist, the 9Router listener has been migrated, and the Nginx configuration passes validation.

The dedicated API Nginx binds only to loopback (`:18082`); its `stub_status` endpoint is also loopback-only (`:18084`). The public gateway is the only service that should bind public `:80` and `:443`. Do not expose the Rust Admin listener, Prometheus, exporters, PostgreSQL or application `/metrics` publicly.

Provider/edge protection is required for volumetric DDoS; host firewall and Nginx limits are not substitutes for upstream capacity.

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
- The gateway generates `X-Request-ID`, returns it to clients and forwards it through the API Nginx, BFF and Rust service.
- Gateway and API Nginx write separate access/error logs. The API Nginx log records request ID, request duration and upstream duration.
- Rust request lifecycle logs are structured JSON and include method, normalized route, request ID, status and elapsed time.
- Prometheus supplies durable time-series history and alert evaluation; the Admin summary is process-lifetime telemetry.
- Node Exporter and Nginx Exporter supply private host and API reverse-proxy telemetry.

## Current scaling boundaries

Before operating multiple public replicas or tenants, plan and implement:

- A shared distributed rate-limit and account lockout policy rather than relying only on per-host Nginx limits.
- Explicit RBAC and tenant/ownership authorization at the service/repository boundary.
- Cursor pagination for very large collections; the current API uses bounded offset pagination with supporting indexes.
- Shared session revocation semantics and coordinated secret rotation across replicas.
- Centralized log aggregation and an Alertmanager receiver.
- Database connection budgeting across all replicas and background workers.

Do not infer that a feature is production-enabled merely because a configuration template exists in the repository. Complete the [production readiness checklist](operations/production-readiness.md) against the target host.
