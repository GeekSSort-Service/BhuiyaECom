# RULES.md: BhuiyaECom

Binding rules for every session (human or AI). Read this, then `CLAUDE.md` (commands, ports, layout) and `PLAN.md` (what to build
next), before changing anything. If a rule here conflicts with a request in chat, say so and ask; do not silently break it.
Last updated: 2026-12-09.

## 0. Team process (GeekSSort Services). Binding: read GIT_RULES.md and TEAM_BOARD.md before any git, issue or board action
- Repo `GeekSSort-Service/BhuiyaECom`. Git flow: `feature -> dev -> staging -> main` (decided 2026-12-09); QA signs off before `main`.
  Work is tracked on the **Services** board `1` of the org GeekSSort-Service.
- Branch `type/issue-short-name` from `origin/dev`; never push to `dev`, `staging` or `main`; commits `type(scope): summary` (scopes in GIT_RULES.md);
  PRs about 400 changed lines or fewer, `Closes #N`, squash for features, merge commit for promotions (`dev -> staging -> main`, titles `chore(release): ...`, never `--delete-branch`); one approval from someone else.
- Work from an issue (Problem / What done looks like / How to check). Do not invent issue numbers. Never move a card to QA or Done.
- **Commit, push, open a PR, create issues or change the board only when the user asked in that session.** Checks = `pnpm check:all` (GIT_RULES.md section 0).
- Local setup (once per clone): `git config core.hooksPath .githooks` and `git config commit.template .gitmessage`.

## 1. Owner decisions (already made: do not re-ask or re-litigate)
- Project name: **BhuiyaECom**. The folder is `~/Desktop/BhuiyanEcom` (old spelling); work **inside it, never create another project folder**.
- Single-vendor grocery store for **Papua New Guinea** (owner, 2026-12-09; before that the project assumed Bangladesh). One repo. **Backend = the Rust server from rust-shop-plan, copied into `server/`** (decided 2026-12-09; the owner meant the whole admin side, not only the screens). Storefront and admin screens are Next.js. Layout and UX like shwapno.com;
  **our own branding, text and images**: copy nothing from their site except the general layout idea.
- Containers run with **Kiri** (`kiri compose ...`), not Docker, on this Mac. Observability stack: Grafana, Prometheus, OpenTelemetry
  (collector), Jaeger, plus Redis, PostgreSQL, nginx. Hosting target: a Contabo VPS (see PLAN.md addendum E for what is still missing).
- Admin UI = the copy in `src/admin`; admin API = the Rust server in `server/`. Do not rewrite either in TypeScript; extend the Rust server (test-first) for what is missing.
- API docs viewer: **Scalar** (MIT), kept by the owner's choice. Package manager: **pnpm**.
- **Planning is done by an Opus agent at high effort** (Plan agent, model opus, effort high). Record the result in `PLAN.md`.

## 1b. Country: Papua New Guinea (decided 2026-12-09; the code is not converted yet)
- Target facts: currency **kina (PGK)**, 100 **toea** to the kina; time zone **Pacific/Port_Moresby** (UTC+10, no daylight saving); phone numbers **+675**; English first.
- The code was copied from a Bangladesh shop and still assumes it: `BDT`/taka/paisa, `Asia/Dhaka`, `01XXXXXXXXX` phones, Steadfast/Pathao/CarryBee couriers,
  bKash/SSLCommerz payments, BulkSMSBD, Bangla screens, region `reg_bd` (`server/src/http/store/shop.rs`, `admin/shop.rs`, ~7 places say `"bdt"`).
  The integer "minor unit" idea (paisa) is the same as toea, so money logic carries over; names, currency, zone, phones, couriers, payments, SMS and language do not.
- **Until the conversion is planned: add no new Bangladesh-specific text, test, feature or example.** Write new code and tests country-neutral (read currency, zone and
  phone rules from settings, not literals). Open decisions are listed in PLAN.md under "Papua New Guinea".
- **Decided 2026-12-09:** (a) plan the conversion first, convert afterwards, test-first (no conversion code until the plan is agreed); (b) **English only** for the shop and the admin (the Bangla files are to be removed or replaced, no Tok Pisin or Hiri Motu for now).

## 2. How to work
1. Start of a session: read RULES.md, CLAUDE.md, PLAN.md. Check `pnpm infra:ps` and `/api/ready` before assuming services are up.
2. One milestone at a time (PLAN.md section "Milestones"). Small, finished steps; do not start the next milestone unasked.
3. **Verify by running.** "Done" means `pnpm check:all` passes (tsc + vitest + next build, cargo fmt, clippy and tests) and the behaviour was run and its result seen.
   Say exactly what was run and what was **not** run. Never claim success from reading code.
4. After finishing a milestone or a decision, **update PLAN.md** (status line, answered questions) and CLAUDE.md if commands or ports
   changed, so the next session starts correct. Keep these files short and true; delete what is stale.
5. Read a file before overwriting it. (An existing `AGENTS.md` was once overwritten unread and its old content was lost.) For edits use
   Edit; for new files check they do not exist.
6. Ask the owner before: installing global tools, downloading large files, adding paid services, publishing or sharing anything, sending
   messages, deleting data or volumes, changing the compose project name (it recreates volumes), or anything outward-facing.
   Reply in plain language: what changed, how to check it.
7. Do not run the owner's other containers or touch their ports (this machine already runs other projects: 5433, 5450, 5432, 6380, 3002, 16686, 80, 443 are taken).
8. This machine's shell has `cat` aliased to `bat` with a broken cache: use `command cat`, or the Read/Write tools; never `cat > file`.
9. Do not bypass website bot protection or CAPTCHAs to study other sites. Use the owner's own browser (Claude in Chrome) or screenshots.
10. Secrets (`.env`, passwords, tokens) are never committed, logged, pasted into chat or put in tests. `.env.example` has placeholders only.

## 3. Code rules (carried over from the Rust plan, spec 01-08)
1. **Money is integer paisa** (`*_paisa`). No floats anywhere in money code. One rounding function.
2. **Prices, discounts, delivery fees and totals are computed on the server.** Never trust an amount from the client.
3. **Stock changes in one place**, with one conditional `UPDATE ... WHERE on_hand - reserved >= q`, never read-then-write, always with a
   `stock_movements` row.
4. **Order status changes only through one transition function.**
5. Anything that can be sent twice (order, payment, webhook, OTP) has an **idempotency key backed by a UNIQUE constraint**.
6. **One business action = one database transaction.** Messages go to `outbox` inside it. **No network call inside a transaction.**
   Every outgoing request has a timeout. Never believe a gateway redirect: confirm with the gateway server-to-server.
7. **Every endpoint states who may call it** (public, customer, cashier, owner). Default is nobody. Rate-limit sign-in and OTP.
8. Validate all input at the edge (zod). Errors are `{ "message": string, "fields"?: [{field, message}] }` (the admin screens read this shape).
9. Phone, business day and currency come from shop settings, never from literals in new code. Until the conversion (docs/png-conversion-plan.md) the code still uses `01X` phones, `Asia/Dhaka` days and BDT; the target is E.164 `+675`, `Pacific/Port_Moresby`, PGK. Cash on delivery first.
10. (Next.js side) Connections (`getPool()`, `getRedis()`) are created lazily; **never read env or connect at import time** (the Docker build has no `.env`).
11. Server-only code imports `server-only`; never import it from a client component. Admin code is client-only (`ssr:false`).
12. No other business's data, brand, product text or photos in this repo. Product photos are the owner's own.

### Rust server rules (`server/`)
- `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` must pass (see `server/scripts/check.sh`, `pnpm server:check`).
- No `unwrap`, `expect`, `panic!`, `todo!`, `unimplemented!`, `unreachable!`, indexing, slicing, or `as` casts on numbers outside tests; no `f32`/`f64`; money arithmetic is checked. Domain rules live in `server/src/domain` (no I/O) with unit tests.
- Do not add or upgrade a crate without saying why; read the docs for the pinned version, compile after each change. Business behaviour is specified in `server/spec/01..08`; where a spec lists a defect or an open question, ask the owner, do not copy a defect silently.
- The server is a separate toolchain (Rust 1.100.1 via `rust-toolchain.toml`); its image is built from `server/Dockerfile` (the `migrate` and `api` services in `compose.yaml`).

## 4. Database rules
- Never edit `server/migrations/0001..0036` (copied; there are gaps at 0018, 0021, 0025). New migrations start at **0037** in `server/migrations` (sqlx, built into the binary), are numbered in order, one concern each, forward-only,
  safe to run on a populated database; run with `pnpm db:migrate`.
- Add indexes only for a real query, and check it with `EXPLAIN (ANALYZE, BUFFERS)`. No N+1 queries; keyset pagination for lists.
- Redis keys always have a TTL (the policy is `volatile-lru`: keys without a TTL are never evicted and can fill memory).
- Carts live in PostgreSQL (the Rust server owns them). Redis is for cache, rate limits and OTP on the Next.js side, if needed.

## 5. Frontend rules
- Storefront lives in `src/app/(shop)` with its own root layout and stylesheet; the admin has its own; the two stylesheets never mix.
- Mobile-first; touch targets >= 44 px; accessible (`<dialog>` for modals/drawers, keyboard-operable menus, `aria-live` for bag updates).
- English only (section 1b); keep text behind `t()` so a language can be added later; no hard-coded text in components once i18n exists. Own palette (not shwapno's red/yellow identity).
- Performance budget: LCP < 2.5 s on mobile, small client islands, images through `next/image` with fixed aspect ratios.
- Component file <= ~150 lines (split above ~250); server module <= ~200 (split above ~300); route handler <= ~60.

### React structure rules (from a reading list on senior React architecture, 2026-12-09; applies to `src/shop` and `src/app`)
1. **Group by domain, keep code where it is used:** `src/shop/<domain>/` (cart, catalogue, checkout, search, account) holds that domain's components, hooks, types and tests together; only what two domains share moves up to `src/shop/ui` or `src/lib`.
2. **State lives close to where it is used.** Order of reach: component state / `useState` -> `useReducer` behind one custom hook for related state -> a store (only when two distant parts share it, e.g. the bag) -> a server-data library for data from the API. Do not add a library before the built-in way hurts.
3. **Small components, few props, hooks over higher-order components;** put an error boundary (`error.tsx`) around each route group and each risky island.
4. **Compound components** only for static pieces the consumer arranges (a card with header/body/footer); lists of data go in props.
5. **Wrap third-party UI** (icons, dialogs, charts) in our own component so replacing it touches one file.
6. **Performance order:** move state down and pass `children` first; memoize (`useMemo`, `memo`) last, and only after measuring.
7. **Front-end code follows the modern-web-guidance guides** (native `<dialog>`, popover, view transitions, container queries, `loading`/`fetchpriority` for images, ...) before any library or polyfill; check the guide first (`CLAUDE.md`).
8. **Server Components by default;** add `"use client"` only to the island that needs state or events (bag, location gate, search box). Never import `server-only` code from a client file (section 5, item 11).
9. **Tests:** one behaviour per test, more integration than unit tests (section 6). Not adopted yet, to decide when first needed (M1): TanStack Query (server data), Zustand (bag store), Zod (validate data at the edge), MSW (fake the API in component tests). Each needs its row in PACKAGES.md first.

## 6. Testing rules: we follow TDD (decided 2026-12-09)
**No production code without a failing test first.** For every behaviour: (1) **Red**: write the test from the issue's "What done looks like",
run it, see it fail for the right reason; (2) **Green**: write the least code that passes; (3) **Refactor** with the tests green. Repeat in small steps.
1. **Order of work in a PR:** tests first in each step. In the PR description say how to see red (a test that fails without the change).
   A bug fix starts with a regression test that fails without the fix (also required by GIT_RULES.md).
2. **Which test where:**
   - Pure rules (money, pricing, order transitions, phone, badges): unit tests with vitest, no I/O.
   - Rust server: `cargo test` (its 69 test files use a real PostgreSQL); new Rust behaviour is test-first too.
   - Anything touching PostgreSQL (checkout, stock, cart, slots, search, migrations): integration tests on a **real PostgreSQL** (`shop_test` database, never the dev one),
     each test isolated (own transaction or truncate), covering the **repeat** (same idempotency key) and the **race** (parallel requests).
   - API routes: call the route handler with a real `Request`; assert status, `{message, fields}` errors, and who may call it (401/403/404).
   - Admin endpoints: also a contract test against `docs/openapi/admin.json` / `src/admin/api-types.ts`.
   - UI: component tests for logic-heavy islands (bag, location gate, search box); Playwright e2e for the golden paths
     (browse -> bag -> checkout -> order visible in `/admin`), at 1568 px and 390 px.
   - Migrations: applying all migrations to an empty database works, and running `pnpm db:migrate` twice changes nothing.
   **Tool stack (decided 2026-12-09):** vitest (unit, server, DB integration, API route and component tests) · real PostgreSQL 17 with a separate `shop_test`
   database in the Kiri stack (no Testcontainers) · Testing Library + jsdom for UI islands · **Playwright** for browser e2e (desktop 1568 px and mobile 390 px) with
   **axe-core** for accessibility · **Lighthouse CI** for mobile LCP/CWV · **k6** for load tests (checkout, search at 50k products) · own fakes behind interfaces for SMS and
   payment gateways (never real calls in tests). **Installed and working (2026-12-09):** vitest with two projects (`pnpm test` = `unit`, no I/O, part of `pnpm check`; `pnpm test:db` = `db`, a fresh `shop_test` database built by the Rust migrations, dropped afterwards) · jsdom + Testing Library (put `// @vitest-environment jsdom` first in a component test) · Playwright (`pnpm test:e2e`, desktop + Pixel 7 phone, uses the installed Chrome locally, needs the stack running) with axe-core · API tests (`pnpm test:api`, `e2e/api/`: plain HTTP against the Rust server, all admin routes checked for a sign-in, roles, the catalogue, the bag and order rules incl. no overselling and one order per cart, bad input; country-specific values live in `e2e/api/fixtures.ts`; the server's own limits mean one owner sign-in per run, each test uses its own shopper address) · k6 (`pnpm test:load`, `tests/load/smoke.js`, thresholds fail the run) · `cargo test` for the Rust server · `.github/workflows/ci.yml` (web, server, db, api, images). Also for looking at the running site by hand: the Chrome DevTools MCP (`CLAUDE.md`), whose `lighthouse_audit` gives a first mobile score before Lighthouse CI exists. **Not yet:** Lighthouse CI, browser tests and k6 inside CI, fakes for SMS/payments (arrive with the milestone that needs them).
3. **Test quality:** one behaviour per test, named by behaviour ("refuses a sale that would take stock below zero"); deterministic (inject the clock, no sleeps,
   no real network, no real SMS/payment, use fakes/sandboxes); test through public behaviour, not private internals; no snapshot-only tests for logic.
4. **Never weaken a test to get green** (no deleting, skipping, loosening assertions). If a test is wrong, say why and fix it in its own commit.
5. **Green before push:** `pnpm check:all` passes locally. Coverage is not a target; every rule in section 3 must have a test that would fail if the rule broke.
6. **Existing gap (closed 2026-12-09):** the foundation was built before TDD; M0 added characterization tests for `/api/health`, `/api/ready`, `src/server/{env,api-docs}` and the schema rules (`tests/db`). The copied admin has its own 250 tests. From now on TDD applies to everything new.
7. **A new test must be seen failing once** (break the code or the input on purpose, as the M0 tests were checked) so it is known to test something.

## 7. Ops and deploy rules
- Only nginx is public on the VPS; Postgres, Redis, Prometheus, Grafana, Jaeger and the collector stay internal (SSH tunnel for the dashboards).
- `API_DOCS=false` in production. HTTPS everywhere. Strong generated passwords. Firewall: 22, 80, 443 only.
- Nightly backups (database + uploads) off the server, and a **tested restore**, before launch.
- Container healthchecks use `node -e fetch(...)` (the slim image has no wget/curl). Log rotation stays on (3 x 10 MB).
- Telemetry: keep traces sampled in production (~10%); do not put personal data (phone, address, OTP) into spans, logs or metrics labels.

## 8. Privacy
- Personal data (phones, addresses) is only used for orders and sign-in. Never log it, never send it to outside services, never put it in
  URLs or telemetry. OTP codes are stored hashed with a short TTL.

## 9. Ports, `.env` and commands (one convention; change it here first)
- **One `.env` and one `compose.yaml`, both at the repo root.** `server/` has none of its own; its scripts read the root ones. Host ports are always `127.0.0.1:${NAME_PORT}`, and `NAME_PORT` is the only place a port is set.
- **Public entry is nginx (8088).** Browsers (storefront, `/admin`, `/api/*`) always go through it. 3000 and 9100 are for debugging only.

| Service | Host port | `.env` name | Inside the network |
|---|---|---|---|
| nginx (the site) | 8088 | `NGINX_PORT` | 80 |
| Next.js app | 3000 | (fixed by `next dev`) | 3000 |
| Rust server (API) | 9100 | `API_PORT` | 9000 |
| PostgreSQL | 5460 | `POSTGRES_PORT` | 5432 |
| Redis | 6390 | `REDIS_PORT` | 6379 |
| Grafana | 3010 | `GRAFANA_PORT` | 3000 |
| Jaeger UI | 16690 | `JAEGER_PORT` | 16686 |
| Prometheus | 9095 | `PROMETHEUS_PORT` | 9090 |
| OTLP gRPC / HTTP | 4327 / 4328 | `OTLP_GRPC_PORT` / `OTLP_HTTP_PORT` | 4317 / 4318 |
| Throwaway test database (`pnpm server:test`) | 5478 | `TEST_DB_PORT` | 5432 |

- **Commands: always `pnpm <name>` from the repo root** (the list is in `package.json` and `CLAUDE.md`). Never document or run `cargo`, `sh server/scripts/...` or `kiri compose ...` directly in docs; add a pnpm script instead. Naming: `infra:*` the stack, `db:*` the database, `server:*` the Rust side, plain names (`dev`, `test`, `check`) the Next.js side, `check:all` both.
- **New port or command?** Add it to this table and to `package.json`, `.env.example`, `compose.yaml` and `CLAUDE.md` in the same change. Do not use a port that the machine already uses (see section 2, item 7).

## 10. Comments in code and config (decided 2026-12-09; copies the style of the Rust code, which is already consistent)
Commit messages, PR and issue text: `GIT_RULES.md` / `TEAM_BOARD.md`, not here. This section is for comments inside files.
1. **Say why, not what.** The code says what. A comment gives the reason, the rule it follows, a surprise, or a limit. If deleting the comment loses nothing, delete it.
2. **Plain English, short words.** Write so a non-native reader gets it the first time. One or two lines; wrap at 120 columns like the existing code. Lower-case start, no full stop needed for a one-line note. Bangla only in text users see (`lang/`), never in comments.
3. **One header per file.** Rust: `//!` at the top. TypeScript/SQL/YAML/nginx: a `//` or `#` block. It says what the file is for and, for routes, **who may call it** (RULES section 3: every endpoint states this).
4. **Business rules point to their source:** `(spec/02 section 4.1)`, `(RULES.md section 4)`, `(PLAN.md, M3)`. Money: say "paisa" (or "toea" for PGK) where a number could be taken for a whole unit. Time: say "shop day" (the shop's time zone) where it matters.
5. **Handler annotations are the API contract** (they build `docs/openapi/admin.json`): keep them exact, and run `pnpm server:openapi` after changing them. `pnpm server:check` fails if the copy is old.
6. **Unfinished work is `TODO(#<real issue number>): what and why`.** Never a bare `TODO`/`FIXME`, never an invented number (GIT_RULES section 1). Found a defect you will not fix now: open an issue and use its number.
7. **Never:** commented-out code, change-log or author/date notes ("fixed bug", "added by ..."), banners and ASCII art, emoji, restating the next line, apologies. Git keeps history.
8. **Tests:** the test name is a sentence of behaviour (`a sale that would take stock below zero is refused`). Add a comment only for a trick in the setup or a reason for an odd number.
9. **Migrations and config (compose, nginx, otel, prometheus):** a comment on every non-obvious setting giving the reason and where the number came from (a limit, a measurement, a rule). A migration starts with what it changes and why; it is never edited afterwards.
10. **Keep them true.** Changing code means reading its comment in the same edit. A wrong comment is worse than none; in review, fix or delete it.

## 11. Security testing (2026-12-09)
The map from an external bug-hunting checklist (Recon, a playbook per feature, technology pages) to this shop is in `docs/security-testing.md`. Rules:
1. **Only test what is ours:** the local stack (`localhost`) or a staging/test host the owner names. Never another site, and never the production shop's customers' data.
2. **Benign proof only:** show that a bug exists with the smallest harmless request, then stop and write a failing test for it (it becomes a regression test, RULES section 6).
3. **Every feature ships with its abuse cases** in the same PR: who may call it (401/403/404), the wrong owner (IDOR), a repeated or parallel request, a tampered price or quantity, oversized or malformed input. A feature without them is not "done".
4. **Secrets and customer data never go in tests, logs, screenshots, PR text or this public repo** (section 8). Test accounts are made by the test and removed after.
5. **A found vulnerability is fixed before the next feature,** by a `fix(...)` PR with the regression test; if it was ever deployed, tell the owner so they can decide on notices.
