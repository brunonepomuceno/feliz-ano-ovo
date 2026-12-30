#!/usr/bin/env bash
set -u

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

"$ROOT_DIR/stop.sh"
sleep 0.3

echo "[restart.sh] Reiniciando via start.sh..."
exec "$ROOT_DIR/start.sh" "$@"
