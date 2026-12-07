# PostgreSQL deployment

Create a dedicated database and least-privilege login role. Set `DATABASE_URL` only in the protected service environment file. Run migrations as part of application startup; the service role therefore needs the required schema migration permissions. For stricter separation, run migrations as a deployment role and remove DDL privileges from the runtime role.

Include `infrastructure/postgresql/tuning.conf` from the server configuration only after checking available RAM and workload. The values are a conservative starting point, not universal recommendations. Keep PostgreSQL bound to localhost or a private network and configure authenticated backups.
