# Authentication and access control

## Bootstrap Bearer token

`ADMIN_API_TOKEN` is a server-side secret used by the Next.js BFF to authenticate upstream requests to the private Rust Admin API. Generate at least 32 random bytes, store the token in a root-readable environment file, and never place it in frontend JavaScript, source control, URLs, logs, or browser local storage.

The public Rust API and private Admin API run on separate listeners:

- Public Rust API: `127.0.0.1:8080`
- Private Admin API: `127.0.0.1:8082`
- Nginx status endpoint: `127.0.0.1:8081`

The private Admin listener is hard-enforced to loopback at startup. It is not proxied by Nginx, and the public Nginx virtual hosts explicitly return 404 for `/internal/admin/*`. Only the server-side BFF should connect to port 8082.

## Single-administrator browser session

The Admin application uses a same-origin, server-side BFF session flow:

- The browser submits credentials to `POST /api/admin/login`. The Next.js BFF validates the request Origin and forwards credentials to `POST /internal/admin/v1/auth/login` on the private listener.
- Rust verifies the Argon2id password hash, creates an opaque session and a separate CSRF token, and returns HttpOnly session and readable CSRF cookies.
- `GET /api/admin/me` validates the session through `GET /internal/admin/v1/auth/me`.
- The BFF calls `POST /internal/admin/v1/auth/verify` to validate CSRF against the active session before forwarding state-changing operations.
- `POST /api/admin/logout` validates CSRF and forwards to `POST /internal/admin/v1/auth/logout`, which revokes the current session and expires both cookies.
- `POST /api/admin/password` forwards to `POST /internal/admin/v1/auth/password`. The backend verifies the current password, stores a new Argon2id hash and revokes all other sessions.
- `GET /api/admin/sessions` lists active sessions; `DELETE /api/admin/sessions/{id}` revokes another session.

The private Rust paths are not public API endpoints. Browser clients must use the same-origin `/api/admin/*` BFF routes and must never call port 8082 directly.

Provision the first administrator by setting `ADMIN_USERNAME` and `ADMIN_PASSWORD` when the service first starts after the administrator identity migration is applied. The password must be at least 12 characters. Provisioning runs only when the administrator table is empty; subsequent restarts do not overwrite the existing password.

The password is stored as an Argon2id password hash. Only SHA-256 digests of the opaque session identifier and CSRF token are stored in PostgreSQL. The session cookie is HttpOnly; the CSRF cookie is readable by the same-origin frontend so it can be sent in the `X-CSRF-Token` header.

Cookies use `SameSite=Lax`, an eight-hour lifetime and the `Secure` attribute by default. Keep `COOKIE_SECURE=true` behind HTTPS. Set it to false only for local HTTP development.

Nginx applies a dedicated low-rate limit to `/api/admin/login`. This is an edge-level per-IP control, not a distributed account lockout policy. Keep both Rust listeners and Next.js bound to loopback/private networking so Nginx and the BFF remain the public entry points.

## Authorization boundary

This is currently a single-administrator implementation, not a multi-user identity platform. The database has a role field for future RBAC, but no public registration, role-management API, tenant isolation, or multi-user permission matrix exists.

The BFF validates the session and CSRF token before forwarding state-changing operations. It attaches the validated administrator ID to resource CRUD calls so create/update/delete events can be attributed in the audit log. The private Rust Admin API independently requires the bootstrap Bearer token and a valid administrator session for resource and admin routes. All mutating resource/admin requests additionally validate the CSRF cookie/header pair against the active database session. Password and session-revocation handlers also perform their own session/CSRF validation.

## Production requirements

Keep the public API behind Nginx and TLS. Restrict `/metrics` to the local collector or a private network. Configure trusted-proxy handling before relying on client IP attribution. Rotate bootstrap credentials after moving administrative access to the session-based BFF.

## Session and audit operations

Failed login attempts are written as `auth.login_failed` audit events (username and user-agent metadata only; no password is recorded). Successful login, logout, password change, session revocation and resource create/update/delete events are also audited.

The Admin workspace displays active sessions and allows revoking other sessions; the current session is protected from accidental self-revocation. Changing the administrator password requires the current password and revokes every other active session. Resource create, update and delete operations are recorded as audit events with the resource ID/name metadata. Session metadata stores the user agent; client IP attribution is intentionally not enabled until trusted-proxy handling is configured.

## Lost-password recovery

There is deliberately no unauthenticated HTTP reset route. Operators with trusted host access can use the offline `admin-reset-password` binary to update the Argon2id hash, revoke all active sessions and record an audit event. Follow [the password recovery runbook](../operations/admin-password-recovery.md).

## Managed Melolo service API keys

Manage client credentials in **Admin → API Security**. The administrator can switch API-key enforcement for the public Melolo service routes on or off and create, disable, rotate, or revoke individual keys. This policy currently applies to the nine `/api/v1/melolo/*` routes only; health, readiness and metrics are separate operational endpoints. It does not weaken the private Admin API, its Bearer secret, administrator session, or CSRF checks.

When key enforcement is enabled, send the generated credential as:

```http
Authorization: Bearer lapi_YOUR_GENERATED_KEY
```

The backend stores only a SHA-256 digest of each generated key. The full secret is returned only when a key is created or rotated; copy it at that time because it cannot be retrieved later. Disabled and revoked managed keys are rejected. Revocation is permanent.

For compatibility during migration, the existing server-side `ADMIN_API_TOKEN` is still accepted by the Melolo service routes while key enforcement is enabled. Treat it as a legacy master credential and keep it server-side; rotate it out after clients have moved to managed keys. Turning Melolo service key enforcement off bypasses managed-key checks for those nine Melolo routes only. It does not disable authentication on private Admin routes.
