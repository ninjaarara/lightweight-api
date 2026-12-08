# Production security operations

## TLS deployment

The default Nginx site is an HTTP development/reverse-proxy template. Before public deployment:

1. Point the domain to the host and allow inbound TCP 80/443.
2. Obtain and renew a certificate with ACME (for example, Certbot).
3. Install `infrastructure/nginx/conf.d/lightweight-api-http.conf` under `/etc/nginx/conf.d/` (or merge its `http`-context directives into the existing `http {}` block). The supplied `infrastructure/nginx/nginx.conf` already includes this directory. Then adapt `infrastructure/nginx/sites/api.tls.conf.example` to the real domain and certificate paths. It includes an HTTP ACME challenge/redirect listener, an actual HTTPS listener on TCP 443, protected route blocks, BFF login rate limiting, security headers and a loopback-only Nginx status listener.
4. Disable/remove the HTTP `api.conf` site when enabling the TLS example; do not load both files simultaneously.
5. Validate the Nginx configuration and reload only after a successful config check.
6. Set `COOKIE_SECURE=true` and keep the API and Next.js upstreams bound to loopback/private interfaces.
7. The TLS template enables HSTS for the configured API hostname only (without `includeSubDomains`). Retain that header only after HTTPS and certificate renewal have been verified for that hostname.

Never commit private keys, ACME account material, API tokens, or environment files.

## Host firewall

Use the provider firewall/security group as the first network boundary. Permit only required public ports (normally 80/443 and a restricted management path). Do not expose PostgreSQL, the Rust API listener, Next.js internal listener, Prometheus, Node Exporter, or CrowdSec Local API to the public internet.

Apply host firewall changes from an existing console or with a tested rollback path. Confirm the active SSH port and management CIDRs before setting a default-drop policy.

## Rate limiting and DDoS

Nginx per-IP request/connection limits mitigate some application-layer abuse. They do not mitigate distributed volumetric attacks that saturate the provider link. Use provider/edge DDoS protection, a CDN/WAF where appropriate, upstream rate controls, and origin allowlisting when supported.

CrowdSec can detect known abusive behavior in logs and optionally apply decisions through a bouncer. Start in detection-only mode and review false positives before blocking.

## Secrets and administrator access

- Generate independent random values for `ADMIN_API_TOKEN` and the administrator password.
- Keep `ADMIN_API_TOKEN` server-side only; never expose it to browser bundles.
- Keep `COOKIE_SECURE=true` in HTTPS production.
- Rotate secrets through a planned maintenance window and revoke existing sessions after credential compromise.
- Restrict access to environment files and backup encryption keys.
