# Backup and recovery

## Encrypted backup setup

Install PostgreSQL client tools, `age`, and (when using off-host storage) `rclone`. Create an age key pair and keep the private identity outside the server and outside this repository. Put only the public recipient in `/etc/lightweight-api/backup.env`.

1. Create the `lightweight-api` service account and ensure it can connect to PostgreSQL using a restricted backup role.
2. Create `/var/backups/lightweight-api` owned by the service account with mode 0700.
3. Copy `infrastructure/systemd/backup.env.example` to `/etc/lightweight-api/backup.env`; replace the database connection and age recipient.
4. Set file ownership to root and mode 0600. Do not commit this file.
5. For off-host copies, configure an rclone remote with a dedicated least-privilege credential, store its config at `/var/lib/lightweight-api/rclone.conf` owned by the `lightweight-api` service account with mode 0600 (OAuth remotes may need to refresh tokens), set `BACKUP_REMOTE` and `RCLONE_CONFIG`, and keep the remote encrypted at rest as an additional layer. The script refuses off-host upload unless age encryption is enabled.
6. Install `backup.service` and `backup.timer`; enable the timer and inspect its first run and logs.

The script validates the PostgreSQL custom-format dump before encryption, encrypts it with age, optionally uploads and checks the remote copy, and applies local retention. Plaintext backups are disabled unless explicitly enabled for a controlled local-only recovery case.

## Restore drill

Restore uses `pg_restore --exit-on-error --single-transaction` so a failed restore is rolled back instead of leaving a partially applied schema. Restore only into a separate staging database first:

```sh
export DATABASE_URL='postgres://restore_user:...@127.0.0.1:5432/lightweight_api_restore'
export AGE_IDENTITY=/secure/offline/path/backup-identity.txt
sudo -u lightweight-api env \
  DATABASE_URL='postgres://restore_user:REPLACE_ME@127.0.0.1:5432/lightweight_api_restore' \
  AGE_IDENTITY=/secure/path/readable-by-lightweight-api/backup-identity.txt \
  CONFIRM_RESTORE=YES \
  ./scripts/restore.sh /var/backups/lightweight-api/db-YYYYMMDDTHHMMSSZ.dump.age
```

Confirm schema migrations, row counts, application readiness and representative API reads in staging. Never run a restore against production without a maintenance window, a fresh pre-restore backup, and an explicit rollback plan.

## Recovery objectives

Choose and document the actual RPO/RTO for the deployment. Daily backups imply a potential recovery point gap approaching 24 hours; shorten the timer or use WAL archiving/PITR if the service requires a lower RPO. A successful upload is not proof of recoverability: perform and record periodic restore drills.
