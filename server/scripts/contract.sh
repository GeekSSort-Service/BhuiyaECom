#!/bin/sh
# Starts a server on a new, empty database, goes through a whole shopping trip, and compares every answer with
# openapi/store-phase1.yaml. Needs python3 and ruby (both come with the Mac or Homebrew).
set -eu
cd "$(dirname "$0")/.."
. scripts/env.sh

work=$(mktemp -d)
database="contract_check_$$"
psql_() { ${COMPOSE:-kiri compose} --project-directory "$ROOT" -f "$ROOT/compose.yaml" exec -T postgres psql -U "${POSTGRES_USER:-shop}" -d "${POSTGRES_DB:-shop}" -v ON_ERROR_STOP=1 -qc "$1"; }
cleanup() {
  if [ -n "${server:-}" ]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  psql_ "DROP DATABASE IF EXISTS $database WITH (FORCE)" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

cargo build --locked --quiet
psql_ "CREATE DATABASE $database"
export DATABASE_URL="${DATABASE_URL%/*}/$database"
export BIND_ADDR=127.0.0.1:9111 PUBLIC_URL=http://127.0.0.1:9111 UPLOAD_DIR="$work/uploads" PUBLISHABLE_KEY=pk_contract
target/debug/geekcommerce migrate >/dev/null
target/debug/geekcommerce >"$work/server.log" 2>&1 &
server=$!
curl -s -o /dev/null --retry 30 --retry-delay 1 --retry-connrefused http://127.0.0.1:9111/health
python3 -I scripts/contract/drive.py http://127.0.0.1:9111 "$PWD/target/debug/geekcommerce" "$work/answers.json"
ruby scripts/contract/conform.rb openapi/store-phase1.yaml "$work/answers.json"
