#!/bin/sh
# The server straight from cargo (faster to change than the container): database, tables, then the server on API_PORT.
# The container of the same server uses the same port, so it is stopped first. Stop this with Ctrl+C.
set -eu
cd "$(dirname "$0")/.."
. scripts/env.sh
${COMPOSE:-kiri compose} --project-directory "$ROOT" -f "$ROOT/compose.yaml" stop api >/dev/null 2>&1 || true
cargo run --locked -- migrate
exec cargo run --locked
