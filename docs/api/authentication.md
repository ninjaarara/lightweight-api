# Authentication and access control

The current starter uses one static Bearer token from `ADMIN_API_TOKEN` to protect all resource CRUD and admin overview endpoints. Generate at least 32 random bytes, store the token in a root-readable environment file, and never place it in frontend JavaScript, source control, URLs, logs, or browser local storage.

This is a bootstrap mechanism, not a multi-user identity system. Before public production use, replace it with per-user identities, password hashing or an external OIDC provider, short-lived signed sessions/tokens, role-based authorization, token rotation and audit trails. Add CSRF protection if cookie sessions are introduced.

The API binds to loopback by default. Keep it behind Nginx and TLS. Restrict `/metrics` to the local collector or a private network.
