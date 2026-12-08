# Lightweight API

A self-hostable REST API service platform built around Rust, Axum, SQLx and PostgreSQL, with a Next.js developer portal and a separately isolated administrator control plane. The first integrated public service is the Melolo content API.

## Developer portal

The public website is a service-oriented API portal, not an installation guide. It provides:

- Home: platform overview and the current service catalog.
- Documentation: API consumer quickstart, authentication guidance and service-specific documentation.
- Services: the Melolo API integration, including search, catalog discovery, series and episode metadata, book metadata, app player metadata and HTTP Range video streaming.
- API reference: public versioned endpoint index and the machine-readable OpenAPI contract.
- Admin: a separate protected control plane for platform operations.

The production API base URL is `https://api.suraweb.tech`. See the [developer documentation](https://api.suraweb.tech/docs/) and [Melolo API guide](https://api.suraweb.tech/docs/services/melolo/).

**Melolo service access:** managed consumer API keys can be created, listed, disabled, rotated and revoked in Admin → API Security. The enforcement toggle applies to `/api/v1/melolo/*` routes only. When enabled, clients send the generated key as a Bearer credential. The legacy server-side ADMIN_API_TOKEN remains accepted during migration and must never be distributed to clients. Per-customer quotas, tenant isolation and usage plans are not implemented.

## Architecture

Client → optional Cloudflare/provider edge → public Nginx Gateway (TLS, domain routing and request limits) → dedicated API Nginx → Rust/Axum / Next.js → PostgreSQL. The existing 9Router Nginx instance remains isolated behind the same gateway on a loopback listener.

Prometheus and Node Exporter provide application and host telemetry. CrowdSec is an optional host-level detection integration; provider/edge protection remains necessary for volumetric DDoS.

## Implemented

- Rust/Axum HTTP service with graceful SIGTERM shutdown and structured JSON request tracing.
- PostgreSQL connection pool, bounded connection count and startup migrations.
- Liveness `/health` and database readiness `/ready`.
- Admin-only generic resource CRUD with UUID identifiers, JSONB payloads, pagination, name-prefix filtering and allowlisted sorting, dedicated service/repository layers, atomic audit transactions and a 1 MiB request-body cap.
- Separate loopback-only Rust Admin listener with defense-in-depth Bearer, administrator-session and CSRF enforcement; no admin/resource handlers are registered on the public listener.
- Prometheus `/metrics` exposition for HTTP request volume, normalized route latency histograms, in-flight requests and SQLx pool size/idle count.
- Authenticated Admin monitoring for request totals, status classes, average/p50/p95/p99 latency, response classes and ten-second refresh.
- Private Prometheus integration for host CPU, memory, filesystem, network throughput, Nginx request rate and active connections using Node Exporter and Nginx Exporter.
- Admin password rotation, active-session listing/revocation and resource CRUD audit events.
- Encrypted database backups using age, optional off-host rclone copies and restore support.
- Private Prometheus scrape template and monitoring/alerting guidance.
- Public Next.js Home and documentation routes, plus a protected responsive Admin workspace with monitoring, resource management, sessions and audit history.
- Dedicated Nginx gateway/API instances, centrally organized systemd units, Prometheus/exporter configuration, PostgreSQL baseline tuning, backup/restore scripts, OpenAPI description and backend/frontend CI jobs.
- Authenticated Melolo catalog, metadata and byte-range streaming integration.
- Managed Public API keys with one-time secret display, SHA-256 digest storage, enable/disable/rotate/revoke lifecycle and an administrator-controlled enforcement policy.
- OpenAPI 3.1 contracts for the public service API and private Admin API, including request/response schemas, authentication, error models, pagination behavior and examples.

## API endpoints

### Same-origin Admin BFF

| Method | Path | Access |
|---|---|---|
| POST | `/api/admin/login` | Same-origin login; Nginx rate-limited |
| GET | `/api/admin/me` | Valid session |
| POST | `/api/admin/logout` | Session + CSRF |
| POST | `/api/admin/password` | Session + CSRF + current password |
| GET/POST | `/api/admin/resources` | Session; CSRF for writes |
| PATCH/DELETE | `/api/admin/resources/{uuid}` | Session + CSRF |
| GET | `/api/admin/overview` | Session |
| GET | `/api/admin/audit` | Session |
| GET | `/api/admin/monitoring` | Session |
| GET | `/api/admin/host-metrics` | Session |
| GET | `/api/admin/sessions` | Session |
| DELETE | `/api/admin/sessions/{uuid}` | Session + CSRF |
| GET/PATCH | `/api/admin/settings/security` | Session; CSRF for writes |
| GET/POST | `/api/admin/settings/api-keys` | Session; CSRF for writes |
| PATCH/DELETE | `/api/admin/settings/api-keys/{uuid}` | Session + CSRF |
| POST | `/api/admin/settings/api-keys/{uuid}/rotate` | Session + CSRF |

### Public Rust API — `127.0.0.1:8080`

| Method | Path | Access |
|---|---|---|
| GET | `/health` | No authentication |
| GET | `/ready` | No authentication |
| GET | `/api/v1` | No authentication |
| GET | `/api/v1/melolo/*` | Configurable Bearer requirement; see Admin → API Security |
| GET | `/metrics` | Private collector only; restrict at the host firewall |

### Private Rust Admin API — `127.0.0.1:8082`

This listener is loopback-only and is not routed by public Nginx. The browser must never call it directly; only the server-side Admin BFF may use it.

| Method | Path | Access |
|---|---|---|
| POST | `/internal/admin/v1/auth/login` | BFF upstream; creates session |
| GET | `/internal/admin/v1/auth/me` | Session |
| POST | `/internal/admin/v1/auth/verify` | Session + CSRF |
| POST | `/internal/admin/v1/auth/logout` | Session + CSRF |
| POST | `/internal/admin/v1/auth/password` | Bearer + Session + CSRF |
| GET/POST | `/internal/admin/v1/resources` | Bearer + Session; CSRF for writes |
| PATCH/DELETE | `/internal/admin/v1/resources/{uuid}` | Bearer + Session + CSRF |
| GET | `/internal/admin/v1/admin/overview` | Bearer + Session |
| GET | `/internal/admin/v1/admin/audit` | Bearer + Session |
| GET | `/internal/admin/v1/admin/monitoring` | Bearer + Session |
| GET | `/internal/admin/v1/admin/host-metrics` | Bearer + Session |
| GET | `/internal/admin/v1/admin/sessions` | Bearer + Session |
| DELETE | `/internal/admin/v1/admin/sessions/{uuid}` | Bearer + Session + CSRF |
| GET/PATCH | `/internal/admin/v1/settings/security` | Bearer + Session; CSRF for writes |
| GET/POST | `/internal/admin/v1/settings/api-keys` | Bearer + Session; CSRF for writes |
| PATCH/DELETE | `/internal/admin/v1/settings/api-keys/{uuid}` | Bearer + Session + CSRF |
| POST | `/internal/admin/v1/settings/api-keys/{uuid}/rotate` | Bearer + Session + CSRF |

The private listener validates the bootstrap Bearer token and the administrator session independently. Mutating admin operations also validate the CSRF cookie/header pair against the active database session.
See [architecture overview](docs/architecture.md), [Public OpenAPI](shared/openapi/openapi.yaml) and [Private Admin OpenAPI](shared/openapi/internal-admin.openapi.yaml), [resource API](docs/api/resources.md), [authentication notes](docs/api/authentication.md), [Melolo integration](docs/integrations/melolo.md), [monitoring runbooks](docs/operations/monitoring.md), [host monitoring](docs/operations/host-monitoring.md), [backup and recovery](docs/operations/backup-recovery.md), [production security hardening](docs/operations/security-hardening.md), [host firewall/DDoS operations](docs/operations/firewall.md), and [administrator password recovery](docs/operations/admin-password-recovery.md), and [production readiness checklist](docs/operations/production-readiness.md).

## Local backend setup

Requirements: stable Rust toolchain, PostgreSQL 16+, and `pg_dump` only if using backup scripts.

1. Create a PostgreSQL database and least-privilege application role.
2. Copy `.env.example` to a protected local environment file and set `DATABASE_URL`, a random `ADMIN_API_TOKEN` of at least 32 characters, and the first-admin `ADMIN_USERNAME` / `ADMIN_PASSWORD` (minimum 12 characters). Set `COOKIE_SECURE=false` only for local HTTP development.
3. Export the variables in your shell, then run:

```sh
cd backend
cargo run
```

The public service defaults to `127.0.0.1:8080`; the private Admin listener defaults to `127.0.0.1:8082` (dedicated API Nginx status uses `127.0.0.1:18084`). Migrations run automatically on startup.

Example public health request:

```sh
curl http://127.0.0.1:8080/health
```

Admin resource operations are available only through the authenticated same-origin BFF or the loopback-only private Admin listener on `127.0.0.1:8082`.

## Frontend

```sh
cd frontend
npm install
npm run build
```

The Next.js application runs as a Node.js service behind Nginx. Public Home and Docs routes are rendered by Next.js; the protected Admin workspace uses a same-origin server-side BFF. The BFF validates the backend session before proxying resource operations with the server-only bootstrap token. Never embed the admin bearer token in client-side JavaScript.

For a Node runtime deployment, install the frontend dependencies, build the application, configure `/etc/lightweight-api/web.env` from [the example](infrastructure/systemd/web.env.example), ensure the Next cache directory is writable by the service account, then enable `infrastructure/systemd/web.service`. Nginx routes public frontend pages and `/admin/*` to `127.0.0.1:3000`, while `/api/*` remains on the Rust service except `/api/admin/*`, which is handled by the BFF.

## Production readiness gaps

This is a platform starter, not a turnkey production deployment. Before public exposure, provision TLS certificates for both domains, configure trusted-proxy handling, and follow the [gateway migration runbook](docs/operations/host-monitoring.md#public-gateway-and-existing-9router-migration): the existing 9Router Nginx must be moved to its loopback listener before the new gateway can claim public ports 80/443. Validate both Nginx configurations and rehearse rollback before cutover. Install and tune CrowdSec (and any firewall bouncer) in detection-only mode before enforcement, configure the encrypted off-host backup recipient/remote and complete a staging restore drill, and validate resource limits against the target host. The initial session flow supports one administrator; it is not yet a multi-user identity system. The Nginx gateway/API instances, Prometheus, Node Exporter and both Nginx Exporters are deployment services that must be installed/configured on the target host; CrowdSec is an optional host-level detection integration.

Do not expose PostgreSQL, `/metrics`, or admin endpoints directly to the public internet. Volumetric DDoS mitigation must be provided upstream by the hosting provider or edge network.

## Melolo integration

The unofficial Melolo connector is documented in [docs/integrations/melolo.md](docs/integrations/melolo.md). It exposes authenticated search, categories, catalog discovery, series metadata, episode listing, stream proxying with HTTP Range support, and app book/video metadata. Only allowlisted HTTPS upstream hosts are accepted, and redirect destinations are revalidated.
