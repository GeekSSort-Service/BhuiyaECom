# 07 — Content, shop settings, online payments, operations

Functional spec for the Rust clone. Source of truth: the code under `backend/src` (Medusa 2.22.2). Paths are relative to `backend/src` unless they start with `deploy/`, `storefront/` or a file at the repository root. `path:N` is a line number.

## 1. Scope

Covers:
- Content: banners (`kc_banner`), popups (`kc_popup`), blog posts (`blog_post`), visitor analytics events (`kc_analytics_event`), the phone app's home bundle.
- Shop settings kept in `store.metadata` (every `kc_*` store key, full shape for the ones this domain owns, summary for the rest) and the read-again-then-merge save rule.
- Delivery fees and free delivery, and how they are written into the two shipping options.
- Online payments: bKash Tokenized Checkout and SSLCommerz v4, including the return routes, the SSLCommerz IPN (through Medusa's webhook route), amount checks, double-payment detection, the "money taken, no order" recovery, refunds.
- Operations: `/health/deep`, the Telegram alert gate, all scheduled jobs, the boot config check, every script, every environment variable the backend reads, the deploy steps (backup, checks, rollback, maintenance page, seeds, cache warm, Cloudflare purge, restore).

Files read: `api/admin/kc/{banners,popups,delivery,display,product-page,shop-details,rules}/**`, `api/store/{banners,popups,blog-posts,payments,analytics,custom}/**`, `api/store/kc/{delivery,display,product-page,shop-details,client-error,app-home}/**`, `api/admin/{blog-posts,custom,kc/analytics-stream}/**`, `api/payments/{bkash,sslcommerz}/return/route.ts`, `api/health/deep/route.ts`, `api/docs/**`, `api/middlewares.ts`; `modules/{bkash,sslcommerz,sms,email,analytics,blog}/**`, `modules/kc/models/{banner,popup}.ts` and kc migrations; `lib/{paid-unplaced,payment-amount,checkout,delivery-settings,display-settings,product-page-settings,shop-details,shop-rules,store-meta,seed-marks,health,error-alerts,disk-watch,redis-watch,http-timeout,flags,config-check,api-docs,banners,cache-headers,urls,telegram,emails,sms,brand-logo,double-payment,rate-limit,key-lock,roles,activity,tax,crm,loyalty,meta-ads,courier-settings,order-meta}.ts`; `jobs/*.ts`; `loaders/config-check.ts`; `scripts/*.ts`; `workflows/hooks/complete-cart.ts`; `subscribers/order-sms.ts`; `admin/lib/{banner-places,lang}.ts(x)`; `medusa-config.ts`; `.env.template`; `../docker-compose.dokploy.yml`; `../deploy/{dokploy-deploy.sh,restore-dokploy.sh,deploy.sh,uptime-check.sh,maintenance/*}`; `../storefront/src/lib/data/checkout.ts`, `../storefront/src/app/[countryCode]/(checkout)/checkout/complete/route.ts`; Medusa's `core-flows/.../process-payment.js`, `medusa/dist/api/hooks/*`, `framework/.../error-handler.js`; the unit specs listed in section 9.

Not covered here (other spec files): couriers and `kc_couriers` internals, tax engine, loyalty, CRM, the till, orders and the order lifecycle, catalogue, customers and auth. They are mentioned only where this domain touches them.

### Conventions used by every route below
- **Admin auth**: every `/admin/*` route requires a signed-in staff user (Medusa session cookie or bearer). Then `cashierGuard` (`lib/roles.ts:70-87`) runs: a cashier login gets 403 `{type:"not_allowed", message:"This login can only use the counter. Ask the owner if you need more."}` on every route in this file (none is in `TILL`, `lib/roles.ts:45`); a removed login gets 401. So all admin routes here are **owner only**.
- **Store auth**: every `/store/*` route requires the `x-publishable-api-key` header (Medusa). No customer sign-in is needed for any store route in this file.
- Routes outside `/store` and `/admin` (`/payments/*`, `/health/deep`, `/docs*`, `/hooks/payment/*`) need nothing.
- **Error body** (Medusa `error-handler.js`): `{code?, type, message}`. Mapping: `not_found` 404, `invalid_data` and `not_allowed` 400, `duplicate_error` 422, `unauthorized` 401, `forbidden` 403, `unexpected_state` 500 with its message, any non-Medusa error 500 with `type:"unknown_error"`, `message:"An unknown error occurred."`. A zod body failure is 400 `{type:"invalid_data", message:<issues joined by "\n">}`.
- **5xx alerting**: every `/store*`, `/admin*`, `/auth*` response with status >= 500 is reported to the owner on Telegram through the alert gate (section 4, rules 60-66) (`api/middlewares.ts:54`).
- **History**: settings routes call `record(req, kind, title, detail)` (`lib/activity.ts:24-31`), which writes a `kc_activity` row `{actor, kind, title<=200, detail<=300}` and never throws. Native-style changes outside `/admin/kc` are recorded by `auditNative` (`lib/activity.ts:109-125`), which includes `/admin/blog-posts` (kind `medusa.blog-posts`, title "Blog post <name>: added|changed|deleted", detail "Fields: <names of body keys>", no values). `/admin/kc/banners` and `/admin/kc/popups` are **not** recorded anywhere (excluded by the `/admin/kc` rule and no `record` call).
- **Money**: whole taka (BDT) as numbers in this domain. The clone stores paisa (`i64`) but the API must keep accepting and returning whole taka where these routes do.

## 2. Data

### 2.1 `kc_banner` (`modules/kc/models/banner.ts:4-22`; migrations `Migration20260930200158`, `Migration20261003085303/090016`, `Migration20261124125825`)
| field | type | default | notes |
|---|---|---|---|
| id | text PK | prefix `ban_` | |
| title | text, not null | | admin label; also the picture's alt text; the headline for `slide`, the pill's text for `pill` |
| image | text, not null | | picture URL; `""` for a `pill` |
| image_mobile | text null | | phone picture |
| link | text null | | `/categories/x`, `/products/handle` or full `https://` URL; null = not clickable |
| placement | text | `after_hero` | one of `BANNER_SLOTS` (2.1.1); no DB check constraint any more (was dropped) |
| active | boolean | true | |
| starts_at, ends_at | timestamptz null | | null = open end |
| button_label | text null | | only `slide` uses it; null = storefront's "Shop now" |
| rank | integer | 0 | lower shows first |
| created_at, updated_at, deleted_at | timestamptz | now() | Medusa bookkeeping; lists exclude `deleted_at` rows |

Written by: `POST /admin/kc/banners`, `POST/DELETE /admin/kc/banners/:id`, scripts `seed-posters`, `seed-banner-slots`.

#### 2.1.1 Placement slots (`api/admin/kc/banners/validators.ts:10-14`, plain words `admin/lib/banner-places.ts:28-56`)
Server list (exact order): `after_hero, after_best_sellers, after_why, after_categories, after_reviews, after_trending, after_shelves, after_order_story, after_new_arrivals, after_faq, after_blog, strip, deals, brands, offers, concerns, app, pill, slide`.

Admin guidance per slot (picture size, how many, phone picture offered). The server does not enforce counts; the storefront decides how many it shows.
| slot | size (px) | how many (UI wording) | phone picture |
|---|---|---|---|
| slide | 1040x1008 | up to 6 (storefront takes at most 6, after the brand slide) | no |
| after_hero | 1600x400 | up to 5 (take turns) | yes |
| strip | 1600x160 | 1 | no |
| deals | 800x800 | up to 4 | no |
| after_categories | 1600x400 | any | yes |
| after_best_sellers (also `after_trending`, `after_new_arrivals`: same spot, `ALIAS`) | 1600x400 | any | yes |
| brands | 1200x520 | 3 or 6 | yes |
| offers | 800x800 | up to 4 | no |
| after_shelves | 1600x400 | any | yes |
| concerns | 600x600 | 6 to 8 | no |
| after_why, after_faq, after_blog | 1600x400 | any | yes |
| app (phone app slider only) | 800x400 | up to 5 | no |
| pill (menu word, no picture) | none | up to 3 | no |
| after_reviews, after_order_story | — | not on the home page any more; a banner there shows nowhere; admin warns (`OFF_HOME`) | — |

Home page order of spots (`PAGE_MAP`, `admin/lib/banner-places.ts:77-100`): slide, after_hero, strip, deals, [Shop by category], after_categories, [Top products], after_best_sellers, [All products], brands, offers, [Category shelves], after_shelves, concerns, [Why], after_why, [Quick answers], after_faq, [Blog], after_blog, [Footer]. A test fails if the admin list and the API list differ (section 9).

### 2.2 `kc_popup` (`modules/kc/models/popup.ts:4-28`)
| field | type | default | notes |
|---|---|---|---|
| id | text PK | prefix `pop_` | |
| name | text | | admin label |
| active | boolean | **false** | |
| trigger | enum `delay`, `exit_intent`, `after_order` | `delay` | |
| delay_seconds | integer | 6 | API allows 0..600 |
| pages | jsonb null | | array of `all, home, product, category, blog`; null read as `["all"]`; ignored for `after_order` |
| frequency_days | integer | 7 | 0 = every visit; API 0..365 |
| headline | text | | |
| body, image, code, cta_label, cta_url | text null | | `code` is stored upper-case; it is only displayed, it must exist as a promotion |
| theme | enum `green, lime, rose, sky, sun, cobalt, ink, white` | `green` | API accepts only `green, lime, ink, white`; store read maps anything else to `green` |
| style | jsonb null | | `{picture?: "top"|"side", align?: "left"|"center", button?: "filled"|"outline"}`; defaults `{picture:"top", align:"left", button:"filled"}` |
| starts_at, ends_at | timestamptz null | | |
| created_at, updated_at, deleted_at | | | |

### 2.3 `blog_post` (`modules/blog/models/post.ts:3-18`, `Migration20260930194020`)
| field | type | default | notes |
|---|---|---|---|
| id | text PK | prefix `post_` | |
| title | text | | searchable (admin `q` filter) |
| slug | text, unique | | Bangla letters kept (2.3.1) |
| excerpt | text null | | card text |
| content | text not null | `""` | **Markdown** (the admin editor writes Markdown, the storefront renders it) |
| cover_image | text null | | |
| tags | jsonb null | | array of strings |
| author | text null | | |
| lang | enum `en, bn` | `en` | |
| status | enum `draft, published` | `draft` | |
| published_at | timestamptz null | | a published post with a future date is "scheduled" and hidden from the store until then |
| seo_title, seo_description | text null | | |
| created_at, updated_at, deleted_at | | | |

Derived, not stored: `reading_minutes = max(1, round(words / 200))`, words = whitespace-split non-empty tokens of `content` (`modules/blog/utils.ts:12-13`). Admin UI states: draft (status draft), scheduled (published + `published_at` in the future), live (published + `published_at <= now`).

#### 2.3.1 Slug (`modules/blog/utils.ts:2-10`, `api/admin/blog-posts/helpers.ts:5-14`)
`slugify(text)`: lower-case, NFC, remove every char that is not a Unicode letter, mark, number, whitespace or `-`, trim, runs of whitespace/underscore to `-`, runs of `-` to one, cut to 90 chars, empty -> `post`. `uniqueSlug(wanted, ignoreId?)`: try `base`, then `base-2` … `base-199`, taking the first whose existing row is absent or is `ignoreId`; after 199 tries `base-<epoch ms>`.

### 2.4 `kc_analytics_event` (`modules/analytics/models/analytics-event.ts:6-24`)
`id` (prefix `kae`), `session_id` text, `type` text (`page_view | add_to_cart | checkout_start | order_complete | product_view`, not enforced), `product_id`, `variant_id`, `order_id` text null, `value` number null (integer column), `country_code` (2 chars) null, `city` null, `lat`, `lng` float null, `referrer`, `utm_source`, `utm_medium`, `utm_campaign` text null, `created_at`. Indexes on `created_at`, `session_id`, `type`, `order_id`. Written only by `POST /store/analytics`. CLAUDE.md: the storefront no longer calls it (dead feed).

### 2.5 Store metadata settings (`store.metadata`, one store row)
Every key, by what owns it. **Save rule for all of them: `saveStoreMeta(patch)`** (`lib/store-meta.ts:11-19`): under the in-memory key lock `"store-meta"`, read the store again, write `metadata = {...current, ...patch}`; only the given top-level keys change. Medusa's `POST /admin/stores/:id` replaces the whole metadata, so nothing may send part of it. Exceptions that still read-then-write outside the lock: `markSeeded` (`lib/seed-marks.ts:23-29`, runs in a separate process at deploy) and the admin's language switch, which POSTs the full metadata it read (`admin/lib/lang.tsx:35-39`). The clone must give every key the same atomic merge (one `UPDATE ... SET metadata = metadata || $patch`, or separate columns/table).

Each getter normalises whatever is stored (missing, old shape, wrong type) into a complete valid value; a broken stored value never errors.

**`kc_delivery`** (`lib/delivery-settings.ts:16-27`) — `{free_over: int|null, inside_fee: int|null, outside_fee: int|null}`; default all null. A value counts only when it is an integer, >= 0 and <= max (`free_over` 1,000,000; fees 10,000); anything else reads as null. null = "owner has not set it". Writer: `POST /admin/kc/delivery`. The fees actually charged live on the shipping options (rule 37).

**`kc_display`** (`lib/display-settings.ts:13-20`) — `{discount_pill: bool, hero_image: string}`; default `{false, ""}`. `discount_pill` true only for literal `true`; `hero_image` trimmed, cut to 1000, non-string -> `""`. Writer: `POST /admin/kc/display`.

**`kc_product_page`** (`lib/product-page-settings.ts:17-67`) — `Pair = {en: string, bn: string}` (each trimmed, cut to 200; non-string -> `""`; empty = use the storefront's built-in wording).
```
strip:   { on: bool, lines: Pair[3] }          always exactly 3 (padded with empty pairs, extra dropped)
compare: { on: bool, title: Pair, rows: {q: Pair, us: Pair, them: Pair}[] }   rows kept only when q, us and them each have en or bn; max 6
help:    { on: bool, title: Pair, text: Pair }
packs:   { on: bool, options: int[] }          integers 1..10, unique, sorted ascending, max 5; empty -> [1,2,3]
```
`on` is true unless the stored block has literally `on: false`. Default: all on, all texts empty, packs `[1,2,3]`. Placeholders filled by the storefront: `{dhaka}`, `{request_days}`, `{return_days}`, `{hours}`. Writer: `POST /admin/kc/product-page`.

**`kc_shop_details`** (`lib/shop-details.ts:10-65`) — every field a string, default `""` (= storefront keeps what it shows today from its env / built-in values). Fields and max length: `phone 20, alt_phone 20, whatsapp 20, email 100, hours_en 80, hours_bn 80, address 200, area_en 60, area_bn 60, map_url 300, facebook 300, instagram 300, youtube 300, tiktok 300, tagline_en 80, tagline_bn 80, about_en 300, about_bn 300`. Cleaning per value: non-string -> `""`; collapse whitespace runs to one space, trim, cut to max. Phone fields: Bangla digits ০-৯ -> ASCII, must match `^\+?[0-9][0-9 ()-]{5,19}$`. Email: `^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$`. Link fields (`map_url, facebook, instagram, youtube, tiktok`): `http://` or `https://` in any case -> `https://`; a bare `host.tld[/…]` gets `https://` prepended; then cut to max; must match `^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$`. Reading: a stored value breaking its rule reads as `""`. Writer: `POST /admin/kc/shop-details`.

**`kc_rules`** (`lib/shop-rules.ts:11-28`) — `{cashier_discount_max: int 0..100 | null (null = no limit), owner_phone: "01XXXXXXXXX" | ""}`; default `{null, ""}`; read as `{...default, ...stored}`. Used by the till (cashier discount cap) and the day-close SMS. Hidden from cashiers in `GET /admin/stores` (`lib/roles.ts:51`). Writer: `POST /admin/kc/rules`.

**`kc_seeded`** (`lib/seed-marks.ts:9-29`) — array of step names already run on this database. Known names: `blog-2026-11`, `winter-2026-11`, `hero-pictures-2026-11`, `posters-2026-11`, `banner-slots-2026-11`, `descriptions-2026-11` (the last passed as `ONCE`). Writers: the seed scripts only.

**`kc_lang`** — `"en" | "bn"`; anything else = `en`. Language of the shop's own admin screens. Written by the admin client through Medusa's `POST /admin/stores/:id` with the full metadata (`admin/lib/lang.tsx:35-39`). The clone needs a proper endpoint for it (open question 1).

Owned by other domains (shape summarised, see their spec):
- **`kc_tax`** (`lib/tax.ts:22-23`) — `{on: bool, country: string, name: string, rate: number(percent), included: bool, number: string}`; default `{false, "bd", "VAT", 0, true, ""}`.
- **`kc_crm`** (`lib/crm.ts:24-25`) — `{auto: bool, days_before: number, counter_sms: bool}`; default `{true, 5, false}`.
- **`kc_loyalty`** (`lib/loyalty.ts:33-46`) — `{on: bool, earn_per_taka: number, point_taka: number, min_redeem: number, since: "YYYY-MM-DD"}`; default `{true, 100, 1, 500, "2026-10-07"}`.
- **`kc_meta`** (`lib/meta-ads.ts:44-71`) — `{token?: "enc:…", account?: digits, rate?: number>0}`; hidden from cashiers.
- **`kc_couriers`** (`lib/courier-settings.ts:7-13`) — `{steadfast?|pathao?|carrybee?: {on?: bool, <field>: string|"enc:…"}}`; hidden from cashiers.
- Secret sealing used by `kc_meta` and `kc_couriers` (`lib/courier-settings.ts:66-82`): key = SHA-256(`COOKIE_SECRET`); AES-256-GCM, 12-byte random IV; stored `"enc:" + base64url(iv ‖ 16-byte tag ‖ ciphertext)`; an unopenable value reads as `""` (falls back to env). Changing `COOKIE_SECRET` loses them.

Other mutable state this domain keeps outside the database (in process memory; must become durable or explicitly per-process in the clone): the bKash token cache, the per-cart payment lock, the key locks, the rate-limit buckets, the alert gates, the SSLCommerz "already reported" set, the SMS daily counter, and the disk/redis "last alerted" times.

### 2.6 Cart metadata written by this domain
- `cart.metadata.kc_paid_unplaced` (`lib/paid-unplaced.ts:12`): `{gateway: "bKash"|"SSLCommerz", ref: string, amount: number, error: string(<=200), at: ISO, alerted_at?: ISO, recovered_at?: ISO}`. `at` is kept from the first record. `recovered_at` is declared but nothing writes it (a placed cart is completed and drops out of the sweep anyway).
- Payment session `data` (2.7).

### 2.7 Payment session data (Medusa `payment_session.data`, per provider)
- Ids: SSLCommerz provider id `pp_sslcommerz_sslcommerz`, bKash `pp_bkash_bkash`, cash on delivery `pp_system_default` (`lib/checkout.ts:9-10`).
- bKash: on create `{amount, currency:"BDT"}`, session id `bk_<base36 ms>` (`modules/bkash/service.ts:117-123`); after `POST /store/payments/bkash`: `+ paymentID, amount_asked`; after execute: `+ trxID, transactionStatus:"Completed"`; after refund: `+ refundTrxID`.
- SSLCommerz: on create `{tran_id: "kc_<base36 ms>_<8 hex>", amount, currency: upper(currency_code)}`, session id = `tran_id` (`modules/sslcommerz/service.ts:106-113`); after authorise: `+ val_id, bank_tran_id, card_type, paid_status`; after refund: `+ refund_ref_id`.
- `updatePayment` (cart total changed) for both: `data = {...data, amount: new amount}`.

## 3. Endpoints

45 routes owned (counting each method), plus 2 Medusa routes relied on (3.10).

### 3.1 Banners
**GET /admin/kc/banners** — owner. Response `{banners: Banner[]}` (all fields), order `rank ASC, created_at DESC`, at most 200 (`api/admin/kc/banners/route.ts:6-9`).

**POST /admin/kc/banners** — owner. Body (`validators.ts:16-30`): `title` string min 1 (required); `image` string optional; `image_mobile` string|null; `link` string|null; `button_label` string max 40|null; `placement` slot enum optional (default `after_hero`); `active` bool; `starts_at`, `ends_at` ISO string|null|"" ; `rank` int. Refinement: `image` must be non-blank unless `placement === "pill"` -> 400 "A picture is required" (path `image`). Transform (`bannerFields`, `validators.ts:37-45`): pill with no image -> `image:""`; `link` trimmed, empty -> null; `button_label` trimmed, empty -> null; `image_mobile` empty -> null; dates `""`/null -> null else `new Date(s)` (an unparsable date string becomes an invalid date: open question 6). 201 `{banner}`.

**POST /admin/kc/banners/:id** — owner. Body: same fields all optional (the picture refinement is **not** applied on update). Same transform; only sent keys change. 200 `{banner}`. Unknown id: Medusa update error (404).

**DELETE /admin/kc/banners/:id** — owner. 200 `{id, object:"banner", deleted:true}`.

**GET /store/banners** — publishable key. `{banners: LiveBanner[]}`; `LiveBanner = {id, title, image, image_mobile, link, placement, button_label|null}` (`lib/banners.ts:9-14`). Live rule: rule 1. Cache: `Cache-Control: public, max-age=30, s-maxage=300, stale-while-revalidate=600` and `Vary: x-publishable-api-key` only when the request is GET with no `Authorization` and no `Cookie` header (`lib/cache-headers.ts:4-18`, `api/middlewares.ts:109`).

### 3.2 Popups
**GET /admin/kc/popups** — owner. `{popups}` newest first, max 200.

**POST /admin/kc/popups** — owner. Body (`api/admin/kc/popups/validators.ts:14-32`): `name` min 1 and `headline` min 1 required; `active` bool; `trigger` enum; `delay_seconds` int 0..600; `pages` array of page enum|null; `frequency_days` int 0..365; `body`, `image`, `code`, `cta_label`, `cta_url` string|null; `theme` enum `green|lime|ink|white`; `style` object (each key its enum)|null; `starts_at`, `ends_at` string|null. Transform (`:41-50`): the five texts trimmed, empty -> null; `code` upper-cased; dates as for banners. 201 `{popup}`.

**POST /admin/kc/popups/:id** — owner. Same body, every field optional. 200 `{popup}`. **DELETE /admin/kc/popups/:id** — 200 `{id, object:"popup", deleted:true}`.

**GET /store/popups** — publishable key. Reads `active = true`, newest first, **max 50**, then filters dates (rule 2). Each: `{id, trigger, delay_seconds, pages (null -> ["all"]), frequency_days, headline, body, image, code, cta_label, cta_url, theme (not in green|lime|ink|white -> "green"), style ({...defaults, ...valid stored style}; an invalid stored style -> defaults)}` (`api/store/popups/route.ts:6-18`). No cache header. The storefront picks which to show (one per visit, frequency in browser storage, never on bag/checkout/account).

### 3.3 Blog
**GET /admin/blog-posts?q=&status=&limit=&offset=** — owner. `limit` default 20, max 100; `offset` default 0; `status` filter only for `draft|published`; `q` = Medusa free-text search over `title`. Order `created_at DESC`. `{posts (all fields incl. content), count, limit, offset}` (`api/admin/blog-posts/route.ts:8-24`).

**POST /admin/blog-posts** — owner. Body (`validators.ts:3-16`): `title` min 1 required; `slug` string; `excerpt`|null; `content` string; `cover_image`|null; `tags` string[]|null; `author`|null; `lang` `en|bn`; `status` `draft|published`; `published_at` string|null; `seo_title`, `seo_description`|null. Server sets: `content ?? ""`, `tags ?? []`, `slug = uniqueSlug(slug || title)`, `status ?? "draft"`, `published_at` = given date, else now when status is published, else null (`route.ts:27-44`). 201 `{post}`.

**GET /admin/blog-posts/:id** — `{post}`; 404 when missing.

**POST /admin/blog-posts/:id** — owner. All fields optional (`PostUpdateBody`). Rules (`[id]/route.ts:13-32`): sent fields overwrite; if `slug` is sent and differs from the current one -> `uniqueSlug(slug || title || current.title, ignore=this id)`; `published_at` sent -> date or null; first publish (status published sent, no current `published_at`, none sent) stamps now. A republish of a post that already has a date keeps it. 200 `{post}`.

**DELETE /admin/blog-posts/:id** — `{id, object:"blog_post", deleted:true}`.

**GET /store/blog-posts?tag=&lang=&limit=&offset=** — publishable key. Only `status = published AND published_at <= now` (rule 7). `lang` filter only for `en|bn`. `limit` default 12, max 50. Order `published_at DESC`. With `tag`: all matching posts are read, filtered in memory by exact tag membership, `count` = matches, then sliced. Each post: `id, title, slug, excerpt, cover_image, tags, author, lang, published_at, updated_at, seo_title, seo_description, reading_minutes` (no `content`). `{posts, count, limit, offset}` (`api/store/blog-posts/route.ts:6-40`).

**GET /store/blog-posts/:slug** — publishable key. Slug URL-decoded; same published rule; 404 `"Post not found"`. `{post: {all fields incl. content, reading_minutes}}` (note: also returns `status`, `created_at`, `deleted_at`).

### 3.4 Delivery
**GET /admin/kc/delivery** — owner. `{delivery: {inside_fee, outside_fee, free_over, from_admin}, shop_url}`. `inside_fee`/`outside_fee` read from the shipping options (rules 37-38), `free_over` = effective amount (rule 39), `from_admin` = stored `free_over !== null`, `shop_url` = `STOREFRONT_URL` (`api/admin/kc/delivery/route.ts:10-18`).

**POST /admin/kc/delivery** — owner. Body: `free_over` int 0..1,000,000, `inside_fee` int 0..10,000, `outside_fee` int 0..10,000, each optional; a call changes only what it sends; `free_over: 0` turns free delivery off. Empty body -> 400 "Delivery amounts must be whole taka, 0 or more". Errors: region "Bangladesh" missing -> 404; a fee sent for an option that does not exist -> 404 `No delivery option called "<name>"`. Side effects: rules 40-41; history `delivery.change` "Delivery changed" `"inside Dhaka ৳A, outside ৳B, free over ৳C|no free delivery → …"` only when the printed sentence changed. Response = GET shape.

**GET /store/kc/delivery** — publishable key. `{delivery: {inside_fee, outside_fee, free_over}}` (0 = no free delivery). No cache header; storefront caches 60 s.

### 3.5 Display
**GET /admin/kc/display** / **GET /store/kc/display** — `{display: {discount_pill, hero_image}}`.
**POST /admin/kc/display** — owner. Body: `discount_pill` bool, `hero_image` string max 1000 (`""` removes); both optional. Merge: `normalize({...normalize(stored), ...body})`. History `display.change` "Shop display changed" with parts `"% off" sticker shown|hidden → …` and `first slide picture added|changed[ (removed)]`, only when something changed. 200 `{display}`. Store missing -> 404 "The store is not set up yet".

### 3.6 Product page words
**GET /admin/kc/product-page** / **GET /store/kc/product-page** — `{product_page}` (2.5 shape).
**POST /admin/kc/product-page** — owner. Body (`validators.ts:3-11`), each block optional and **replaces that block whole**: `strip {on: bool, lines: Pair[] max 3}`, `compare {on, title: Pair, rows: {q,us,them}[] max 6}`, `help {on, title, text}`, `packs {on, options: int 1..10 [] max 5}`; every Pair text max 200 (zod rejects longer, 400). Then normalised (rows missing a text dropped, packs sorted/unique/default). History `display.change` "Product page settings changed" `changed: strip, compare, …` (blocks whose JSON differs). 200 `{product_page}`.

### 3.7 Shop details
**GET /admin/kc/shop-details** / **GET /store/kc/shop-details** — `{shop_details}` (all 18 keys, strings).
**POST /admin/kc/shop-details** — owner. Body: any subset of the 18 keys, each string with its max length (zod, 400 past it). Problems (rule 42) -> 400 `"Please check: <keys>. Phone numbers are digits, links start with https://"`. Merge with the current normalised values; `""` clears a key. History `display.change` "Shop details changed" `key: "old" → "new"; …` for changed keys. 200 `{shop_details}`.

### 3.8 Shop rules
**GET /admin/kc/rules** — owner. `{rules: {cashier_discount_max, owner_phone}}`.
**POST /admin/kc/rules** — owner. Body: `cashier_discount_max` int 0..100 or null (**required**, message "Use a whole percent" for a fraction); `owner_phone` string trimmed max 20, optional/null. Phone normalised with `normalizeBdPhone`; a non-empty phone that does not normalise -> 400 "That mobile number is not valid (01XXXXXXXXX)". The whole key is replaced. History `rules.change` "Shop rules changed" `Cashier discount X → Y; daily SMS to <phone|nobody>` written **every time**, changed or not. 200 `{rules}`.

### 3.9 Online payments
**POST /store/payments/bkash** — publishable key; no customer auth, no rate limit, no body validation (rule 15). Body `{cart_id}`. Response `{url}`: the bKash approval page, or (already paid) the storefront thank-you URL. Errors: cart missing 404 "Cart not found"; completed 400 "This order is already placed"; no live bKash session 400 "Choose the payment method again"; gateway trouble 500 (`unexpected_state`, e.g. "bKash: <statusMessage>", "bKash token: …"). Flow: section 4, rules 15-20 and 22-23.

**POST /store/payments/sslcommerz** — same contract. Flow: rules 15-19, 24, 26.

**GET /payments/bkash/return?cart_id=&session_id=&paymentID=&status=** — public (bKash redirects the shopper's browser). Always answers **303** redirect to the storefront: success `{STOREFRONT_URL}/{STORE_COUNTRY}/checkout/complete?order=<order id>`; failure `{STOREFRONT_URL}/{STORE_COUNTRY}/checkout?step=payment&payment_error=<url-encoded message>` (`lib/checkout.ts:95-99`). Flow and messages: rule 21.

**GET and POST /payments/sslcommerz/return?cart_id=&result=success|fail|cancel** — public (SSLCommerz posts a form back). 303 as above. Flow: rule 25.

### 3.10 Medusa routes this domain relies on (the clone must provide them)
- **POST /hooks/payment/sslcommerz_sslcommerz** — the SSLCommerz IPN. Medusa keeps the raw body, emits `payment.webhook_received` (delayed, retried), answers 200 (400 "Webhook Error" only when the event cannot be emitted / provider unknown). The handler calls the provider's `getWebhookActionAndData` then `processPaymentWorkflow` (rules 26-27).
- **GET /health** — Medusa's plain liveness answer (200 "OK"); used by the container `HEALTHCHECK` (every 30 s, timeout 5 s, start period 90 s, 3 retries, `backend/Dockerfile:28-29`), the deploy checks and the till's online tick. It must not depend on Postgres/Redis.

### 3.11 Operations and misc
**GET /health/deep** — public. Checks `database` (`select 1`) and, only when `REDIS_URL` is set, `redis` (connect + `PING`, 2 s connect timeout, 1 retry). Each check runs in parallel with a 3 s limit: `ok` | `down` (threw) | `slow` (no answer in 3 s). 200 when all `ok`, else 503. Body `{ok: bool, database: "ok"|"down"|"slow", redis?: …}`. `Cache-Control: no-store` (`api/health/deep/route.ts:9-31`, `lib/health.ts:8-27`). Not reported to Telegram (path outside `/store`).

**GET /docs** — public. HTML Swagger UI page (title "<shop> API") loading `swagger-ui` 5.17.14 CSS/JS from cdnjs, reading `/docs/openapi.json`, `tryItOutEnabled`, `deepLinking`, `docExpansion:"list"`, models collapsed (`lib/api-docs.ts:12-26`). Traefik rewrites the API host's bare `/` to `/docs`.
**GET /docs/openapi.json** — public. The generated OpenAPI 3.0.3 spec (`api/docs/spec.ts`, built by `docs/mobile-api/build.py`) with `servers` replaced by `[{url:"/", description:"This server"}]`. The clone will generate its own spec (utoipa) but must keep these two addresses.

**POST /store/kc/client-error** — publishable key; rate limit 10 per 10 min per IP+path (429 `{message:"Too many attempts. Please wait a few minutes."}`). Body: `path` string trimmed max 200 (required), `message` trimmed max 300, `digest` trimmed max 80. Calls `reportError({kind:"page", where: routeKey(path), detail: message || "digest <digest>"})`. Stores nothing. **204** always (after validation).

**POST /store/analytics** — publishable key; rate limit 120 per minute per IP+path. Body `{events: AnalyticsEventInput[]}` (no schema validation). Missing/empty -> 400 `{error:"events array required"}` (note: `error`, not `message`). Only the first 50 events are kept. Each event: if it has no `country_code`, take `cf-ipcountry` when it is two letters and not `XX`/`T1`, lower-cased; no IP is stored or sent anywhere. Inserted as rows. 200 `{success:true, count}` (`api/store/analytics/route.ts`, `modules/analytics/service.ts:34-50`).

**GET /admin/kc/analytics-stream** — owner (session cookie works for EventSource). Server-sent events: headers `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`; first sends the events of the last 24 h (newest 200, oldest first), then every 5 s the events created in the last 5 s (may repeat or miss one at the boundary); each message `data: <event JSON with created_at ISO>\n\n`; stops on client close (`api/admin/kc/analytics-stream/route.ts`). CLAUDE.md: nothing feeds it now.

**GET /store/kc/app-home** — publishable key; public cache headers as `/store/banners`. One answer for the phone app's first screen; each part that fails comes back empty: `{banners: LiveBanner[], categories: [{id, name, handle, description|null, image: thumbnail of one published product in it | null}] (top-level only, sorted by rank, from the first 100 categories), winter_tag_id: id of product tag "winter" | null, region: {id, currency_code} of the region containing country "bd", else the first region, | null}` (`api/store/kc/app-home/route.ts`).

**GET /admin/custom**, **GET /store/custom** — Medusa starter leftovers: 200 with body "OK". Nothing uses them (open question 7).

## 4. Business rules

Content
1. A banner is live when `active` and `(starts_at null or <= now)` and `(ends_at null or >= now)`; both ends inclusive (`lib/banners.ts:5-6`). The store list reads at most **100** active banners ordered `rank ASC, created_at DESC`, then filters by date (`lib/banners.ts:10`).
2. A popup is live by the same date rule over at most **50** active popups, newest first (`api/store/popups/route.ts:8-10`).
3. A pill banner is the only placement without a picture; stored as `image = ""` (`api/admin/kc/banners/validators.ts:30,39`).
4. `button_label` max 40, trimmed, empty -> null; only the `slide` placement uses it (`validators.ts:23,41`).
5. Popup `code` is stored trimmed and upper-cased; it is display only and is not checked against promotions (`popups/validators.ts:45`).
6. Popup themes: the column allows eight names (old data), the API accepts four, the store answer maps anything else to `green` (`popups/validators.ts:5,28`, `store/popups/route.ts:14`).
7. Blog store visibility: `status = published AND published_at <= now()`; a future `published_at` schedules the post (`store/blog-posts/route.ts:18`, `[slug]/route.ts:11-15`).
8. Blog slug unique by suffix `-2..-199`, then `-<ms>`; a changed slug on update ignores the post's own row (`helpers.ts:5-14`, `[id]/route.ts:19-21`). The unique index is the final guard.
9. First publish stamps `published_at = now` when none is set or sent; create with status published and no date also stamps now (`route.ts:37-41`, `[id]/route.ts:26-28`).
10. `reading_minutes = max(1, round(words/200))` (`modules/blog/utils.ts:12-13`).
11. Store blog list with `tag`: exact, case-sensitive membership in the `tags` array; `count` is the filtered count (`store/blog-posts/route.ts:28-32`).

Settings
12. Every settings save goes through `saveStoreMeta` (read-again, merge given keys, one lock) (`lib/store-meta.ts:11-19`).
13. Display, product page, shop details: `next = normalize({...normalize(stored), ...input})` (`display-settings.ts:31`, `product-page-settings.ts:78`, `shop-details.ts:62`). Product page merges at **block** level; shop details at **field** level.
14. Rules replace the whole `kc_rules` key (`shop-rules.ts:25-26`).

Payments (shared)
15. The store payment routes take `cart_id` from the body unchecked, and both return routes take `cart_id` from the query unchecked (`api/store/payments/bkash/route.ts:9`, `api/payments/bkash/return/route.ts:10-18`, `api/payments/sslcommerz/return/route.ts:21-22`). **The clone must require a non-empty, well-formed `cart_id` (400) on all four**: an undefined id passed to a query filter matches every row in Medusa (Medusa's own comment in `process-payment.js`), so a missing id could act on an arbitrary cart.
16. `cartForPayment(cartId, provider)` (`lib/checkout.ts:36-55`): cart must exist (404 "Cart not found"), must not be completed (400 "This order is already placed"), and must have a payment session for that provider whose status is not `canceled` (400 "Choose the payment method again"). Returns cart total, currency, email, shipping address, item titles/quantities, and the session.
17. `withCartLock(cartId, fn)` (`lib/checkout.ts:69-79`): work for one cart runs strictly one after another, in order; a failure does not block the next; in memory (single server). The clone must make this cross-process (`SELECT … FOR UPDATE` on the cart, or an advisory lock) because it guards against charging twice.
18. `placeOrder(cartId)` (`lib/checkout.ts:82-93`): run cart completion; if it throws but the cart already has an order, return that order id (idempotent); else rethrow.
19. Amount equality is to the paisa: `round(a*100) == round(b*100)` (`lib/payment-amount.ts:2`).

bKash (Tokenized Checkout v1.2.0-beta)
20. **Start** (`api/store/payments/bkash/route.ts:8-41`), all inside the cart lock: load cart+session (rule 16). If the session already has a `paymentID`, ask bKash its status; if `transactionStatus === "Completed"`, store `trxID` and `transactionStatus:"Completed"` on the session, place the order and return the success URL (no second charge). Otherwise create a bKash payment: `amount = cart.total` (2 decimals), `payerReference = normalized shipping phone || "customer"`, `merchantInvoiceNumber = cart id` (first 40 chars), `callbackURL = {MEDUSA_BACKEND_URL}/payments/bkash/return?cart_id=<cart>&session_id=<session>`. Save on the session `paymentID` (the newest one; only it may be executed) and `amount_asked = cart.total`. Return `{url: bkashURL}`.
21. **Return** (`api/payments/bkash/return/route.ts:9-59`): `status != "success"` -> fail redirect "bKash payment was cancelled." (status `cancel`) or "bKash payment failed. Please try again." (anything else); nothing charged. On success, inside the cart lock, in this order (every check that prevents a second charge comes before execute, because bKash takes the money only on execute):
    a. cart already has an order -> success redirect with it;
    b. load the cart's own session (the `session_id` in the URL is ignored); if `paymentID` missing or not equal to the session's `paymentID` -> fail "This bKash payment was replaced by a newer one, so nothing was charged. Please pay again from this page.";
    c. if `amount_asked` is a number and differs from the current `cart.total` (rule 19) -> fail "Your bag changed after this bKash payment was started, so nothing was charged. Please pay again.";
    d. execute; `transactionStatus != "Completed"` -> error (not charged);
    e. `charged = {ref: trxID || paymentID, amount: exec.amount if > 0 else cart.total}`; if asked and executed amounts differ -> Telegram `paymentMismatch` (continue);
    f. store `paymentID, trxID, transactionStatus:"Completed"` on the session; place the order; success redirect.
    Any thrown error: log warning; if money was charged (`charged` set) -> `flagPaidUnplaced` (rule 28) and fail "Your bKash payment went through but we could not place the order yet. We have been told and will finish it; you do not need to pay again. Contact us with your phone number if you do not hear from us."; else fail "We could not confirm your bKash payment. If money was taken, contact us with your phone number."
22. bKash provider authorise/status (`modules/bkash/service.ts:110-134,167-170`): completed when session data has `transactionStatus Completed` and `trxID`, else query by `paymentID` and accept `Completed`. Completed -> status `captured` (money already taken); otherwise `pending`. Capture, cancel, delete are no-ops. No webhook (`not_supported`).
23. bKash token: one client per process; grant token reused until 60 s before expiry (`expires_in`, default 3600 s) (`service.ts:51-68`, `lib/checkout.ts:22-33`).

SSLCommerz (v4)
24. **Start** (`api/store/payments/sslcommerz/route.ts:7-49`): load cart+session. If any attempt for the session's `tran_id` is already paid (`VALID`/`VALIDATED`), place the order inside the cart lock and return the success URL (no second page). Else open a gateway session with: `tran_id` (session's), `total_amount = cart.total` to 2 decimals, `currency BDT`, `success_url/fail_url/cancel_url = {MEDUSA_BACKEND_URL}/payments/sslcommerz/return?cart_id=<cart>&result=success|fail|cancel`, `ipn_url = {MEDUSA_BACKEND_URL}/hooks/payment/sslcommerz_sslcommerz`, `value_a = session id`, `value_b = cart id`, customer and shipping name (first+last, else "Customer"), email (cart email, else a fixed placeholder), phone (normalised, else raw, else a fixed dummy), `add1` (else "N/A"), city (else "Dhaka"), postcode (else "1000"), country "Bangladesh", `shipping_method "Courier"`, `num_of_item` = sum of quantities, `product_name` = item titles joined ", " cut to 250 (else the shop name + " order"), `product_category "Health & Beauty"`, `product_profile "physical-goods"`. Return `{url: GatewayPageURL}`. Note: the start is **not** inside the cart lock (only the already-paid placement is).
25. **Return** (GET or POST, `api/payments/sslcommerz/return/route.ts:20-41`): the posted status is never trusted. `result != success` -> fail "Payment was cancelled. Choose a payment method to try again." (cancel) or "Payment failed. Please try again or choose cash on delivery.". Success: inside the cart lock, `placeOrder` (cart completion authorises the session, which asks SSLCommerz, rule 26); success redirect. **Gap:** the success branch does not check that the cart's chosen session is the SSLCommerz one (`cartForPayment` runs only in the failure path), so this public URL with `result=success` and the id of a cart whose only session is cash on delivery would place that order (manual provider authorises at once). Anyone holding a cart id can do the same through the normal COD checkout, so the harm is small, but the clone must, before completing, require an SSLCommerz session on the cart and a paid attempt at the gateway. On error: ask SSLCommerz whether this cart's `tran_id` has a paid attempt; if yes `flagPaidUnplaced` with `ref = bank_tran_id || val_id || tran_id`, `amount` of the first paid attempt; then fail "We could not confirm your payment yet. If money was taken, contact us with your phone number." A return nobody paid for is not reported.
26. SSLCommerz authorise/status (`modules/sslcommerz/service.ts:99-127,162-165`): query all attempts for `tran_id`; paid = an attempt with status `VALID` or `VALIDATED` **and** `amount + 0.5 >= session data amount`. Paid -> `captured` with `val_id, bank_tran_id, card_type, paid_status` added; else `pending`.
27. **IPN** (`service.ts:168-184`): body is the parsed form (or parsed from raw urlencoded). Need `val_id` and `value_a` (session id) else `not_supported`. Validate `val_id` server-to-server; if validator status `VALID|VALIDATED` and its `tran_id` equals the posted `tran_id` -> run the double-payment check (rule 29) and return `successful {session_id, amount: validated amount}`. If posted status `FAILED|CANCELLED` -> `failed {session_id, amount}`. Else `not_supported`. Medusa's `processPaymentWorkflow` then (for `successful`): locks the cart (30 s / 2 min), captures an existing payment or authorises the session (autocapture) and captures, releases the lock, and if the cart has no order yet completes it (failure of that completion does not fail the webhook). The return route and the IPN can both try to complete the same cart; Medusa's cart lock plus rule 18 make that safe.
28. **Money taken, no order** (`lib/paid-unplaced.ts`): `flagPaidUnplaced(cart, {gateway, ref, amount, error})` never throws: writes `kc_paid_unplaced` (keeping `at` from before, error cut to 200); tells the owner (`TG.paidNoOrder`) only if `alerted_at` is absent or >= 6 h old, then stamps `alerted_at`. If the cart cannot even be read/written, logs and still sends the Telegram message. The job (rule 70) retries.
29. **Paid twice** (SSLCommerz only; `service.ts:84-92`, `lib/double-payment.ts:5-14`): two payment pages of one bag can both be paid. On each paid IPN, list attempts for the `tran_id`, keep paid ones unique by `val_id`, everything after the first is "extra"; extras not yet reported (in-memory set) -> mark reported, log, Telegram `TG.doublePayment {gateway, cart: value_b || tran_id, amount of first paid, times, refs (bank_tran_id or val_id)}`. Nothing is refunded automatically. The clone must keep the reported set durable (a restart re-alerts today).
30. bKash cannot be paid twice by design: only the newest `paymentID` on the session is executed, an already-completed `paymentID` short-circuits to placing the order (rules 20-21).
31. Refunds go through the provider when staff refund a payment (Medusa refund workflow): bKash `POST /checkout/payment/refund {paymentID, trxID, amount (2 dp), sku:"refund", reason:"<shop> refund"}`, success only when `transactionStatus === "Completed"`, stores `refundTrxID`, else error "bKash refund failed: <statusMessage|unknown>" (`modules/bkash/service.ts:140-153`). SSLCommerz needs `bank_tran_id` (else error "No SSLCommerz bank_tran_id to refund"); `GET /validator/api/merchantTransIDvalidationAPI.php?bank_tran_id&refund_amount&refund_remarks&refe_id=rf_<ms>&<auth>`, success only when `APIConnect == "DONE"` and `status` in `success|processing`, stores `refund_ref_id`, else "SSLCommerz refund failed: <errorReason|status|unknown>" (`service.ts:133-148`).
32. Online payment methods are offered only when their keys exist: the provider is registered only if `SSLCOMMERZ_STORE_ID` / `BKASH_APP_KEY` is set (`medusa-config.ts:87-114`), and `sync-settings` puts on the Bangladesh region exactly the enabled ones among `pp_system_default, pp_sslcommerz_sslcommerz, pp_bkash_bkash` (`scripts/sync-settings.ts:22-26`). Cash on delivery is always on.
33. Sandbox vs live: `SSLCOMMERZ_LIVE` / `BKASH_LIVE` read by `flag()` (rule 50). Hosts: SSLCommerz live `https://securepay.sslcommerz.com`, sandbox `https://sandbox.sslcommerz.com`; bKash live `https://tokenized.pay.bka.sh/v1.2.0-beta/tokenized`, sandbox `https://tokenized.sandbox.bka.sh/v1.2.0-beta/tokenized`. `*_BASE_URL` overrides (mocks) pass through `realBaseUrl` (rule 51); trailing `/` stripped.
34. A paid order is "prepaid": the `order.placed` handler sets `kc_confirmation: "confirmed"` (unless staff already set one) and `kc_payment: "prepaid"` for non-COD orders (`subscribers/order-sms.ts:24-28`).
35. Cart completion rejects a cart without a valid mobile number **before** authorising payment (`workflows/hooks/complete-cart.ts:10-13`). For bKash the money is taken before completion, so such a cart lands in `kc_paid_unplaced` and the sweep keeps failing; the storefront validates the phone first.
36. Storefront side: after saving address, delivery method and `initiatePaymentSession(provider)`, the storefront POSTs `/store/payments/<gateway>` `{cart_id}` and sends the browser to `url` (`storefront/src/lib/data/checkout.ts:40-112`). `/checkout/complete?order=` (storefront) accepts only `order_[\w]+`, sets an order-access cookie, clears the cart cookie and shows the order.

Delivery
37. **What the checkout charges is the price on the two shipping options named exactly "Inside Dhaka" and "Outside Dhaka"**; every printed fee is read back from them (`lib/delivery-settings.ts:7-14,83-87`).
38. Current fee of an option (`currentFee`, `:43-49`): among prices with currency bdt (missing currency counts as bdt), take the one whose only rule is `region_id`; else the one with no rules; a price with any other rule (the free one) never counts; not found / not a finite number >= 0 -> env fallback (`INSIDE_DHAKA_FEE` default 70, `OUTSIDE_DHAKA_FEE` default 130; `envFee`, `:65-69`).
39. Effective free-delivery amount (`effectiveFreeOver`, `:30-34`): stored `free_over` if not null (0 = off); else `FREE_DELIVERY_OVER` env if a finite number > 0 (rounded); else 0.
40. Price list written onto each option (`shippingPrices`, `:52-59`): `{currency bdt, amount fee}`, `{region_id, amount fee}`, and when threshold > 0 `{currency bdt, amount 0, rule item_total gte threshold}`.
41. Save (`saveDelivery`, `:126-141`) runs under key lock `"kc-delivery"`: reject when no key was sent or any sent value is not a valid whole number; `next = {...normalized stored, ...sent}`; write the options first (`applyFreeDelivery(effectiveFreeOver(next), fees sent)`), then the metadata, so a failure leaves the old setting. A fee not sent keeps the option's current fee (so a fee changed on Medusa's own screen survives). `applyFreeDelivery` throws when the "Bangladesh" region is missing or a fee is sent for a missing option (`:93-103`).
42. Shop details validity (`shopDetailProblems`, `lib/shop-details.ts:40-45`): a key is a problem when its cleaned value is non-empty, has a rule, and fails it. Empty is always fine.
43. Shop rules: `owner_phone` normalised to `01XXXXXXXXX`; invalid non-empty -> 400 (`shop-rules.ts:23-24`).

Seeds
44. A one-time data step checks `kc_seeded`; if its name is present it does nothing (unless `FORCE=1`); after its work it appends its name (`lib/seed-marks.ts:17-29`). A seed must never fail a deploy.

Configuration
45. In production the backend refuses to start when `JWT_SECRET` or `COOKIE_SECRET` is missing, shorter than 16, or equals (any case) `supersecret`, `changeme`, `change-me` or `secret` (`medusa-config.ts:9-15`).
46. Redis-backed cache, event bus, workflow engine and locking are used only when `REDIS_URL` is set; otherwise in-memory (`medusa-config.ts:59-81`).
47. Worker mode `MEDUSA_WORKER_MODE` default `shared` (one process serves HTTP and runs jobs).
48. Over a plain `http://` backend URL the session cookie is not `Secure` (`medusa-config.ts:133`).
49. Files are stored on local disk `static/` and served at `{MEDUSA_BACKEND_URL}/static/<file>` (`medusa-config.ts:189-204`); the Docker volume `uploads` is mounted at `/server/static`.
50. `flag(name)` (`lib/flags.ts:11-28`): trimmed, lower-cased; `true|1|yes|on` = true; `false|0|no|off|""` = false; anything else = false and logged once: `[config] NAME="value" is not true or false, so it is treated as false. Fix the spelling.`
51. `realBaseUrl(name, raw)` (`lib/flags.ts:31-49`): empty -> none (real provider); in production, a local address (hostname `localhost`, `127.*`, `::1`, `0.0.0.0`, `host.docker.internal`, `*.localhost`, `*.local`) is ignored with an error log and the real provider used; else the override is used.
52. Boot check, production only, never stops the server (`lib/config-check.ts:8-22`, `loaders/config-check.ts`): warns (`[config] …`) when `SMTP_HOST` empty; when `TELEGRAM_BOT_TOKEN` or `TELEGRAM_CHAT_ID` empty; when a gateway has keys (`SSLCOMMERZ_STORE_ID` / `BKASH_APP_KEY`) but its live flag is not true (sandbox); when a live flag is set but unrecognised.
53. Every outgoing provider `fetch` has a 20 s abort (`lib/http-timeout.ts:6-12`): bKash, SSLCommerz, SMS. Telegram has 8 s, `telegram-chat` 10 s. SMTP: connect 10 s, greeting 10 s, socket 20 s (`modules/email/service.ts:38-40`).

Messaging
54. `sendSms` never throws; skips invalid numbers; enforces a global per-process daily cap `SMS_DAILY_CAP` (default 1000), reset at Dhaka midnight; when the cap is first hit that day the owner gets `TG.smsCapHit` (`lib/sms.ts:9-34`).
55. SMS provider without `SMS_API_KEY`: logs `[sms:dev] to <phone>: <text>` and succeeds. Phone must normalise to a BD mobile, text non-empty, else error (`modules/sms/service.ts:61-78`).
56. E-mail is sent only to a real address (not empty, has `@`, not ending `@phone.invalid`) (`lib/emails.ts:19,161-170`); never throws. Without `SMTP_HOST` it logs `[email:dev] to <to>: <subject>`. Needs `to`, `subject`, `html`. From = `EMAIL_FROM` or the SMTP user; reply-to `EMAIL_REPLY_TO`.
56a. E-mail templates (`lib/emails.ts:86-207`; HTML tables, inline styles, 600 px; every interpolated value HTML-escaped; footer uses `STORE_PHONE` else `SUPPORT_PHONE`, `WHATSAPP_NUMBER` (wa.me link), `STORE_NAME`, `STORE_ADDRESS`, links under `{STOREFRONT_URL}/{STORE_COUNTRY}`, the logo `{STOREFRONT_URL}/<logo png>`):
    - `order-placed` (from `order.placed`, `subscribers/order-sms.ts:35`): items with thumbnail, quantity x unit price, bundle title; totals (items, discount when non-zero, delivery or "Free", "Pay on delivery" for COD else "Paid"); delivery address; intro differs for COD vs prepaid.
    - `order-shipped` (courier booked, `api/admin/kc/orders/[id]/courier/route.ts:68`): courier name via `courierLabel`, tracking code; COD says the amount to keep ready, prepaid says nothing to pay.
    - `order-delivered` (marked delivered by staff or courier sync, `api/admin/kc/orders/[id]/delivered/route.ts:50`, `lib/courier-sync.ts:71`): up to 4 items with review links.
    - `welcome` (`subscribers/customer-welcome.ts:9`, phone sign-up `api/store/phone-auth/register/route.ts:33`): greeting and three perks.
    - `support-ticket-staff` to `SUPPORT_EMAIL` else `STORE_EMAIL` and `support-ticket` receipt to the customer when they gave an e-mail (`api/store/support-tickets/route.ts:34-35`): ticket number, topic, order number, message, reply-within hours.
    - The admin can preview templates (`api/admin/kc/email-preview`, not in this domain's route list).
    The first-name fallback in greetings is "there".
57. Telegram `tellOwner(text)` (`lib/telegram.ts:18-42`): needs `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (comma-separated, several chats); else logs `[telegram:dev] <text without tags, newlines as " | ">` and returns false. Sends to each chat; returns true if any succeeded; never throws; never logs the URL (it carries the token).
58. Telegram texts escape `&`, `<`, `>` in everything interpolated; HTML parse mode; link previews off. Message catalogue `TG` (`lib/telegram.ts:57-191`): `doublePayment, paidNoOrder, paidRecovered, paymentMismatch, courierSyncDown, offlineRejected, offlineOverCap, diskLow, smsCapHit, order, error, ticket, redisFull, dayClosed, morning`. Each starts with one symbol for its kind and puts the key figure in bold. The clone should keep the same information per message; exact wording may be re-written.
59. Time zone: jobs run on the server's clock (UTC); `0 3 * * *` = 09:00 Dhaka, `0 5 * * *` = 11:00 Dhaka, `30 21 * * *` = 03:30 Dhaka.

Alert gate
60. `reportServerErrors` (`lib/error-alerts.ts:60-68`): on response finish, status >= 500 -> `reportError({kind:"server", where: "<METHOD> <routeKey(originalUrl path)>", detail:"HTTP <code>"})`. Skips `/health` and `/store/kc/client-error*`. It only observes; never changes or delays the answer.
61. `routeKey(path)` (`:32-38`): drop the query; each segment that is all digits, or `letters_<10+ alnum>` (a Medusa id), or 16+ hex/dash chars becomes `:id`; cut to 120.
62. Gate (`makeAlertGate`, `:13-29`), one per kind (`server`, `page`), key `<kind>:<where>`: count every occurrence; send only if this key was not sent in the last 15 min **and** fewer than 6 messages of this kind were sent in the last hour; the sent message carries `×N` = occurrences since the last send (including this one), then the count resets. Map is pruned past 500 keys.
63. The two kinds have separate hourly budgets so fake browser errors cannot silence a real payment 5xx (`:40-42`).
64. Alert text never includes who the visitor was; detail cut to 200 (`TG.error`).
65. `reportError` never throws.
66. Page errors arrive through `POST /store/kc/client-error` (3.11); the storefront's error screens call it.

Rate limits used here (`lib/rate-limit.ts`)
67. `rateLimit(max, window)`: key `clientIp + ":" + lower-cased path without trailing slashes`; sliding window of timestamps; over -> 429 `{message:"Too many attempts. Please wait a few minutes."}`. In memory.
68. `clientIp` (`:24-33`): the socket peer (with `::ffff:` removed); only when the peer is private (127/8, 10/8, 172.16/12, 192.168/16, ::1, fc00::/7) believe first `CF-Connecting-IP`, then first `X-Forwarded-For`, when they are valid IPs; else the peer.

## 5. Background jobs, event handlers, scripts

### 5.1 Scheduled jobs (`jobs/*.ts`; all "never throw" except where noted)
| name | cron (UTC) | what | owner |
|---|---|---|---|
| kc-paid-unplaced | `*/10 * * * *` | rule 70 below | this domain |
| kc-disk-watch | `*/30 * * * *` | free disk < 15% of the backend's working-dir filesystem (`statfs`) -> `TG.diskLow {freeGb (1 dp), totalGb}`, then at most every 6 h; unknown size never alarms (`lib/disk-watch.ts:8-14`) | this domain |
| kc-redis-memory | `*/30 * * * *` | only with `REDIS_URL`: `INFO memory` -> `used_memory`/`maxmemory`; no cap = nothing; fill >= 70% -> `TG.redisFull {usedMb, maxMb}`, then at most every 6 h (`lib/redis-watch.ts:9-27`) | this domain |
| kc-otp-cleanup | `30 21 * * *` | delete `kc_otp_code` rows older than 7 days | auth |
| kc-owner-morning | `0 3 * * *` | skip without `TELEGRAM_BOT_TOKEN`; dashboard figures -> `TG.morning` | dashboard |
| kc-refill-reminder | `0 5 * * *` | CRM auto reminders | CRM |
| kc-abandoned-cart | `*/30 * * * *` | one SMS per consenting cart untouched 1-24 h; mark `kc_abandoned_sms` | marketing |
| kc-back-in-stock | `*/30 * * * *` | SMS for stock alerts; close only when sent | catalogue |
| kc-courier-sync | `*/30 * * * *` | courier status sync | couriers |
| kc-loyalty-backfill | `*/30 * * * *` | award missing points | loyalty |

70. **kc-paid-unplaced** (`jobs/paid-unplaced.ts`, `lib/paid-unplaced.ts:38-69`): read every cart (paged) with `completed_at` null and `updated_at` within the last 7 days, newest first; keep those with `kc_paid_unplaced` and no `recovered_at`; for each, `placeOrder`. Success -> `TG.paidRecovered {cart, order, gateway, amount}`. Failure -> if `shouldRemind` (6 h), `TG.paidNoOrder` with the new error and stamp `alerted_at` + new error on the cart. Logs `[paid-unplaced] N cart(s): P placed, S still waiting` when any were marked. A cart marked more than 7 days ago that is not touched since drops out silently (open question 4). In-process "last alerted" for disk and redis resets on restart.

### 5.2 Event handlers touching this domain
- `order.placed` -> `subscribers/order-sms.ts`: sets `kc_confirmation`/`kc_payment` (rule 34), SMS, e-mail. Also `order-telegram`, `order-cost`, `order-capi` (other specs).
- `payment.webhook_received` (Medusa) -> provider `getWebhookActionAndData` -> `processPaymentWorkflow` (rule 27).
- Loader `loaders/config-check.ts` at boot (rule 52).

### 5.3 Scripts (`scripts/*.ts`, run with `medusa exec`; in the container as `./src/scripts/<name>.js`)
| script | inputs (env) | does | idempotency |
|---|---|---|---|
| setup-store | `INSIDE_DHAKA_FEE` (70), `OUTSIDE_DHAKA_FEE` (130) | store name + BDT default currency + default sales channel; region "Bangladesh" (bdt, country bd, `pp_system_default`, automatic taxes); tax region bd (`tp_system`); stock location "Dhaka Warehouse" linked to manual fulfilment and the channel; default shipping profile; fulfilment set "Bangladesh Delivery" with service zone Bangladesh; shipping options "Inside Dhaka" (code `inside-dhaka`, "Delivery in 1-2 days") and "Outside Dhaka" (`outside-dhaka`, "2-4 days"), flat, manual provider, prices bdt + region, rules `enabled_in_store = true`, `is_return = false`; the 9 top categories (handles `supplements, health-care, beauty, baby-mom, medical-devices, nutrition, medical-orthopedic-surgical, sexual-wellness, grocery`, rank by order); a publishable API key linked to the channel (prints the token) | skips what exists by name; always re-applies store name/currency |
| sync-settings | `FREE_DELIVERY_OVER`, `INSIDE_DHAKA_FEE`, `OUTSIDE_DHAKA_FEE` | region payment providers (rule 32); `applyFreeDelivery(effective threshold, {Inside: stored or env, Outside: stored or env})`; sets `is_tax_inclusive = true` on every fixed-amount promotion that is not | safe every deploy |
| seed-blog | `FORCE` | adds the bundled articles (`scripts/data/blog-posts.ts`) whose slug does not exist; never changes existing posts | step `blog-2026-11` |
| seed-winter | `FORCE` | product tag `winter` (create if missing); adds it to a fixed list of product handles (keeps other tags) | step `winter-2026-11` |
| seed-hero-pictures | `FORCE` | uploads a bundled PNG and sets `kc_hero_image` on category `baby-mom` unless it already has one (then just marks); no `baby-mom` -> not marked, retried next time | step `hero-pictures-2026-11` |
| seed-posters | `FORCE` | 3 `after_hero` banners (website + phone picture uploaded, rank 0-2) | step `posters-2026-11`; **not** run by deploys (issue #203) |
| seed-banner-slots | `FORCE` | 18 placeholder banners for `strip, deals, brands, offers, concerns`, rank per placement | step `banner-slots-2026-11`; not run by deploys |
| tidy-descriptions | `APPLY=1` to write (else dry run), `ONCE=<step>` | moves description sections into product `kc_*` fields; never overwrites filled fields | with `ONCE`, marked after an applied run |
| import-shopify | `SHOPIFY_URL`, `IMPORT_FILE`, `IMPORT_LIMIT` | import catalogue (catalogue spec) | skips existing handles |
| set-stock | `STOCK_FILE` (CSV `sku,quantity,cost,tax`) | shelf counts, cost, per-product tax | per row |
| telegram-chat | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | lists chats from `getUpdates`; with a chat id sends a test message | read-only |
| reset-password | `ADMIN_EMAIL`, `NEW_PASSWORD` (>= 8) | lists admin logins; sets a staff password via the emailpass provider; never logs the password | — |

Uploads in seeds go through Medusa's file upload (public access), so the image URL is `{MEDUSA_BACKEND_URL}/static/...`.

## 6. Outside services

All requests carry a timeout (rule 53). The clone uses `reqwest` with the same limits.

### 6.1 bKash Tokenized Checkout (`modules/bkash/service.ts`)
- Token: `POST {base}/checkout/token/grant`, headers `content-type/accept: application/json`, `username`, `password`; body `{app_key, app_secret}`. Response `id_token`, `expires_in`. Missing `id_token` -> error "bKash token: <statusMessage|msg|failed>".
- Every other call: `POST {base}<path>`, headers `authorization: <id_token>` (no "Bearer"), `x-app-key`, JSON. An unreadable body is treated as `{}`.
- Create `/checkout/create` `{mode:"0011", payerReference, callbackURL, amount:"<2dp>", currency:"BDT", intent:"sale", merchantInvoiceNumber}` -> needs `bkashURL` and `paymentID`, else error "bKash: <statusMessage|could not start payment>".
- Execute `/checkout/execute {paymentID}` -> `transactionStatus`, `trxID`, `amount`, `statusMessage`.
- Status `/checkout/payment/status {paymentID}` -> `transactionStatus`, `trxID`.
- Refund `/checkout/payment/refund` (rule 31).
- bKash redirects the browser to `callbackURL` with `paymentID` and `status=success|failure|cancel`.
- Options validated at start: `app_key, app_secret, username, password` required.

### 6.2 SSLCommerz v4 (`modules/sslcommerz/service.ts`)
- Create session: `POST {base}/gwprocess/v4/api.php`, multipart form with all fields + `store_id`, `store_passwd`. Needs `status == "SUCCESS"` and `GatewayPageURL`, else "SSLCommerz: <failedreason|could not start payment>". Returns also `sessionkey` (unused).
- Validate: `GET {base}/validator/api/validationserverAPI.php?val_id=…&store_id&store_passwd&v=1&format=json` -> `status`, `tran_id`, `amount`.
- Attempts by transaction: `GET {base}/validator/api/merchantTransIDvalidationAPI.php?tran_id=…&<auth>` -> `element[]` (each `status`, `val_id`, `bank_tran_id`, `amount`, `card_type`); non-array -> none.
- Refund: same validator path with refund params (rule 31).
- Browser returns: form POST to success/fail/cancel URLs. IPN: form POST to `ipn_url` with `val_id, tran_id, status, amount, value_a, value_b, …`.

### 6.3 SMS gateways (`modules/sms/service.ts:15-39`)
Number sent as `8801XXXXXXXXX`. Form-urlencoded POST.
- BulkSMSBD (default; `SMS_PROVIDER` unset or anything but `alpha`): `{base|https://bulksmsbd.net}/api/smsapi` with `api_key, senderid, number, message, type=text`; success when `response_code == 202` (id `message_id`); else error `<error_message|success_message|SMS failed> (<response_code|http status>)`.
- Alpha SMS (`SMS_PROVIDER=alpha`): `{base|https://api.sms.net.bd}/sendsms` with `api_key, msg, to`, `sender_id` only when set; success when `error == 0` (id `data.request_id`); else `<msg|SMS failed> (<error|http status>)`.

### 6.4 SMTP — nodemailer; port default 587; `SMTP_SECURE` via `flag`; auth only with `SMTP_USER`. Timeouts rule 53.

### 6.5 Telegram — `POST https://api.telegram.org/bot<token>/sendMessage {chat_id, text, parse_mode:"HTML", link_preview_options:{is_disabled:true}}`, 8 s; failure logged with status and 200 chars of the reply. `getUpdates` only in the `telegram-chat` script.

### 6.6 Cloudflare — only from the deploy script: `POST https://api.cloudflare.com/client/v4/zones/<CF_ZONE_ID>/purge_cache {"purge_everything":true}` with `Authorization: Bearer <CF_API_TOKEN>`, 30 s; success when the reply contains `"success":true`; never fails a deploy. The backend reads `cf-ipcountry` (analytics) and `CF-Connecting-IP` (rate limits).

### 6.7 Swagger UI assets from cdnjs (browser side only).

## 7. Medusa behaviour this domain relies on (to reimplement)
1. **Payment providers and sessions**: a cart has one payment collection; `initiatePaymentSession(provider)` creates a session by calling the provider's `initiatePayment` (session id and `data` from 2.7); a cart total change calls `updatePayment` (amount refreshed). Session statuses include `pending`, `authorized`, `captured`, `canceled`. Provider ids are `pp_<module id>_<identifier>`.
2. **Cart completion** (`completeCartWorkflow`): validate hook (phone rule 35), authorise the session via the provider's `authorizePayment` (both gateways answer `captured` because money is already taken), create the order, reserve stock, emit `order.placed`; a completed cart has `completed_at` and an `order` link. Medusa locks the cart during completion. The clone needs: one completion per cart (idempotent: a second call returns the existing order), payment recorded as captured with the gateway references.
3. **Payment webhooks** `POST /hooks/payment/:provider` with raw body kept, async processing with retries, `processPaymentWorkflow` semantics (rule 27).
4. **Refunds**: staff refund through Medusa's payment refund, which calls the provider's `refundPayment` with the payment data and amount.
5. **Regions and payment providers**: region "Bangladesh" (bdt) lists its allowed providers; a disabled provider cannot be attached (`scripts/sync-settings.ts:21-23`). The storefront lists region providers in the order `pp_system_default, pp_bkash_bkash, pp_sslcommerz_sslcommerz`.
6. **Shipping options and prices**: the two named options with a price set holding currency prices, region prices and rule-based prices (`item_total gte N`); Medusa picks the applicable price for a cart (region price wins; the ৳0 rule price applies from the threshold). The clone computes the delivery charge itself from `kc_delivery` (or an equivalent table) but must reproduce: fee by Inside/Outside Dhaka option, free when items total >= threshold (open question 3 on what "item_total" includes).
7. **Store record and metadata**: one store; `GET /admin/stores` (cashiers get it without `kc_couriers`, `kc_meta`, `kc_rules`); metadata update replaces the whole object.
8. **File uploads and static serving**: `uploadFilesWorkflow` writes to `static/` and returns a public URL under `/static/`; admin uploads (`/admin/uploads`) are what banners, popups, blog covers and category pictures use.
9. **Publishable API key** on every `/store` request, linked to the default sales channel.
10. **Auth**: admin session cookie / bearer; `auth_context.actor_id` names the staff user for history.
11. **Model service conventions**: generated `list/listAndCount/create/update/delete` with `select`, `order`, `take`, `skip`, filter operators (`$lte`, `$gte`, `$ilike`, `q` over searchable fields), soft-delete column excluded from lists.
12. **Health** `GET /health` (3.10).
13. **Migrations at boot**: the container runs `medusa db:migrate --execute-safe-links --execute-safe-search` then starts (`backend/Dockerfile:31`). Migrations must stay additive because a rollback keeps the new schema.

## 8. Edge cases and past bugs the clone must not reintroduce
1. Partial store-metadata writes wiped every setting; concurrent settings saves reverted each other (fixed by `saveStoreMeta`). Keep per-key atomic merges (rule 12). The admin language switch and `markSeeded` still read-then-write: do not copy that.
2. Trusting a gateway redirect. Never: bKash executes only on our server after our checks; SSLCommerz is confirmed by asking the gateway (`paidAttempt` / `validate`).
3. Charging twice: (a) two tabs / reload / double click — per-cart lock + "already an order" check before execute; (b) an old bKash page — only the newest `paymentID` executes; (c) a bag changed after the page opened — `amount_asked` check; (d) SSLCommerz second page for an already-paid bag — `paidAttempts` short-circuit; (e) two SSLCommerz pages both paid — cannot be stopped, must be reported (rule 29).
4. "Money taken, no order" used to be silent (redirects are not 5xx, so no alert fired). Keep the cart flag, the Telegram alert with a 6 h reminder, and the 10-minute retry.
5. A provider that accepts the connection and then hangs froze the cart/order lock forever; every outgoing call needs a timeout (rule 53).
6. `SSLCOMMERZ_LIVE=1` meant false (sandbox host with live keys); a mock base URL copied to production would send live payments to a mock. Keep `flag()` and `realBaseUrl()`.
7. A missing `cart_id` in the payment routes or the return routes may match an arbitrary cart (rule 15). Validate. The SSLCommerz return completes any cart, also one paying cash on delivery (rule 25): check the provider and the gateway first.
8. The bKash return ignores the `session_id` in the URL and uses the cart's own session; keep it so a URL cannot point at another session.
9. SSLCommerz paid check allows the paid amount to be 0.5 taka lower than the session amount (`+ 0.5 >=`); keep the same tolerance or state a stricter rule deliberately (open question 5).
10. Alert flooding: one bad hour flooded the chat; and fake page errors from the public client-error route used the shared hourly budget and hid a real payment 5xx. Keep per-key 15 min quiet and separate budgets per kind.
11. Alerts used `req.path`, which inside a mounted route is only the remainder; use the full original path.
12. `/health` must stay shallow (the container check must not restart the shop over a database blip); `/health/deep` is the real one, with per-check timeouts so a hung dependency cannot hang the answer.
13. Delivery charge printed vs charged: everything printed is read back from what the checkout charges. A fee changed elsewhere must not be overwritten by a save that did not send it.
14. Two delivery saves at once each rewrote both options from stale reads (key lock).
15. Free delivery `0` means off; `null` means "use the env". Do not collapse them.
16. Shop-details links: `javascript:` or half-typed links must be refused; a pasted `facebook.com/x` or `Https://` must be accepted and normalised; Bangla digits in phones must be accepted.
17. Product page wording: an empty text means "built-in wording", never "show nothing"; only an explicit `on: false` hides a block.
18. Seeds: a post or banner the owner deleted must not come back on the next deploy (run-once marks). The placeholder banner seeds must not run automatically (the owner did not ask for them).
19. A seed failure or a slow seed must never fail or roll back a deploy; Cloudflare is purged before the seeds, because old cached pages name script files of the replaced build.
20. Dokploy's own Autodeploy may already be building the commit: wait for that build instead of triggering a second one.
21. The restore must drop and recreate the database first (a plain `gunzip | psql` into the existing database restored nothing).
22. Backups pruned by count alone left nothing older than a few hours after a busy day; keep "newest 7 OR younger than 14 days".
23. Docker logs were unlimited and filled the one disk; keep log rotation and the disk watch.
24. Redis for jobs must be `noeviction`; the catalogue cache is a separate LRU Redis that may be absent.
25. Telegram error texts must not include the request URL (it holds the bot token) or anything about the visitor; escape customer-typed text.
26. Analytics: the comment promises no city/lat/lng stored, but the route stores whatever the client sends in those fields. The clone should drop `city`, `lat`, `lng` from client input (open question 8).
27. The analytics stream must live under `/admin` (an EventSource cannot send the publishable-key header, so the old `/store` stream always answered 400).
28. Production refusing placeholder secrets (rule 45): `COOKIE_SECRET` also encrypts saved provider keys.
29. Banner create requires a picture except for pills, but an update can blank the picture of a non-pill banner (refinement not applied on update). Decide whether to keep that (open question 2).
30. Blog: the store list with `tag` reads every published post into memory; fine at tens of posts, the clone can filter in SQL (`tags @> '["x"]'`) with identical results.

## 9. Tests to port (one line each)
- `banners.unit.spec.ts`: banner live rule (open ends, before start, after end, inside); `cacheable` (plain GET yes; auth header or cookie no; POST no).
- `admin/lib/__tests__/banner-places.unit.spec.ts`: admin place list equals API slot list; every place drawn once (aliases share a spot); names/sentences/counts in both languages; off-home places say so; picture sizes with wide default; phone picture only where a wide poster is shown.
- `delivery-settings.unit.spec.ts`: normalizeDelivery; envFee defaults; effectiveFreeOver (owner wins, env fallback, none); currentFee (region price first, flat fallback, env when none); shippingPrices with and without threshold.
- `display-settings.unit.spec.ts`: off by default; on only for `true`; wrong shape; hero_image trimmed/empty.
- `product-page-settings.unit.spec.ts`: defaults all on; `on:false` only; trim/cap texts, always 3 strip lines; only complete compare rows, max 6; pack counts sorted/unique/1-10/max 5/default.
- `shop-details.unit.spec.ts`: empty default; spaces tidied and cut; valid numbers/e-mail/https; refuses link-breaking values; Bangla digits and capital Https; adds https to bare links.
- `checkout.unit.spec.ts`: cart lock serialises one cart, parallel across carts, failure does not block, returns value; success and fail redirect URLs (encoding).
- `double-payment.unit.spec.ts`: extra paid attempts unique by val_id; lock behaviour; doublePayment text.
- `paid-unplaced.unit.spec.ts`: shouldRemind 6 h; flag writes record and keeps cart; no second alert within 6 h; never throws on unreadable cart; sweep places marked, skips unmarked/recovered, counts still waiting; repeated failure stamps alerted_at; sameAmount to the paisa; texts.
- `error-alerts.unit.spec.ts`: gate once per 15 min with count; keys separate; max 6 per hour; routeKey ids to `:id`; TG.error escapes and never names a person.
- `flags.unit.spec.ts`: yes/no words; unrecognised false and reported once; local URL detection; production ignores local override; `configProblems` cases.
- `health.unit.spec.ts`: all ok; one down; hang reported slow within the limit; checks parallel; no checks ok.
- `http-timeout.unit.spec.ts`: 20 s; aborts a silent server; recognises timeouts only.
- `redis-watch.unit.spec.ts`, `disk-watch.unit.spec.ts`: parse INFO; no cap silent; fill capped at 100%; 70% / 15% thresholds; 6 h quiet; message text; `windowCap` 429 per address.
- `rate-limit.unit.spec.ts`: bucket per shopper behind the storefront; direct caller cannot choose bucket via XFF; Cloudflare IP used; junk falls back; `/x`, `/x/`, `/X` one bucket; `budget` per key.
- `sms-gateway.unit.spec.ts`, `sms-cap.unit.spec.ts`: request shapes and success parsing for both gateways, custom base URL, omitted sender id; daily cap.
- `telegram.unit.spec.ts`: order text; escaping; morning lists only what needs doing / quiet morning; day closed cash matched; no bot = no send, no throw.
- `api-docs.unit.spec.ts`: relative server; spec content present; pinned Swagger UI page reads the given spec URL.
- `modules/analytics/__tests__/geo.unit.spec.ts`: country from `cf-ipcountry`; never sends an IP; ignores `XX`/`T1`; keeps an event's own country; header as list.
- `e2e/tests/api/double-payment.spec.ts`: old bKash page cannot charge after a newer one; paid bag never charged again; changed bag not charged; SSLCommerz paid bag not sent to a second page; paid on two pages reported.
- `deploy/tests/toy-stack.sh` (backup, restore 2b, rollback, seeds 6b never fail, cache warm 6c never fails), `deploy/tests/uptime.sh`, `deploy/tests/uptime-incident.sh`: keep equivalent shell tests for the new stack.
- New for the clone (not in the current suite): payment routes refuse a missing `cart_id`; per-cart lock holds across two processes; blog slug uniqueness and scheduling; popup live filter and theme mapping; settings merge under concurrent saves of two different keys.

## 10. Open questions
1. `kc_lang` has no server route; the admin writes it through Medusa's store update with the full metadata. The clone needs `GET/POST /admin/kc/lang` (or put it in shop settings) — confirm.
2. Banner update can remove the picture of a non-pill banner (no refinement on update). Keep or forbid?
3. Free delivery threshold compares Medusa's cart `item_total` (items after discounts; tax included when prices include tax). The code comment says "items, before delivery". Confirm whether discounts reduce it in the clone.
4. `kc_paid_unplaced` carts are only swept while `updated_at` is within 7 days; after that they are forgotten with no final alert. Add a "giving up" alert?
5. SSLCommerz accepts a paid amount up to 0.5 taka below the session amount. Keep the tolerance?
6. Banner/popup date strings are not validated as dates; an unparsable string becomes an invalid date. The clone should 400 instead — confirm.
7. `/admin/custom` and `/store/custom` are starter leftovers. Drop them?
8. Should `POST /store/analytics` and `/admin/kc/analytics-stream` be ported at all (nothing calls the analytics feed now, per CLAUDE.md)? If kept, drop client-supplied city/lat/lng.
9. Dokploy deploys do not run `sync-settings`; region payment providers and delivery prices are synced only when someone runs it by hand. Should the clone apply these at boot or in the deploy?
10. Double-payment "already reported" set is in memory; a restart re-alerts. Store it?
11. The per-cart payment lock is in memory and does not cover the SSLCommerz start (only the already-paid branch). Should the whole start be locked in the clone?
12. Id shapes: the storefront's `/checkout/complete` accepts only `order_[\w]+`, the storefront hard-codes the provider ids `pp_system_default`, `pp_bkash_bkash`, `pp_sslcommerz_sslcommerz`, and `routeKey` (alert grouping) recognises `prefix_<10+ alnum>` ids. If the clone uses uuid v7, either keep prefixed string ids (`order_…`, `cart_…`, `ban_…`, `pop_…`, `post_…`) and the provider ids, or change the storefront and `routeKey` (a bare uuid is already matched by the 16+ hex/dash rule).
13. bKash `payerReference` is the customer's phone; the SSLCommerz request uses fixed placeholders for a missing e-mail/phone/address. Confirm the gateways accept placeholders in live mode.

## Appendix A — environment variables the backend reads
Names only.
- Core: `NODE_ENV`, `DATABASE_URL`, `REDIS_URL` (jobs, events, workflows, locks; optional locally), `CACHE_REDIS_URL` (catalogue cache; optional), `MEDUSA_BACKEND_URL` (own public URL; callback/IPN/static URLs), `STOREFRONT_URL` (redirect target), `STORE_COUNTRY` (country path segment, default `bd`), `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS`, `JWT_SECRET`, `COOKIE_SECRET` (also seals saved keys and signs tokens/OTPs), `MEDUSA_WORKER_MODE`, `DISABLE_MEDUSA_ADMIN` (literal `"true"`), `ADMIN_SOURCEMAP` (`"1"`, build only), `PORT` (fast-catalogue fallback loopback), `NODE_OPTIONS` (compose).
- Delivery: `INSIDE_DHAKA_FEE`, `OUTSIDE_DHAKA_FEE`, `FREE_DELIVERY_OVER`.
- Payments: `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_LIVE`, `SSLCOMMERZ_BASE_URL`; `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD`, `BKASH_LIVE`, `BKASH_BASE_URL`.
- SMS: `SMS_PROVIDER` (`bulksmsbd`|`alpha`), `SMS_API_KEY` (empty = log only), `SMS_SENDER_ID`, `SMS_BASE_URL`, `SMS_DAILY_CAP` (default 1000).
- E-mail: `SMTP_HOST` (empty = log only), `SMTP_PORT` (587), `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `SUPPORT_EMAIL`, `STORE_EMAIL`.
- Owner alerts: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (comma list).
- Business details on invoices/e-mails: `STORE_NAME`, `STORE_ADDRESS`, `STORE_PHONE`, `STORE_BIN`, `STORE_TRADE_LICENSE`, `SUPPORT_PHONE`, `WHATSAPP_NUMBER`.
- Couriers (courier spec): `KC_COURIERS`, `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY`, `STEADFAST_WEBHOOK_TOKEN`, `STEADFAST_BASE_URL`, `PATHAO_CLIENT_ID`, `PATHAO_CLIENT_SECRET`, `PATHAO_USERNAME`, `PATHAO_PASSWORD`, `PATHAO_STORE_ID`, `PATHAO_SANDBOX`, `PATHAO_BASE_URL`, `CARRYBEE_CLIENT_ID`, `CARRYBEE_CLIENT_SECRET`, `CARRYBEE_CLIENT_CONTEXT`, `CARRYBEE_STORE_ID`, `CARRYBEE_SANDBOX`, `CARRYBEE_WEBHOOK_SECRET`, `CARRYBEE_WEBHOOK_REPLY`, `CARRYBEE_BASE_URL`.
- Ads: `META_PIXEL_ID`, `META_CAPI_TOKEN`, `META_ADS_TOKEN`, `META_AD_ACCOUNT_ID`, `META_GRAPH_VERSION` (default `v25.0`).
- Scripts only: `FORCE`, `APPLY`, `ONCE`, `IMPORT_FILE`, `IMPORT_LIMIT`, `SHOPIFY_URL`, `STOCK_FILE`, `ADMIN_EMAIL`, `NEW_PASSWORD`.
- Deploy-only (stack `.env`, read by `deploy/dokploy-deploy.sh`, not the backend): `SHOP_DOMAIN`, `API_DOMAIN`, `MEDUSA_PUBLISHABLE_KEY`, `CF_ZONE_ID`, `CF_API_TOKEN`; compose: `POSTGRES_PASSWORD`, `STACK`, `ROBOTS_TAG`, `ADMIN_DOMAIN`, `SHOP_WWW_DOMAIN`, `DOCS_DOMAIN`, `DOCS_USER`, `DOCS_PASSWORD`, `COMPOSE_PROFILES`, `DEFAULT_REGION`, `REVALIDATE_SECRET`, `ALLOW_INDEXING`, `PHONE_LOGIN` and the storefront's `NEXT_PUBLIC_*` business details.

## Appendix B — deploy and runtime needs the new system must keep
Stack (`docker-compose.dokploy.yml`): `postgres:16` (volume `pgdata`, `pg_isready` health), `redis:7` (AOF on, `--maxmemory 256mb --maxmemory-policy noeviction`, volume `redisdata`, `redis-cli ping` health), `cache-redis` (no persistence, 256 MB `allkeys-lru`; backend does not wait for it), `backend` (waits for healthy postgres and redis; `uploads` volume at the static dir; env from the stack `.env`; Traefik routes the API host with http->https redirect, gzip, `X-Robots-Tag` from `ROBOTS_TAG`, `/` rewritten to `/docs`, optional `admin.` host redirecting to `/app/login`; network alias `backend-<STACK>`), `storefront`, optional `docs` (profile), `maintenance`. Every service: json-file logs, 3 x 10 MB.

Maintenance page (`deploy/maintenance/*`): nginx answering every path with **503**, `Retry-After: 30`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `X-KC-Maintenance: 1`; Traefik router for the shop and API hosts at priority 1, so it answers only while the real routers are missing (backend restarting). The uptime watcher treats it as "updating" only while a production deploy run is in progress.

Deploy script (`deploy/dokploy-deploy.sh`), commands `<production|staging> [<commit 7-40 hex>] [nowait] | rollback | status | backup`; anything else exits 2. Order for a deploy:
1. Log everything to `/var/log/<shop>-deploy.log`; ignore SIGHUP; one deploy per stack at a time (`flock`, wait up to 30 min).
2. **Backup** (production always; staging only with `KC_BACKUP_STAGING=1`): `pg_dump --no-owner | gzip` to `/var/backups/<shop>/<target>-<YYYYmmdd-HHMMSS>-<sha7>.sql.gz` via a `.part` file; a dump under 1000 bytes is rejected; no backup = no deploy. Prune: keep the newest 7, and beyond them anything younger than 14 days.
3. First run with no `:good` images: if the stack passes the checks now, tag its running images `:good`.
4. If Dokploy already has a running/done deployment mentioning this commit, wait for it; else trigger Dokploy (`POST http://localhost:3000/api/deploy/compose/<refreshToken>` as a GitHub push event for the tracked branch; must be 200). Wait up to 20 min for the build record (fail after 2 min if nothing is running anywhere), then up to 30 min for its verdict. A failed build leaves the running stack untouched (exit 1).
5. **Checks** (each up to 40 tries x 5 s, through `--resolve <host>:443:127.0.0.1`): API `/health`, admin `/app/login`, shop `/`, one product page and one category page (handles read from the Store API with the publishable key); all must answer 200.
6. Pass: tag running images `:good`, **purge Cloudflare** (only with `CF_ZONE_ID` + `CF_API_TOKEN`; prints only the names of CF variables found otherwise), **run seeds** `seed-blog seed-winter seed-hero-pictures` (each `docker exec … npx medusa exec ./src/scripts/<name>.js`, 300 s timeout, failure reported and ignored), **warm cache** (`/sitemap.xml`, then the `/_next/image` URLs at widths 256/384/640/828 found on `/`, `/store`, `/blog`, `/categories` and the first 4 category pages, at most 150, 3 in parallel, `Accept: image/avif,image/webp`), exit 0.
7. Fail: **rollback** (unless `KC_NO_ROLLBACK=1` or no `:good` images): retag `:good` as `:latest`, `docker compose up -d --no-build backend storefront`, run the checks again, purge Cloudflare; exit 1 either way.
Migrations run at backend start; they must stay additive because a rollback does not undo them (the pre-deploy backup is the way back).

Restore (`deploy/restore-dokploy.sh <stack> <file> --yes`, by hand as root only): gzip test; postgres running; dump the current database to `pre-restore-<target>-<time>.sql.gz` first; stop backend; `DROP DATABASE … WITH (FORCE)` + `CREATE DATABASE`; load with `ON_ERROR_STOP`; start backend; wait up to 2 min for `/health`.

Not in place (known gaps): off-site database backup (Dokploy S3/R2 schedule not switched on), any backup of the uploads volume, retention for Medusa's growing tables, origin restricted to Cloudflare IPs.
