# Platform experience architecture

## Product scope

Lightweight API serves two audiences:

- **Public developer platform:** product home, documentation, quickstart and API reference.
- **Internal operations:** a private administration console for one initial administrator.

The initial product has one administrator. Keep the authorization model extensible so named roles and additional users can be introduced later without replacing the session boundary.

## Runtime decision

The current frontend uses Next.js static export. That is appropriate for public-only pages, but it cannot safely host server-side authentication, protected server components or same-origin route handlers.

The implementation now uses a **single Next.js Node.js runtime behind Nginx**:

1. Public routes (/, /docs/*) remain statically rendered at build time where possible.
2. Admin routes (/admin/*) are dynamically rendered and require a server-validated session.
3. Next.js server-side route handlers act as a same-origin backend-for-frontend (BFF) for browser interactions.
4. The BFF calls Rust over a private loopback/private network connection. Browser JavaScript never receives the bootstrap API token or backend service credentials.
5. Nginx terminates TLS, applies request limits and routes the frontend and API to their respective local services.

The first protected Admin workspace is now implemented against this boundary. Keep any future privileged route behind the same server-side session validation and CSRF checks.

## Authentication boundary

The existing ADMIN_API_TOKEN is a bootstrap credential for the current API-only starter. It is not a browser session and must not be copied into a browser.

Target single-admin flow:

- Provision one administrator using an explicit one-time bootstrap procedure.
- Store a password hash using a modern password hashing algorithm; never store a plaintext password.
- Issue a cryptographically random opaque session identifier after successful authentication.
- Store only a hash of the session identifier server-side, with expiry and revocation metadata.
- Set the browser cookie as HttpOnly, Secure, SameSite=Lax, and Path=/.
- Rotate the session identifier after authentication and privilege-sensitive events.
- Validate CSRF tokens for state-changing browser requests.
- Apply login throttling, generic authentication errors, session expiry and logout/revocation.
- Record security-relevant administrative actions in an append-only audit log.

The data model should include an actor identifier and role field even while only the admin role is provisioned. Authorization checks must happen in Rust, not only in the frontend.

## Admin information architecture

- **Overview:** API availability, request volume, latency percentiles, error rate, resource count and host/database health.
- **API:** resource inventory and API configuration.
- **Monitoring:** request rate, status-code distribution, p50/p95/p99 latency, CPU, memory, disk, network and database pool.
- **Security:** authentication events, rate-limit events, suspicious traffic and audit history.
- **System:** service version, uptime, dependency readiness and operational configuration.
- **Access:** the current administrator profile, password/session management and future role management.

Only show metrics that have a real backend source and an explicit freshness timestamp. Missing telemetry must render as unavailable, not as zero.

## Observability and abuse protection

Application telemetry should use bounded-cardinality labels. Never label metrics with raw paths, user identifiers, tokens, IP addresses or arbitrary query strings.

Initial application metrics:

- HTTP requests by method, normalized route and status class.
- Request duration histogram.
- In-flight requests.
- Rate-limit decisions and authentication failures.
- PostgreSQL pool size, idle connections and query error counts.

Host metrics belong to Netdata or a Prometheus-compatible host exporter. Keep metrics scraping on loopback/private networks and protect the monitoring UI.

Nginx rate limits and CrowdSec can reduce abusive application traffic, but volumetric DDoS mitigation must be provided by the hosting provider or upstream edge network.

## Delivery constraints

- Keep OpenAPI as the canonical public API contract.
- Do not expose /metrics, database ports or administrative endpoints publicly.
- Do not ship a client-side admin token.
- Do not render placeholder dashboard values as live operational data.
- Keep public documentation deployable independently from protected admin functionality.
