#!/usr/bin/env bash
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL must be set}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if ! command -v sqlx >/dev/null 2>&1; then
  echo "Install sqlx-cli with PostgreSQL support, or start the API to apply embedded migrations." >&2
  exit 2
fi
sqlx migrate run --source "$ROOT/database/migrations"
