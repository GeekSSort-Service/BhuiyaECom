# BhuiyaECom

Single-vendor grocery e-commerce for Papua New Guinea. One repo: a Next.js storefront and admin screens, and a Rust server (`server/`) with the API and migrations.

| Part | Where |
| --- | --- |
| Storefront | `src/app/(shop)` |
| Admin screens (React, hash-routed, copied from `rust-shop-plan/admin`) | `src/admin`, served at `/admin` |
| API (Rust: admin + store, migrations) | `server/`; nginx sends `/api/*` to it. Next.js keeps `/api/health`, `/api/ready`, `/api/docs` |
| Migrations | `server/migrations` (sqlx, run with `pnpm db:migrate`) |
| Infra configs | `infra/` (nginx, OpenTelemetry collector, Prometheus, Grafana) |

## Run it

```sh
cp .env.example .env        # then change the passwords
pnpm install
pnpm infra:up               # core: PostgreSQL, Redis, Rust server, nginx (Kiri; the first run builds the Rust image: several minutes)
pnpm infra:obs              # optional: monitoring (collector, Jaeger, Prometheus, Grafana, exporters; needs GRAFANA_PASSWORD in .env)
pnpm db:migrate             # (infra:up already runs the migrations; this re-runs them)
pnpm dev                    # app on :3000
```

Open the shop through nginx: <http://localhost:8088> (admin: `/admin`).

| Service | URL |
| --- | --- |
| The site (nginx → app, and `/api/*` → Rust server) | http://localhost:8088 |
| Rust API directly (debugging) | http://localhost:9100/health |
| Grafana (dashboard "Shop overview"; after `pnpm infra:obs`) | http://localhost:3010 |
| Jaeger (traces; after `pnpm infra:obs`) | http://localhost:16690 |
| Prometheus | http://localhost:9095 |
| PostgreSQL / Redis | localhost:5460 / localhost:6390 |

The app in a container too (nginx then points at it): set `APP_UPSTREAM=app:3000` in `.env`, then `pnpm app:up`.

API docs: set `API_DOCS=true` in `.env`, then open <http://localhost:8088/api/docs> (the admin API contract, `docs/openapi/admin.json`).

First login: `pnpm server:staff staff-add you@example.com owner "Your Name"` (the password is shown once).

Checks: `pnpm check` (typecheck, admin tests, build), `pnpm server:check` (Rust fmt, clippy, tests), `pnpm check:all` (both). Ports and command naming rules: `RULES.md` section 9. `/api/health` is liveness, `/api/ready` checks PostgreSQL and Redis.

## Telemetry

App → OpenTelemetry collector (`:4328`) → traces to Jaeger, metrics to Prometheus (OTLP receiver). Postgres, Redis and nginx
are scraped through their exporters. Request latency per route is in the Jaeger traces; the Grafana dashboard shows nginx
request rate, Node runtime, DB query time and pool, PostgreSQL and Redis.

## Stack
What we use, why, and where: [`PACKAGES.md`](PACKAGES.md).
