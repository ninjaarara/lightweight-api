# Administrator password recovery

The Admin UI supports authenticated password changes. If the administrator has lost the current password, use the offline reset binary from a trusted server shell; there is intentionally no unauthenticated HTTP password-reset endpoint.

1. Confirm the database backup is current and access the host through a trusted management path.
2. Use a protected environment file readable only by the operator account. Set `DATABASE_URL`, `ADMIN_USERNAME`, and the new `ADMIN_PASSWORD` (12-1024 characters).
3. Run:

```sh
set -a
. /etc/lightweight-api/admin-reset.env
set +a
cargo run --manifest-path /opt/lightweight-api/backend/Cargo.toml --bin admin-reset-password
unset ADMIN_PASSWORD
```

4. The command updates the Argon2id password hash, revokes all active administrator sessions and records an `auth.password_reset` audit event in one database transaction.
5. Sign in again through `/admin/login/`, then remove the temporary reset environment file and rotate any credentials that may have been exposed.

Do not pass the password as a command-line argument or commit the reset environment file. This recovery command is an operator action and should not be exposed through the public API.
