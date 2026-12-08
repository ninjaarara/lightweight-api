# Authentication and access control

## Bootstrap Bearer token

The `ADMIN_API_TOKEN` protects resource CRUD, the Melolo integration, and selected internal admin endpoints. Generate at least 32 random bytes, store the token in a root-readable environment file, and never place it in frontend JavaScript, source control, URLs, logs, or browser local storage.

The Next.js BFF reads this token only on the server and attaches it when proxying an authenticated request to the Rust API. Public browser code must never receive the token.

## Single-administrator browser session

The Admin application uses a same-origin, server-side BFF session flow:

- The browser submits credentials to `POST /api/admin/login`. The Next.js BFF validates the request Origin and forwards the credentials to the private Rust `POST /api/v1/auth/login` endpoint.
- Rust verifies the Argon2id password hash, creates an opaque session and a separate CSRF token, and returns HttpOnly session and readable CSRF cookies.
- `GET /api/admin/me` is the BFF-facing identity route. It validates the session through the internal Rust `GET /api/v1/auth/me` endpoint.
- The BFF calls internal `POST /api/v1/auth/verify` to validate the CSRF token against the active session before forwarding state-changing operations.
- `POST /api/admin/logout` validates CSRF and forwards to internal `POST /api/v1/auth/logout`, which revokes the current session and expires both cookies.
- `POST /api/admin/password` forwards to internal `POST /api/v1/auth/password`. The backend verifies the current password, stores a new Argon2id hash and revokes all other sessions.
- `GET /api/admin/sessions` lists active sessions; `DELETE /api/admin/sessions/{id}` revokes another session.

The `/api/v1/auth/*` routes are private Rust upstream routes. Public clients should use the same-origin `/api/admin/*` BFF routes; do not expose the internal auth routes directly through Nginx.

Provision the first administrator by setting `ADMIN_USERNAME` and `ADMIN_PASSWORD` when the service first starts after the administrator identity migration is applied. The password must be at least 12 characters. Provisioning runs only when the administrator table is empty; subsequent restarts do not overwrite the existing password.

The password is stored as an Argon2id password hash. Only SHA-256 digests of the opaque session identifier and CSRF token are stored in PostgreSQL. The session cookie is HttpOnly; the CSRF cookie is readable by the same-origin frontend so it can be sent in the `X-CSRF-Token` header.

Cookies use `SameSite=Lax`, an eight-hour lifetime and the `Secure` attribute by default. Keep `COOKIE_SECURE=true` behind HTTPS. Set it to false only for local HTTP development. The API binds to loopback by default and should remain behind Nginx.

Nginx applies a dedicated low-rate limit to `/api/admin/login`. This is an edge-level per-IP control, not a distributed account lockout policy. Keep the Rust API bound to loopback/private networking so the BFF and Nginx remain the only public entry points.

## Authorization boundary

This is currently a single-administrator implementation, not a multi-user identity platform. The database has a role field for future RBAC, but no public registration, role-management API, tenant isolation, or multi-user permission matrix exists.

The BFF validates the session and CSRF token before forwarding state-changing operations. It attaches the validated administrator ID to resource CRUD calls so create/update/delete events can be attributed in the audit log. The internal Rust resource and admin endpoints still require the bootstrap Bearer token. Session-sensitive operations also require a valid session cookie and CSRF token.

## Production requirements

Keep the API behind Nginx and TLS. Restrict `/metrics` to the local collector or a private network. Configure trusted-proxy handling before relying on client IP attribution. Rotate bootstrap credentials after moving administrative access to the session-based BFF.

## Session and audit operations

Failed login attempts are written as `auth.login_failed` audit events (username and user-agent metadata only; no password is recorded). Successful login, logout, password change, session revocation and resource create/update/delete events are also audited.

The Admin workspace displays active sessions and allows revoking other sessions; the current session is protected from accidental self-revocation. Changing the administrator password requires the current password and revokes every other active session. Resource create, update and delete operations are recorded as audit events with the resource ID/name metadata. Session metadata stores the user agent; client IP attribution is intentionally not enabled until trusted-proxy handling is configured.

## Lost-password recovery

There is deliberately no unauthenticated HTTP reset route. Operators with trusted host access can use the offline `admin-reset-password` binary to update the Argon2id hash, revoke all active sessions and record an audit event. Follow [the password recovery runbook](../operations/admin-password-recovery.md).
