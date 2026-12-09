# CLAUDE.md: BhuiyaECom

**Read `RULES.md` first** (binding rules and the owner's decisions), then this file, then `PLAN.md`.

<!-- team-rules:start -->
## Team rules (GeekSSort)
Before any git, branch, commit, pull request, issue or project board action, read and follow:
- @GIT_RULES.md
- @TEAM_BOARD.md
<!-- team-rules:end -->

Single-vendor **grocery** e-commerce for Bangladesh (BDT, cash on delivery first). One Next.js monolith: storefront, admin and API
in one project. The storefront should have the same UI/UX layout as shwapno.com, with our own branding and assets.
Read `PLAN.md` before building: it has the milestones, schema changes and open questions. Work in this folder; do not create
another project folder.

## Stack
Next.js 16 (App Router, Turbopack) · React 19 · TypeScript 5.9 · Tailwind 4 · pnpm 12 · PostgreSQL 17 · Redis 8 · nginx ·
OpenTelemetry collector → Jaeger (traces) + Prometheus (metrics) → Grafana. All services run under **Kiri** (docker-compatible:
`kiri compose ...`), not Docker.

## Commands
```sh
pnpm infra:up        # start PostgreSQL, Redis, nginx, collector, Jaeger, Prometheus, Grafana, exporters (kiri compose)
pnpm db:migrate      # apply db/migrations (reads .env)
pnpm dev             # app on :3000; open it through nginx: http://localhost:8088
pnpm check           # tsc + vitest (250 admin tests) + next build   <- run before saying "done"
pnpm app:up          # whole stack incl. the app in a container (set APP_UPSTREAM=app:3000 in .env first)
pnpm infra:down
```
Ports (all 127.0.0.1; chosen to avoid other projects' containers on this machine): nginx 8088, app 3000, Grafana 3010,
Jaeger 16690, Prometheus 9095, PostgreSQL 5460, Redis 6390, OTLP 4327/4328. Compose project name: `bhuiyaecom`.
Endpoints: `/api/health` (liveness), `/api/ready` (Postgres + Redis), `/api/docs` (Scalar; only when `API_DOCS=true`).

## Layout
- `src/app/(shop)` storefront (own root layout + `globals.css`; currently a placeholder) · `src/app/admin` admin mount (own root layout)
  · `src/app/api` route handlers.
- `src/admin` = copy of the React admin from `~/Desktop/OfficeWork/rust-shop-plan/admin` (hash-routed SPA at `/admin`,
  client-only, `ssr:false`). Adapted: API base is `NEXT_PUBLIC_API_URL ?? "/api"`; `@/` imports became `@/admin/...`; the Bangla
  files are listed in `src/admin/lang/bn/index.ts` (no `import.meta.glob`); service worker is `public/admin/sw.js`, scope `/admin`.
- `/api/admin/[...path]` is a catch-all that answers `501 {"message":"Not built yet: ..."}`. Each real endpoint is its own route
  file next to it (more specific routes win). Request/response shapes: `src/admin/api-types.ts`, `docs/openapi/admin.json`.
- `db/migrations` = 33 SQL files copied from the Rust plan (0001..0036, gaps at 0018/0021/0025). **Never edit them**; new ones start at 0037.
- `src/server` db pool, redis, env, api-docs · `src/instrumentation*.ts` OpenTelemetry · `infra/` nginx, otel, prometheus, grafana configs.
- Business rules and old endpoint specs: `~/Desktop/OfficeWork/rust-shop-plan/spec/01..08` (outside this repo; read the relevant file before building an endpoint).

## Rules
The single source is `RULES.md` (code, database, frontend, testing, ops, privacy). Not repeated here so the two cannot drift apart.

## Gotchas
- `cat` is aliased to `bat` in this machine's shell and its cache is broken: use `command cat`, or the Read/Write tools (heredocs
  via `cat >` write empty files).
- pnpm 12 blocks install scripts: approvals live in `pnpm-workspace.yaml` (`allowBuilds`), not in package.json.
- After changing `.env`, restart `pnpm dev`. Changing the compose project name makes new containers/volumes.
- `getPool()` / `getRedis()` connect lazily: never read env or connect at import time (`next build` in the Docker image has no `.env`).
- Never import `server-only` modules from client components; admin code is client-only.
- The slim Node image has no wget/curl: container healthchecks use `node -e fetch(...)`.
- The repo is not a git repo yet (no `git init` was asked for).

## Working preferences (from the owner)
- Use the strongest model (Opus, high effort) for **planning**; this plan came from that.
- Verify by running: say what you ran and saw; say what you did not run.
