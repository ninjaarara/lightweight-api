# Backup and restore operations

The systemd timer invokes `scripts/backup.sh` daily. Configure `/etc/lightweight-api/backup.env` with a protected `DATABASE_URL` and optional `BACKUP_DIR`. Create the destination directory and assign it to the `lightweight-api` service account before enabling the timer. The script retains local dumps for 14 days.

A local backup is not disaster recovery. Copy encrypted backups off-host, restrict access, monitor backup failures, and periodically test restore to a separate database. Use `bash scripts/restore.sh /path/to/db.dump` only after verifying the target database and obtaining an explicit maintenance window.
