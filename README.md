# BhuiyaECom

A single-vendor grocery shop for **Papua New Guinea** (kina, English only). One repo holds the Next.js storefront and admin screens, and the Rust server (`server/`) with the API and the database migrations. The storefront follows the layout of shwapno.com, with our own branding.

## Where the project is

| Part | State |
| --- | --- |
| Rust API (admin and store routes, migrations) | Works, with its own tests. Still written for Bangladesh (taka, `01X` phones, Dhaka time, Bangladeshi couriers and payments). |
| Admin screens (`/admin`) | Work, same Bangladesh assumptions. |
| Storefront (`src/app/(shop)`) | A placeholder page only. The real pages are not built. |
| Papua New Guinea conversion | Planned, not started: [`docs/png-conversion-plan.md`](docs/png-conversion-plan.md). It also proposes replacing the old store API with a smaller one; the owner has not decided yet. |

Read first: [`RULES.md`](RULES.md) (binding rules and owner decisions), then [`CLAUDE.md`](CLAUDE.md), then [`PLAN.md`](PLAN.md).

## How the parts fit

```
browser ──► nginx :8088 ──► /api/*  ──► Rust server :9100 ──► PostgreSQL :5460
                    │
                    └────► the rest ──► Next.js :3000 ──► Redis :6390
                                        (storefront, /admin, /api/health, /api/ready, /api/docs)
```

- nginx drops the `/api` prefix before it reaches Rust, so the admin screens call `/api/admin/...` and the shop `/api/store/...`.
- Only the Rust server talks to PostgreSQL. `/api/ready` asks it whether the database answers.
- More: [`docs/architecture.md`](docs/architecture.md). What each package is for: [`PACKAGES.md`](PACKAGES.md).

## What you need

- **Kiri** (docker-compatible; `kiri compose`). Docker works too: `COMPOSE="docker compose" pnpm infra:up`.
- **Node 24 or newer** and **pnpm 12**.
- **Rust 1.100.1**, only to run the server from cargo (`pnpm server:dev`, `pnpm server:check`). `rustup` reads `server/rust-toolchain.toml`.
- **Chrome** for the browser tests, and **k6** for the load test.
- Disk: the Rust build folder (`server/target`, git-ignored) grows to many GB.

## Run it

```sh
cp .env.example .env     # then change POSTGRES_PASSWORD and GRAFANA_PASSWORD
pnpm install
pnpm infra:up            # PostgreSQL, Redis, the Rust server (migrates first), nginx. The first run builds the Rust image: several minutes
pnpm dev                 # the Next.js app on :3000
```

Open <http://localhost:8088> (the shop) and <http://localhost:8088/admin> (the admin). Create the first login (the password is shown once):

```sh
pnpm server:staff staff-add you@example.com owner "Your Name"
```

| Optional | How |
| --- | --- |
| Monitoring (collector, Jaeger, Prometheus, Grafana, exporters) | `pnpm infra:obs`, then Grafana <http://localhost:3010>, Jaeger <http://localhost:16690>, Prometheus <http://localhost:9095>. Needs `GRAFANA_PASSWORD` in `.env`. |
| The app in a container instead of `pnpm dev` | set `APP_UPSTREAM=app:3000` in `.env`, then `pnpm app:up` |
| API docs page | set `API_DOCS=true` in `.env`, then <http://localhost:8088/api/docs> |
| Stop, status, logs | `pnpm infra:down`, `pnpm infra:ps`, `pnpm infra:logs` |

Ports, command naming and the single `.env`: [`RULES.md`](RULES.md) section 9. After you change `.env`, restart `pnpm dev`.

## Checks and tests

Before you say "done", run **`pnpm check:all`** (the required check: tsc, vitest, `next build`, `cargo fmt`, clippy and the Rust tests).

| Command | What it runs | Needs running |
| --- | --- | --- |
| `pnpm test` | JavaScript unit tests (no I/O) | nothing |
| `pnpm test:db` | JavaScript tests on a fresh `shop_test` database built by the Rust migrations | `pnpm infra:up` |
| `pnpm server:check` | `cargo fmt`, clippy, all Rust tests | nothing (it starts its own throwaway PostgreSQL on :5478) |
| `pnpm server:test -- --test <file>` | one Rust test file | nothing |
| `pnpm test:api` | HTTP tests of the whole API (about 80): who may call what, staff sign-in and sessions, the catalogue, search, the bag and order rules, promotion codes, reviews, order tracking, bad input, nginx. They create their own "apitest" data and remove it | `pnpm infra:up` and the owner login in `.env.dev-owner` |
| `pnpm test:e2e` | Playwright through nginx, desktop and phone, with accessibility checks | `pnpm infra:up` and `pnpm dev` |
| `pnpm test:load` | k6 smoke: 2 visitors for 20 s, fails on errors or a slow p95 | `pnpm infra:up` and `pnpm dev` (`pnpm app:up` for real numbers) |

CI runs `pnpm check`, `pnpm server:check`, `pnpm test:db` and `pnpm test:api` (against a Rust server it starts) on every pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)). Test rules: [`RULES.md`](RULES.md) section 6. What the security tests cover: [`docs/security-testing.md`](docs/security-testing.md). The two QA checklists set against what is tested: [`docs/test-coverage-map.md`](docs/test-coverage-map.md).

## Working in this repo

- Flow: `feature -> dev -> staging -> main`. Branch names are `type/issue-number-name`, commits are `type(scope): summary`, and every piece of work is an issue on the GeekSSort Services board. Never push to `dev`, `staging` or `main`. Details: [`GIT_RULES.md`](GIT_RULES.md) and [`TEAM_BOARD.md`](TEAM_BOARD.md).
- Tests first: a new test is seen failing once before the code that makes it pass.
- Migrations in `server/migrations` are never edited; new ones start at 0037.
- Deploy and operations notes: [`docs/runbook.md`](docs/runbook.md). Backups: `pnpm backup` and `pnpm restore <time>` (database and pictures, into `backups/`).

## When something goes wrong

| You see | Why and what to do |
| --- | --- |
| `429` from the site or in tests | nginx allows about 10 requests a second per address (the sign-in 5 a minute). Wait, or use fewer parallel requests. |
| `pnpm infra:obs` fails on Grafana | `GRAFANA_PASSWORD` is empty in `.env`. It is needed only for the monitoring. |
| `/api/ready` answers 503 | The body says which one is down (`postgres` or `redis`). Check `pnpm infra:ps`. |
| The first `pnpm infra:up` seems stuck | It is compiling the Rust server. Watch `pnpm infra:logs`. |
| `cat` prints an error about `bat` | On the owner's machine `cat` is aliased to `bat`. Use `command cat` or an editor tool. |
| A package's install script does not run | pnpm 12 blocks them. Approvals live in `pnpm-workspace.yaml` (`allowBuilds`). |
| A port is already in use | Change it in `.env` (ports table: `RULES.md` section 9). |
