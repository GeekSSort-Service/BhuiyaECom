# Security testing plan

How we test BhuiyaECom's own security, using a public bug-hunting checklist ("Advanced Web Application Penetration Testing
Checklist", by Deepak Dhiman, shared by the owner 2026-12-09) as a **map of what to try**. Only its index could be read
(section and page names); the detailed checks inside its pages were not read, so this file lists classes of tests, not payloads.
Rules (own systems only, benign proof, abuse cases ship with each feature): `RULES.md` section 11.

Status words: **have** = exists and was seen working; **gap** = checked and missing; **todo** = not looked at yet. Nothing below has been
run as a security test yet except where it says "have".

## 1. What exists today (checked 2026-12-09)

| Area | State |
|---|---|
| nginx headers | **have** `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, `server_tokens off` |
| nginx headers | **gap** no `Content-Security-Policy`, no `Permissions-Policy`; no HSTS (there is no HTTPS yet, see PLAN addendum E) |
| Rate limits | **have** nginx: sign-in 5 a minute per address; other pages and `/api` 10 a second, burst 40 (risk for customers sharing one carrier address, see PLAN "Papua New Guinea") |
| Admin sign-in | **have** wrong password gives 401 and no token (`e2e/smoke.spec.ts`); passwords hashed with argon2 (`server/src/secrets.rs`) |
| Admin token | **note** kept in `sessionStorage` and sent as a Bearer header (`src/admin/api.ts`): it vanishes when the tab closes, but any script injected into an admin page could read it. A strict CSP is the main defence |
| Unauthenticated admin calls | **have** 401 on `/admin/me`, `/admin/orders`, `/admin/products` (`e2e/smoke.spec.ts`) |
| Store API key | **have** calls without the publishable key get 400 (it is not a secret: it only tells the shop which front-end calls) |
| Uploads | **have** stored under random 32-hex names with a fixed list of endings (jpg, png, webp, mp4, mov, webm), and serving only opens names of that shape, so a path like `../x` is refused (`server/src/http/admin/uploads.rs`); **todo** confirm how the type is checked on the way in (file contents, not only the name), size limits (nginx allows 55 MB), and test with a script renamed to `.jpg` |
| HTML from editors | **have** blog HTML goes through `ammonia` (allow-list) in `server/src/domain/blog.rs`; **todo** the same check for product descriptions and reviews |
| API docs exposure | **have** `/api/docs` is off unless `API_DOCS=true`; the Rust server's own `/docs` only with `SERVER_API_DOCS=on`: both must be off in production |
| Dependencies | **todo** `pnpm audit`, `cargo audit`/`cargo deny`, image scans; Dependabot is configured for npm, docker, compose, not yet for cargo |
| Secrets | **have** `.env` git-ignored; **todo** a secret scanner in CI (the repo is public) |

## 2. The checklist, mapped to this shop

Pick the pages that match a feature when that feature is built; each row becomes tests in the same PR (`RULES.md` section 11, rule 3).

| Checklist page | Our feature | Tests to write (test-first) | When |
|---|---|---|---|
| Recon: API schema discovery, parameter discovery, quick-hits misconfig sweep, 403 bypass | the whole surface: `/api/*`, `/admin`, `/_next/*`, `/api/docs` | a script that lists every route in `docs/openapi/admin.json` and the store spec and asserts the expected status for no sign-in, cashier and owner (nothing opens by accident); debug and docs pages off in production config | M0/M2 |
| Login, Admin login / panel | staff sign-in (`/admin`) | brute force is slowed (429); same message for unknown email and wrong password; session ends on logout and "log out everywhere"; session id changes on login; cashier cannot call owner endpoints | M2 |
| Forgot / reset password, Change password, Change email | staff password reset (`staff-password` today), customer accounts later | reset link or code is single use and expires; old sessions die on change; no account-existence leak | M7 |
| Registration, Email verification, Magic-link / passwordless, 2FA / MFA | customer phone sign-in with a one-time code (planned) | code expires, limited tries and sends per phone and per address, cannot be guessed or reused, SMS cost abuse capped (daily cap exists: `SMS_DAILY_CAP`) | M7 |
| Profile / settings update | customer details, saved addresses | cannot set fields they must not (mass assignment: role, id, price); cannot edit another customer's address (IDOR) | M7 |
| Cart / add-to-cart | bag | quantity zero, negative, huge, fractional; a variant that is not for sale; price in the request is ignored (server prices); another customer's cart id | M1 |
| Checkout / payment | COD order, online payment later | repeat the same idempotency key gives one order; two parallel requests cannot oversell stock; tampered total, delivery fee, discount or currency is ignored; coupon limits hold; payment callback needs a signature and cannot be replayed | M1, M9 |
| Search | search box and results | quotes, `%`, `_`, very long text, unicode: no SQL error, no slow query (statement timeout 15 s on the Rust serving pool, db::serving_pool); results never show draft or hidden products | M4 |
| File-upload feature | admin product photos and videos, review photos | only allowed types by content, size and count limits, random stored names, files served with the right type and `nosniff`, no script runs from the uploads folder | M2 |
| Comments / reviews / UGC | product reviews, blog | script and HTML in text is neutralised on the storefront and in the admin; rate limited; one review per order if that is the rule | M5 |
| Invite / team / member management | staff accounts and roles | a cashier cannot create an owner or change roles; the last owner cannot be removed; disabling a login ends its sessions | M2 |
| Export / import / data | Excel exports, product import | export needs the right role; spreadsheet formulas in cells (`=`, `+`, `-`, `@`) are neutralised; import rejects oversized or malformed files | M2 |
| Notifications / webhooks | courier webhooks (`/hooks/...`), SMS and Telegram | webhook needs its secret and rejects replays; outbound calls go only to fixed hosts (no user-supplied URL: SSRF); the log never holds a key | M6 |
| Support tickets / chat | `/store/support-tickets` | rate limit, size limit, no HTML, a customer sees only their own | M7 |
| API key / token generation | publishable key, staff tokens | key is not accepted for admin calls; tokens are random, long, hashed in the database | M2 |
| Next.js (technology page) | the storefront and `/admin` mount | stay on a patched Next.js (check advisories at each upgrade); we use no middleware for authentication; `/_next/image` only for allowed hosts; no secrets in `NEXT_PUBLIC_*` | each upgrade |
| Edge & infra: nginx | the front door | `server_tokens` off, no directory listing, request size and timeouts, correct `X-Forwarded-*` handling, HTTP to HTTPS redirect, TLS settings, headers incl. CSP and HSTS | VPS (PLAN E) |
| Dependency confusion | npm, cargo and image names | internal names are not on public registries; lockfiles committed (pnpm, `Cargo.lock`); exact versions | M0 |
| OAuth / SSO, SAML, Cloud consoles, Supabase, Firebase, WordPress and other CMS pages | not used | skip | n/a |

## 3. Automated tools to add (test-first, one PR each)

1. **Headers and routes test** in Playwright (`e2e/security.spec.ts`): the headers above on `/`, `/admin`, `/api/store/*`; unknown routes 404; `/api/docs` 404 when off.
2. **Authorisation matrix test** in Rust (`server/tests/`): every admin route x {no sign-in, cashier, owner} against an expected result table, so a new route cannot be added without saying who may call it (RULES section 3).
3. **Dependency audit in CI:** `pnpm audit --prod`, `cargo deny` or `cargo audit`, and Dependabot for cargo.
4. **Secret scan in CI** (the repo is public).
5. **OWASP ZAP baseline scan** against the local stack (read-only, passive) before each release; findings become issues.
6. **Fuzz inputs** for the money, phone and search parsers (`proptest` in Rust).

## 4. Order of work

Before any real customer data: items 1 to 4 of section 3, a CSP, HTTPS with HSTS, backups tested by a restore, and the rows marked M1/M2 above passing. The score is not a percentage: every row must have its tests, and a failed test is fixed before the next feature (`RULES.md` section 11, rule 5).
