#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/health.sh"
if command -v journalctl >/dev/null 2>&1; then
  systemctl is-active --quiet api.service
fi
