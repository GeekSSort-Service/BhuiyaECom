# PLAN.md: BhuiyaECom storefront and backend

Status (2026-12-10): M0 (harness), M1 (thin slice: browse, bag, checkout, order page, tracked end to end), M3 (shell + home) and M5 (product page, with
JSON-LD) are done; M4 is done (sort by price, in-stock and on-sale filters, pagination on category and search). M2 revalidate-on-edit is moot while every page reads fresh; it waits for the Cache Components decision above. Not built:
M6 (location/delivery slots), M7 (accounts/OTP), M8 (campaigns), M9 (payments/recovery): they wait for owner decisions (SMS provider, delivery areas, payment provider).
Plan written by an Opus-class planning agent from the real repo plus a live survey of shwapno.com.

## ARCHITECTURE DECISION (2026-12-09): the backend is the Rust server (supersedes the TypeScript API plan below)
The owner's intent was to take the whole "admin side" of `rust-shop-plan`: the **Rust server** (axum + sqlx, ~51k lines, 69 test files) plus its React admin.
It is copied into `server/` (committed files only, no secrets). Consequences:
- **Process layout:** PostgreSQL <- Rust server `api` (`/admin/*`, `/store/*`) <- nginx -> `/api/*` to Rust, everything else to Next.js (storefront, `/admin` screens).
  The browser calls `/api/...`; nginx drops the `/api` prefix. Next.js keeps `/api/health`, `/api/ready`, `/api/docs` (Scalar) for itself; without nginx, Next rewrites `/api/*` to the server.
- **Migrations are owned by the Rust server** (`server/migrations`, built into the binary, `kiri compose run --rm migrate`, `pnpm db:migrate`). The old Node runner and `db/migrations` were removed.
  New migrations continue at **0037** in `server/migrations`.
- **Already built in Rust (do not rebuild in TypeScript):** all admin endpoints (~122 paths: orders, products, stock, categories, counter/till, couriers, discounts, reviews,
  reports...), store endpoints (`/store/products`, `product-categories`, `collections`, `carts` + `line-items` + `complete`, `orders/{id}`, `regions`, `banners`, `popups`,
  `blog-posts`, `bundles`, `reviews/summary`, `kc/delivery|loyalty|popular|shop-details|stock-alerts|tax|track`, `support-tickets`), idempotent checkout, stock rules, SMS/e-mail/Telegram,
  couriers (Steadfast, Pathao, CarryBee), Meta ads, backups scripts, CI workflow (done: `.github/workflows/ci.yml` at the repo root).
  The store wire format is the old Medusa-compatible contract (`server/spec/01-storefront-contract.md`, `server/openapi/store-phase1.yaml`). **Direction (2026-12-09, awaiting the owner's yes): replace it with a lean store API, see `docs/png-conversion-plan.md`, section "The store API".**
- **Gaps to build (in Rust, test-first, as migrations 0037+ and new routes):** customer accounts with phone OTP, saved addresses, wishlist; delivery zones/areas/slots and the location gate API;
  brands and "deal" collections with start/end times (countdown); search (tsvector + trigram, suggestions); bilingual (`_bn`) catalogue columns; product badges, unit label, min quantity;
  bKash/online payments; abandoned-bag SMS.
- **Next.js role:** storefront (`src/app/(shop)`), admin mount (`src/app/admin`), thin server-side helpers that call the Rust API. Sections "Backend decisions" and the TypeScript-specific
  parts of the milestones below describe ideas and rules that still apply, but their implementation language is now Rust (`server/src/http`, `server/src/db`, `server/src/domain`).
- **Milestones, revised:** M0 = test harness for both sides (`cargo test` baseline with the server's tests, Playwright, vitest for Next); M1 = storefront thin slice on the existing `/store` API
  (browse -> bag -> COD checkout -> order in admin; mostly Next.js work); M2 = (admin catalogue already exists) wire uploads/static through nginx and check every admin screen against the server;
  M3-M5 storefront shell, category/search, product page (search and bilingual columns need Rust work); M6 location/slots (Rust + Next); M7 accounts/OTP (Rust + Next); M8-M9 as before.
- The Rust server's own docs: `server/docs/` (design, plans, notes), `server/README.md` (commands), `server/spec/` (behaviour per area).

## Papua New Guinea (owner, 2026-12-09): the project is for PNG, not Bangladesh. Open decisions
The Rust server and admin were built for Bangladesh. Measured spread (lines): `Dhaka` 181 rust / 171 admin, `BDT|taka` 477 / 207, `paisa` 1750 / 762 (generic minor unit: same as toea),
couriers 222 / 33, bKash/SSLCommerz/Nagad 119 / 72, `bn` language 75 / 168, `bulksmsbd` 11, phone rules 27 / 12.
**Answered 2026-12-09:** plan first, convert after; languages = English only. Still open: the rest below.
Decisions needed (ask the owner before converting; do not guess): (1) currency PGK + toea and time zone Pacific/Port_Moresby: confirm, then make currency/zone settings instead of literals;
(2) ~~languages~~ answered: English only (the admin's Bangla set is removed or replaced); (3) phone format (+675) and OTP/SMS provider for PNG;
(4) payments: cash on delivery first, then which PNG card/mobile-money gateway (replaces bKash/SSLCommerz); (5) delivery: own riders or which PNG couriers
(replaces Steadfast/Pathao/CarryBee) and the address model (province / district / LLG / ward) instead of division/upazila; (6) layout reference: shwapno.com is a Bangladesh site, keep its UI/UX patterns but choose PNG branding, products and photos.
Two risks found while setting up tests: the admin sign-in screen falls back to the name "GeekCommerce" when the shop name is empty; nginx allows about 10 pages or store calls a second per IP (burst 40, then 429),
which can block many real customers behind one mobile-carrier address: decide the limits before launch.

## Rendering strategy per page (2026-12-09; from the SSR/SSG/ISR/CSR question, applied to this shop)
Two questions per page: **is it the same for every visitor?** If yes: how often does it change? If no: does Google need it?
(SSG = built once at deploy; ISR = static, rebuilt after a time or when told; SSR = fresh HTML per request; CSR = browser fills an empty shell.)

| Page | Same for all? | Changes | Google? | Render | Notes |
|---|---|---|---|---|---|
| About, FAQ, delivery info, returns, terms, privacy, contact | yes | rarely | yes | **SSG** | content from `/store/...` pages or files; rebuilt at deploy |
| Home | yes | deals, banners, popups, countdowns | yes | **ISR** (about 60 s) + on-demand | the countdown ticks in the browser (CSR island), not on the server |
| Category / brand / collection (base page) | yes | prices, stock, new items | yes | **ISR** + on-demand revalidation | indexable; one URL per category |
| Category with filters, sort, page > 1 | no (query) | | no | **SSR** (or client), `noindex` + canonical to base | avoids duplicate pages (SEO plan) |
| Product page | yes | price, stock, reviews | yes | **ISR** + on-demand revalidation when admin edits | a stale page can never charge a stale price: the Rust server prices the bag (RULES 3) |
| Search results | no (per query) | | **no: `noindex`** (differs from the post, which wants them indexed: thin, endless, duplicate pages hurt a shop) | **SSR** (fast first paint) + CSR suggestions as you type | |
| Blog / guides | yes | rarely | yes | **ISR** | Rust has blog posts |
| Delivery coverage by province or area | yes | rarely | yes | **SSG/ISR** | local SEO pages |
| Bag drawer, location gate | no (per visitor) | | no | **CSR** | state in the browser, prices from the server |
| Checkout, order confirmation, order tracking | no | | no (`noindex`) | **SSR shell + CSR form**, always fresh | never cached |
| Account, addresses, order history | no (login) | | no | **CSR** behind sign-in | |
| `/admin` | no | | no | **CSR** (already: client-only SPA) | |

- **Freshness path:** admin changes a price or stock -> Rust server tells Next.js (a secret-protected revalidate call from the server's outbox/jobs) -> only that product, its category and the home rail are rebuilt. Needs a small Rust job and a Next.js route; not built yet.
- **Cost:** SSR spends server time on every request (the VPS is one machine); SSG/ISR pages can be served from nginx's cache or a CDN. PNG visitors are far from a Contabo data centre: a CDN with a nearby edge (for example in Australia or Singapore) is worth testing before launch (`app/guides/cdn-caching.md`).
- **Decision needed before M3:** Next 16 has two models. **Cache Components** (`cacheComponents: true`, `"use cache"`, the default for new apps) or the **previous model** (`export const revalidate`, `generateStaticParams`, `revalidateTag`). We use neither yet (`next.config.ts`). Read `node_modules/next/dist/docs/app/getting-started/caching.md`, `guides/incremental-static-regeneration.md`, `guides/how-revalidation-works.md` and `guides/cdn-caching.md`, build a one-day spike on the product page, then pick one and record it in RULES.md. Do not mix the two.

## What shwapno.com does (survey, 2026-12-09, desktop)
- Header: red bar with logo, delivery-slot chip, wide search + yellow button, app badge, Bangla toggle, sign in. Second row: "Shop by
  category" mega-menu (11 top categories, 2nd column of subcategories on hover), promo links, outlets, helpline. Sticky.
- Home: category panel beside a hero carousel; row of 5 image tiles with pill labels; 4-up trust strip (60-min delivery, free shipping
  over 1500Tk, authorized products / 30-day exchange, support hours); caps-titled product rails with arrows; "Weekday Deals" with live
  countdown + category chips + tall promo banner; full-width brand banners; brand strip; coverage-area table; footer (info, service,
  account, payment logos, social, helpline).
- Product card: image, corner badges (red "TK OFF" ribbon, "Most Picked", "Top Seller"), "Delivery 1-2 hours", name, red price with
  struck old price, unit label ("Per 1kg (Min. 1kg)"), unit dropdown for loose items, "+ Add to Bag". Floating bag widget (count + total)
  opens a right drawer.
- Category page: breadcrumb, banner, sort chips (Default, Best sale, Price asc/desc, Newest), filters (delivery time, free shipping,
  tag; search adds price slider, category and brand with counts), 5-column grid. Product page: gallery + zoom, SKU, in-stock, share,
  wishlist, payment logos (bKash, COD, card), reviews tab, Similar + Frequently-bought-together rails.
- Not observed: checkout steps, minimum order, free-delivery bar, abandoned-cart recovery, exit popups, mobile layout.

## Conversion (CRO) patterns to reproduce
Location gate (Add to Bag with no location opens a district/area modal; we should finish the pending add afterwards) · search
suggestions + facets · countdown deals and themed weeks · price framing (old price, ribbon, badges, min qty) · trust strip and
payment logos · cross-sell rails · persistent bag. Our additions: free-delivery progress bar, per-zone minimum order, abandoned-bag SMS
(only with consent), exit-intent popups from the existing `popups` table.

## Schema (existing vs new)
Existing and reusable: categories (2 levels), products/variants (`price_paisa`, `compare_at_paisa`, stock), `automatic_sales`,
product images/videos, `banners` (placements slide/pill/deals/brands/strip), `popups` (incl. exit_intent), reviews, stock_waits,
bundles, `carts`/`cart_items`, `orders` (idempotency key, one order per cart, total CHECK, payment_method only `cod`), `order_items`,
`stock_movements`, `outbox`, `settings` (delivery fees), `staff_users`/`sessions`.
New migrations (never edit copied ones):
- **0037_storefront_catalogue**: brands, collections (+ products; kind manual|deal; starts_at/ends_at for countdowns), `name_bn` /
  `title_bn`, `categories.icon`, `products.badges`, `variants.unit_label` + `min_qty`, banner placement `tile` (update `src/admin/screens/Banners.tsx`).
- **0038_search**: generated `search_doc` tsvector (`simple` config) + GIN; pg_trgm index on title.
- **0039_customers**: customers (phone UNIQUE, E.164 `^\+[1-9][0-9]{6,14}$` (PNG +675; the old `^01[3-9]\d{8}$` is Bangladesh)), customer_sessions, addresses, wishlist; `carts.customer_id`, `orders.customer_id`.
- **0040_delivery_areas_slots**: delivery_zones (fee, free_over, min_order, eta), delivery_areas, delivery_slots (+capacity), slot_bookings
  (conditional UPDATE); area/slot on carts and orders; migrate inside/outside Dhaka into two zones.
- **0041_payments** (later): bKash, `payments` table.

## Backend decisions
- (superseded by the Rust decision above; the Rust server already stores carts in PostgreSQL) **Carts live in PostgreSQL**, not Redis (orders FK to carts; `orders_one_per_cart` + `completed_order_id` give idempotent checkout).
  Guest cart = random cookie token, hash stored. On sign-in merge into the customer's cart, quantities capped by stock.
- Domain code in `src/server/{catalogue,pricing,cart,checkout,orders,auth,delivery,search,uploads}`; server components call it directly;
  client mutations use `src/app/api/store/*` (JSON, `{message, fields[]}` errors). Shared `src/server/http.ts` (zod, errors, rate limit).
- Store API first: `GET session`, cart lines (POST/PATCH/DELETE), `GET cart`, `POST checkout`; then search/suggest, location, OTP, wishlist,
  reviews, stock alerts. Admin first: login, logout, me, settings GET, orders list/one, confirm, cancel; then categories, products,
  variants, stock, uploads, delivery, banners.
- Staff auth: argon2id, opaque 32-byte token (sha256 in `sessions`), 10 h, Bearer; cashiers limited to counter paths (spec 06 R2);
  `scripts/create-owner.mjs`. Customer auth: phone OTP (Redis: code hash, tries, 5-min TTL, resend wait, hourly cap), SMS via `outbox`,
  httpOnly cookie `bx_sess`.
- Checkout transaction: require `Idempotency-Key`; `SELECT ... FOR UPDATE` on the cart; return the existing order if completed;
  re-price on the server (variant, automatic sale, discount code, zone fee/free-over, tax); reserve stock per variant in id order with
  `UPDATE ... WHERE on_hand-reserved >= q`; insert order, items, events, outbox; set `completed_order_id`. COD first.
- Caching: `"use cache"` + `cacheTag` for catalogue, `revalidateTag` on admin writes; per-user state from `/api/store/session`. Redis for
  OTP, rate limits, suggestions (5 min), popular ids (10 min); always set a TTL (policy is `volatile-lru`).
- Search: normalise Bangla digits; `ts_rank` + trigram fallback; facets by one GROUP BY. Images: sharp to 1600 px WebP, `uploads` volume
  served by nginx `/static/`.
- Telemetry additions: OTel meters (`orders_placed_total`, `checkout_failed_total`, `bag_add_total`, `otp_sent_total`,
  `search_zero_results_total`), Web Vitals endpoint, business Grafana dashboard. Request latency per route is visible in Jaeger only
  (Next.js emits no HTTP server metrics); a contrib collector with `spanmetrics` would add a Grafana panel.

## Storefront architecture
Routes under `src/app/(shop)/[lang]` (`src/proxy.ts` rewrites English to no prefix, Bangla to `/bn`): `/`, `/category/[...slug]`,
`/product/[slug]`, `/search`, `/collections/[slug]`, `/deals`, `/brands/[slug]`, `/cart`, `/checkout`, `/order/[id]`, `/account/*`,
`/track`, `/coverage`, `/help`, `/pages/[slug]`, sitemap, robots. Server components: Header shell, MegaMenu data, Hero markup, TrustStrip,
ProductRail/Card body, FilterSidebar, Breadcrumbs, Footer. Client islands: AddToBagButton (`useOptimistic`), BagWidget/BagDrawer,
LocationChip/Modal, SearchBox, RailScroller, Countdown, UnitSelect, Gallery, WishlistButton, LangToggle. Tokens in `globals.css`
`@theme`: own palette (placeholder: green #0F7A4A, saffron #F5B400, sale red #D92D20 for prices only), Hind Siliguri + Inter, max width 1280.
Mobile-first: sticky search row, bottom nav (Home, Categories, Search, Bag, Account), full-screen category drawer, scroll-snap rails,
filters in a bottom sheet, sticky Add to Bag on the product page. A11y: `<dialog>` for drawers/modals, pausable carousels,
`aria-live` bag updates, 44 px targets. SEO: metadata + hreflang, JSON-LD (Product/Offer BDT, BreadcrumbList, WebSite SearchAction).
CWV: hero image as LCP (priority), fixed aspect ratios, small islands, optimistic bag updates.

## Milestones (each shippable alone; all built test-first, see RULES.md section 6)
Each milestone starts by turning its "What done looks like" into failing tests, then makes them pass.
- **M0 Foundations + test harness** (~1 day, first because TDD needs it; stack in RULES.md section 6: vitest, real PostgreSQL `shop_test`, Testing Library, Playwright + axe-core, Lighthouse CI, k6): vitest config for server tests (node environment, `@/` alias, `server-only` stubbed),
  `shop_test` database + `pnpm test:db` (migrate, isolate per test), factories/seed helpers, Playwright + `pnpm test:e2e`, zod, argon2, sharp, uuid v7;
  `src/server/{http,ids,money}.ts`, `src/shop/lib/phone.ts` (each written test-first); retro tests for `/api/health`, `/api/ready` (down cases), `/api/docs` (404 when off),
  lazy db/redis (no env at import), migration idempotency; `scripts/seed.mjs`. Verify: `pnpm check` green, seed on a fresh DB.
- **M1 Thin slice**: browse, add to bag, COD checkout, order visible in admin. Storefront basics (home grid, product page,
  AddToBagButton, BagDrawer, /checkout, /order/[id]); store API session/cart/checkout; admin API login/logout/me/settings/orders
  list+one/confirm/cancel; `scripts/create-owner.mjs`. Tests: pricing/totals/phone units; integration on real Postgres (20 parallel
  checkouts vs stock 5 => exactly 5 orders, reserved=5, 5 movements; repeated idempotency key => one order; cancel releases stock);
  Playwright e2e add to bag, checkout, order shows in `/admin#orders`.
- **M2 Admin catalogue**: categories, products, variants, stock, uploads, delivery, banners; `revalidateTag`; nginx `/static`.
- **M3 Shell + home** (0037): tokens, Header, MegaMenu, SearchBox, Hero, tiles, TrustStrip, rails, collections, Footer, mobile nav.
- **M4 Category + search** (0038). **M5 Product page** (gallery, reviews, similar, bought-together, JSON-LD).
- **M6 Location gate, zones, slots** (0040). **M7 Customer accounts** (0039: OTP, addresses, history, wishlist, cart merge).
- **M8 Campaigns + Bangla** (countdown, themed weeks, exit popups, free-delivery bar, full `bn`). **M9 Payments + recovery** (0041, bKash sandbox, abandoned-bag SMS, k6).

## Risks
Admin has ~130 endpoints (build only what a milestone needs; rest stay 501) · cached trees that read cookies become dynamic · Bangla
search quality with `simple` config · slot capacity under concurrency · image backups (the old setup never backed up uploads).
Deferred: map-pin location, personalised recommendations, loyalty UI, blog, bundles on storefront, counter/till, couriers, reports, native app.

## Open questions for the owner
1. Delivery model: zones and fees, the 60-minute promise, slot windows and capacities, minimum order, free-delivery threshold.
2. Payments (bKash merchant type, cards via SSLCommerz) and SMS provider for OTP.
3. Product data and photos: CSV import or manual; who writes Bangla copy.
4. Guest checkout (recommended: yes). 5. Logo and colours. 6. Return/exchange wording and support hours. 7. App-download badge needed?
(The name is settled: **BhuiyaECom**.)


---

# Addendum (2026-12-09): size budget, folder structure, database and search speed, VPS

## A. Size budget (estimates, not commitments)
Rules: a React component file <= ~150 lines (split above ~250); a server module <= ~200 (split above ~300); a route handler <= ~60
(it parses, calls a server module, returns); a SQL migration <= ~200. The copied admin is already larger (Shell.tsx 466, screens
up to several hundred; `api-types.ts` is 13k generated lines) and stays as is.

| Area | Files | Lines per file | Total |
|---|---|---|---|
| Storefront pages (`app/(shop)/[lang]/**/page.tsx`, layouts) | ~20 | 40-120 | ~1.5k |
| Storefront components (`src/shop/components`) | ~55 | 50-150 (Header, MegaMenu, SearchBox, BagDrawer, ProductCard ~120-150) | ~5k |
| Shop lib (money, phone, i18n dictionaries, hooks) | ~12 | 30-120, dictionaries ~250 each | ~1.5k |
| Server domain (`src/server/**`: catalogue, pricing, cart, checkout, orders, auth, delivery, search, uploads) | ~40 | 80-200 (`checkout/place.ts` ~220, `pricing/price.ts` ~180) | ~6k |
| Route handlers (`app/api/store/*`, `app/api/admin/*`) | ~50 | 20-60 | ~2.5k |
| Migrations 0037-0041 | 5 | 80-200 | ~0.7k |
| Scripts (seed, create-owner, backup, restore) | 5 | 40-150 | ~0.5k |
| Tests (unit, integration, Playwright) | ~60 | 40-150 | ~6k |
| **Total new code** | | | **~18k incl. tests (~12k without)** |

## B. Folder structure (target)
```
BhuiyanEcom/
  CLAUDE.md  AGENTS.md  PLAN.md  README.md
  compose.yaml  compose.vps.yaml (to add)  Dockerfile  .env.example
  server/                   Rust server: src/ tests/ migrations/ (0001..0036 copied, never edit; 0037.. ours) spec/ docs/ openapi/
  docs/openapi/             admin.json (copied) + store.json (ours)
  infra/                    nginx/ otel/ prometheus/ grafana/ postgres/ (postgresql.conf) backup/
  scripts/                  migrate.mjs seed.mjs create-owner.mjs backup.sh restore.sh
  e2e/                      Playwright specs
  public/                   admin/ (service worker, icons)  static assets
  src/
    app/
      (shop)/[lang]/        page.tsx category/[...slug] product/[slug] search collections/[slug] deals brands/[slug]
                            cart checkout order/[id] account/** track coverage help pages/[slug] layout.tsx globals.css
      admin/                admin mount (own root layout)
      api/
        store/              session cart/** checkout search/suggest location otp/** wishlist reviews stock-alerts vitals
        admin/              login logout me settings orders/** categories/** products/** ... + [...path] catch-all (501)
        docs/  health/  ready/
      sitemap.ts  robots.ts  not-found.tsx  error.tsx
    shop/
      components/           layout/ (Header MegaMenu Footer BottomNav) home/ (Hero Tiles TrustStrip Rail Countdown)
                            product/ (Card Gallery UnitSelect Badges) cart/ (BagWidget BagDrawer) search/ checkout/ account/ ui/
      lib/                  money.ts phone.ts i18n/{en,bn}.ts
    server/
      http.ts env.ts db.ts redis.ts ids.ts money.ts metrics.ts api-docs.ts
      catalogue/ pricing/ cart/ checkout/ orders/ auth/ delivery/ search/ uploads/ customers/
    admin/                  copied admin app (components, lang, lib, logic, screens)
    instrumentation.ts  instrumentation-node.ts  proxy.ts
```

## C. Database: making queries fast
1. **Measure first.** Enable `pg_stat_statements`; `log_min_duration_statement=200ms`; `auto_explain` for > 200 ms. Review the top queries weekly; every new query gets an `EXPLAIN (ANALYZE, BUFFERS)` in its PR for the catalogue size we expect (seed 20-50k products).
2. **Read path.** Catalogue pages are cached (`"use cache"` + `cacheTag`, revalidated on admin write), so Postgres sees the cache misses, not the traffic. Per-user state (bag count, location) comes from one small session call.
3. **Indexes** (add as each query lands, never speculatively): `variants(product_id)`; `products(status, brand_id)` partial `WHERE status='active'`; `categories(parent_id)`; `collection_products(collection_id, position)`; `cart_items(cart_id)`; `carts(token_hash)` UNIQUE; `orders(customer_id, created_at DESC)`; `order_items(variant_id)` (bought-together); `banners(placement, position)`; covering indexes with `INCLUDE` for list pages; `pg_trgm` + GIN for search (below). Check `pg_stat_user_indexes` and drop unused ones.
4. **Query shape.** One query per rail/list using joins or `LATERAL` for the first image and price; no per-card queries (N+1); keyset pagination (`WHERE (created_at,id) < ($1,$2)`) instead of big OFFSETs; select only the columns a card needs; counts for facets in one `GROUP BY` with `FILTER`, cached 5 min.
5. **Precompute what is expensive:** "frequently bought together" and "best sellers" as a materialised view refreshed every 15-60 min (`REFRESH ... CONCURRENTLY`), not computed per page view.
6. **Writes / checkout.** Short transactions; lock rows in a fixed order (variant id) to avoid deadlocks; the stock `UPDATE ... WHERE on_hand-reserved >= q` hits the primary key; no network calls inside a transaction (already a project rule).
7. **Connections.** App pool 10 (`PG_POOL_MAX`), Postgres `max_connections` ~50; no PgBouncer at this scale (one app instance). Watch `db_client_connection_pending_requests` in Grafana.
8. **Postgres settings for an 8 GB VPS** (`infra/postgres/postgresql.conf`, to add): `shared_buffers=2GB`, `effective_cache_size=5GB`, `work_mem=16MB`, `maintenance_work_mem=512MB`, `random_page_cost=1.1`, `effective_io_concurrency=200`, `jit=off`, `wal_compression=on`, `checkpoint_timeout=15min`, `max_wal_size=2GB`, autovacuum scale factors lowered on `variants` and `carts` (they churn). Scale to the real RAM.
9. **Housekeeping:** purge abandoned carts after N days (job), `VACUUM (ANALYZE)` after the first bulk import, partition nothing until a table passes ~10M rows.

## D. Search: making it fast
1. **Postgres is enough to start** (target: suggestions < 30 ms, results < 100 ms at 50k products). Add Meilisearch/Typesense later only if measured p95 stays above target or typo tolerance becomes a priority (one more container, ~200-500 MB).
2. `products.search_doc` generated `tsvector` (`simple` config: no stemming, tokenises Bangla) over title, title_bn, brand, subtitle, tags, with a GIN index; `pg_trgm` GIN on the normalised title for prefixes and typos (`similarity()`, `%`).
3. **Query path:** normalise (lowercase, trim, Bangla digits to Latin, collapse spaces) -> if >= 3 chars `to_tsquery` with prefix match `:*`, rank with `ts_rank` + a small boost for in-stock and best-selling -> if few hits, fall back to trigram -> `LIMIT 24` with keyset pagination.
4. **Suggestions:** debounce 150 ms on the client; results cached in Redis per normalised prefix for 5 min (TTL always set); first 2 characters only hit the cache/popular list; return 8 completions + top 5 products; an in-memory "popular searches" list refreshed every 10 min.
5. **Facets** (category, brand, price min/max) from one `GROUP BY` over the matching ids (capped at 2000 ids), cached with the query.
6. Log zero-result searches (`search_zero_results_total`) and review them for synonyms ("dal" / "ডাল"); keep a small `search_synonyms` table.
7. **Test:** seed 50k products; benchmark p50/p95 with k6 and `EXPLAIN`; fail the CI check if p95 regresses.

## E. VPS (Contabo): audit as of 2026-12-09

Verified today: the app image and the migrate image build; the app container starts, is healthy and `/api/ready` is ok inside it; the whole stack uses roughly 0.9 GB of RAM at idle (Grafana ~560 MB, app ~60 MB), so it fits a 8 GB box. Two bugs found and fixed while checking: `db.ts`/`redis.ts` read env at import time (container build failed), and the healthcheck used `wget`, which the slim image lacks.

**Not production-ready yet. Missing / to do (assumes a Linux VPS with ~4 vCPU / 8 GB; tell me the real Contabo plan):**
1. **HTTPS.** nginx listens on 80 only and is bound to 127.0.0.1. Need a domain, DNS, certificates (nginx + certbot, or Caddy as the front door like the Rust plan), HTTP -> HTTPS redirect, HSTS, HTTP/2, publish 80/443 only.
2. **`compose.vps.yaml` override:** no published ports for Postgres, Redis, Prometheus, Grafana, Jaeger, collector; only nginx public; `APP_UPSTREAM=app:3000`; `API_DOCS=false`; `restart: unless-stopped` (already set).
3. **Firewall + SSH:** ufw allow 22/80/443 only, key-only SSH, fail2ban, unattended security upgrades, a swap file. Reach Grafana/Jaeger/Prometheus through an SSH tunnel (or nginx basic auth + HTTPS).
4. **Backups: `pnpm backup` / `pnpm restore` exist (local dump + pictures). Missing: a nightly schedule, a copy off the VPS, a tested restore.** Target: Nightly `pg_dump -Fc` + the uploads volume, off the VPS (another provider or Contabo object storage), 14-30 day retention, a restore script and a tested restore (the Rust plan's `scripts/backup.sh`/`restore.sh` are a template). Consider WAL archiving later.
5. **Postgres config** for the box (section C.8); `pg_stat_statements`; strong generated passwords (done in local `.env`, regenerate on the server).
6. **Resource limits** (`mem_limit`/`cpus`) per container so Grafana or Jaeger cannot starve Postgres; Jaeger is in-memory (traces vanish on restart) and unbounded by default: set a max-traces cap and `OTEL_TRACES_SAMPLER=parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1`; Prometheus retention 15 d is fine.
7. **Alerting (none).** Add Prometheus/Grafana alerts (app down, `/api/ready` failing, disk > 80%, Postgres connections, 5xx at nginx) to Telegram/email; an external uptime check.
8. **nginx hardening:** real client IP handling (trust only the proxy), brotli/gzip, `/static` immutable cache for uploads, security headers incl. a CSP once the storefront exists, `/api/docs` and `/metrics`-style paths blocked from outside.
9. **Deploys:** build the image on the VPS or push to a registry; `compose pull && up -d`; run `migrate` first; zero-downtime needs two app replicas behind the nginx upstream (later). Kiri is what we use on this Mac; I have not verified it runs on a Linux VPS: the compose files are standard, so plain Docker Compose there should work.
10. **Contabo specifics:** CPU and disk performance on shared VPS plans can vary, so load-test on the real box (k6 on checkout and search) before launch; check the plan's disk is SSD/NVMe, enable the provider's snapshots as a second safety net (not a replacement for dumps).
