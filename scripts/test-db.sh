#!/bin/sh
# `pnpm test:db`: JavaScript tests that need PostgreSQL. Makes a fresh database `shop_test` in the dev PostgreSQL container,
# builds its tables with the Rust migrations (the same ones production uses), runs the `db` tests, then drops it.
# The shop's own database (`shop`) is never touched. Extra arguments go to vitest:  pnpm test:db -- tests/db/schema.test.ts
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] && { set -a; . ./.env; set +a; }
: "${POSTGRES_PASSWORD:?Create .env first: copy .env.example to .env}"
USER_="${POSTGRES_USER:-shop}"
TEST_DB="${POSTGRES_DB:-shop}_test"
compose="${COMPOSE:-kiri compose}"

$compose up -d --wait postgres >/dev/null
psql_() { $compose exec -T postgres psql -U "$USER_" -d postgres -v ON_ERROR_STOP=1 -qc "$1"; }
cleanup() { psql_ "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE)" >/dev/null 2>&1 || true; }
trap cleanup EXIT

cleanup
psql_ "CREATE DATABASE $TEST_DB"
$compose run --rm -T -e "DATABASE_URL=postgres://$USER_:$POSTGRES_PASSWORD@postgres:5432/$TEST_DB" migrate >/dev/null

export TEST_DATABASE_URL="postgres://$USER_:$POSTGRES_PASSWORD@127.0.0.1:${POSTGRES_PORT:-5460}/$TEST_DB"
pnpm exec vitest run --project db "$@"
