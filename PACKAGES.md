# PACKAGES.md: the stack, and why each piece is here

What we use, what it gives us, and where it is used. Read this before adding or replacing anything.
Versions are the ones in `package.json`, `pnpm-lock.yaml`, `server/Cargo.toml` and `compose.yaml`; those files win if this one drifts.
Rules for adding a package are in section 8. The shop is for Papua New Guinea (`RULES.md` section 1b); some packages and services below, such as the courier and SMS code, were built for Bangladesh and are pending replacement. Ports and commands: `RULES.md` section 9.

## 1. The picture

```
 Browser
   |
 nginx :8088  ──  /api/*  ──►  Rust server (axum + sqlx)  ──►  PostgreSQL 17
   |                              |   (admin + store API,         (all shop data,
   |  everything else             |    migrations, jobs,           carts, orders, stock)
   ▼                              |    couriers, SMS)
 Next.js app (React 19)           └────────────►  Redis 8 (Next.js only: cache, OTP planned; the Rust server uses PostgreSQL only)
   storefront + /admin screens
   |
 OpenTelemetry ─► Collector ─► Jaeger (traces) + Prometheus (metrics) ─► Grafana (dashboards)
```

| Layer | Choice | One-line reason |
|---|---|---|
| Storefront and admin screens | Next.js 16, React 19, TypeScript, Tailwind 4 | server-rendered pages for SEO and speed; one language on the screen side |
| API and business rules | Rust (axum, sqlx) | already built and tested (51k lines, 700+ tests); money and stock rules the compiler helps protect |
| Data | PostgreSQL 17, Redis 8 | one source of truth for orders and stock; Redis only for throw-away data |
| Front door | nginx | one public address, rate limits, caching of built files |
| Visibility | OpenTelemetry, Jaeger, Prometheus, Grafana | see slow requests and failing parts before customers tell us |
| Runtime and builds | Kiri (docker-compatible), pnpm, Node 24, Rust 1.100.1 | repeatable on a laptop; the Contabo VPS is to be confirmed (see Kiri below) |

## 2. Tooling and runtimes

| Tool | Version | What for | Why this one |
|---|---|---|---|
| **Node.js** | 24 or newer (`engines`) | runs Next.js, builds, tests | current long-term line; needed by Next 16 |
| **pnpm** | 12.26 | installs JavaScript packages, runs every script | fast, one copy of each package on disk, strict about what a package may import. Install scripts must be approved by name in `pnpm-workspace.yaml` (`allowBuilds`), which stops a dependency from running code on install |
| **TypeScript** | 5.9.3 (pinned) | types for all Next.js and admin code | catches wrong shapes before they run; the admin API types are generated from the server's own description |
| **Rust** | 1.100.1 (`server/rust-toolchain.toml`) | the API server | safe memory, no `null`, exact integer money; the code is already written |
| **Kiri** | docker-compatible CLI | runs every container (`kiri compose ...`) on this Mac | the owner's choice instead of Docker; same compose file format. On the VPS it is unverified: plain Docker Compose should work (`COMPOSE="docker compose"`, PLAN E.9) |
| **vitest** | 5.1 | JavaScript tests (the admin's and the app's unit tests) | fast, TypeScript without setup, same style as Jest |
| **vite** | 8.4 | required by vitest | not used on its own; vitest needs it |
| **@playwright/test** | 1.65 | browser tests through nginx | real Chrome, desktop and Pixel 7, traces on failure |
| **cargo test** | built in | Rust tests against a real PostgreSQL | 69 test files; no database mocks |

Installed 2026-12-09 for tests: **@playwright/test** (browser tests, desktop + phone), **@axe-core/playwright** (WCAG A/AA checks), **@testing-library/react, jest-dom, user-event + jsdom** (component tests), **k6** (load; the program is installed on the Mac, scripts in `tests/load/`). Not installed yet: Lighthouse CI.

## 2b. Agent tools (not part of the app; run with `npx`, config in `.mcp.json` and `.claude/settings.json`)
| Tool | What it gives us | Why | Notes |
|---|---|---|---|
| **chrome-devtools-mcp** 1.15.0 (Apache-2.0, ChromeDevTools) | an agent can open the site in a real Chrome, read console and network, inspect CSS, emulate phones, record performance traces, run Lighthouse | debugging the storefront and measuring Core Web Vitals without leaving the session | pinned (not `@latest`); usage statistics, CrUX lookups and update checks off; needs Node LTS and Chrome stable |
| **modern-web-guidance** 1.0.1 (Apache-2.0, GoogleChrome) | curated, current web-platform guides loaded into the agent before it writes front-end code | stops the agent from reaching for old patterns or heavy libraries when the browser has a native feature | Claude Code plugin from the `googlechrome` marketplace; guides, not a runtime dependency |

## 3. Web app packages (`package.json`)

| Package | What it does | Why we use it | Where |
|---|---|---|---|
| **next** 16 | React framework: pages, routes, server rendering, builds | server-rendered HTML is what search engines and slow phones need; App Router; Turbopack for fast dev; `output: "standalone"` gives a small container | whole app: `src/app/(shop)` storefront, `src/app/admin` admin mount, `src/app/api` |
| **react**, **react-dom** 19 | UI library | the admin is already React; one UI model for shop and admin | everywhere under `src/` |
| **tailwindcss** 4, **@tailwindcss/postcss** | utility-class CSS | no CSS files to name and maintain; the admin is already written with it; production CSS is only what is used | `src/admin/style.css`, `src/app/(shop)/globals.css`. The two root layouts load different stylesheets so storefront and admin never affect each other |
| **lucide-react** | icon set (one component per icon) | tree-shaken: only used icons ship; consistent look | 52 admin files; the storefront will reuse it |
| **clsx**, **tailwind-merge** | build a class string, and resolve clashing Tailwind classes | one `cn(...)` helper so components can accept overrides safely | `src/admin/lib/utils.ts` |
| **pg** 8 | PostgreSQL driver for Node | dev tool only now: the `tests/db` schema tests use it. Next.js has no database login; the Rust server owns the database | `tests/db/` only |
| **ioredis** 6 | Redis client | mature, reconnects by itself | `src/server/redis.ts`, lazy. Used for readiness now; cache, rate limits and OTP later |
| **server-only** | makes importing a file from client code a build error | stops database code and secrets from reaching the browser bundle | `src/server/{db,redis,api-docs}.ts` |
| **@scalar/api-reference** | renders the API documentation page | MIT licence, self-hosted bundle, no account or tracking (telemetry switched off), nicer than Swagger UI for a long spec | `src/server/api-docs.ts`, route `/api/docs`, only when `API_DOCS=true` |

Dev-only: `typescript`, `vitest`, `vite`, `tailwindcss`, `@tailwindcss/postcss`, and the `@types/*` packages (`node`, `react`, `react-dom`, `pg`).

### OpenTelemetry in the app (`@opentelemetry/*`)

| Package | Role |
|---|---|
| `sdk-node`, `api`, `resources`, `semantic-conventions` | start tracing and name the service (`src/instrumentation-node.ts`) |
| `auto-instrumentations-node` | traces HTTP, `pg` and `ioredis` calls with no code changes (file system, DNS and net are switched off: too noisy) |
| `exporter-trace-otlp-http`, `exporter-metrics-otlp-http`, `sdk-metrics` | send traces and metrics to the Collector over OTLP/HTTP |

Why: one trace shows nginx → Next.js → PostgreSQL/Redis for a single request, so "why is this page slow" has an answer. Limit today: Next.js emits no per-route HTTP metrics, so latency per route is in Jaeger only; the Rust server sends nothing yet (open item, `PLAN.md`).

## 3b. Considered, not installed (decide when first needed; each needs a row above first)
| Package | For | Reason to wait |
|---|---|---|
| **TanStack Query** | caching and refreshing data from the API in client islands | Server Components fetch most data; add only when client-side lists need it |
| **Zustand** | the bag (shared across the header, drawer and product cards) | `useReducer` + context may be enough; decide at M1 |
| **Zod** | check data at the edge (forms, API answers) | the Rust server already validates requests; use it for the storefront's own forms and for API-shape tests |
| **MSW** | fake the API in component tests | we test against the real server for integration; MSW only for isolated component tests |

## 4. Rust crates (`server/Cargo.toml`)

All versions are pinned exactly (`=x.y.z`) so a build today equals a build in six months. The comments in `Cargo.toml` give the reason for each non-obvious crate.

| Crate | What it does | Why | Where |
|---|---|---|---|
| **axum** (+ `multipart`) | web framework | small, fast, built on tokio; multipart for review photos and uploads | `server/src/http/` |
| **tokio** | async runtime | what axum and sqlx run on; also files, signals, timers for background jobs | everywhere; `src/jobs/` |
| **sqlx** | PostgreSQL access with checked SQL, plus migrations | plain SQL (no ORM hiding the queries), real transactions, migrations built into the binary | `src/db/`, `migrations/`, `pnpm db:migrate` |
| **serde**, **serde_json** (`raw_value`) | JSON in and out | the `raw_value` feature writes money as an exact JSON number, never a float | all request and response types |
| **utoipa** | builds the OpenAPI description from handler annotations | the admin's types and `docs/openapi/admin.json` come from the code, so docs cannot drift | 48 files under `src/http/` |
| **validator** | declarative input checks | every request body is checked the same way before any logic runs | 41 files |
| **argon2** | password hashing | the current standard for staff passwords; slow on purpose | `src/secrets.rs` |
| **getrandom**, **sha2** | secure random bytes, SHA-256 | session tokens and generated passwords; courier webhook checks and hashed phone for Meta | `src/secrets.rs`, courier and Meta code |
| **ammonia** | HTML sanitiser | blog posts are HTML from an editor; this keeps an allow-list of tags and links so scripts cannot get through | `src/domain/blog.rs` |
| **rust_xlsxwriter** | writes Excel files | report downloads; pure Rust; takes numbers as floats only, so money goes in as text taka plus a whole-paisa column | `src/sheet.rs` |
| **reqwest** (rustls) | HTTP client | calls couriers (Steadfast, Pathao, CarryBee), SMS, e-mail, Telegram, Meta; `rustls` means no system OpenSSL | `src/couriers/`, messaging code (7 files) |
| **tower-http** (`cors`) | CORS | lets the admin origin call the API | `src/http/mod.rs` |
| **chrono**, **uuid** (v7) | dates, ids | v7 ids sort by time (kind to the database index); Asia/Dhaka day rules | all domain code |
| **thiserror**, **anyhow** | errors | typed errors inside the domain; `anyhow` only at the program's edge (`main.rs`) | 20 files / `main.rs` |
| **tracing**, **tracing-subscriber** | logging | structured log lines | `main.rs` and handlers |

Dev only: `zip` (the tests open the generated `.xlsx` files), and `tokio` I/O helpers for a stand-in "distant database".

Money rule behind these choices: integer paisa end to end, no `f32`/`f64` in business code, checked arithmetic (`RULES.md` section 3).

## 5. Services and images (`compose.yaml`)

| Service | Image | Role | Why | Dev | VPS |
|---|---|---|---|---|---|
| **postgres** | `postgres:17.12-trixie` | the database | relational and transactional, so an order and its stock change succeed or fail together. Search later with `tsvector` and `pg_trgm`, so no extra search server | yes | yes |
| **redis** | `redis:8.12.0-alpine` | cache, rate limits, one-time codes | fast and disposable; **never** the only copy of anything (carts live in PostgreSQL) | yes | yes |
| **api** / **migrate** | built from `server/Dockerfile` (Debian trixie-slim, about 47 MB) | the Rust server; `migrate` applies migrations then exits | small, non-root, starts in milliseconds | yes | yes |
| **app** | built from `Dockerfile` (Node 24 slim, standalone) | Next.js in a container | same artefact on laptop and VPS | `pnpm dev` instead | yes |
| **nginx** | `nginx:1.30.8-alpine` | the only public entry | TLS later, rate limits (`/api/admin/login` is held tightly), long caching for fingerprinted files, routes `/api` to Rust and the rest to Next.js | yes | yes (80/443) |
| **otel-collector** | `otel/opentelemetry-collector:0.166.0` | receives telemetry and forwards it | one place to change where data goes; apps never talk to Jaeger/Prometheus directly | optional | yes |
| **jaeger** | `jaegertracing/jaeger:2.23.0` | trace viewer | follow one request across nginx, app, database | optional | yes (capped) |
| **prometheus** | `prom/prometheus:v3.16.0` | metrics store | numbers over time; accepts OTLP | optional | yes |
| **grafana** | `grafana/grafana:13.3.2` | dashboards and alerts | dashboard "Shop overview" is provisioned from files; alerts to Telegram planned | optional | yes (memory-capped) |
| **postgres-exporter**, **redis-exporter**, **nginx-exporter** | `prometheuscommunity/postgres-exporter:v0.21.1`, `oliver006/redis_exporter:v1.99.0`, `nginx/nginx-prometheus-exporter:1.5.4` | turn those servers' internals into Prometheus metrics | without them Prometheus cannot see them | optional | postgres and redis yes; nginx-exporter likely dropped (see below) |

"Optional" and "likely dropped" refer to the compose layout recommended on 2026-12-09 (monitoring behind a profile, a `compose.vps.yaml` for the VPS). The monitoring profile is **done** (`pnpm infra:up` starts 4 services, `pnpm infra:obs` adds the monitoring); the `compose.vps.yaml` for the VPS is not made yet.
All images are pinned to an exact version.

## 6. Why not the alternatives (decisions already made)

| Instead of | We chose | Reason |
|---|---|---|
| npm | **pnpm** | speed, disk use, strict dependencies, build-script approval |
| Docker | **Kiri** (compose-compatible) | owner's decision; the compose files stay portable |
| A TypeScript API inside Next.js | **the Rust server** | it already exists with 700+ tests; rebuilding would repeat work and risk new money bugs (decision 2026-12-09) |
| An ORM (Prisma, Drizzle) | **sqlx with plain SQL** | the queries are visible and reviewable; no generated layer between us and the database |
| Swagger UI | **Scalar** | free for our use (MIT), self-hosted, no telemetry, readable for a 120-path spec |
| Carts in Redis | **carts in PostgreSQL** | a lost Redis must never lose an order in progress |
| Elasticsearch / Meilisearch | **PostgreSQL full-text + trigram** (planned) | catalogue is small; one less server to run and pay for |
| A hosted observability product | **self-hosted Jaeger/Prometheus/Grafana** | no data leaves the server; cost; the owner asked for these tools |
| Medusa | **own server** | the old Medusa code is only a spec to follow; its behaviour is recorded in `server/spec/` |

## 7. How a request moves through it (example: customer adds to bag, then orders)

1. Browser asks nginx (`:8088`) for the product page. nginx sends it to **Next.js**, which renders HTML (React) using data from the **Rust API** (`/api/store/products`).
2. "Add to Bag" calls `/api/store/carts/{id}/line-items`. nginx drops the `/api` prefix and sends it to **axum**. The handler checks input (**validator**), prices the line on the server, and writes it with **sqlx** in one PostgreSQL transaction.
3. Checkout (`/api/store/carts/{id}/complete`) creates the order with an idempotency key (`server/src/orders.rs`) and writes its SMS/Telegram messages to an outbox that background jobs send (`src/jobs/`). Stock follows the project rule of one conditional update plus a movement row (`RULES.md` section 3); I have not traced that rule in the code.
4. The admin sees it at `/admin` (React screens, calling `/api/admin/*`, signed in with a **argon2**-hashed staff password).
5. Meanwhile **OpenTelemetry** records the Next.js side into Jaeger and Prometheus; Grafana shows it.

## 8. Rules for adding or changing a package

1. **Ask the question first:** does something we already have do this? Prefer the platform and the standard library.
2. **Say why in the change** (PR body) and, for Rust, in a comment above the line in `Cargo.toml` (existing style). Then add a row here, in the same PR.
3. **Check the licence** (MIT/Apache-2.0/BSD are fine; anything else, ask the owner) and that it is maintained (recent release, not a single-person abandoned crate).
4. **Pin exactly.** Rust crates with `=`; npm via the lockfile (`pnpm-lock.yaml` is committed); images by tag.
5. **Read the docs of the version you install**, compile or build after each change, run `pnpm check:all`.
6. **No package for something small** (a left-pad). Write it, test it.
7. **pnpm install scripts:** a package that needs one is approved by name in `pnpm-workspace.yaml`; never approve blindly.
8. **Upgrades:** one logical group per PR (Dependabot targets `dev`); never mix with feature work.

## 9. Keeping this file true

When a package, image or port changes, update this file in the same change (`RULES.md` section 2, item 4). If a row here disagrees with `package.json`, `server/Cargo.toml` or `compose.yaml`, those files are right and this file is the bug.
