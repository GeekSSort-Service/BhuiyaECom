#!/bin/sh
# For development only: puts one made-up order on the order desk. The server must be running (pnpm infra:up, or pnpm server:dev).
set -eu
cd "$(dirname "$0")/.."
if [ -f ../.env ]; then
  set -a
  . ../.env
  set +a
fi
exec python3 -I scripts/sample_order.py "http://127.0.0.1:${API_PORT:-9100}" "${PUBLISHABLE_KEY:-pk_local_development}"
