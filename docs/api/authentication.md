# Authentication and access control

## Current API bootstrap token

The existing `ADMIN_API_TOKEN` protects resource CRUD and the legacy admin overview endpoint. Generate at least 32 random bytes, store the token in a root-readable environment file, and never place it in frontend JavaScript, source control, URLs, logs, or browser local storage.

## Single administrator session API

A separate browser-session flow is being introduced for the internal Admin application:

- `POST /api/v1/auth/login` accepts a username and password.
- `GET /api/v1/auth/me` validates the opaque session cookie and returns the administrator identity.
- `POST /api/v1/auth/verify-csrf` verifies the CSRF token against the active session record.
- `POST /api/v1/auth/logout` revokes the current session and expires both cookies.

Provision the first administrator by setting `ADMIN_USERNAME` and `ADMIN_PASSWORD` when the service first starts after migration `0002_admin_identity.sql` is applied. The password must be at least 12 characters. Provisioning runs only when the administrator table is empty; subsequent restarts do not overwrite the existing password.

The password is stored as an Argon2id password hash. The API generates an opaque session identifier and a separate CSRF token. Only SHA-256 digests of those values are stored in PostgreSQL. The session cookie is HttpOnly; the CSRF cookie is readable by the same-origin frontend so it can be sent in the `X-CSRF-Token` header for logout.

Cookies use `SameSite=Lax`, an eight-hour lifetime and the `Secure` attribute by default. Keep `COOKIE_SECURE=true` behind HTTPS. Set it to false only for local HTTP development. The API binds to loopback by default and should remain behind Nginx.

Nginx has a dedicated low-rate limit for the login endpoint. This is an edge control, not a replacement for a future distributed login-attempt policy.

## Important boundary

The session endpoints are the identity foundation for the Admin BFF. The BFF checks the request Origin and asks Rust to verify the CSRF token against the stored session digest before forwarding state-changing resource operations. Existing resource CRUD and legacy admin overview still use the bootstrap Bearer token. Do not call those endpoints directly from browser JavaScript and do not enable the Admin UI until the server-side BFF validates the session before proxying requests.

This is a single-admin implementation. The database includes an actor role field for a future RBAC extension, but there is no user self-registration or multi-user role management.

## Production requirements

Keep the API behind Nginx and TLS. Restrict `/metrics` to the local collector or a private network. Add trusted-proxy IP handling before persisting client addresses. Rotate bootstrap credentials after moving operations to the session-based BFF.
