# Production readiness and release gate

This repository contains application code and deployment templates. A successful GitHub push does not mean a host is production-ready. Complete this checklist against the actual target environment before exposing the service publicly.

## 1. Identity, secrets and network boundary

- [ ] Provision a dedicated unprivileged `lightweight-api` account.
- [ ] Store `api.env`, `web.env`, and `backup.env` outside the repository with root ownership and mode `0600`.
- [ ] Generate independent high-entropy values for `ADMIN_API_TOKEN` and the administrator password.
- [ ] Confirm the public API binds to `127.0.0.1:8080`, the private Admin API binds to `127.0.0.1:8082`, and Next.js binds to `127.0.0.1:3000`.
- [ ] Confirm `ADMIN_APP_HOST` is a loopback address; startup must fail if the private Admin listener is configured on a public interface.
- [ ] Set `API_INTERNAL_URL=http://127.0.0.1:8082` in the protected Next.js environment.
- [ ] Keep PostgreSQL, Prometheus, Node Exporter, Nginx Exporter and CrowdSec Local API private.
- [ ] Configure the provider firewall/security group before host firewall enforcement.
- [ ] If traffic arrives through a CDN/reverse proxy, configure real-client-IP handling using only the provider's published proxy CIDRs. Never trust arbitrary `X-Forwarded-For` values.

## 2. HTTPS and reverse proxy

- [ ] Point the production hostname to the host.
- [ ] Obtain a valid ACME certificate and verify automatic renewal.
- [ ] Install `infrastructure/nginx/conf.d/lightweight-api-http.conf` in the Nginx `http` context, then adapt `infrastructure/nginx/sites/api.tls.conf.example` to the real hostname and certificate paths.
- [ ] Disable `api.conf` when enabling the TLS template; do not load both.
- [ ] Run `nginx -t` before reload.
- [ ] Verify TCP 80 redirects to HTTPS and TCP 443 serves the expected certificate.
- [ ] Verify the private listener on `127.0.0.1:8082` is unreachable from external hosts and is not proxied by Nginx.
- [ ] Verify the same-origin `/api/admin/*` BFF works and browser traffic never targets port `8082`.
- [ ] Verify `/metrics`, `/ready`, exporter ports and database ports are not publicly reachable.
- [ ] Confirm `X-Request-ID` is returned and appears in application/security logs.

## 3. Database migration history gate

The repository currently assigns these SQLx migration versions:

- `0003_admin_security_operations.sql`
- `0004_api_key_management.sql`
- `0005_query_indexes.sql`

The query-index migration was moved from the conflicting `0003` version to `0005` in the application branch. Version 0005 also explicitly replaces `admin_sessions_admin_created_idx`, because version 0003 creates an index with that same name but without the `id` pagination tie-breaker. The fresh-database integration test asserts that the final index definition contains the tie-breaker.

**Do not deploy this migration change to an existing database until its recorded SQLx history has been inspected.** A migration filename change changes the version/checksum SQLx expects; it is not a safe way to rewrite an already-applied migration.

Before any production migration, take a verified database backup and run this read-only query against the target database:

```sql
SELECT
    version,
    description,
    success,
    encode(checksum, 'hex') AS checksum,
    installed_on
FROM _sqlx_migrations
ORDER BY version;
```

Compare the returned version 3 description and checksum with the exact migration history that was applied to this database. Stop the release if version 3 is ambiguous, if the old query-index migration was recorded as version 3, if checksums differ, or if the history cannot be established. Resolve the history deliberately with a reviewed, database-specific reconciliation plan; do not delete rows from `_sqlx_migrations`, edit applied migration files, or run migrations manually as a shortcut. Validate the reconciliation against a restored staging copy first.

- [ ] Save the read-only migration-history output with the release evidence.
- [ ] Confirm the target database's migration history matches the release plan.
- [ ] Test migration and rollback/recovery behavior against a restored staging database.

## 4. Runtime and resource limits

- [ ] Pin the toolchain and dependency graph for the release; generate and commit Cargo.lock and the frontend package lockfile, then use locked/frozen install modes in CI and deployment.
- [ ] Build the Rust binary and Next.js frontend from the same source revision.
- [ ] Install the hardened systemd units and confirm both services run as the unprivileged account.
- [ ] Set a connection-pool size appropriate for PostgreSQL's connection budget and the number of API replicas.
- [ ] Confirm memory, CPU, file descriptor and disk limits against the target host rather than copying generic values.
- [ ] Confirm SIGTERM produces graceful API shutdown and systemd restart behavior is healthy.

## 5. Monitoring and alert delivery

- [ ] Install pinned Node Exporter, Nginx Exporter and Prometheus binaries.
- [ ] Verify the scrape targets are healthy and the baseline alert rules load.
- [ ] Configure an Alertmanager receiver outside the repository; keep webhook credentials outside Git.
- [ ] Route API availability, 5xx, p95 latency, database pool saturation, exporter health, memory and disk alerts to an operator.
- [ ] Confirm the Admin monitoring page shows current API and host telemetry.
- [ ] Review Nginx security events. If CrowdSec is enabled, begin in detection-only mode before enabling a bouncer.

## 6. Backup and disaster recovery

- [ ] Create an age key pair and store the private identity offline.
- [ ] Configure the public recipient in the protected backup environment file.
- [ ] Configure an optional least-privilege off-host rclone remote.
- [ ] Enable the backup timer and confirm an encrypted backup is produced.
- [ ] Confirm retention keeps the required recovery window.
- [ ] Restore the backup into a separate staging database using the documented restore command.
- [ ] Verify migrations, representative row counts, readiness and API reads after restore.
- [ ] Record the actual Recovery Point Objective (RPO), Recovery Time Objective (RTO), and the date/result of the restore drill.

## 7. Final release verification

Run the repository's backend and frontend CI checks, API contract checks, security checks and deployment validation against the exact commit intended for release. Include:

- Rust formatting, linting and unit tests.
- Database-backed integration tests for login, CSRF, session revocation, password change, CRUD/audit transactions and migrations.
- Frontend lint, TypeScript checks and production build.
- OpenAPI validation and route/documentation consistency.
- Nginx syntax validation and public/private route checks.
- Load tests for representative CRUD and streaming workloads.
- Backup/restore drill and rollback rehearsal.

Do not mark the release production-ready until the applicable checks above have evidence recorded for the actual target environment.
