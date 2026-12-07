#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/lightweight-api}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
REMOTE="${BACKUP_REMOTE:-}"
if [[ -n "$REMOTE" && -z "${AGE_RECIPIENT:-}" ]]; then
  echo "Off-host backups require AGE_RECIPIENT; refusing to upload plaintext database data." >&2
  exit 1
fi

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RAW="$BACKUP_DIR/db-$STAMP.dump"
KEEP_RAW=false
trap 'if [[ "$KEEP_RAW" != "true" ]]; then rm -f "$RAW"; fi' EXIT

pg_dump --format=custom --no-owner "$DATABASE_URL" > "$RAW"
pg_restore --list "$RAW" >/dev/null

if [[ -n "${AGE_RECIPIENT:-}" ]]; then
  command -v age >/dev/null || { echo "age is required when AGE_RECIPIENT is configured" >&2; exit 1; }
  age --recipient "$AGE_RECIPIENT" --output "$RAW.age" "$RAW"
  rm -f "$RAW"
  OUTPUT="$RAW.age"
elif [[ "${BACKUP_ALLOW_PLAINTEXT:-false}" == "true" ]]; then
  echo "WARNING: creating an unencrypted database backup" >&2
  OUTPUT="$RAW"
  KEEP_RAW=true
else
  echo "Set AGE_RECIPIENT for encrypted backups, or explicitly set BACKUP_ALLOW_PLAINTEXT=true for a controlled local-only backup." >&2
  exit 1
fi

if [[ -n "$REMOTE" ]]; then
  command -v rclone >/dev/null || { echo "rclone is required when BACKUP_REMOTE is configured" >&2; exit 1; }
  REMOTE_FILE="${REMOTE%/}/$(basename "$OUTPUT")"
  rclone copyto "$OUTPUT" "$REMOTE_FILE" --immutable
  rclone check "$OUTPUT" "$REMOTE_FILE"
fi

find "$BACKUP_DIR" -type f \( -name 'db-*.dump' -o -name 'db-*.dump.age' \) -mtime "+$RETENTION_DAYS" -delete
echo "Backup completed: $OUTPUT"
