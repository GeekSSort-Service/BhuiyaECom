#!/bin/sh
# Runs `cargo test` against a throwaway PostgreSQL on kiri (port 5478), then removes it. Your shop's own database is not
# used or touched. Anything after the name goes to cargo test:   scripts/test.sh --test order_search_index
set -eu
cd "$(dirname "$0")/.."

NAME=gc-test-db
PORT="${TEST_DB_PORT:-5478}"   # listed in RULES.md section 9

kiri rm -f "$NAME" >/dev/null 2>&1 || true
kiri run -d --name "$NAME" -e POSTGRES_PASSWORD=throwaway -p "127.0.0.1:$PORT:5432" postgres:17.12-trixie >/dev/null
trap 'kiri rm -f "$NAME" >/dev/null 2>&1 || true' EXIT

# PostgreSQL restarts once while it sets itself up, so wait until it answers twice in a row
ready=0
tries=0
while [ "$ready" -lt 2 ]; do
  tries=$((tries + 1))
  if [ "$tries" -gt 60 ]; then
    echo "The test database did not start." >&2
    exit 1
  fi
  if kiri exec "$NAME" psql -U postgres -c 'select 1' >/dev/null 2>&1; then
    ready=$((ready + 1))
  else
    ready=0
  fi
  sleep 1
done

DATABASE_URL="postgres://postgres:throwaway@127.0.0.1:$PORT/postgres"
export DATABASE_URL
# the key the website sends: not a secret. On a developer's computer any value will do.
export PUBLISHABLE_KEY="${PUBLISHABLE_KEY:-pk_local_development}"

cargo test "$@"
