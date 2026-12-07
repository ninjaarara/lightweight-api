# Backup and restore operations

The systemd timer invokes `scripts/backup.sh` daily. Configure `/etc/lightweight-api/backup.env` with a protected `DATABASE_URL` and optional `BACKUP_DIR`; ensure the `lightweight-api` service account can write the destination. The script retains local dumps for 14 days.

A local backup is not disaster recovery. Copy encrypted backups off-host, restrict access, monitor backup failures, and periodically test restore to a separate database. Use `scripts/restore.sh /path/to/db.dump` only after verifying the target database and obtaining an explicit maintenance window.
