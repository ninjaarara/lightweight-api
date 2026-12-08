#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${1:?Usage: CONFIRM_RESTORE=YES restore.sh BACKUP.dump[.age]}"
if [[ "${CONFIRM_RESTORE:-}" != "YES" ]]; then
  echo "Refusing destructive restore. Set CONFIRM_RESTORE=YES after verifying the target database." >&2
  exit 1
fi

INPUT="$1"
TEMP=""
trap '[[ -z "$TEMP" ]] || rm -f "$TEMP"' EXIT

if [[ "$INPUT" == *.age ]]; then
  : "${AGE_IDENTITY:?AGE_IDENTITY must point to the age identity file}"
  command -v age >/dev/null || { echo "age is required to decrypt this backup" >&2; exit 1; }
  TEMP="$(mktemp)"
  chmod 600 "$TEMP"
  age --decrypt --identity "$AGE_IDENTITY" --output "$TEMP" "$INPUT"
  INPUT="$TEMP"
fi

pg_restore --list "$INPUT" >/dev/null
echo "Restoring into the configured database. This operation may replace existing objects."
pg_restore --exit-on-error --single-transaction --clean --if-exists --no-owner --dbname="$DATABASE_URL" "$INPUT"
