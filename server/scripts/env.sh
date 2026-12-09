# Read by dev.sh, check.sh, contract.sh, proofs.sh. ONE configuration for the whole repo: the root .env and the
# root compose.yaml (ports are listed in RULES.md section 9). Starts PostgreSQL there and sets DATABASE_URL for cargo.
ROOT="$(cd .. && pwd)"   # callers cd into server/ first
if [ -f "$ROOT/.env" ]; then
  set -a
  . "$ROOT/.env"
  set +a
fi
: "${POSTGRES_PASSWORD:?Create .env first: copy .env.example (repo root) to .env}"
export POSTGRES_PASSWORD

${COMPOSE:-kiri compose} --project-directory "$ROOT" -f "$ROOT/compose.yaml" up -d --wait postgres

DATABASE_URL="${DATABASE_URL:-postgres://${POSTGRES_USER:-shop}:${POSTGRES_PASSWORD}@127.0.0.1:${POSTGRES_PORT:-5460}/${POSTGRES_DB:-shop}}"
export DATABASE_URL
# the server run by cargo listens where the containerised one would: API_PORT, as a browser sees it through nginx
export BIND_ADDR="${BIND_ADDR_DEV:-127.0.0.1:${API_PORT:-9100}}"
export PUBLIC_URL="${PUBLIC_URL:-http://localhost:${NGINX_PORT:-8088}/api}"
export ADMIN_ORIGIN="${ADMIN_ORIGIN:-http://localhost:${NGINX_PORT:-8088},http://localhost:3000}"
# the key the website sends: not a secret. On a developer's computer any value will do.
export PUBLISHABLE_KEY="${PUBLISHABLE_KEY:-pk_local_development}"
