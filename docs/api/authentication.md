# Authentication and access control

## Current API bootstrap token

The existing `ADMIN_API_TOKEN` protects resource CRUD and the legacy admin overview endpoint. Generate at least 32 random bytes, store the token in a root-readable environment file, and never place it in frontend JavaScript, source control, URLs, logs, or browser local storage.

## Single administrator session API

A separate browser-session flow is being introduced for the internal Admin application:

- The browser submits credentials to the same-origin `POST /api/admin/login` Next.js BFF route, which validates the Origin and forwards to the internal Rust `POST /api/v1/auth/login` endpoint.
- `GET /api/v1/auth/me` validates the opaque session cookie and returns the administrator identity.
- `POST /api/v1/auth/verify-csrf` verifies the CSRF token against the active session record.
- `POST /api/v1/auth/logout` revokes the current session and expires both cookies.
- `POST /api/v1/auth/password` verifies the current password, stores a new Argon2id hash and revokes all other sessions.
- `GET /api/v1/admin/sessions` lists active sessions; `DELETE /api/v1/admin/sessions/{id}` revokes another session.

Provision the first administrator by setting `ADMIN_USERNAME` and `ADMIN_PASSWORD` when the service first starts after migration `0002_admin_identity.sql` is applied. The password must be at least 12 characters. Provisioning runs only when the administrator table is empty; subsequent restarts do not overwrite the existing password.

The password is stored as an Argon2id password hash. The API generates an opaque session identifier and a separate CSRF token. Only SHA-256 digests of those values are stored in PostgreSQL. The session cookie is HttpOnly; the CSRF cookie is readable by the same-origin frontend so it can be sent in the `X-CSRF-Token` header for logout.

Cookies use `SameSite=Lax`, an eight-hour lifetime and the `Secure` attribute by default. Keep `COOKIE_SECURE=true` behind HTTPS. Set it to false only for local HTTP development. The API binds to loopback by default and should remain behind Nginx.

Nginx has a dedicated low-rate limit for `/api/admin/login`. Direct public access to `/api/v1/auth/*` is denied; those Rust endpoints are reachable only by the local Next.js BFF. This is an edge control, not a replacement for a future distributed login-attempt policy.

## Important boundary

The session endpoints are the identity foundation for the Admin BFF. The BFF checks the request Origin and asks Rust to verify the CSRF token against the stored session digest before forwarding state-changing operations. The BFF attaches the validated administrator ID to resource CRUD calls so create/update/delete events can be attributed in the audit log. Password changes and session revocations are also CSRF-protected and audited. Existing resource CRUD and legacy admin overview still use the bootstrap Bearer token. Do not call those endpoints directly from browser JavaScript and do not enable the Admin UI until the server-side BFF validates the session before proxying requests.

This is a single-admin implementation. The database includes an actor role field for a future RBAC extension, but there is no user self-registration or multi-user role management.

## Production requirements

Keep the API behind Nginx and TLS. Restrict `/metrics` to the local collector or a private network. Add trusted-proxy IP handling before persisting client addresses. Rotate bootstrap credentials after moving operations to the session-based BFF.

## Session and audit operations

Failed login attempts are written as `auth.login_failed` audit events (username and user-agent metadata only; no password is recorded). Successful login, logout, password change, session revocation and resource create/update/delete events are also audited.

The Admin workspace displays active sessions and allows revoking other sessions; the current session is protected from accidental self-revocation. Changing the administrator password requires the current password and revokes every other active session. Resource create, update and delete operations are recorded as audit events with the resource ID/name metadata. Session metadata stores the user agent; client IP attribution is intentionally not enabled until trusted-proxy handling is configured.

## Lost-password recovery

There is deliberately no unauthenticated HTTP reset route. Operators with trusted host access can use the offline `admin-reset-password` binary to update the Argon2id hash, revoke all active sessions and record an audit event. Follow [the password recovery runbook](../operations/admin-password-recovery.md).
