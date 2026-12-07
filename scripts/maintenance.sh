#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
bash "$ROOT/scripts/health.sh"
if command -v systemctl >/dev/null 2>&1; then
  systemctl is-active --quiet api.service
fi
