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
- **Commit, push, open a PR, create issues or change the board only when the user asked in that session.** Checks = `pnpm check`.
- Local setup once the repo is a git repo: `git config core.hooksPath .githooks` and `git config commit.template .gitmessage`.

## 1. Owner decisions (already made: do not re-ask or re-litigate)
- Project name: **BhuiyaECom**. The folder is `~/Desktop/BhuiyanEcom` (old spelling); work **inside it, never create another project folder**.
- Single-vendor grocery store for Bangladesh, **monolith** (storefront + admin + API in one Next.js app). Layout and UX like shwapno.com;
  **our own branding, text and images**: copy nothing from their site except the general layout idea.
- Containers run with **Kiri** (`kiri compose ...`), not Docker, on this Mac. Observability stack: Grafana, Prometheus, OpenTelemetry
  (collector), Jaeger, plus Redis, PostgreSQL, nginx. Hosting target: a Contabo VPS (see PLAN.md addendum E for what is still missing).
- Admin UI = the copy in `src/admin` (from `rust-shop-plan/admin`). Do not rewrite it; adapt the API to it.
- API docs viewer: **Scalar** (MIT), kept by the owner's choice. Package manager: **pnpm**.
- **Planning is done by an Opus agent at high effort** (Plan agent, model opus, effort high). Record the result in `PLAN.md`.

## 2. How to work
1. Start of a session: read RULES.md, CLAUDE.md, PLAN.md. Check `pnpm infra:ps` and `/api/ready` before assuming services are up.
2. One milestone at a time (PLAN.md section "Milestones"). Small, finished steps; do not start the next milestone unasked.
3. **Verify by running.** "Done" means `pnpm check` passes (tsc + vitest + next build) and the behaviour was run and its result seen.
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
9. Phones are stored `01XXXXXXXXX` (accept `+88`, `88`, spaces, Bangla digits). A business day is an `Asia/Dhaka` day. Currency BDT, cash on delivery first.
10. Connections (`getPool()`, `getRedis()`) are created lazily; **never read env or connect at import time** (the Docker build has no `.env`).
11. Server-only code imports `server-only`; never import it from a client component. Admin code is client-only (`ssr:false`).
12. No other business's data, brand, product text or photos in this repo. Product photos are the owner's own.

## 4. Database rules
- Never edit `db/migrations/0001..0036` (copied). New migrations start at **0037**, are numbered in order, one concern each, forward-only,
  safe to run on a populated database; run with `pnpm db:migrate`.
- Add indexes only for a real query, and check it with `EXPLAIN (ANALYZE, BUFFERS)`. No N+1 queries; keyset pagination for lists.
- Redis keys always have a TTL (the policy is `volatile-lru`: keys without a TTL are never evicted and can fill memory).
- Carts live in PostgreSQL, not Redis (see PLAN.md).

## 5. Frontend rules
- Storefront lives in `src/app/(shop)` with its own root layout and stylesheet; the admin has its own; the two stylesheets never mix.
- Mobile-first; touch targets >= 44 px; accessible (`<dialog>` for modals/drawers, keyboard-operable menus, `aria-live` for bag updates).
- English and Bangla (`/bn`); no hard-coded text in components once i18n exists. Own palette (not shwapno's red/yellow identity).
- Performance budget: LCP < 2.5 s on mobile, small client islands, images through `next/image` with fixed aspect ratios.
- Component file <= ~150 lines (split above ~250); server module <= ~200 (split above ~300); route handler <= ~60.

## 6. Testing rules
- Every rule in section 3 that has logic gets a unit test. Every money or stock flow gets an **integration test on a real PostgreSQL**
  including the repeat (same idempotency key) and the race (parallel requests). Playwright covers browse -> bag -> checkout -> order in admin.
- `pnpm check` must be green before saying done. Do not delete or weaken a test to make it pass; fix the cause.

## 7. Ops and deploy rules
- Only nginx is public on the VPS; Postgres, Redis, Prometheus, Grafana, Jaeger and the collector stay internal (SSH tunnel for the dashboards).
- `API_DOCS=false` in production. HTTPS everywhere. Strong generated passwords. Firewall: 22, 80, 443 only.
- Nightly backups (database + uploads) off the server, and a **tested restore**, before launch.
- Container healthchecks use `node -e fetch(...)` (the slim image has no wget/curl). Log rotation stays on (3 x 10 MB).
- Telemetry: keep traces sampled in production (~10%); do not put personal data (phone, address, OTP) into spans, logs or metrics labels.

## 8. Privacy
- Personal data (phones, addresses) is only used for orders and sign-in. Never log it, never send it to outside services, never put it in
  URLs or telemetry. OTP codes are stored hashed with a short TTL.
