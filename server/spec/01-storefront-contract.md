# 01 · The storefront ↔ backend contract

The Next.js storefront stays as it is. The Rust backend must answer every call below with the same paths, status codes, JSON keys and
message texts, or a page breaks silently (most reads swallow errors and draw an empty block).

Paths in this file: `SF/` = `storefront/src/`, `BE/` = `backend/src/`, `SDK/` = `storefront/node_modules/@medusajs/js-sdk/dist/esm/` (v2.22.2),
`MQ/` = `backend/node_modules/@medusajs/medusa/dist/api/store/` (Medusa's own store routes, `query-config.js` = default fields).

---

## 1. Scope

Covers every HTTP request the storefront makes to the backend (server side through the Medusa JS SDK, plain `fetch` in a few route
handlers, and one browser-side `fetch`), the cookies and headers that carry identity, the response fields the UI reads, the error texts
it matches on, the Next cache settings that decide how stale an answer may be, and the Medusa behaviour behind the answers.

Not covered here: what the custom routes do inside (couriers, loyalty ledger, reviews moderation, payments): only their request/response
contract. The admin's calls are a separate spec.

Files read: all of `SF/lib/data/*.ts`, `SF/lib/config.ts`, `SF/proxy.ts`, `SF/lib/util/{get-product-price,showable,tax,cart-groups,money,
medusa-error,must,friendly-error,get-locale-header,sort-products,get-percentage-diff,catalog-item,delivery,shop-details,shelf}.ts`,
`SF/app/sitemap.ts`, `SF/app/[countryCode]/(checkout)/checkout/{page.tsx,complete/route.ts}`, `SF/app/[countryCode]/(main)/order/[id]/invoice/route.ts`,
`SF/lib/analytics.ts`, `SF/lib/mcp-tools.ts`, the page files under `SF/app/[countryCode]/`, and the consuming components
(`modules/kc-cart/*`, `modules/kc-checkout/*`, `modules/order/templates/*`, `modules/account/components/order-row`, `modules/products/components/
product-actions`, `product-preview`, `modules/layout/templates/nav`, `modules/kc-cart/promo-code.tsx`, `modules/account/templates/login-template.tsx`).
Backend side, to confirm shapes: `BE/api/middlewares.ts`, every `BE/api/store/**/route.ts` the storefront calls, `BE/lib/{order-access,cart-guard,
restricted,session-guard,signin-case,cache-headers,customer-guard,bundle-guards,rate-limit,banners,reviews,delivery-settings,display-settings}.ts`,
`BE/workflows/hooks/complete-cart.ts`, the SDK's `client.js`, `auth/index.js`, `store/index.js`, and `MQ/*/query-config.js`.

---

## 2. Transport rules (apply to every call)

### 2.1 How a request is built (SDK `client.js`, wrapped by `SF/lib/config.ts`)
- Base URL: env `MEDUSA_BACKEND_URL` (server side), default `http://localhost:9000` (`SF/lib/config.ts:7-11`).
- Default headers on every SDK call (`SDK/client.js:272`): `content-type: application/json`, `accept: application/json`,
  `x-publishable-api-key: <NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY>`.
- `x-medusa-locale`: the `_medusa_locale` cookie's value; absent when the cookie is not set (a `null` header is deleted, `SDK/client.js:283-289`,
  `SF/lib/config.ts:26-30`). The shop does not translate catalogue content, so the clone may ignore it, but must accept it.
- `authorization: Bearer <token>` only when the `_medusa_jwt` cookie exists (`SF/lib/data/cookies.ts:10-25`), passed explicitly per call.
  The SDK's own token storage is `nostore` on the server (no `localStorage`, `SDK/client.js:141-160`), so the SDK never adds a token itself
  and `sdk.auth.logout()` makes **no** backend call (it only calls `DELETE /auth/session` when `auth.type === "session"`, `SDK/auth/index.js:464-472`).
- `x-forwarded-for: <cf-connecting-ip || x-forwarded-for of the shopper>` on **non-GET** calls only (`SF/lib/config.ts:32-41`). GETs carry
  no shopper IP (they are in Next's shared fetch cache). The backend's per-IP rate limits must use this header when the peer is private
  (see CLAUDE.md "clientIp").
- `x-kc-order-cart: <cart id>` on the two order-access reads (§3.7).
- Query string: `qs.stringify(query, { skipNulls: true })` (`SDK/client.js:299`), default **indices** array format and URL-encoding:
  `category_id[0]=pcat_a&category_id[1]=pcat_b`, `value[0]=winter`, `handle[0]=x`. `undefined` values are dropped. The clone's query parser
  must read `name[n]=` arrays (and, to be safe, repeated `name=` and `name[]=`). Numbers and booleans arrive as strings (`with_photos=true`).
- Body: JSON (`JSON.stringify`), except the review photo upload (multipart, §3.9).
- A non-2xx answer becomes `FetchError(message = json.message ?? statusText, statusText, status)` (`SDK/client.js:96-111`). The UI reads
  only `e.message` and `e.status`. **So every error body must be JSON with a `message` string.**

### 2.1a Money on the wire
Every amount the storefront reads or sends (`unit_price`, `total`, `calculated_amount`, `amount`, `inside_fee`, bundle prices, loyalty taka) is a
JSON **number in taka** (Medusa v2 stores whole currency units, not cents), possibly with a fractional part when a percentage discount leaves
paisa. The clone keeps `i64` paisa inside (`rust-shop-plan/CLAUDE.md` rule 1) and converts at the edge: serialise `paisa / 100` as a JSON number
with at most two decimals, and never send a string. The storefront formats BDT with 0 decimals (`SF/lib/util/money.ts:19-27`), so paisa are
rounded only on screen; sums it makes itself (`shelfSubtotal`, "You save") use the numbers as sent.

### 2.2 Time limits and retries (`SF/lib/config.ts:43-69`)
- GET: abort after 12 s. Retried **once** after 400 ms when the connection failed without a status (not on timeout) or the status is 502/503/504.
- Non-GET: abort after 45 s, **never retried** (a retry could place a second order).
- Exceptions with their own limits: client-error report 5 s (`SF/lib/data/kc.ts:124`), sitemap reads 15 s (`SF/app/sitemap.ts:23`).
- Consequence for the clone: a GET must be safe to repeat; a 502/503/504 on a GET costs the page a second request.

### 2.3 Cookies the storefront owns (the backend never sets cookies for the storefront)
| Cookie | Set by | Value | Attributes | Sent to backend as |
|---|---|---|---|---|
| `_medusa_cart_id` | `setCartId` `SF/lib/data/cookies.ts:77-86` | cart id | httpOnly, `sameSite=lax` (needed for the gateway round trip), 7 days, `secure` unless the shop runs on plain http | path segment `/store/carts/:id` and `cart_id` body/query |
| `_medusa_jwt` | `setAuthToken` `:55-63` | token string from the auth calls | httpOnly, lax, 7 days | `authorization: Bearer` |
| `_kc_order_<order_id>` | `setOrderAccess` `:96-105`, `checkout/complete/route.ts:15-17` | the cart id the order came from | httpOnly, lax, 7 days, path `/` | `x-kc-order-cart` header (`:107-111`) |
| `_medusa_locale` | `setLocaleCookie` `SF/lib/data/locale-actions.ts:25-33` | locale code | not httpOnly, strict, 1 year | `x-medusa-locale`, and `locale` on cart create |
| `_medusa_cache_id` | no longer set; read if present | any | | part of Next cache tags only |
| `kc_attr` | browser component `modules/layout/components/attribution` | JSON `{utm_source, utm_medium, utm_campaign, utm_content, fbclid, gclid, ref}` | | copied into `cart.metadata.kc_attr` at checkout (`SF/lib/data/checkout.ts:11-23`), each value cut to 200 chars |
| `kc_lang` | storefront language switch | `en` / `bn` | | never sent (the backend answers in English; the storefront translates known messages) |

Cleared: cart cookie after an order (`removeCartId`, `checkout.ts:123`, and the gateway return route sets it to `""` with maxAge −1,
`complete/route.ts:18`); jwt on sign-out (`removeAuthToken`).

### 2.4 The token
The storefront treats the token as an opaque string: it stores what `/auth/customer/emailpass`, `/auth/customer/emailpass/register`,
`/store/otp/verify` and `/store/phone-auth/*` return in `token` and sends it back as `Bearer`. It never decodes it.
The backend today issues JWTs (Medusa's, and `tokenForCustomer` in `BE/lib/otp.ts` for phone sign-in), 7-day expiry. `freshSession`
(`BE/lib/session-guard.ts:35-48`) reads the token's `iat` and refuses (401 `"Your password was changed. Please sign in again."`) a token issued
more than 30 s before `customer.metadata.kc_pw_changed_at`.
A **registration** token (from `/register`) has no customer yet: it is only good for `POST /store/customers`.

### 2.5 Error bodies the UI depends on
Medusa answers `{ "type": "...", "message": "..." }` (types seen: `invalid_data` 400, `not_found` 404, `not_allowed` 400, `unauthorized` 401,
`duplicate_error` 422/409; the shop's own routes answer `{ message }`, sometimes with `code` or `retry_in`). The status codes the storefront
branches on: **404** on a cart read or line add (`SF/lib/data/cart.ts:75, 215`), 502/503/504 (retry), everything else is "show `message`".

Message texts the storefront matches (the clone must produce these exact words or a superset that still matches the regex):
| Matched text | Where | Effect |
|---|---|---|
| `/required inventory/i` | `SF/lib/util/medusa-error.ts:4` | shown as "Sorry, there are not that many left in stock…" (Medusa: "Variant … does not have the required inventory") |
| `/already (been )?completed\|is completed/i` | `cart.ts:215` | a line add to a completed cart makes a new cart instead of failing |
| `"not found"` or `"invalid"` (substring) | `modules/kc-cart/promo-code.tsx:25` | "That code isn't valid" |
| `/already exists/i`, `/too many attempts/i`, `/invalid email or password/i` (after stripping `Error: `) | `login-template.tsx:442-450` | sign-up / sign-in messages |
| `/^Invalid request/i` then `/phone/i`, `/email/i` | `SF/lib/util/friendly-error.ts:4-11` | Medusa zod validation text ("Invalid request: Value for field 'phone' too small…") turned into a plain sentence |
| `/too many/i` | `kc.ts:91` (support form) | "You've sent a few messages already…" |
| `/no order/i`, `/enter your/i` | `kc.ts:64` (track) | Bangla versions |
| `/already exists/` | `otp.ts:75` | sets `code: "exists"` |
| exact strings in the `BN` map, and `^Wrong code\. (\d+) tries left\.$` | `SF/lib/data/otp.ts:11-35` | Bangla translation of phone sign-in messages; any other text is shown in English |

Note on `medusaError()` (`SF/lib/util/medusa-error.ts`): it was written for axios errors. A JS-SDK `FetchError` has neither `.response` nor
`.request`, so every error passed through it (except the stock one) is re-thrown as **`"Error setting up the request: " + message`**. That
prefixed text is what a shopper sees today for a refused line add, a refused promo code (unless it contains "invalid"/"not found"),
a refused cart update, a failed order read. The clone only has to keep `message` the same; the prefix is the storefront's.

---

## 3. Endpoints

Legend: **Auth** = what the storefront sends. *pk* = publishable key (every call). *jwt?* = Bearer if signed in. *jwt!* = only called when signed in.
**Cache** = Next fetch cache on the storefront side (`force-cache` + `revalidate` seconds, or `no-store`). Tags marked `(cid)` are
`<tag>-<_medusa_cache_id or "all">` (`getCacheTag`, `cookies.ts:27-37`).

### 3.1 Regions

**R1 `GET /store/regions`** — `SF/lib/data/regions.ts:15-23` (`listRegions`) and `SF/proxy.ts:31-48` (plain `fetch`, pk header only, Next cache 3600 s,
tag `regions-<cid>`, plus an in-memory map refreshed hourly).
- Response read: `regions[].id`, `regions[].currency_code`, `regions[].countries[].iso_2` (the map country → region, `regions.ts:54-58`, `proxy.ts:57-61`).
  The proxy throws on non-2xx with `json.message`, and on an empty list ("No regions found"), which makes **every page** a 500.
- Cache: `force-cache`, 300 s, tag `regions(cid)`. `getRegion()` also memoises per process forever (`regions.ts:40-46`).
- Medusa default fields: `id,name,currency_code,created_at,updated_at,deleted_at,metadata,*countries` (`MQ/regions/query-config.js`).
- The shop has one region (Bangladesh, `bdt`, country `bd`). `NEXT_PUBLIC_DEFAULT_REGION` (`bd`) must be one of its countries.

**R2 `GET /store/regions/:id`** — `regions.ts:25-38` (`retrieveRegion`), used when `listProducts` is given `regionId` instead of `countryCode`
(home page, categories page, product actions). Response `{ region }`; reads `region.id`. Cache `force-cache` (no revalidate), tag `regions-<id>(cid)`.
Errors go through `medusaError` (throw).

### 3.2 Products

**P1 `GET /store/products`** — `SF/lib/data/products.ts:32-110` (`listProducts`); every product read goes through it except the sitemap.
- Auth: pk, jwt? (sent if signed in — note this splits Next's cache per user; the backend must not vary prices by customer for this shop).
- Query: `limit` (default 12), `offset` (`(page-1)*limit`), `region_id` (always), `fields` (see below), then the caller's params spread over
  them (a caller's `fields` replaces the default).
- Cache: `force-cache`, `revalidate: 60`, tag `products(cid)`.
- Errors: thrown; no region → throws "The shop's region could not be loaded" before calling (`:65`).
- Response read: `products`, `count`. `nextPage = count > offset + limit ? page + 1 : null` (`:99`).
- **Field sets** (verbatim):
  - one product (when `handle` is set, or `id` is a single id): `FIELDS_ONE` = `*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,+variants.allow_backorder,*variants.images,+metadata,+tags,*collection,*categories` (`:27-28`). All tokens are prefixed, so Medusa keeps its defaults too (`id,title,subtitle,description,handle,is_giftcard,discountable,thumbnail,collection_id,type_id,weight,…,created_at,updated_at,*type,*collection,*options,*options.values,*tags,*images,*variants,*variants.options`, `MQ/products/query-config.js`).
  - a list: `FIELDS_LIST` = `id,handle,title,subtitle,thumbnail,created_at,collection_id,metadata,images.id,images.url,collection.id,collection.title,collection.handle,*categories,variants.id,variants.title,variants.sku,variants.manage_inventory,variants.allow_backorder,variants.inventory_quantity,variants.options.id,variants.options.value,variants.options.option_id,*variants.calculated_price` (`:29-30`). Explicit: Medusa returns only these.
  - search box and mega menu: `id,handle,title,thumbnail,*collection,*variants.calculated_price` (`SF/lib/data/search.ts:26`, `modules/layout/templates/nav/index.tsx:39`).
  - category tiles: `id,thumbnail` (`app/[countryCode]/(main)/categories/page.tsx:38`); count-only: `id` with `limit=1` (`modules/store/templates/index.tsx:36`).
  - The clone may ignore `fields` and always return a fixed superset (FIELDS_ONE's shape), but must keep the list answer small: the cards
    were 479 KB per 100 products with full objects (CLAUDE.md "A list of products asks for fewer fields"). A safe plan: honour three shapes —
    "one" (handle / single id), "list", and "tiny" (when `fields` names only `id`, `id,thumbnail` or `handle,updated_at`).
- **Filters the storefront sends** (all combinable with `limit/offset/region_id/fields`):
  | Param | Form | Callers |
  |---|---|---|
  | `handle` | string, or array of strings | product page `products/[handle]/page.tsx:50,90`; mcp `lib/mcp-tools.ts:55`; blog `blog-products.ts:22` (array, ≤6) |
  | `id` | array | home `page.tsx:94,197,213` (popular ids); shelf `account/@dashboard/shelf/page.tsx:28`; rails `pdp/product-rails.tsx:49`; bought-together `pdp/bought-together-server.tsx:11`; suggestions `common/components/suggestions/index.tsx:22`; buy box `product-actions-wrapper/index.tsx:18` (`[id]`) |
  | `q` | string (≥2 chars in the search box) | search `search.ts:23` (limit 40); store page `PaginatedProducts`; blog terms `blog-products.ts:29` (limit 20); mcp search |
  | `category_id` | array (a category and its children) | home rows `page.tsx:107` (limit 16); nav `nav/index.tsx:37` (limit 12); category page `categories/templates/index.tsx:48` (via `listEveryProduct`, limit 100 pages, max 300); tiles (limit 2); rails, bought-together (limit 12/16) |
  | `collection_id` | array | rails fallback `product-rails.tsx:58`; collections page via `PaginatedProducts` |
  | `tag_id` | array | home tabs `page.tsx:96` (limit 24); winter `winter/page.tsx:39` (limit 100); promo pills `promo-pills.ts:14` (limit 3) |
  | `order` | `-created_at` or `created_at` | home newest `page.tsx:102-103` (limit 30 and 100); suggestions (limit 12); `PaginatedProducts` when sort = created_at |
- Paging loops: `listProductsWithSort` reads 100 at a time up to 1,000 until `products.length >= count` or an empty page (`:139-144`);
  `listEveryProduct` reads 100 at a time until `nextPage` is null, max 300 (`:181-185`). **`count` must be the total matching count**, or the
  loops stop early or never end (they also stop on an empty page).
- `q` semantics (Medusa): case-insensitive substring match over title, subtitle, description, handle, variant sku etc.; results unranked —
  the storefront ranks them (`rankBySearch`, `SF/lib/util/search-rank.ts`). Ties keep the server's order.
- Only published products in the publishable key's sales channel are returned.

**P2 sitemap reads** — `SF/app/sitemap.ts:20-47`: plain `fetch` with only the pk header, `cache: no-store`, 15 s.
`GET /store/products?limit=100&offset=N&fields=handle,updated_at` (first page, then the rest in parallel by `ceil(count/100)`),
`GET /store/product-categories?limit=100&fields=handle,updated_at`, `GET /store/blog-posts?limit=200`, `GET /store/collections?limit=200&fields=handle`.
Reads `products[].handle/updated_at`, `count`, `product_categories[].handle/updated_at`, `posts[].slug/updated_at/published_at`, `collections[].handle`.
A non-2xx is treated as "missing" (`r.ok ? json : null`). Note `/store/blog-posts` caps `limit` at 50 server side (§3.9), so the sitemap lists
at most 50 posts today.

### 3.3 Categories, collections, tags

**C1 `GET /store/product-categories`** — `SF/lib/data/categories.ts:5-29` (`listCategories`) and `:31-54` (`getCategoryByHandle`).
- listCategories query: `fields` default `*category_children, *products, *parent_category, *parent_category.parent_category` (note the spaces after
  commas; Medusa trims them), `limit` 100, then the caller's overrides. Callers override `fields`:
  home `id,name,handle,description,rank,parent_category_id,metadata,*category_children` (`page.tsx:78`); nav `id,name,handle,description,rank,parent_category_id,*category_children` (`nav/index.tsx:27`);
  footer, store page, categories page `id,name,handle,rank,parent_category_id`.
- getCategoryByHandle query: `fields=*category_children, *products`, `handle=<segments joined by "/">`. Reads `product_categories[0]` (undefined → 404 page).
- Cache: `force-cache`, 60 s, tag `categories(cid)`. Errors: thrown (not caught in `getCategoryByHandle`; a failure is an error page, not a 404 —
  CLAUDE.md #322).
- Response read: `product_categories[].{id, name, handle, description, rank, parent_category_id, metadata.kc_image, metadata.kc_hero_image,
  category_children[].{id, name, handle, rank}}`. The storefront takes top level = `!parent_category_id` and sorts by `rank`.
- Medusa store behaviour: only `is_active` and not `is_internal` categories are listed (and their children likewise).

**C2 `GET /store/collections`** — `SF/lib/data/collections.ts:25-47` (`listCollections`, query `limit` "100", `offset` "0", plus `fields`
`id,handle` / `id,handle,title`) and `:49-65` (`getCollectionByHandle`, query `handle`, `fields=*products`). Response read: `collections[].{id, handle, title}`;
by handle, `collections[0]` (undefined → 404). Cache 300 s, tag `collections(cid)`. Note: `listCollections` reports `count = collections.length`, not the server's count.

**C3 `GET /store/collections/:id`** — `collections.ts:7-23`: defined, **not called** anywhere. Optional for the clone.

**C4 `GET /store/product-tags`** — `SF/lib/data/tags.ts:7-18`. Query `value[0]=best-seller&value[1]=trending` (or `value[0]=winter`), `fields=id,value`, `limit=50`.
Response read: `product_tags[].{id, value}` → map value → id. Cache 300 s, tag `tags(cid)`. Errors → `{}` (the tabs fall back to sales data).

### 3.4 Cart

The cart read field list `CART_FIELDS` (`SF/lib/data/cart.ts:26-27`), verbatim:
`+completed_at, *items, *region, *items.product, *items.variant, *items.thumbnail, *items.metadata, +items.total, +items.compare_at_unit_price, *items.tax_lines, *promotions, +shipping_methods.name, *shipping_address, *payment_collection.payment_sessions`.
All prefixed, so Medusa's long default list (`MQ/carts/query-config.js`: every total, `metadata`, `promotions.*`, item fields, addresses,
`*region.countries`, `*payment_collection`, …) is included.

**K1 `GET /store/carts/:id`**
- `retrieveCart` `cart.ts:29-60`: query `fields=CART_FIELDS` (or the caller's), jwt?, `cache: no-store`. A cart with `completed_at` is treated
  as no cart (`:58`). **Any** error → `null` (the bag shows empty).
- `retrieveCartStrict` `cart.ts:67-78`: query `fields=id,region_id,completed_at` (the `,completed_at` is appended), no-store; **404 → null**,
  any other error is thrown. Used by `getOrSetCart` (bundles).
- Checkout re-read `SF/lib/data/checkout.ts:99` (`sdk.store.cart.retrieve`): `fields=id,total,*payment_collection,*payment_collection.payment_sessions`
  (explicit: only these come back); reads `cart.id`, `cart.payment_collection?.id` (the SDK uses it to skip creating a collection, `SDK/store/index.js:1007-1018`).
- Callers: shop layout (bag counts: `itemCount = Σ items.quantity`, `SF/lib/util/cart-groups.ts:32-33`), cart page, checkout page, bag drawer
  (`getDrawerCart`), cart button, order details template, after `updateLineItem`/`deleteLineItem` with `fresh`.
- **Response fields the UI reads** (`cart`): `id`, `region_id`, `currency_code`, `email` (an `@phone.invalid` address is hidden),
  `customer_id` (mismatch banner: a signed-in customer and a cart with no customer → offer `transferCart`), `completed_at`, `total`,
  `subtotal`, `item_subtotal`, `discount_total`, `shipping_total`, `tax_total`, `metadata.kc_note`, `metadata.kc_sms_ok`,
  `promotions[].{code, is_automatic}`, `shipping_methods[].{shipping_option_id, name}` (presence = delivery chosen),
  `shipping_address.{first_name, last_name, address_1, city, phone}`, `payment_collection.payment_sessions[].{provider_id, status}` (the
  pending one preselects the payment method, `checkout-form.tsx:65`), and `items[]` with `id, title, thumbnail, quantity, unit_price,
  compare_at_unit_price, total, is_tax_inclusive, tax_lines[].{description, code}, metadata.{kc_bundle_group, kc_bundle_title, kc_bundle_id},
  product_id, product_title, product_handle, variant_id, variant_title, variant.title, created_at` (lines are shown newest first by `created_at`,
  `cart-groups.ts:12`).
- Money in the UI: the bag's "Items" line is `Σ unit_price × quantity` (`shelfSubtotal`, `SF/lib/util/tax.ts:12-13`), **not** `item_subtotal`;
  "You save" = `Σ (compare_at_unit_price || unit_price) × qty − shelfSubtotal + discount_total` (`checkout-form.tsx:212`); delivery =
  `shipping_total`; total = `total`. Tax line = `tax_total` with the name `items[first with tax_lines].tax_lines[0].description` (default "Tax"),
  shown as "included" when `items[0].is_tax_inclusive` (`tax.ts:16-21`).

**K2 `POST /store/carts`** (create)
- `getOrSetCart` `cart.ts:95-99`: body `{ region_id, locale? }`, no query, jwt?. Response `{ cart }`; reads `cart.id` (cookie), `cart.region_id`.
- `addToCartOrThrow` `cart.ts:225`: body `{ region_id, locale?, items: [{ variant_id, quantity }] }`, query `fields=CART_FIELDS` when `quiet`.
  Used on a first visit or when the cookie's cart is gone (404 / completed). Response `{ cart }`.
- Backend middlewares: `blockRestricted` (400 `{type:"not_allowed", message:"This medicine can't be ordered online. Please call or message us."}`
  when any item's product has `metadata.kc_restricted` true/"true") and `guardCartMetadata` (`BE/api/middlewares.ts:121`).
- Medusa: a cart created with a bearer token gets that `customer_id` and the customer's email; otherwise a guest cart. Sales channel from the pk.

**K3 `POST /store/carts/:id`** (update) — body variants:
- region `{ region_id }` (`cart.ts:109`; `updateRegion` `:526` — dead code)
- checkout `{ email, shipping_address, billing_address, metadata }` (`checkout.ts:86-97`), where address =
  `{ first_name, last_name, phone (01XXXXXXXXX), address_1 (≤250), address_2 (area, ≤120), city (district), province (division),
  postal_code: "", country_code: "bd" }` and metadata = `{ kc_note (≤300), kc_sms_ok (bool), kc_phone, kc_source: "web", kc_attr (object or undefined) }`.
  `email` is the typed e-mail or `<phone>@phone.invalid`.
- promo codes `{ promo_codes: string[] }` — the **whole set** of manual codes wanted (current codes + new one uppercased, or minus the removed
  one) (`cart.ts:356-357`, `promo-code.tsx:40`).
- locale `{ locale }` (`locale-actions.ts:49`, dead code: `updateLocale` has no caller).
- generic `updateCart(data)` `cart.ts:117-140` (used by dead `setAddresses`/`updateRegion` only).
- Response `{ cart }` (ignored except by `updateCart`). Errors: thrown via `medusaError` (promo) or returned as `{ ok:false, error: e.message }` (checkout).
- Backend `guardCartMetadata` (`BE/lib/cart-guard.ts`): drops every `kc_` metadata key except `kc_note, kc_sms_ok, kc_phone, kc_source, kc_attr`;
  `kc_source` must be `web` or `app`. Medusa **merges** cart metadata on update.
- Promotions: Medusa replaces the cart's manual codes with `promo_codes`, keeps automatic ones, recomputes adjustments and totals. An unknown or
  unusable code must be an error whose message contains "invalid" or "not found" and must leave the cart unchanged (e2e `storefront/cart.spec.ts`
  "an invalid promo code is refused and the total is unchanged").

**K4 `POST /store/carts/:id/line-items`** — `cart.ts:212` (`sdk.store.cart.createLineItem`)
- Body `{ variant_id, quantity }`; query `fields=CART_FIELDS` when the caller is `quiet` (product card, product page, Bought together), else none.
- Response `{ cart }` (the `quiet` path hands it to the bag drawer, so it must carry the full cart shape of K1).
- Errors: **404** (cart unknown) or a message matching "already completed/is completed" → the storefront creates a new cart (K2 with items).
  Any other error: `medusaError` → shown (stock: "required inventory").
- Backend middlewares: `blockRestricted`, `guardCartMetadata` (`middlewares.ts:120`).
- Medusa: adding a variant already in the cart (same variant, same unit price, same metadata) **raises that line's quantity** instead of a
  new line (e2e "adding the same product twice gives one line with quantity 2"); stock is checked against `inventory_quantity` when
  `manage_inventory && !allow_backorder`.

**K5 `POST /store/carts/:id/line-items/:line_id`** — `cart.ts:264-275`: body `{ quantity }`, no query. Response ignored; with `fresh` the
storefront then calls K1 and returns that cart. Backend: `lockBundleQuantity` (400 `{type:"not_allowed", message:"Bundle items can't be changed one by one. Remove the bundle and add it again."}`
unless quantity is 0; 503 `{type:"unavailable", message:"Could not check this bag just now. Please try again."}` when the bag cannot be read),
`guardCartMetadata`. Quantity above stock → "required inventory" error.

**K6 `DELETE /store/carts/:id/line-items/:line_id`** — `cart.ts:293-304`. Response (Medusa `{ id, object:"line-item", deleted:true, parent: cart }`)
ignored; `fresh` → K1. Backend `removeWholeBundle`: deleting one line of a bundle (`metadata.kc_bundle_group`) deletes every line of that group
(503 as above if it cannot read the bag).

**K7 `POST /store/carts/:id/shipping-methods`** — `checkout.ts:54` (`chooseDelivery`, errors swallowed) and `checkout.ts:98` (`placeKcOrder`).
Body `{ option_id }`. Response ignored. Medusa replaces any existing shipping method with the new one and prices it for the cart (the free-delivery
rule `item_total >= free_over` makes it 0).

**K8 `POST /store/carts/:id/complete`** — `checkout.ts:118` (`placeKcOrder`, the live path) and `cart.ts:488-510` (`placeOrder`, dead code).
- No body; jwt?.
- Response: `{ type: "order", order }` → reads `order.id` (and `order.shipping_address.country_code` in the dead path); the storefront sets the
  `_kc_order_<id>` cookie, removes the cart cookie and goes to `/<cc>/order/<id>/confirmed`.
  `{ type: "cart", cart, error: { message, name, type } }` → shows `error.message` (`checkout.ts:126`).
  A thrown error → shows `e.message`.
- Rules the server must enforce here (Medusa + the shop's hook `BE/workflows/hooks/complete-cart.ts`): a valid mobile number in
  `shipping_address.phone` unless `metadata.kc_channel === "counter"` (message "A valid Bangladeshi mobile number (01XXXXXXXXX) is needed to
  place an order"); a shipping method; a payment session that authorises (COD = `pp_system_default`, authorised at once); stock reserved.
- **Idempotent**: completing a cart that is already an order returns the same `{type:"order", order}` (e2e "double-clicking Place order creates one order").

**K9 `POST /store/carts/:id/customer`** (transfer) — `SF/lib/data/customer.ts:155-168` (`transferCart`), after email sign-in/sign-up, after phone
sign-in (`otp.ts:55,65`, errors swallowed), and from the mismatch banner. No body, jwt!. Response ignored. Medusa: sets the cart's `customer_id`
(and email) to the signed-in customer; refuses a cart that already belongs to another customer.

**K10 shipping options for the cart: `GET /store/shipping-options?cart_id=<id>`** — `SF/lib/data/fulfillment.ts:7-30` (`listCartShippingMethods`,
`no-store`, errors → `null`) and `cart.ts:540-558` (`listCartOptions`, dead code). Response read: `shipping_options[].{id, name, amount}`.
The checkout picks the option whose `name` (lower-cased) contains `"inside"` for Dhaka districts and `"outside"` for the rest, else the first
option (`checkout-form.tsx:113-120`); `amount === 0` shows "Free". `amount` must be **the price for this cart now** (free-delivery rule
applied). Options with `enabled_in_store = false` (the till's "Shop counter") must not be listed.

**K11 `POST /store/shipping-options/:id/calculate`** — `fulfillment.ts:32-65`: defined, **not called**. Optional.

### 3.5 Payments

**Y1 `GET /store/payment-providers?region_id=<id>`** — `SF/lib/data/payment.ts:7-38`. jwt?. Cache `force-cache`, 300 s, tag `payment_providers(cid)`.
Errors → `null`. Response read: `payment_providers[].id`, sorted by id. Known ids: `pp_system_default` (COD), `pp_bkash_bkash`,
`pp_sslcommerz_sslcommerz` (`checkout-form.tsx:63`). Callers: checkout, cart page, product page (pay chips and "online payment" label).

**Y2 `POST /store/payment-collections`** — via `sdk.store.payment.initiatePaymentSession` (`checkout.ts:100`, `SDK/store/index.js:1007-1018`),
only when the cart has no payment collection. Body `{ cart_id }`. Response read: `payment_collection.id`.

**Y3 `POST /store/payment-collections/:id/payment-sessions`** — same call. Body `{ provider_id }`. Response `{ payment_collection }` ignored.
Medusa replaces the collection's other sessions with this provider's one; the session amount is the cart total.

**Y4 `POST /store/payments/bkash`** and **Y5 `POST /store/payments/sslcommerz`** — `checkout.ts:40-43,107-114`. Body `{ cart_id }`, jwt?.
Response `{ url }`: either the gateway page (the browser goes there with `window.location.href`) or, when the bag was already paid, the
storefront's `/<cc>/checkout/complete?order=<order_id>` URL. Error → `{ message }` shown. Server-side behaviour (locks, "already paid",
amount checks) is in `BE/api/store/payments/*/route.ts` and `BE/lib/checkout.ts`; see the payments spec.

**Gateway return (browser, not an API call)**: the backend's `/payments/{bkash,sslcommerz}/return` redirects the browser to
`<storefront>/<cc>/checkout/complete?order=<order_id>` (success) or `<storefront>/<cc>/checkout?step=payment&payment_error=<message>` (failure)
(`BE/lib/checkout.ts:96-99`). The storefront route `SF/app/[countryCode]/(checkout)/checkout/complete/route.ts` accepts only
`order` matching `^order_[\w]+$` and a two-letter country, copies the cart cookie into `_kc_order_<order>`, clears the cart cookie and redirects (303)
to `/order/<id>/confirmed?paid=1` (else `/account/orders`). The checkout form shows `payment_error` as its error (`checkout-form.tsx:50,68`).
**The clone's order ids must match `^order_\w+$`** and its return URLs must keep these two shapes.

### 3.6 Customer and auth

**A1 `POST /auth/customer/emailpass/register`** — `customer.ts:81` (`sdk.auth.register`). Body `{ email (trimmed, lower-cased), password }`.
Response `{ token }` (registration token). Error message must contain "already exists" for a taken e-mail (Medusa: "Identity with email already exists").
Backend rate limit 10 / 10 min per IP → 429 `{ message: "Too many attempts. Please wait a few minutes." }`.

**A2 `POST /store/customers`** — `customer.ts:92` with the registration token as Bearer. Body `{ email, first_name, last_name, phone? }`
(phone normalised; the form's one "name" box is split on whitespace, `:71-78`). Response `{ customer }`. Backend `unverifiedSignupPhone`:
`phone` is moved to `metadata.kc_phone_unverified` and **never** becomes `customer.phone` (CLAUDE.md #314). Rate limit 10/10 min.

**A3 `POST /auth/customer/emailpass`** (login) — `customer.ts:98` (right after sign-up) and `:121` (sign-in). Body `{ email, password }`
(sign-in sends the e-mail as typed). Response `{ token }` (the SDK also accepts `{ location }` for OAuth — not used). Wrong pair → 401 with a message
containing "Invalid email or password". Backend `forgiveEmailCase`: when no identity is spelt exactly as typed, the lower-cased spelling is
used. Rate limit 10/10 min (429 text above). After sign-in the storefront calls K9 if a cart cookie exists.
The server action returns `undefined` on success and `error.toString()` (`"Error: <message>"`) on failure (`:110-136`).

**Sign-out** (`customer.ts:139-153`): no backend call (§2.1); deletes the jwt and cart cookies.

**A4 `GET /store/customers/me`** — `customer.ts:21-50` (`retrieveCustomer`). Only called when the jwt cookie exists. Query `fields=*orders`.
`no-store`. Any error → `null` (treated as signed out). Backend: `authenticate("customer", ["session","bearer"])` + `freshSession`.
Response read: `customer.{id, email, first_name, last_name, phone, created_at, addresses[].{id, first_name, last_name, address_1, city,
province, phone, is_default_shipping, is_default_billing}}`. (`orders` is requested but no component reads it.)
An e-mail ending `@phone.invalid` is hidden everywhere (`overview/index.tsx:36`, `profile-email`, `account-layout.tsx:27`).

**A5 `POST /store/customers/me`** — `customer.ts:52-66` (`updateCustomer`), from the profile name form only: body `{ first_name, last_name }`.
Response `{ customer }`. Backend `blockIdentityEdits`: a body with `phone` or `email` → 400 `{ message: "Your mobile number is changed by signing in with an SMS code, not here." }`
(the e-mail form is disabled in the storefront, `profile-email/index.tsx:26`).

**A6 `POST /store/customers/me/addresses`** — `customer.ts:188-213`. Body `{ first_name, last_name, address_1, city (district), province (division),
postal_code: "", country_code: "bd", phone (01XXXXXXXXX), is_default_billing, is_default_shipping }`. Response ignored; error → `err.toString()`.
**A7 `POST /store/customers/me/addresses/:id`** — `:234-262`, same body without the two default flags. **A8 `DELETE /store/customers/me/addresses/:id`** — `:215-232`.

**A9 phone sign-in routes** (switched off in the UI unless `NEXT_PUBLIC_PHONE_LOGIN=1`, `login-template.tsx:28`; the e2e suite turns them on):
| Call | Caller | Body | Success | Errors (status, message) |
|---|---|---|---|---|
| `POST /store/otp/request` | `otp.ts:40` | `{ phone }` | `{ ok: true, expires_in, retry_in: 60 }` (reads `retry_in`) | 400 "Enter a valid mobile number (01XXXXXXXXX)"; 429 "Please wait a minute before asking for a new code" (+`retry_in`); 429 "Too many codes requested. Try again in an hour."; 502 "We couldn't send the SMS. Please try again." |
| `POST /store/otp/verify` | `otp.ts:49` | `{ phone, code, name? }` | `{ token, created, needs_name }` | 400 "Enter a valid mobile number"; 400 from `checkOtp`: "Enter the 6-digit code", "This code has expired. Ask for a new one.", "Too many wrong tries. Ask for a new code.", "Wrong code. N tries left." |
| `POST /store/phone-auth/login` | `otp.ts:79` | `{ phone, password }` | `{ token }` | 401 "Wrong mobile number or password"; 401 "This account has no password yet. Sign in with an SMS code, then set one." (`code: no_password`); 401 "No account with this number. Choose Create account to make one." (`code: no_account`); 429 lock with `retry_in` |
| `POST /store/phone-auth/register` | `otp.ts:80` | `{ phone, code, password, name, email? }` | `{ token }` | 400 "Enter a valid mobile number", "Enter your name", "Password must be at least 6 characters", "That email doesn't look right", OTP messages; 409 "An account with this number already exists. Please sign in." |
| `POST /store/phone-auth/reset` | `otp.ts:82` | `{ phone, code, password }` | `{ token }` | 400 as above |
Each success: the storefront stores `token` as the jwt cookie and calls K9 (errors swallowed). Rate limits: request 8, verify 20, phone-auth 15 per 10 min per IP.

### 3.7 Orders

**O1 `GET /store/orders`** — `SF/lib/data/orders.ts:25-55` (`listOrders`, default `limit=10, offset=0`; account overview uses 10, the orders page and
the shelf use `limit=50`). Query `order=-created_at`, `fields=*items,+items.metadata,*items.variant,*items.product,+metadata,*fulfillments,+status`. jwt!, no-store.
Errors → `medusaError` (thrown; overview catches to `null`). Response read: `orders[].{id, display_id, status, created_at, currency_code, total,
metadata.kc_confirmation, metadata.kc_courier.status, fulfillments[].delivered_at, items[].{id, product_id, quantity, thumbnail}}`.
Order stage shown on the card (`modules/account/components/order-row/index.tsx:7-15`): cancelled if `status === "canceled"` or `kc_confirmation === "cancelled"`;
delivered if any fulfillment has `delivered_at` or `kc_courier.status === "delivered"`; "on the way" if any fulfillment or any `kc_courier`;
confirmed if `kc_confirmation === "confirmed"`; else placed.
Shelf (`SF/lib/util/shelf.ts`): non-cancelled orders' `items[].{product_id, quantity}` and `created_at`.
Backend: `authenticate` + `freshSession`; only the signed-in customer's orders.
**O2 count**: `GET /store/orders?limit=1&fields=id` (`orders.ts:112-118`, no-store); reads the top-level **`count`** (total orders); error/non-number → `null`.

**O3 `GET /store/orders/:id`** — `orders.ts:8-23` (`retrieveOrder`). Query `fields=*payment_collections.payments,*items,*items.metadata,*items.variant,*items.product,*shipping_address,*shipping_methods,+metadata,+items.compare_at_unit_price,+customer_id`.
Headers: jwt? and `x-kc-order-cart` from the `_kc_order_<id>` cookie. no-store. Errors thrown via `medusaError`.
Backend `requireOrderAccess` (`BE/lib/order-access.ts`): allowed when the token's customer is the order's customer **or** `x-kc-order-cart` equals
the order's cart id; otherwise **404 `{ message: "Order not found" }`**; sets `Cache-Control: private, no-store`. Also `freshSession`.
Callers: thank-you page `order/[id]/confirmed/page.tsx` (guest by cookie), account order details (`account/@dashboard/orders/details/[id]/page.tsx:13-16`,
which additionally requires `order.customer_id === customer.id`).
Response read: `order.{id, display_id, created_at, status, currency_code, total, discount_total, shipping_total, tax_total, customer_id,
metadata.kc_confirmation, metadata.kc_courier.{name, status, tracking_code, tracking_url}, shipping_address.{first_name, last_name, address_1,
address_2, city, phone, country_code}, payment_collections[].payments[].provider_id (first one = how it was paid; none → treated as COD),
items[].{id, title, product_title, product_handle, product_id, variant_id, thumbnail, quantity, unit_price, compare_at_unit_price,
is_tax_inclusive, tax_lines, metadata.kc_bundle_title}}`. "Items" = `shelfSubtotal(order)`; discount, delivery, total as for the cart.
Note: `fulfillments` is not requested here and is not in Medusa's default retrieve fields, so the detail page's stage comes from metadata only.

**O4 order transfer** (Medusa's "claim a guest order" pages): `POST /store/orders/:id/transfer/accept` and `/decline` with body `{ token }`, jwt?
(`orders.ts:90-106`, pages `order/[id]/transfer/[token]/{accept,decline}/page.tsx`). Response `{ order }`; errors → `{ success:false, error: err.message }`.
`POST /store/orders/:id/transfer/request` (`createTransferRequest`, query `fields=id, email`) has **no caller**. Nothing in the shop sends the
transfer e-mail, so these pages are reachable only by a hand-made link; the clone may answer 404 / not implemented (decide, §10).

**O5 `GET /store/kc/orders/:id/invoice`** — `SF/app/[countryCode]/(main)/order/[id]/invoice/route.ts:7-15`: plain `fetch`, headers pk,
jwt?, `x-kc-order-cart`. The storefront passes the backend's **status and HTML body through** (`content-type: text/html`). Backend: same
`requireOrderAccess` + `freshSession`; id must match `^order_[A-Z0-9]+$` (else 404 "Not found" text); answers the printable invoice HTML
(`renderPrint("invoice")`) with `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`.

### 3.8 Shop settings and content (custom, public, all `GET`, pk only, cached by Next; errors → built-in fallback)
| # | Call | Caller | Next cache | Response read |
|---|---|---|---|---|
| S1 | `GET /store/kc/shop-details` | `kc.ts:170-175` | 60 s, tag `shop-details` | `shop_details` = partial `{phone, alt_phone, whatsapp, email, hours_en, hours_bn, address, area_en, area_bn, map_url, facebook, instagram, youtube, tiktok, tagline_en, tagline_bn, about_en, about_bn}` (strings; empty = use built-in, `SF/lib/util/shop-details.ts:11-50`) |
| S2 | `GET /store/kc/delivery` | `kc.ts:181-186` | 60 s, tag `delivery` | `delivery.{inside_fee, outside_fee, free_over}` numbers ≥ 0 (whole taka; free_over 0 = none). Must equal what the shipping options charge (`BE/lib/delivery-settings.ts:117-120`) |
| S3 | `GET /store/kc/display` | `kc.ts:162-167` | 60 s, tag `display` | `display.discount_pill` (only `true` turns the "% off" sticker on), `display.hero_image` (string) |
| S4 | `GET /store/kc/product-page` | `kc.ts:148-153` | 60 s, tag `product-page` | `product_page` = `{ strip:{on, lines:[{en,bn}×3]}, compare:{on, title:{en,bn}, rows:[{q,us,them}]}, help:{on, title, text}, packs:{on, options:number[]} }` |
| S5 | `GET /store/banners` | `kc.ts:195-200` | 60 s, tag `banners` | `banners[].{id, title, image, image_mobile, link, placement, button_label}`: live now (active, inside dates), order `rank ASC, created_at DESC` |
| S6 | `GET /store/popups` | `kc.ts:210-215` | 60 s, tag `popups` | `popups[].{id, trigger (delay\|exit_intent\|after_order), delay_seconds, pages[], frequency_days, headline, body, image, code, cta_label, cta_url, theme (green\|lime\|ink\|white), style:{picture, align, button}}` |
| S7 | `GET /store/kc/popular?days=N&limit=M` | `kc.ts:108-113` (days 14/90, limit 24/12) | 300 s, tag `popular` | `product_ids[]` (best sellers first; errors → `[]`) |
| S8 | `GET /store/kc/products/:id/together` | `pdp.ts:68-75` | 600 s, tag `together-<id>` | `{ product_ids[], sold }` |
| S9 | `GET /store/blog-posts?limit&offset&tag?` | `SF/lib/data/blog.ts:23-30` | 300 s, tag `blog` | `{ posts[], count }`; post = `{id, title, slug, excerpt, cover_image, tags[], author, lang, published_at, updated_at, seo_title, seo_description, reading_minutes}` (no `content` in the list). Server caps `limit` at 50, sorts `published_at DESC`, only published with `published_at <= now` |
| S10 | `GET /store/blog-posts/:slug` | `blog.ts:32-36` (slug URI-encoded) | 300 s, tag `blog` | `post` with `content` (Markdown) + `reading_minutes`; unknown → 404 → `null` |
| S11 | `GET /store/bundles?region_id&product_id?` | `SF/lib/data/bundles.ts:38-49` | 120 s, tag `bundles` | `bundles[]` = `{id, title, handle, description, image, badge, theme, lines[].{product_id, variant_id, quantity, title, variant_title, handle, thumbnail, unit_price, bundle_unit_price, in_stock}, original_total, bundle_total, saving, saving_percent, available}`; only bundles with `saving > 0`; unknown region → `[]` |
| S12 | `GET /store/reviews?product_id&limit&offset&rating?&with_photos?&sort?` | `pdp.ts:36-54` (limit 5 first) | 120 s tag `reviews-<id>`, or no-store when paging | `{ reviews[].{id, name, rating, title, body, images[], helpful, verified, reply, created_at}, count, summary:{average, count, histogram{"1".."5"}, photos}, photos[].{url, review_id, rating, name} }`; `sort` = recent\|helpful\|high\|low; `limit` ≤ 50; missing product_id → 400 |
| S13 | `GET /store/reviews/summary?product_ids=a,b` | `pdp.ts:56-66` | 300 s, tag `reviews` | `summaries{ [id]: {average, count} }` (comma list, ≤100 ids) |
| S14 | `GET /store/home-highlights` | `kc.ts:101-105` | 300 s | `{ reviews[], videos[] }` — **no caller now** (component off the home page) |

### 3.9 Shopper actions (custom, `POST`)
| # | Call | Caller | Body | Success read | Errors handled |
|---|---|---|---|---|---|
| X1 | `POST /store/kc/track` | `kc.ts:56-66` | `{ phone, order }` | `order` = `{display_id, name, city, total, currency_code, cancelled, steps[].{key, label, at, done}, courier:{name, tracking_code, tracking_url, status}\|null, items[].{title, quantity, thumbnail}}` | 400 "Enter your mobile number and order number"; 404 "No order found with that phone and order number" (same for wrong phone). Rate limit 20/10 min |
| X2 | `GET /store/order-confirmations/:id?t=` | `kc.ts:24-29` (no-store) | — | `order` = `{id, display_id, status, confirmation (pending\|confirmed\|cancelled), total, currency_code, name, address, items[].{title, quantity, thumbnail}, shipped}` | 403 "This link is not valid"; 404 "Order not found" → `null` |
| X3 | `POST /store/order-confirmations/:id` | `kc.ts:31-42` | `{ t, decision: "confirm"\|"cancel" }` | `order` (as X2, fresh) | 400 `{message}` from `decideOrder`; 403/404 as X2. Rate limit 10/10 min |
| X4 | `POST /store/support-tickets` | `kc.ts:79-94` | `{ name, phone, email?, order_number?, topic (order\|delivery\|product\|refund\|other), message, website? }` | `{ number (KC-Tyymmdd-XXXX), reply_hours }` | zod 400 "Invalid request: …"; 400 "Please enter a valid Bangladeshi mobile number"; 429 rate limit (5 / 30 min). Honeypot `website` → fake success `KC-T000000-0000` |
| X5 | `POST /store/kc/client-error` | `kc.ts:119-129` (5 s, never throws) | `{ path (≤200, no query), message? (≤300), digest? (≤80) }` | 204 | rate limit 10/10 min |
| X6 | `POST /store/reviews/uploads` | `pdp.ts:78-92`: plain `fetch`, multipart field `files` (≤4), header pk only (no content-type: fetch sets the boundary) | — | `files[].url` | non-2xx → `json.message` shown ("No photo received", "Only JPG, PNG, WEBP or HEIC photos", 429 caps 10/10 min and 20/day "Too many uploads from this address today. Try again tomorrow.") ; files ≤ 6 MB |
| X7 | `POST /store/reviews` | `pdp.ts:94-110` | `{ product_id, name, phone, rating 1-5, title?, body, images? (urls) }`, jwt? | `{ review, published }` | 400 zod / "Please enter a valid Bangladeshi mobile number" / "You've already reviewed this product"; rate limit 5/10 min. Images not under `<backend>/static/` are dropped |
| X8 | `POST /store/reviews/:id/helpful` | `pdp.ts:112-117` | — | `helpful` (new count) | 404 "Not found" → `null` |
| X9 | `POST /store/stock-alerts` | `pdp.ts:119-126` | `{ product_id, variant_id?, phone }` | `{ ok: true }` (a second identical request also succeeds) | 400 invalid phone / zod (via `friendlyError`) |
| X10 | `POST /store/bundles/:id/add` | `bundles.ts:51-62` (cart from `getOrSetCart`: K1 strict + K2) | `{ cart_id }` (no jwt sent) | `{ ok, group, bundle_total }` (ignored) | 400 "cart_id is required"; 404 "Cart not found"; 404 "This bundle is no longer available"; 400 "Sorry, an item in this bundle is out of stock"; 400 restricted; rate limit 30/min |
| X11 | `GET /store/kc/loyalty` | `SF/lib/data/loyalty.ts:28-34` (jwt!) | — | `{ on, reason?, balance, value_taka, can_redeem, settings{earn_per_taka, point_taka, min_redeem}, entries[≤30].{id, kind, phone, points, taka, code, note, created_at} }`; no verified phone → `{ on:false, reason:"no_phone", balance:0, entries:[] }` | 401 → `null` |
| X12 | `POST /store/kc/loyalty/redeem` | `loyalty.ts:39-50` (jwt!) | — | `{ ok:true, code, points, taka }` | 400/401 `{message}` shown; rate limit 3/10 min |
| X13 | `POST /store/analytics` | `SF/lib/analytics.ts:65-79` (browser `fetch`, `NEXT_PUBLIC_MEDUSA_BACKEND_URL`, no pk header) | `{ events[] }` | ignored | **no caller today** (`track()` is never called, CLAUDE.md "Unused files") |

### 3.10 Pages and the calls they make
Codes refer to the subsections above. "Shell" = what the shop layout adds to every `(main)` page: K1 (bag counts, twice: top bar and tab bar,
plus the mismatch banner), A4 (if signed in), S6, the header (C1 with children, P1 per top category limit 12 tiny fields, S5 + C4 `winter` + P1
`tag_id` limit 3 for the promo pills), the footer (C1, S1, S2), the scopes S1 and S2, and P1 inside every product card's `getDisplay` (S3).
Every request also passes `SF/proxy.ts` (R1, cached hourly).

| Route (public address; served from `/[countryCode]/…`) | Calls |
|---|---|
| `/` home `(main)/page.tsx` | Shell; R1; C4 (`best-seller`,`trending`); C1 (home fields); P1 × (tag lists 24, popular ids via S7 14/90 days, newest 30, newest 100, one per top category 16); S11; S5; S13 (hero deal); S3; S9 (limit 4); "All products" and other tabs drawn later by server actions calling P1 `id[]` |
| `/store` (`?q=`, `?sortBy=`, `?brand=`) | Shell; P1 count (`fields=id`, limit 1); C1; C2 (`id,handle,title`); P1 pages of 100 (up to 1,000) with `q`/filters; S1; infinite scroll = the same P1 again; empty → S7 + P1 `id[]` (Suggestions) |
| `/categories` | Shell; C1 (`id,name,handle,rank,parent_category_id`); R1; P1 per category (`id,thumbnail`, limit 2); promo pills |
| `/categories/[...handle]` | Shell; C1 by handle (twice: metadata and page); P1 pages of 100 up to 300 with `category_id[]` (category + children); C2 when `?brand=` |
| `/collections/[handle]` | Shell; C2 by handle (twice); P1 with `collection_id[]` (PaginatedProducts) |
| `/winter` | Shell; C4 (`winter`); P1 `tag_id[]` limit 100 |
| `/products/[handle]` | Shell; R1; P1 by handle (FIELDS_ONE, twice: metadata and page); S12 (limit 5); S8; S3; S4; Y1; S1/S2 (FAQ, delivery box); P1 `id[]` (buy box, FIELDS_ONE); S8 + P1 `id[]` + P1 `category_id[]`/`collection_id[]` (rails, Bought together); S11 `product_id`; actions: K4/K2, X9, S12 paging, X6, X7, X8 |
| `/bundles` | Shell; S11; action X10 |
| `/cart` | Shell; K1; A4; Y1; actions K5, K6, K3 (promo) |
| `/checkout` | K1; K10; R1 → Y1; A4; S1 (layout); actions K7 (on district change), then `placeKcOrder`: K3 → K7 → K1 (checkout fields) → Y2/Y3 → Y4/Y5 or K8 |
| `/checkout/complete?order=` (route handler) | no backend call; cookies only (§3.5) |
| `/order/[id]/confirmed` | Shell; O3 (with `x-kc-order-cart`); S7 + P1 (Suggestions) |
| `/order/[id]/invoice` (route handler) | O5 |
| `/order/[id]/transfer/[token]`, `/accept`, `/decline` | O4 (accept / decline) |
| `/confirm/[id]?t=` | X2; action X3 |
| `/track` | action X1 |
| `/account` (signed out: `@login`) | A4; sign-in/up actions A1 → A2 → A3 → K9, or A3 → K9; phone flow A9 → K9 |
| `/account` (signed in: `@dashboard`) | A4; O1 (limit 10); O2 |
| `/account/orders` | O1 (limit 50) |
| `/account/orders/details/[id]` | O3 + A4 (must be the customer's own) |
| `/account/addresses` | R1; A4; actions A6, A7, A8 |
| `/account/profile` | R1; A4; action A5 (name only), A6/A7 (billing address) |
| `/account/loyalty` | A4; X11; action X12 |
| `/account/shelf` | O1 (limit 50); P1 `id[]` limit 100; action K4 (refill) |
| `/blog` (`?tag=`) | S9 (tag, page size) and S9 (limit 50, for the tag list); scroll = S9 with offset |
| `/blog/[slug]` | S10; S9 (related by first tag, limit 4; fallback limit 4); P1 `handle[]` (≤6, limit 12) and P1 `q` per term (limit 20) |
| `/about`, `/contact`, `/faq`, `/delivery`, `/returns`, `/terms`, `/privacy` | Shell; S1 and/or S2; `/contact` action X4 |
| unknown address `[...rest]` | Shell; 404 page (Suggestions: S7 + P1) |
| any error screen (`error.tsx`, `global-error.tsx`) | X5 |
| `/sitemap.xml` | P2 (no cookie, no auth) |
| `/mcp` (agents) | P1 (`q` via the sort loop; `handle` limit 1) |
| `/.well-known/agent-skills/*` | S2 |
| `/robots.txt`, `/llms.txt`, `/md`, `/manifest` | none (the `/md` route re-fetches the storefront's own page) |

### 3.11 Index of distinct backend calls (69)
Medusa store/auth routes (34): R1 regions list, R2 region, P1 products (+P2 same route), C1 categories, C2 collections, C3 collection by id (unused),
C4 tags, K1 cart get, K2 cart create, K3 cart update, K4 line add, K5 line update, K6 line delete, K7 shipping method, K8 complete, K9 cart
customer, K10 shipping options, K11 option calculate (unused), Y1 payment providers, Y2 payment collection, Y3 payment session, A1 register,
A3 login, A2 customer create, A4 me get, A5 me update, A6 address add, A7 address update, A8 address delete, O1/O2 orders list, O3 order get,
O4 transfer request (unused) / accept / decline.
Shop routes (35): X1 track, X2/X3 confirmation get/post, X4 support ticket, S14 home-highlights (unused), S7 popular, X5 client-error, S4 product-page,
S3 display, S1 shop-details, S2 delivery, S5 banners, S6 popups, S9 blog list, S10 blog post, S11 bundles, X10 bundle add, S12 reviews, S13 review
summary, S8 together, X6 review uploads, X7 review post, X8 helpful, X9 stock alert, X11 loyalty, X12 redeem, A9 × 5 (otp request, otp verify,
phone login, phone register, phone reset), Y4 bKash, Y5 SSLCommerz, O5 invoice, X13 analytics (unused).
Not called although the SDK has them: `DELETE /auth/session`, `/store/carts/:id/promotions`, `/store/products/:id`, `/store/product-categories/:id`,
`/store/customers/me/addresses` (list), `/store/locales`, `/store/fast-products*`, `/store/kc/app-home`, `/store/kc/tax`, `/store/custom` (the last four are the app's or unused).

---

## 4. Business rules visible in the storefront that the server must honour

1. Every price is a BDT amount in whole currency units (taka, may carry paisa as decimals), never cents (`SF/lib/util/money.ts:18-27`). `calculated_amount` of 0 or missing makes the variant priceless in the UI (`get-product-price.ts:6-8`).
2. A sale is recognised only by `calculated_price.calculated_price.price_list_type === "sale"`; the crossed-out price is `original_amount` (`catalog-item.ts:13-24`, `page.tsx:122-126`). The product page also shows `metadata.kc_mrp` as old price when it is above the price (`product-actions/index.tsx:135-140`).
3. "In stock" = `!manage_inventory || allow_backorder || inventory_quantity > 0` (`SF/lib/util/showable.ts:13`, `catalog-item.ts:5`); the buy box caps the quantity at `inventory_quantity` when stock is managed (`product-actions/index.tsx:93-94`). The server must refuse more than that with a "required inventory" message.
4. Products with `metadata.kc_restricted` true/"true" are never shown in mixed lists and cannot be added: the server must refuse them on cart create, line add and bundle add (`showable.ts:10-11`, `BE/lib/restricted.ts`).
5. Products in the `sexual-wellness` category stay out of mixed rows (storefront filter on `categories[].handle`), so `categories` must come back on list products (`showable.ts:12`).
6. The checkout always sends a normalised phone `01XXXXXXXXX` and a placeholder e-mail `<phone>@phone.invalid` when none was typed (`checkout.ts:63,90`); the server must accept that e-mail and must refuse completing a cart without a valid phone (except counter carts) (`BE/workflows/hooks/complete-cart.ts`).
7. Cart metadata from a shopper is limited to `kc_note, kc_sms_ok, kc_phone, kc_source (web|app), kc_attr`; other `kc_` keys are dropped silently (not refused) (`BE/lib/cart-guard.ts:10-31`). The order inherits the cart's metadata.
8. Delivery: two options named with "Inside" and "Outside" (Dhaka); their prices are the owner's settings; free when the bag's item total ≥ `free_over`. The three numbers from S2 must equal what K10 charges (CLAUDE.md "Delivery charges").
9. Bundle lines carry `metadata.kc_bundle_group/kc_bundle_id/kc_bundle_title`, their own `unit_price` and `compare_at_unit_price`; their quantity cannot be changed and removing one removes the group (`BE/lib/bundle-guards.ts`, `cart-groups.ts:9-30`).
10. An order is readable by its customer or by the browser holding the cart id it came from (`x-kc-order-cart`), else 404 (`BE/lib/order-access.ts`).
11. The customer's phone and e-mail cannot be changed through `/store/customers/me`; a phone typed at sign-up is stored as unverified metadata (`BE/lib/customer-guard.ts`).
12. A token older than the customer's last password change (30 s grace) is refused on `/store/customers/me`, `/store/orders`, `/store/orders/:id`, `/store/kc/orders/:id/invoice`, `/store/kc/loyalty*` (`BE/api/middlewares.ts:56-66,169-170`).
13. E-mail sign-in is case-forgiving (`BE/lib/signin-case.ts`); sign-up stores the e-mail lower-cased (the storefront lower-cases it, `customer.ts:74`).
14. Per-IP rate limits and their 429 texts (`BE/api/middlewares.ts:113-170`, `BE/lib/rate-limit.ts:44,82`) — the IP is the forwarded one on writes.
15. Order ids look like `order_…` (`^order_\w+$`), the confirmation page, invoice and gateway return depend on it (`checkout/complete/route.ts:11-15`, invoice route regex in `BE/api/store/kc/orders/[id]/invoice/route.ts:7`).
16. `display_id` is a positive integer shown as `#N`; tracking takes the number with any non-digits stripped (`BE/api/store/kc/track/route.ts:10`).
17. Order cancelled state = Medusa `status === "canceled"` (American spelling) or `metadata.kc_confirmation === "cancelled"` (`order-row/index.tsx:10`).
18. Shopper-visible courier names come from `metadata.kc_courier.name` through the storefront's `lib/util/courier.ts` (`courier.check.mts`).

## 5. Background behaviour
None on the storefront side that the server must drive: the storefront has no polling or push from the backend. The sitemap keeps its own
1-hour in-memory copy and rebuilds in the background (`SF/app/sitemap.ts:61-80`); the proxy refreshes its region map hourly (`SF/proxy.ts:26-29`).

## 6. Outside services the storefront calls directly
None for data. The browser goes to the payment gateway URL the backend hands back (Y4/Y5). Analytics scripts (GA4, Meta Pixel, Cloudflare
beacon) load only when their ids are set and do not talk to the backend.

---

## 7. Medusa behaviour the clone must reimplement (as the storefront sees it)

**Envelopes.** Lists: `{ <plural>: [...], count, offset, limit }` (`products`, `product_categories`, `collections`, `product_tags`, `regions`,
`orders`, `shipping_options`, `payment_providers`). Single: `{ cart }`, `{ order }`, `{ customer }`, `{ region }`, `{ payment_collection }`.
Complete: `{ type:"order", order }` or `{ type:"cart", cart, error }`. Delete line: `{ id, object, deleted, parent }`.

**Publishable key.** Every `/store/*` call without a valid `x-publishable-api-key` is refused (e2e `api/content.spec.ts` "public Store API refuses
requests without a publishable key"; Medusa answers 400). The key also fixes the sales channel (which products exist, which stock locations count).
`/auth/*` does not need it.

**`fields` / defaults.** Medusa's rule: a token with `*` adds a relation with all its fields, `+` adds to the defaults, a bare name makes the list
explicit and drops the defaults. The storefront relies on it in two places: FIELDS_LIST (explicit, small) and the checkout re-read (explicit
`id,total,*payment_collection…`). Medusa 2.22 also refuses fields not on its allow-list (`MQ/*/query-config.js`); all the storefront's strings
are allowed. Quirk the comments record: `categories.id,categories.handle` returns **no** categories; only `*categories` works (`products.ts:17-18`).

**Prices (`variants.calculated_price`).** Needs `region_id` (currency `bdt`). Shape: `{ calculated_amount, original_amount, currency_code,
calculated_price: { price_list_type, price_list_id, … }, original_price: {…}, is_calculated_price_price_list, is_calculated_price_tax_inclusive, … }`.
`calculated_amount` = the lowest applicable price: base price, or an active `sale`/`override` price list price (status active, inside its dates,
no customer-group rule for an anonymous shopper). `original_amount` = the base price (or the override). Prices are shown as stored
(tax-inclusive preference set by the owner). The backend's own `lib/fast-catalog.ts` documents the exact rule and
`e2e/tests/api/fast-catalog.spec.ts` compares it with Medusa for every product — use that spec as the oracle.

**Stock (`variants.inventory_quantity`).** For `manage_inventory` variants: Σ over the sales channel's stock locations of
(`stocked_quantity − reserved_quantity`), divided by the inventory item's `required_quantity`. Not present / meaningless when not managed
(the Shopify import left most products unmanaged = unlimited, CLAUDE.md "Stock"). Completing an order reserves stock; cancelling releases it.

**Cart totals.** `item_subtotal`, `subtotal`, `discount_total`, `shipping_total`, `tax_total`, `total` recomputed on every change; with
tax-inclusive prices `item_subtotal` has the tax taken out (hence the storefront's `shelfSubtotal`). `items[].total` per line. Discounts from
promotions are line `adjustments` and show in `discount_total`. Manual codes in `promotions[]` with `is_automatic:false`; automatic sales are price
lists, not promotions (they change `unit_price`).

**Line merging.** Same variant added again → quantity added to the existing line (unless custom price/metadata differ).

**Shipping options for a cart.** Only options enabled in store, for the cart's region/sales channel/shipping profile; `amount` priced with the
cart's context (rule `item_total >= X` → the ৳0 price).

**Payment collection and sessions.** One collection per cart, amount = cart total; a new session for provider P removes the others; any cart
change after that refreshes the collection (Medusa drops the session; e2e double-payment checks nothing is charged). `pp_system_default`
authorises without a gateway.

**Complete.** Validates (shop hook), authorises the session, reserves stock, creates the order (`display_id` sequence, copies items, totals,
addresses, metadata), marks the cart `completed_at`. Repeat-safe for the same cart.

**Auth.** emailpass register → token without actor; `POST /store/customers` with it creates the customer and links the identity; login →
token with `actor_id` = customer id, `actor_type: "customer"`, `iat`, 7-day expiry. `/store/customers/me` and `/store/orders` need it (401
otherwise). Registering an e-mail that already has an identity → error containing "already exists".

**Cart ↔ customer.** `POST /store/carts/:id/customer` attaches the signed-in customer; a cart created with a token belongs to that customer.

**Category tree.** `category_children` one level, `parent_category_id`, `rank`; list filtered to active, public categories; `handle` filter exact.

**Region/country.** `regions[].countries[].iso_2` lower-case.

---

## 8. Edge cases and past bugs the clone must not reintroduce

1. **Silent truncation.** A list that stops at a fixed `take` without saying so lost orders and customers before (CLAUDE.md "Reading a list of orders"). `count` must be the real total; the storefront's loops depend on it (§3.2).
2. **Empty shop on error.** Answer an error status when the catalogue cannot be read; never `200 { products: [] }` for a failure — the storefront now turns a failure into an error page instead of an empty shop that Cloudflare caches (CLAUDE.md #322).
3. **Completed cart still in the cookie.** A cart that became an order must report `completed_at` (K1) and refuse a line add with a 404 or an "already completed" message, so the storefront starts a new bag (`cart.ts:56-58,214-216`).
4. **Transient error ≠ no cart.** Only a 404 means "cart gone"; a 500 or timeout on `GET /store/carts/:id` must not be a 404, or the shopper's bag is replaced (`cart.ts:62-66`).
5. **Price/stock staleness.** The storefront caches product lists 60 s; prices and stock must be correct at write time (line add / complete) regardless.
6. **Free delivery printed but not charged.** The shipping-options list is per cart and read `no-store`; its `amount` must follow the bag (`fulfillment.ts:21-23`).
7. **Order read by strangers.** `GET /store/orders/:id` must check customer or cart-id access (e2e `api/orders.spec.ts` "order privacy": a fresh browser cannot read the confirmation or invoice; "the Store API does not hand an order…").
8. **Phone as identity.** Never let `POST /store/customers` or `/me` set `customer.phone` from a typed value (§4.11).
9. **Shopper-written order flags.** Never let cart metadata set `kc_channel`, `kc_confirmation`, `kc_counter_parts`, `kc_cost`, etc. (§4.7).
10. **Double order.** Two `complete` calls for one cart → one order; the storefront never retries a write, but a double click sends two.
11. **Bundles.** Refuse changing one bundle line's quantity; fail closed (503) when the bag cannot be read.
12. **`raw_*` metadata keys** corrupt Medusa's BigNumber handling (CLAUDE.md); the clone has no such quirk, but must keep the key names the UI reads (`kc_courier.courier_status`, not `raw_status`).
13. **Sitemap.** The sitemap reads with no cookie and no auth; those reads must answer quickly and be cacheable (CLAUDE.md #309).
14. **Region map failure is a site-wide 500.** `GET /store/regions` must always answer with at least the one region (`SF/proxy.ts:43-54`).
15. **Order stage words.** `status` must be `"canceled"` for a cancelled order, and fulfillments' `delivered_at` set on delivery, or the account page shows the wrong stage.
16. **Error bodies must be JSON with `message`.** An HTML or empty error body gives the shopper the bare HTTP status text.

## 9. Tests to port (they run against the storefront + API, so they become the clone's acceptance suite)
`e2e/tests/…`:
- `storefront/smoke.spec.ts` — home has products, `/` serves the store, product page has title and buy button, category lists products, search finds a product, info pages render.
- `storefront/cart.spec.ts` — added product is in the bag; removing the only line empties it; bag survives reload; +1 quantity raises total by the unit price; same product twice = one line qty 2; invalid promo refused, total unchanged.
- `storefront/bag-after-add.spec.ts` — the drawer opened right after Add shows "Adding…" then the product (add slowed to 3 s).
- `storefront/product-states.spec.ts` — sold-out product cannot be added and offers an SMS alert; stepper ≥ 1; empty search state; HTML in a query is text; unknown page 404; scanner paths 404 not 500; dark-mode choice persists.
- `storefront/contact.spec.ts` — contact form sends, shows the ticket number, texts a receipt; empty form blocked.
- `checkout/cod.spec.ts` — guest COD order inside Dhaka gets the order SMS; blocked without a valid phone.
- `checkout/order-details.spec.ts` — checkout total = bag + delivery inside and outside Dhaka; outside costs more; SMS total = page total; double click = one order; bag empty after order and reload does not re-order; details remembered; empty bag shows no form.
- `checkout/validation.spec.ts` — each invalid field blocks; all errors at once; corrected field then succeeds; phone formats (+880, 880, Bangla digits) normalised; Bangla name/address accepted; HTML in name shown as text.
- `checkout/gateways.spec.ts` — bKash and SSLCommerz (mock) pay and land on the thank-you page.
- `api/order-rules.spec.ts` — cart without valid phone cannot complete; shopper cannot write shop `kc_` keys; sign-up phone kept unverified.
- `api/orders.spec.ts` — tracking (phone + number, formats, someone else's number refused, no address/phone leak, incomplete input rejected); confirm link (signed, tampered token refused, confirm idempotent, cancel final); order privacy (cookie access, fresh browser refused, Store API does not hand out orders, another customer refused).
- `api/content.spec.ts` — support tickets (number + SMS, honeypot, validation, boundaries, script text stored as text); reviews (moderation, unpublished hidden, validation, foreign photos dropped, max 2 per phone, rate limit 5/10 min); stock alerts (repeat accepted, bad input rejected); payment return cannot be forged; publishable key required.
- `api/double-payment.spec.ts` — bKash older page cannot charge, changed bag not charged; SSLCommerz paid bag not re-sent, two pages reported.
- `api/fast-catalog.spec.ts` — the oracle for price, was-price, in-stock and `showable` per product (Medusa vs the fast route); reuse it as "clone vs recorded Medusa answers".
- `api/otp.spec.ts`, `api/phone-auth.spec.ts`, `auth/phone-auth.spec.ts` — SMS codes (formats, 1-minute wait, single use, wrong-code countdown and lock, per-number) and phone + password accounts (register boundaries, duplicates, placeholder e-mail, login variants, case-sensitive passwords, fake bearer refused, reset).
- `account/orders.spec.ts` — a guest who later registers with the same phone sees the earlier order; new account has none; another customer's order not openable.
- `orders/track-and-confirm.spec.ts` — tracking page and SMS confirm/cancel link in the UI.
- `api/health-deep.spec.ts` — `/health/deep` 200 when DB up, never cached (not a storefront call, but the deploy and uptime checks use it).

Storefront `*.check.mts` (pure, run with `node --experimental-strip-types`; they pin the shapes the storefront expects from the API):
- `lib/util/delivery.check.mts` — merging `/store/kc/delivery` with the built-in numbers; bad values ignored; 0 is a real charge.
- `lib/util/shop-details.check.mts` — merging `/store/kc/shop-details`; empty = built-in; links get `https://`; Bangla falls back to English.
- `lib/util/page-text.check.mts` — the product-page wording pairs (en/bn) and `{placeholders}`.
- `lib/util/shelf.check.mts` — days left from orders + `kc_refill_days`; cancelled orders ignored.
- `lib/util/catalog.check.mts` — filters, sort, counts and price ceiling over catalogue items built from API products.
- `lib/util/search-rank.check.mts` — ranking of Medusa's unranked `q` results.
- `lib/util/blog-products.check.mts` — product handles from post Markdown and the terms that query products.
- `lib/util/product-faq.check.mts`, `benefit.check.mts`, `description.check.mts`, `winter.check.mts` — how product metadata (`kc_faq`, `kc_highlights`, `kc_ingredients`, descriptions, titles) is turned into page parts.
- `lib/util/courier.check.mts` — courier names shown to customers from `kc_courier.name`.
- `lib/util/banner-image.check.mts` — which image hosts may be optimised (the API's own host).
- `lib/util/country-path.check.mts`, `page-cache.check.mts`, `private-paths.check.mts`, `markdown-negotiation.check.mts`, `seo.check.mts`, `json-ld.check.mts`, `timing.check.mts`, `modules/skeletons/instant.check.mts` — storefront-only rules (no API dependency), keep running.

## 10. Open questions
1. **Existing sessions at cutover.** Do the clone's tokens have to accept today's Medusa JWTs (same secret, same claims `actor_id`, `actor_type`, `auth_identity_id`, `iat`, `exp`), or may every customer be signed out once? The storefront does not care about the format.
2. **Order transfer pages** (O4): keep Medusa's transfer accept/decline, or answer 404? Nothing sends the e-mail that links to them.
3. **`fields` fidelity**: honour Medusa's field DSL, or always return fixed shapes (one / list / tiny)? Fixed shapes are simpler; returning `fulfillments` on `GET /store/orders/:id` (not returned today) would change the detail page's stage when a fulfillment exists without `kc_courier` — decide whether that is a fix or a change.
4. **Promo code error wording**: confirm Medusa 2.22's exact message for an unknown code (the storefront needs "invalid" or "not found" in it) by recording one answer before cutover.
5. **Medusa error statuses** for: unknown cart on line add (404 expected), stock shortage (400 `invalid_data`?), completed cart (400 or 404?), duplicate e-mail registration (401?). Record real answers from the running Medusa and pin them in contract tests.
6. **`x-medusa-locale`**: safe to ignore? The shop has no translated catalogue.
7. **Blog list cap**: the sitemap asks for 200 posts and gets 50 (server cap). Keep the cap (exact clone) or lift it?
8. **`*orders` on `/store/customers/me`**: unused by the UI; can the clone omit it (smaller answer)?
9. **Analytics (`/store/analytics`) and home-highlights**: no caller; implement or drop?
