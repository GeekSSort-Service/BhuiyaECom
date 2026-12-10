# CLAUDE.md: BhuiyaECom

**Read `RULES.md` first** (binding rules and the owner's decisions), then this file, then `PLAN.md`.

<!-- team-rules:start -->
## Team rules (GeekSSort)
Before any git, branch, commit, pull request, issue or project board action, read and follow:
- @GIT_RULES.md
- @TEAM_BOARD.md
<!-- team-rules:end -->

Single-vendor **grocery** e-commerce for **Papua New Guinea** (kina; owner decision 2026-12-09, see RULES.md 1b: the code still assumes Bangladesh until converted). One repo: Next.js storefront + admin screens, and the **Rust server** (`server/`, API + migrations) copied from rust-shop-plan. The storefront should have the same UI/UX layout as shwapno.com, with our own branding and assets.
The stack and why each package is here: `PACKAGES.md`. Read `PLAN.md` before building: it has the milestones, schema changes and open questions. Work in this folder; do not create
another project folder.

## Stack
Next.js 16 (App Router, Turbopack) · React 19 · TypeScript 5.9 · Tailwind 4 · pnpm 12 · PostgreSQL 17 · Redis 8 · nginx ·
OpenTelemetry collector → Jaeger (traces) + Prometheus (metrics) → Grafana. All services run under **Kiri** (docker-compatible:
`kiri compose ...`), not Docker.

## Commands (always `pnpm <name>` from the repo root; ports table: RULES.md section 9)
```sh
pnpm infra:up        # core: PostgreSQL, Redis, Rust server (runs migrations first), nginx (kiri compose; set COMPOSE=docker compose to use Docker)
pnpm infra:obs       # adds monitoring (profile obs): collector, Jaeger, Prometheus, Grafana, exporters
pnpm infra:down      # stop it   (infra:ps, infra:logs: status, logs)
pnpm db:migrate      # re-run server/migrations through the Rust image
pnpm dev             # Next.js on :3000; open the site through nginx: http://localhost:8088
pnpm server:dev      # the Rust server from cargo instead of the container (same port 9100; stops the container)
pnpm server:staff staff-add <email> <owner|cashier> <name>   # create a login (shown once)
pnpm check           # tsc + vitest + next build   <- Next.js work (the required check before "done" is pnpm check:all)
pnpm server:check    # cargo fmt, clippy, tests for server/            <- before saying "done" on Rust work
pnpm check:all       # both
pnpm server:test     # cargo test against a throwaway PostgreSQL (:5478); extra args go to cargo test
pnpm backup / pnpm restore <time>   # database + pictures into backups/ (git-ignored)
pnpm app:up          # whole stack incl. the Next.js app in a container (set APP_UPSTREAM=app:3000 in .env first)
                     # pnpm test            # unit tests only (fast)   pnpm test:watch    # same, re-runs on change
pnpm storybook       # the component workshop on :6006 (every component and state; Storybook 11, telemetry off)
pnpm test:stories    # every story as a real-browser test, axe-clean (needs Chromium; no stack needed)
pnpm test:db         # JS tests on a fresh shop_test database (needs pnpm infra:up)
pnpm test:api        # HTTP tests of the whole API, no browser (e2e/api/; needs pnpm infra:up and the owner login in .env.dev-owner)
pnpm test:e2e        # Playwright through nginx, desktop + phone (needs pnpm infra:up and pnpm dev)
pnpm test:load       # k6 smoke: 2 visitors, 20 s, fails on errors or slow p95
```
Ports (all 127.0.0.1): nginx 8088 (the site), app 3000, Rust API 9100, PostgreSQL 5460, Redis 6390, Grafana 3010, Jaeger 16690,
Prometheus 9095, OTLP 4327/4328. Compose project name: `bhuiyaecom`. One `.env` and one `compose.yaml` at the root; `server/` has none.
Endpoints: `/api/health` (liveness), `/api/ready` (Postgres, asked through the Rust server, + Redis), `/api/docs` (Scalar; only when `API_DOCS=true`).

## Agent tools for this repo (project config, committed)
- **Chrome DevTools MCP** (`.mcp.json`, pinned `chrome-devtools-mcp@1.15.0`): drives a separate Chrome (own profile in `~/.cache/chrome-devtools-mcp/`, not your everyday browser)
  with 33 tools: console and network, DOM/CSS, screenshots, device emulation, performance traces, `lighthouse_audit`. Use it to look at the running site (`http://localhost:8088`) when
  debugging the UI or measuring speed; it complements Playwright (`pnpm test:e2e`), it does not replace it. **Usage statistics and the Google CrUX lookup are switched off** in
  the config (they are on by default); keep it so. It exposes whatever is open in that browser to the agent: do not sign in to personal accounts there. Claude Code asks to approve a
  project MCP server on first use.
- **modern-web-guidance** (Google Chrome plugin, enabled in `.claude/settings.json`): before writing HTML, CSS or browser JavaScript, the agent loads the matching guide
  (dialogs, forms, accessibility, view transitions, Core Web Vitals, images...). It is the reference for the storefront's front-end code.

## Layout
- `src/app/(shop)` storefront (own root layout + `globals.css`; currently a placeholder) · `src/app/admin` admin mount (own root layout)
  · `src/app/api` route handlers.
- `src/admin` = copy of the React admin from `~/Desktop/OfficeWork/rust-shop-plan/admin` (hash-routed SPA at `/admin`,
  client-only, `ssr:false`). Adapted: API base is `NEXT_PUBLIC_API_URL ?? "/api"`; `@/` imports became `@/admin/...`; the Bangla
  files are listed in `src/admin/lang/bn/index.ts` (no `import.meta.glob`); service worker is `public/admin/sw.js`, scope `/admin`.
- `server/` = the Rust server (axum, sqlx): `server/src/{http,db,domain,jobs,couriers}`, `server/tests`, `server/migrations`, `server/spec` (behaviour per area), `server/docs`. nginx sends `/api/*` to it (prefix dropped), so the admin screens call `/api/admin/...` and the storefront `/api/store/...`. Shapes: `src/admin/api-types.ts`, `docs/openapi/admin.json`, `server/openapi/store-phase1.yaml`. Create staff: `pnpm server:staff staff-add <email> <owner|cashier> <name>`.
- `server/migrations` = 33 SQL files (0001..0036, gaps at 0018/0021/0025). **Never edit them**; new ones start at 0037 (Rust owns migrations).
- `src/server` redis, env, api-docs (no database login: the Rust server owns the database) · `src/instrumentation*.ts` OpenTelemetry · `infra/` nginx, otel, prometheus, grafana configs.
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
- Git: `GeekSSort-Service/BhuiyaECom` (public); hooks on (`git config core.hooksPath .githooks`: the pre-push hook refuses dev, staging and main).

## Working preferences (from the owner)
- Use the strongest model (Opus, high effort) for **planning**; this plan came from that.
- **Components live in Storybook**: a storefront component is not done until it has a `*.stories.tsx` next to it with a story per state (CSF 4, `src/shop/ui/Button.stories.tsx` is the pattern) and `pnpm test:stories` passes (a11y violations fail a story). The old `/design/components` gallery is gone.
- **TDD**: failing test first, then code, then refactor (RULES.md section 6). Verify by running: say what you ran and saw; say what you did not run.
