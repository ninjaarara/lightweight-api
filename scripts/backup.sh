#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must be set}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/lightweight-api}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
pg_dump --format=custom "$DATABASE_URL" > "$BACKUP_DIR/db-$STAMP.dump"
find "$BACKUP_DIR" -type f -name 'db-*.dump' -mtime +14 -delete
