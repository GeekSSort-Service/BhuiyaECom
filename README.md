# BhuiyaECom

Single-vendor e-commerce, one Next.js app (monolith): storefront, admin and API in the same project.

| Part | Where |
| --- | --- |
| Storefront | `src/app/(shop)` |
| Admin screens (React, hash-routed, copied from `rust-shop-plan/admin`) | `src/admin`, served at `/admin` |
| API | `src/app/api` (`/api/admin/*` answers 501 until each endpoint is built) |
| Database code | `src/server/db.ts`, migrations in `db/migrations` (copied from `rust-shop-plan`) |
| Infra configs | `infra/` (nginx, OpenTelemetry collector, Prometheus, Grafana) |

## Run it

```sh
cp .env.example .env        # then change the passwords
pnpm install
pnpm infra:up               # PostgreSQL, Redis, nginx, collector, Jaeger, Prometheus, Grafana (Kiri)
pnpm db:migrate
pnpm dev                    # app on :3000
```

Open the shop through nginx: <http://localhost:8088> (admin: `/admin`).

| Service | URL |
| --- | --- |
| nginx → app | http://localhost:8088 |
| Grafana (dashboard "Shop overview") | http://localhost:3010 |
| Jaeger (traces) | http://localhost:16690 |
| Prometheus | http://localhost:9095 |
| PostgreSQL / Redis | localhost:5460 / localhost:6390 |

The app in a container too (nginx then points at it): set `APP_UPSTREAM=app:3000` in `.env`, then `pnpm app:up`.

API docs: set `API_DOCS=true` in `.env`, then open <http://localhost:8088/api/docs> (the admin API contract, `docs/openapi/admin.json`).

Checks: `pnpm check` (typecheck, admin tests, build). `/api/health` is liveness, `/api/ready` checks PostgreSQL and Redis.

## Telemetry

App → OpenTelemetry collector (`:4328`) → traces to Jaeger, metrics to Prometheus (OTLP receiver). Postgres, Redis and nginx
are scraped through their exporters. Request latency per route is in the Jaeger traces; the Grafana dashboard shows nginx
request rate, Node runtime, DB query time and pool, PostgreSQL and Redis.
