# Product roadmap

This roadmap follows the agreed product decisions: developer platform and internal API management, one administrator initially, light and dark themes, and incremental delivery across the whole product.

## Delivery principles

- Ship coherent, reviewable commits directly to the repository's `main` branch as requested; do not create a Pull Request workflow for this solo project.
- Keep the public developer experience separate from privileged operations.
- Implement backend data contracts before presenting operational dashboards.
- Never expose bootstrap secrets to the browser.
- Run focused checks during implementation; reserve the full final acceptance pass until the planned feature set is complete.

## Epics and milestones

| Milestone | Scope | Exit criteria |
|---|---|---|
| M0 — Foundation | Product architecture, design tokens, navigation, responsive shell, CI coverage | Shared layout and visual language are established; frontend participates in CI |
| M1 — Public Home | Product landing, feature narrative, architecture overview, clear entry points | Home is responsive and links to real documentation |
| M2 — Documentation | Introduction, quickstart, API reference, OpenAPI contract workflow | Docs cover the implemented API and disclose current limitations |
| M3 — Admin identity | Single-admin provisioning, password hashing, secure sessions, CSRF, throttling, audit events | Admin access is server-validated and no secret is shipped to the browser |
| M4 — Admin shell | Protected navigation, overview layout, API/resource management | UI calls authenticated backend endpoints and handles loading/error/empty states |
| M5 — Observability | Request counters, latency histograms, in-flight requests, host/database metrics | Dashboard values originate from real telemetry with timestamps |
| M6 — Security operations | Rate-limit visibility, auth events, audit log, CrowdSec integration guidance | Security events are recorded and safely presented |
| M7 — Operations | Service status, deployment configuration, backups, system configuration | Operational workflows are documented and access-controlled |
| M8 — Hardening | TLS/reverse proxy, headers, limits, retention, least privilege, recovery procedures | Security and deployment review is complete |
| M9 — Final acceptance | Cross-browser, API contract, integration, load and security verification | Final acceptance checklist passes before release |

## Current increment

**M0 + M1 + initial M2, M3 identity, M4 Admin workspace, and M5 application/host instrumentation are implemented** on `main` (implementation still requires final acceptance verification):

- Replace the frontend placeholder with a product landing page.
- Add shared navigation, footer and a persistent light/dark theme switch.
- Add documentation landing, local quickstart and core endpoint overview.
- Add a platform architecture decision record for the future secure admin runtime.
- Extend CI to include frontend lint, typecheck and production build.
- Add Argon2id single-admin provisioning, opaque sessions, CSRF-protected logout and audit events.
- Add a Node.js Next runtime, private server-side BFF and protected Admin resource-management screen.
- Route Admin and BFF requests through Nginx to the private Next.js service.
- Instrument HTTP request counters, latency histograms, in-flight requests and database pool gauges; add Node Exporter, private Prometheus host queries and baseline alert rules.
- Add resource CRUD audit attribution, active session listing/revocation and administrator password rotation.
- Add age-encrypted database backup support, optional off-host rclone copy verification, TLS deployment template, CrowdSec/Nginx security-log integration and firewall/DDoS operations guidance.
- Add Nginx Exporter request/connection metrics to the Admin dashboard and an offline password-reset CLI for operator recovery.

## Deferred by design

- Multi-user registration and organization/tenant management.
- Billing, quotas and customer API-key self-service.
- Public monitoring dashboards.
- Claims of automatic DDoS mitigation. Upstream volumetric protection is a provider/edge responsibility.
