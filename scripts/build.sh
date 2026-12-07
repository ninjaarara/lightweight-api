#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cargo build --manifest-path "$ROOT/backend/Cargo.toml" --release
if command -v npm >/dev/null 2>&1; then
  (cd "$ROOT/frontend" && npm install && npm run build)
fi
