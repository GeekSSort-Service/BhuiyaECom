# 04 — Catalogue, stock and pricing

Spec for an exact functional clone of the shop's catalogue domain: products, variants, categories, stock, prices, automatic sales, discount codes, tax, purchases, write-offs, expiry, the Shopify import, bundles and the fast catalogue read. All paths are relative to the repository root. The code wins over `CLAUDE.md`; where the two disagree, this file follows the code and says so. Medusa internals are cited from `backend/node_modules/@medusajs/...` (Medusa 2.22.2).

## 1. Scope

**Covered:** the 42 own routes (method + path) listed in section 3.1, the 5 adjacent till routes that call the same setters (section 3.2), and the Medusa admin endpoints the shop's own screens call for this domain (section 3.3). Also the in-memory locks, the catalogue cache, the back-in-stock job and the catalogue-version subscriber.

**Not covered (other specs):** cart, checkout and order placing (the bundle guards are covered here); counter sale, returns and the cash drawer; loyalty vouchers (they are Medusa promotions, made elsewhere); the storefront's rendering; the order-cost subscriber (`subscribers/order-cost.ts` copies `kc_cost` onto order lines), apart from a mention.

**Files read:**
- `backend/src/lib/`: quick-product, product-content, description-tidy, counter-stock, batches, expiry, writeoffs, purchases, sales, tax, tax-report, shopify-csv, import-catalogue, fast-catalog, fast-catalog-serve, fast-catalog-fallback, catalog-cache, bundles, bundle-guards, restricted, popular, page-checklist, read-all, key-lock, finance (the relevant functions), counter-rules (`LOW_STOCK`, `costOf`), counter-catalogue (`pricedVariants`), reviews (`boughtTogether`, `publicReview`), roles (`cashierGuard`), cart-guard, order-meta (`KNOWN_KC_NAMES`).
- `backend/src/api/`: every route file in section 3, plus `middlewares.ts`, `admin/kc/counter/{stock,cost,price,expiry,barcode}` and `counter/validators.ts`.
- `backend/src/modules/kc/models/{bundle,stock-alert,purchase,write-off}.ts` and the kc migrations; `backend/src/jobs/back-in-stock.ts`; `backend/src/subscribers/catalog-version.ts`; `backend/src/scripts/import-shopify.ts` (the sale price list it creates).
- `backend/src/admin/`: `routes/discounts/page.tsx`, `routes/shop-categories/page.tsx`, `components/{add-product,category-pictures,category-products,page-checklist-panel}.tsx`, `widgets/{product-extras,category-image,category-subcategories}.tsx`, `lib/{handle,photo-fit,blog}.ts`, `routes/bundles/[id]/page.tsx`.
- Storefront: `storefront/src/lib/util/showable.ts`, `modules/products/components/product-price/index.tsx` (which old price is shown).
- Unit specs in `backend/src/lib/__tests__` and `backend/src/admin/lib/__tests__` (section 9), and `e2e/tests/api/fast-catalog.spec.ts`.

**Conventions used below.** Money in the current system is whole taka stored as numbers (Medusa v2 amounts are currency units, not cents). The new system must store `i64` paisa (`rust-shop-plan/CLAUDE.md`, rule 1). Every formula below gives the rounding the current code applies, so the clone can do the same in paisa. "Owner" means any admin login that is not a cashier. `cashierGuard` (`backend/src/lib/roles.ts:70-87`) refuses a cashier everything except the till regex `TILL` (`roles.ts:45`: `/admin/kc/counter/(items|sales|returns|barcode|customer|closing|dues|held|offline|loyalty)` and `/admin/kc/print`) and GETs of `SHELL` (`roles.ts:47`: `/admin/users/me`, `/admin/product-categories`, `/admin/stores`, `/admin/notifications`, `/admin/feature-flags`). So every `/admin/kc/*` route in this spec is **owner only**, except `POST /admin/kc/counter/barcode` (cashier allowed) and `GET /admin/product-categories` (cashier allowed, read-only). A failed role lookup counts as a cashier (`roles.ts:31-33`); a removed login gets 401 (`roles.ts:75`). Every `/store/*` route needs Medusa's publishable key header `x-publishable-api-key` (Medusa behaviour, not shop code).

## 2. Data

### 2.1 Medusa entities this domain uses (the clone must own them)

| Entity | Fields the shop reads or writes | Notes |
|---|---|---|
| product | id, title, handle (unique), status (`published`/`draft`), description, thumbnail, collection_id, metadata (jsonb), created_at, updated_at, deleted_at | "Brand" = collection. Status `published` is the only showable one. |
| product image | url, rank | The first photo is also `thumbnail`. |
| product option / value | title "Pack", value "Default" | Every product the shop creates has one option `Pack` with value `Default` (`quick-product.ts:74`). The import keeps a real Shopify option (`import-catalogue.ts:80,88`). |
| variant | id, title, sku, barcode, ean, upc, manage_inventory, allow_backorder, weight, variant_rank, metadata | Single-variant products are the norm. A scanned code matches barcode, ean, upc or sku (`counter-catalogue.ts:69`). |
| product_category | id, name, handle, description, rank, is_active, is_internal, parent_category_id, metadata | One level of subcategories in practice. Category metadata is **replaced** on update, product metadata is **merged** (section 7.6). |
| product_category_product | product ↔ category, many to many | |
| product_collection | id, title, handle | The brand. |
| product_sales_channel | product ↔ sales channel | Every product goes into the first sales channel (`quick-product.ts:29-37`). |
| price_set, price, price_rule | price: amount, currency_code `bdt`, price_list_id, min_quantity, max_quantity, rules_count | One price set per variant (`product_variant_price_set`). |
| price_list | id, title, description, type (`sale`/`override`), status (`active`/`draft`), starts_at, ends_at, rules_count, metadata | A shop "automatic sale" is a price list with `metadata.kc_sale`. The Shopify JSON import makes one list "… Sale Prices" of type `sale` (`scripts/import-shopify.ts:284-307`). |
| price_preference | attribute (`region_id` or `currency_code`), value, is_tax_inclusive | Set by the Tax page (`tax.ts:48-59`). |
| inventory_item, inventory_level, reservation_item | level: stocked_quantity, reserved_quantity, available_quantity (computed = stocked − reserved), location_id; link variant ↔ item with required_quantity | One stock location in practice (`counter-stock.ts:177`, first one). |
| stock_location, sales_channel_stock_location | | Used by the fast read to restrict stock to the key's channels. |
| tax_region, tax_rate, tax_rate_rule | rate: rate (percent), name, code, is_default, is_combinable; rule: reference `product`, reference_id | Default rate = shop rate; a per-product rate has code `kc-product-<product_id>` (`tax.ts:69`). |
| promotion, application_method | code, type `standard`, status, is_automatic, is_tax_inclusive; method: type (`percentage`/`fixed`), target_type `items`, allocation `across`, value, currency_code | Discount codes (section 4.9). |
| region | id, currency_code | One region (Bangladesh, `bdt`). `regionFor()` takes the first one when no id is given (`bundles.ts:110-118`). |

### 2.2 Product metadata keys (`product.metadata`)

Registered in `backend/src/lib/order-meta.ts:68`. Every value is optional. "Form" = the short Add / Edit product form (`/admin/kc/products`); "widget" = the Product page details widget (`admin/widgets/product-extras.tsx`), which writes through Medusa's `POST /admin/products/:id` with `{ metadata: { ...existing, ...changed } }` and empty boxes as `null` (`product-extras.tsx:55-62`).

| Key | Type / format | Meaning | Written by |
|---|---|---|---|
| `kc_origin` | string ≤ 120 (add) / ≤ 200 (edit) | Country of origin | form, widget, checklist panel |
| `kc_importer` | string ≤ 200 | Importer name | form, widget |
| `kc_net_qty` | string ≤ 120/200 | Pack size, e.g. "180 capsules" | form, widget, checklist |
| `kc_mrp` | number (whole taka; widget stores the typed string) | Printed MRP. The storefront shows it crossed out only when the product is not on a `sale` price and `kc_mrp > calculated price` (`storefront/.../product-price/index.tsx:24-26`). Add keeps it only when `mrp > price` (`product-content.ts:38`); edit keeps any value > 0 (`product-content.ts:88`); an emptied value is sent as `""`, which deletes the key (`product-content.ts:89`). | form, widget |
| `kc_batch` | string | Batch number | form, widget, checklist |
| `kc_expiry` | `"YYYY-MM"`, month 01–12 (`expiry.ts:8`) | Expiry printed on pieces no dated delivery explains | `setExpiry` (Inventory, Add product, a purchase when the shelf was empty), widget |
| `kc_expiry_at` | ISO timestamp | When `kc_expiry` was typed by hand; deliveries before it stop counting as batches (`counter-stock.ts:143-145`, `batches.ts:23-24`) | `setExpiry` with `stamp = true` |
| `kc_refill_days` | number (widget stores the typed string) | How many days one piece lasts (refill reminders, the customer's shelf) | widget only |
| `kc_highlights` | newline list; a line may be `Title \| sentence` | Key benefits; ≥ 2 lines counts as filled (`page-checklist.ts:9`) | form, widget, tidy, checklist |
| `kc_how_to_use` | text | How to use / dosage | form, widget, tidy |
| `kc_ingredients` | newline list; a line may be `Name: what it does` | Ingredients | form, widget, tidy |
| `kc_warnings` | text | Warnings | form, widget, tidy |
| `kc_who` | text | Who can use it | form, widget, tidy |
| `kc_faq` | `[{ q: string, a: string }]`, at most 10 | The product's own questions | widget (filters empty pairs), tidy from a pasted description (`product-content.ts:48,90`) |
| `kc_videos` | `[{ url: string, title: string }]` | Product videos; the first is shown on the home page (`api/store/home-highlights/route.ts:24-33`) | widget |
| `kc_restricted` | boolean `true` or string `"true"` | Prescription-only: cannot be added to a cart; hidden from showable lists and popular | widget switch |

Category metadata (`product_category.metadata`, `order-meta.ts:69`): `kc_image` (picture on the home "Shop by category" card, URL) and `kc_hero_image` (the category's slide picture in the home banner, URL). Written by `admin/components/category-pictures.tsx:23-31`, which reads the whole metadata, changes one key (deletes it when emptied) and sends the whole object back.

Variant metadata (`order-meta.ts:70`): `kc_cost` (number ≥ 0 or `null`; the buying price of one unit; read by `costOf()`, `counter-rules.ts:52-55`: a value that is null, `""`, not finite or negative counts as "no cost"). Written by `setCost` (`counter-stock.ts:69-74`) as `{ ...metadata, kc_cost }`.

Cart / order line metadata for bundles: `kc_bundle_id`, `kc_bundle_title`, `kc_bundle_group` (section 4.12). Price list metadata: `kc_sale` = `{ kind: "percentage"|"fixed", amount: int, scope: "all"|"category"|"products", ids: string[] }` (`sales.ts:16`).

Store metadata: `kc_tax` = `{ on: bool, country: string, name: string, rate: number, included: bool, number: string }`, default `{ on: false, country: "bd", name: "VAT", rate: 0, included: true, number: "" }` (`tax.ts:22-28`). Saved with `saveStoreMeta` (re-reads the store under a lock and writes only that key; `lib/store-meta.ts:11`).

### 2.3 Shop tables (module `kc`)

All tables also have `created_at`, `updated_at`, `deleted_at` (timestamptz). Deletes through the module service are row deletes. Money columns marked integer hold whole taka.

**kc_purchase** (`modules/kc/models/purchase.ts`; id prefix `pur`): supplier text (index; the name as typed, no supplier table), bought_on text `YYYY-MM-DD` Dhaka day (index), invoice_no text null, items jsonb `[{ variant_id, title, quantity, cost (per unit, may have decimals), expiry? "YYYY-MM" }]`, total integer, paid integer default 0, tax real default 0 (supplier's invoice tax, already inside total), note text null, created_by text null (admin user id). Owed = total − paid. Indexes: supplier, bought_on (migrations).

**kc_writeoff** (`write-off.ts`; prefix `wo`): variant_id text (index), title text (product title at the time), quantity integer, cost real null (unit cost at the time), reason text (one of `damaged`, `expired`, `lost`, `own_use`, `other`, `writeoffs.ts:10`), day text `YYYY-MM-DD` Dhaka (index), note text null, created_by text null.

**kc_bundle** (`bundle.ts`; prefix `bnd`): title text, handle text unique among non-deleted rows, description text null, image text null, items jsonb `[{ product_id, variant_id, quantity }]`, discount_type `percent`|`fixed_price` default `percent`, discount_value **integer** (percent off, or the whole bundle's price in taka), badge text null, theme text default `green`, active bool default true, rank integer default 0, starts_at / ends_at timestamptz null.

**kc_stock_alert** (`stock-alert.ts`; prefix `sal`): product_id text (index), variant_id text null, phone text (normalised `01XXXXXXXXX`), notified_at timestamptz null.

### 2.4 In-memory state (single server)

- `withKeyLock` queues (`key-lock.ts:7-18`): keys `stock:<variant_id>`, `purchase:<id>`, `writeoff:<id>`.
- Import: one staged preview `{ id (8 random base-36 chars), file, items, existing handles }` and one job (`import-catalogue.ts:22-24`). A restart forgets both.
- Popular ids cache, key `days:limit`, 10 minutes (`popular.ts:18-19`).
- Catalogue cache: Redis at `CACHE_REDIS_URL`, else an in-process LRU of 500 entries (`catalog-cache.ts:31-57,79-112`).

## 3. Endpoints

Errors: Medusa turns `MedusaError` types into HTTP codes: `NOT_FOUND` → 404, `INVALID_DATA` → 400, `NOT_ALLOWED` → 400, `DUPLICATE_ERROR` → 422. Body validation failures (zod) → 400 `invalid_data`. Unless noted, a route answers 200. Routes marked **History** write an activity row with `record(req, kind, title, detail)` after the change.

### 3.1 Own routes (42)

**Stock and products**

1. `GET /admin/kc/stock` (owner). Query: `q` (matches title, sku or barcode, case-insensitive contains), `status` (`in`|`low`|`out`|`uncounted`; anything else = all), `category` (category id; exact membership), `missing` (`cost`|`barcode`|`expiry`|`page`), `offset` (default 0), `limit` (default 50, max 200) (`api/admin/kc/stock/route.ts:5-8`, `counter-stock.ts:15-66`). Response `{ items: [{ variant_id, product_id, title, variant_title (null for "Default variant", "Default" or the product's title), sku, barcode, thumbnail, status, stocked (null when uncounted), reserved (0 when uncounted), available (null when uncounted), cost, expiry, page_done, page_total, price, was, batches: [{ expiry, quantity }] }], count (after the status filter), counts: { all, in, low, out, uncounted } (before the status filter), offset, limit }`. Only published products. Sorted by product title (`localeCompare`). `price` / `was` are worked out only for the rows on the page (`pricedVariants`: Medusa's calculated price and original price).
2. `POST /admin/kc/products` (owner, **History** `product.add`). Body (`api/admin/kc/products/validators.ts:3-26`): `title` string trimmed 2–200; `price` int 1–10,000,000 (whole taka); `cost` number 0–10,000,000 nullish; `quantity` int 0–100,000 nullish; `barcode` trimmed 4–64 nullish; `category_id` nullish; `image` 1–2000 nullish; `images` array ≤ 8 of 1–2000 nullish; `collection_id` nullish; `mrp` int 1–10,000,000 nullish; `description` ≤ 20,000 nullish; `details` { highlights, how, ingredients, warnings, who (each ≤ 4000), origin ≤ 120, importer ≤ 200, net_qty ≤ 120, batch ≤ 120 } nullish; `expiry` `YYYY-MM` nullish. Response 201 `{ product_id, variant_id, title, handle, organised: string[] }`. Errors: barcode used by any variant → 422 "Another product already uses this barcode"; no sales channel or shipping profile → 404. Rule 4.1.
3. `GET /admin/kc/products/:id` (owner). Response `{ product_id, title, image (thumbnail or null), images (thumbnail first, then gallery by rank without it), category_id (first category or null), collection_id, barcode (first variant), description ("" when none), mrp (Number(kc_mrp) or null), details: { origin, importer, net_qty, batch, highlights, how, ingredients, warnings, who } (strings, "" when missing) }` (`quick-product.ts:103-117`). 404 when unknown.
4. `POST /admin/kc/products/:id` (owner, **History** `product.edit` only when something changed; detail lists name, barcode, category, photo, photos count, brand, old price, description, details changes, `api/admin/kc/products/[id]/route.ts:13-27`). Body (`validators.ts:29-42`): `title` 2–200 required; `category_id`, `image`, `barcode` (4–64), `images` (≤ 8), `collection_id`, `mrp` (int ≥ 1), `description` (≤ 20,000), `details` {highlights, how, ingredients, warnings, origin, importer, net_qty, batch} — note **no `who`** in the edit body. All nullish. Response: the same shape as GET, read after the change. Rule 4.2.
5. `GET /admin/kc/writeoffs` (owner). Response `{ items: kc_writeoff rows of the last 30 Dhaka days (day ≥ today − 29), newest created first, at most 1000, loss }` (`writeoffs.ts:53-56`).
6. `POST /admin/kc/writeoffs` (owner, **History** `stock.writeoff`). Body: `variant_id` string; `quantity` int 1–100,000; `reason` one of the five; `note` ≤ 200 nullish (`api/admin/kc/writeoffs/validators.ts`). Response 201 `{ writeoff: row + loss }`. Errors: stock not counted → 400 "Enter how many are on the shelf first…"; quantity > stocked → 400 "Only N are on the shelf"; unknown variant → 404. Rule 4.7.
7. `DELETE /admin/kc/writeoffs/:id` (owner, **History** `stock.writeoff.undo`). Response `{ id, object: "writeoff", deleted: true }`. Second call: 404 (row gone). Rule 4.7.

**Import**

8. `GET /admin/kc/import` (owner). `Cache-Control: no-store`. Response `{ job: Job | null }`, Job = `{ id, file, status: "running"|"done", total, done, failed: [{ title, error (≤ 200 chars) }], started_at (ms), finished_at (ms|null), recent: [{ title, image, category }] (≤ 8, newest first) }` (`import-catalogue.ts:16-21`).
9. `POST /admin/kc/import/preview` (owner). Multipart, one file field `file`, ≤ 20 MB (`middlewares.ts:49,94`). Creates nothing. No file → 400 "No file received"; no products parsed → 400. Response `{ id, file, total, to_create, existing, categories: [{ name, count }] (desc by count; "No category" for none), checks: [{ key, level, title, items: string[] }] (only non-empty ones), rows: [{ handle, title, category, price, image, skip, notes }] }` (`import-catalogue.ts:26-58`). Rule 4.11.
10. `POST /admin/kc/import/start` (owner, **History** `product.import`). Body `{ id: string 1–40 }`. 202 `{ job }`. Errors: id not the staged one → 404 "That preview is gone…"; a job running → 400 "An import is already running".

**Purchases**

11. `GET /admin/kc/purchases?month=YYYY-MM` (owner). Month defaults to the current Dhaka month when absent or malformed. Response `{ month, purchases (that month: bought_on between `month-01` and `month-31` as strings, newest bought_on then newest created first), total (sum of their totals), suppliers (every supplier name ever, sorted), dues: [{ supplier, due }] (over all time, only due > 0, largest first) }` (`purchases.ts:77-92`).
12. `POST /admin/kc/purchases` (owner, **History** `purchase.add`). Body (`api/admin/kc/purchases/validators.ts:3-21`): `supplier` trimmed 1–120; `bought_on` `YYYY-MM-DD`; `invoice_no` ≤ 60 nullish; `items` 1–200 of `{ variant_id, quantity int 1–100,000, cost number 0–10,000,000, price int 1–10,000,000 nullish (new selling price), expiry YYYY-MM nullish }`; `paid` int 0–1e9; `tax` number 0–1e9 nullish; `note` ≤ 200 nullish. Response 201 `{ purchase }`. Errors: a variant not found → 404; paid > total → 400 "The amount paid is more than the purchase total". Rule 4.5.
13. `POST /admin/kc/purchases/:id` (owner, **History** `purchase.edit`). Body: `supplier`, `bought_on`, `invoice_no`, `note`, `tax` (same rules). Lines are not editable. `tax` is capped at the purchase total. Response `{ purchase }`.
14. `DELETE /admin/kc/purchases/:id` (owner, **History** `purchase.delete`). Response `{ id, pieces }`. Rule 4.5.6.
15. `POST /admin/kc/purchases/:id/pay` (owner; no History). Body `{ amount: int 1–1e9 }`. Amount > owed → 400 "Only ৳N is still owed on this purchase". Response `{ purchase }`.
16. `GET /admin/kc/purchases/facts?variant_id=` (owner). Response `{ stocked: number|null (null when not counted), cost: number|null }`; an unknown variant gives `{ stocked: null, cost: null }`, not 404 (`purchases.ts:67-74`).
17. `POST /admin/kc/purchases/pay-supplier` (owner, **History** `supplier.pay`). Body `{ supplier: 1–120, amount: int 1–1e9 }`. Amount > owed → 400 "You only owe X ৳N". Response `{ supplier, paid, still_owed }`. Rule 4.6.
18. `GET /admin/kc/purchases/reorder` (owner). Response `{ groups: [{ supplier ("" = unknown), items: [{ variant_id, title, thumbnail, available, sold_30, suggest, last_cost }] }], count }`. Rule 4.5.7.

**Automatic sales** (price lists; the admin's Discount codes page, second section)

19. `GET /admin/kc/sales` (owner). Response `{ sales: [{ id, name, kind, amount, scope, ids, starts_at, ends_at, on, status: "off"|"ended"|"scheduled"|"live", products (price rows in the list), product_titles (scope products only; "A deleted product" for a missing one) }] }`, newest created first.
20. `POST /admin/kc/sales` (owner, **History** `autosale.add`). Body (`api/admin/kc/sales/validators.ts`): `name` trimmed 1–80; `kind` `percentage`|`fixed`; `amount` int ≥ 1; `scope` `all`|`category`|`products`; `ids` ≤ 500 strings, default `[]`; `starts_at`, `ends_at` ISO datetime with offset, nullish; `on` bool default true. Refinement: percentage ≤ 90, a non-`all` scope needs ids, end > start (else 400 with one combined message). No product would get cheaper → 400 "No product would get cheaper with this sale". Response 201 `{ sale }`.
21. `POST /admin/kc/sales/:id` (owner, **History** `autosale.edit`). Body: any subset of the same fields, same refinement. Response `{ sale }`. Unknown id → 404 "Sale not found". Rule 4.8.
22. `DELETE /admin/kc/sales/:id` (owner, **History** `autosale.delete`). Response `{ id, object: "sale", deleted: true }`.
23. `POST /admin/kc/sales/:id/refresh` (owner, **History** `autosale.refresh`). Response `{ sale }`.

**Tax**

24. `GET /admin/kc/tax` (owner). Response `{ settings: TaxSettings, report: { settings, this_month, last_month } }`, each month `{ month, orders, sales, collected, paid, to_pay, credit }` (`lib/tax-report.ts:17-36`).
25. `POST /admin/kc/tax` (owner, **History** `tax.change`). Body (`api/admin/kc/tax/validators.ts:3-10`): `on` bool, `country` trimmed 2–20, `name` trimmed 2–20, `rate` number 0–50, `included` bool, `number` trimmed ≤ 40; refinement: when `on`, rate > 0. Response `{ settings }`. Rule 4.10.
26. `POST /admin/kc/tax/category` (owner, **History** `tax.category`). Body `{ category_id, rate: number 0–50 | null }`. Response `{ products: n }`.
27. `GET /admin/kc/tax/products` (owner). Response `{ products: [{ product_id, title ("A deleted product" if gone), thumbnail, rate }] }` sorted by title.
28. `POST /admin/kc/tax/products` (owner, **History** `tax.product`). Body `{ product_id, rate: 0–50 | null }`. Response `{ ok: true }`. No tax region → 404.
29. `GET /store/kc/tax` (public). Response `{ tax: { on, name, rate, included } }` (country and number are not exposed).

**Fast catalogue read**

30. `GET /store/fast-products` (public). Query, strict (any other key → 400 "Unrecognized query parameter: k"): `region_id` required, `^reg_[A-Za-z0-9]{10,40}$`; `limit` int 1–100 default 12; `offset` int 0–100,000 default 0; `collection` and `category` handles `^[a-z0-9][a-z0-9-]{0,99}$`; `ids` comma list or repeated, 1–100 of `^prod_[A-Za-z0-9]{10,40}$`, de-duplicated; `order` `newest` (default) | `title`; `fields` and `currency_code` accepted and ignored (`fast-catalog.ts:45-82`). Response `{ products: FastProduct[], count, limit, offset }` with header `x-kc-fast: cache|built|uncached|fallback`. 400 `{ type: "invalid_data", message }`; unknown region → 404 `{ type: "not_found", message: "Region not found" }`; both paths failed → 503 `{ type: "unexpected_state", message: "The catalogue is not available right now" }`. FastProduct = `{ id, handle, title, thumbnail, collection: {id,title,handle}|null, variants: [{ id, price, original_price, in_stock }], price, original_price, currency_code, on_sale, in_stock, restricted, intimate, showable, showable_intimate }` (`fast-catalog.ts:208-230`). Rule 4.14.
31. `GET /store/fast-products/:handle?region_id=` (public). Handle URL-decoded, `^[^\s/?#%\\]{1,200}$`; only `region_id` is read from the query (other keys are not checked here). Response `{ product }`; none → 404 "Product not found". Same headers and errors.

**Stock alerts, bundles, popularity, home**

32. `POST /store/stock-alerts` (public, rate limit 10 per 10 minutes per IP, `middlewares.ts:117`). Body (`api/store/reviews/validators.ts:14-18`): `product_id` string ≥ 1, `variant_id` nullable optional, `phone` trimmed 10–20. Phone not valid after `normalizeBdPhone` → 400 "Please enter a valid mobile number". Creates a row unless an open one (notified_at null) exists for the same product and phone. Always `{ ok: true }`. The product id is not checked to exist.
33. `GET /store/bundles?region_id=&product_id=&handle=` (public). No region found → `{ bundles: [] }`. Response `{ bundles: PricedBundle[] }`, only live bundles with saving > 0 (`api/store/bundles/route.ts`). PricedBundle (`bundles.ts:15-31`): `{ id, title, handle, description, image, badge, theme, discount_type, discount_value, lines: [{ product_id, variant_id, quantity, title, variant_title, handle, thumbnail, unit_price, bundle_unit_price, in_stock }], original_total, bundle_total, saving, saving_percent, available }`.
34. `POST /store/bundles/:id/add` (public, rate limit 30 per minute per IP). Body `{ cart_id }`. Errors: no cart_id → 400; cart missing or completed → 404 "Cart not found"; bundle not live, not priced or saving ≤ 0 → 404 "This bundle is no longer available"; not every line in stock → 400 "Sorry, an item in this bundle is out of stock"; any line restricted → 400 `{ type: "not_allowed", message: <restricted message> }`. Response `{ ok: true, group, bundle_total }`. Rule 4.12.
35. `GET /admin/kc/bundles` (owner). Response `{ bundles: [row + priced: PricedBundle|null] }`, up to 200, rank ascending then newest; `priced` is null for a bundle that cannot be priced (fewer than 2 lines left, a line unpublished or deleted, zero original total).
36. `POST /admin/kc/bundles` (owner; no History). Body (`api/admin/kc/bundles/validators.ts`): `title` trimmed 2–120; `handle` ≤ 120 optional; `description` ≤ 1000 nullable; `image` ≤ 500 nullable; `badge` ≤ 40 nullable; `theme` one of `green, lime, rose, sky, sun, cobalt, ink`; `items` 2–8 of `{ product_id, variant_id, quantity int 1–20 }`; `discount_type` `percent`|`fixed_price`; `discount_value` positive number; `active` bool; `rank` int; `starts_at`, `ends_at` string nullable. Handle = `slugify(handle || title)` (lower case, keeps Unicode letters, marks and digits, spaces/underscores to `-`, ≤ 90, `modules/blog/utils.ts:2-10`), or `bundle-<ms>`; if taken, `-<base36 ms>` is appended. Response `{ bundle }`.
37. `GET /admin/kc/bundles/:id` (owner). `{ bundle }` or 404 `{ message: "Not found" }`.
38. `POST /admin/kc/bundles/:id` (owner). Body: the same schema, all fields optional (zod strips unknown keys, so `id` cannot be smuggled). Dates converted; an empty date sets null. Response `{ bundle }`. Note the handle is **not** re-slugified or checked on update (a clash fails on the unique index).
39. `DELETE /admin/kc/bundles/:id` (owner). `{ id, deleted: true }`.
40. `GET /store/kc/popular?days=&limit=` (public). `days` rounded, clamped 1–365, default 14; `limit` rounded, clamped 1–60, default 24 (`popular.ts:9-15`). Response `{ product_ids: string[] }`. Rule 4.13.
41. `GET /store/kc/products/:id/together` (public). Response `{ product_ids (≤ 6), sold }` (`lib/reviews.ts:51-76`). Rule 4.13.
42. `GET /store/home-highlights` (public). Response `{ reviews: [publicReview + product {id,title,handle,thumbnail}] (≤ 12), videos: [{ product: {id,title,handle,thumbnail}, video: kc_videos[0] }] (≤ 12) }`. Reviews: newest 40 published reviews with rating 4 or 5, body ≥ 20 characters after trim, product still published and not deleted, first 12. Videos: published, not deleted products whose `kc_videos` is a non-empty array and not restricted, newest `updated_at` first, 12 (`api/store/home-highlights/route.ts:9-36`). publicReview = `{ id, name, rating, title, body, images, helpful, verified, reply, created_at }` (`reviews.ts:78-89`).

### 3.2 Adjacent routes (the till spec owns them; the setters are specified here)

| Route | Who | Body | Calls |
|---|---|---|---|
| `POST /admin/kc/counter/stock` | owner | `{ variant_id, quantity int 0–100,000 }` | `setStock`; History `stock.change` "Quantity before → after" |
| `POST /admin/kc/counter/cost` | owner | `{ variant_id, cost: 0–10,000,000 \| null }` | `setCost`; History `cost.change` |
| `POST /admin/kc/counter/price` | owner | `{ variant_id, price? int 1–1e7, was? int 1–1e7 }`, exactly one | `setPrice` or `setOldPrice`; History `price.change` |
| `POST /admin/kc/counter/expiry` | owner | `{ product_id, expiry: YYYY-MM \| null }` | `setExpiry(stamp = true)`; History `expiry.change` |
| `POST /admin/kc/counter/barcode` | owner **and cashier** | `{ variant_id, barcode trimmed 4–64 }` | `linkBarcode`; no History |

(`api/admin/kc/counter/*/route.ts`, `counter/validators.ts:22-61`.)

### 3.3 Medusa admin endpoints the shop's screens call

| Endpoint | Used by | Fields / body |
|---|---|---|
| `GET /admin/products` | Categories page counts and picker (`components/category-products.tsx:18`: limit 200, paged, `fields=id,title,thumbnail,categories.id,categories.name`); Discount codes product search (`routes/discounts/page.tsx:171`: `q`, limit 8, `fields=id,title`); Bundle editor (`routes/bundles/[id]/page.tsx:35,50`: `id[]` or `q`, `fields=id,title,thumbnail,variants.id,variants.title,variants.prices.amount,variants.prices.currency_code`) | list |
| `GET /admin/products/:id` | "Make the page complete" panel (`components/page-checklist-panel.tsx:18`, `fields=id,description,metadata`) | |
| `POST /admin/products/:id` | Product page details widget (whole metadata with changes; empty boxes `null`; `kc_videos`, `kc_faq`, `kc_restricted` always sent); checklist panel (only typed keys in `metadata`, plus `description` when typed) | metadata merge |
| `GET /admin/product-categories` | Categories page (limit 200, `fields=id,name,handle,description,rank,is_active,parent_category_id,metadata`), Inventory filter, Add product, Tax page, Banners, till grid, Discount codes (limit 100–200, `fields=id,name[,rank,parent_category_id,handle]`); subcategory widget (`parent_category_id=<id>`) | |
| `POST /admin/product-categories` | Categories page and subcategory widget: `{ name, handle: handleFor(name, fallback), parent_category_id?, is_active: true, is_internal: false }` | fallback `cat-<base36 ms>` / `sub-<base36 ms>` |
| `GET /admin/product-categories/:id` | category pictures (`fields=id,metadata`) | |
| `POST /admin/product-categories/:id` | rename `{ name }`, show/hide `{ is_active }`, pictures `{ metadata: whole object }` | metadata replace |
| `DELETE /admin/product-categories/:id` | Categories page delete (Medusa refuses while it has children) | |
| `POST /admin/product-categories/:id/products` | "Products (N)" picker: `{ add: product_ids, remove: product_ids }` | |
| `GET /admin/collections` | brand list in Add product (limit 100) | |
| `GET /admin/promotions` | Discount codes list (limit 100, `order=-created_at`, `fields=id,code,status,is_automatic,*application_method`); Popups (codes to show) | |
| `POST /admin/promotions` | new code (section 4.9) | |
| `POST /admin/promotions/:id` | on/off `{ status }`; amount `{ is_tax_inclusive: true, application_method: { type, value, currency_code: "bdt" } }` | |
| `DELETE /admin/promotions/:id` | delete a code | |
| `POST /admin/uploads` | every picture (`admin/lib/blog.ts:35-38`): multipart `files`, returns `files[0].url`. Product photos are first fitted in the browser to a 1200 x 1200 JPEG, quality 0.88, 4% margin, enlarged at most 2x (`admin/lib/photo-fit.ts:7-8,63`) | |

Category handles from the admin (`admin/lib/handle.ts:5-16`): NFKD, strip combining marks, lower case, `&` → space, every run of non `[a-z0-9]` → `-`, trim dashes, cut to 60, trim a trailing dash; empty → fallback. The Categories page refuses a name already used (case-insensitive, spaces collapsed) among the same parent's children (`routes/shop-categories/page.tsx:50`), and maps a Medusa "handle/already/unique/exists" error to a friendly message.

## 4. Business rules

### 4.1 Adding a product (`addProduct`, `backend/src/lib/quick-product.ts:45-100`)
1. Title is trimmed. A barcode (trimmed, empty = none) already on any variant → 422 (`:49-52`).
2. Sales channel and shipping profile = the oldest of each; missing → 404 "The store is not set up yet" (`:29-37`).
3. Photos = `images` when non-empty, else `[image]`, empty strings dropped; the first is the thumbnail (`:54,70,73`).
4. Handle = title lower-cased, every run of non `[a-z0-9]` → `-`, dashes trimmed, cut to 60, `"product"` if empty, then `-<Date.now() in base 36>` (`:58-64`). SKU = `kc-<same stamp>` (`:77`). So a Bangla-only title gets `product-<stamp>`.
5. Status `published` at once; one option `Pack` = `Default`; one variant titled like the product, `manage_inventory: false` (sells without limit until counted), one price `{ bdt, price }` (`:65-83`).
6. Text and metadata come from `productContent` (4.3). Category: `[category_id]` or none; collection only when given.
7. Then `setCost` if `cost` is not null, `setStock` if `quantity` is not null. If either throws, the new product is deleted and the error returned (`:89-97`); no half-made product stays live.
8. Bump the catalogue version (`:98`). Response includes `organised` (what was moved out of the pasted text).

### 4.2 Editing a product (`editProduct`, `quick-product.ts:133-167`)
1. A new barcode (different from the current first variant's) used by a variant of another product → 422 (`:140-143`).
2. Text: only when `description`, `details` or `mrp` is present in the body: `editedContent(existing metadata, { mrp: body ?? before, description: body ?? before, details: body.details || before.details })` (`:145-147`); then `description = result || null` and metadata as returned (`:159`).
3. Photos: when `images` is given it replaces the gallery and the thumbnail (`images[0]` or null). Else when `image` is given and differs from the current thumbnail: thumbnail = image, and the gallery becomes `[image]` (or is left when image is empty) (`:154-156`).
4. `category_id` present → categories become `[id]` or none (an edit drops every other category). `collection_id` present → set or null.
5. A single-variant product: the variant's title follows the product title only when it equalled the old title; its barcode is set to the given barcode **or cleared to null when none was sent** (`:164`).
6. Bump the catalogue version; return `productForEdit`.

### 4.3 Product text (`product-content.ts`, `description-tidy.ts`)
1. `productContent` (`product-content.ts:30-60`): typed details win; a pasted description goes through `tidyDescription(description, typed)`. Keys written only when non-empty after trim: `kc_expiry`, `kc_origin`, `kc_importer`, `kc_net_qty`, `kc_batch`, `kc_highlights` (typed, else found list joined by `\n`), `kc_how_to_use`, `kc_ingredients`, `kc_warnings`, `kc_who`; `kc_mrp` only when `mrp > price`; `kc_faq` = found pairs, first 10. Description = the tidied text or undefined. `organised` lists e.g. "3 benefits", "how to use", "ingredients", "warnings", "who can use", "2 questions" for what was found and not typed.
2. `editedContent` (`:77-101`): starts from the existing metadata. For each form key (`origin, importer, net_qty, batch, highlights, how, ingredients, warnings, who` → `kc_*`, `:63`): typed value, else the value found in the pasted text; if neither, an existing key is set to `""` (delete on merge). `kc_mrp` = mrp when > 0, else `""` if present. `kc_faq` from the text only when the product has no non-empty `kc_faq`. Keys the form does not show (`kc_expiry`, `kc_refill_days`, `kc_videos`, `kc_faq`, `kc_restricted`) are untouched. Description = tidied text, or `""` when empty.
3. `tidyDescription` (`description-tidy.ts:128-201`), pure and idempotent (a test runs it on its own output):
   - Lines: CR removed, the emoji variation selector removed, a lone dash line joins the next line, a bullet char followed by newline joins, `✔`/`✅`/`✓` in mid-line split into new lines, each line has NBSP → space and runs of spaces collapsed, empty lines dropped (`:52-63`). Lines containing "price in bangladesh" (any case) are dropped (`:130`).
   - Leading keyword lines: count lines from the top that are ≤ 60 chars, not bullets, do not end in `. । ! , ; … — – -`, and contain one of `bangladesh, bd, dhaka, price, buy, online, best, near me` (word); drop them only if there are 3 or more (`:134-137`).
   - A line starting `Keywords:` / `Keywords included:` / the Bangla word drops itself and the bullet lines after it (`:139-143`).
   - Sections (`:65-86`): a line is a heading when (a) it is a bullet whose text (trailing colon removed) matches the known-title list `BULLET_TITLE` (`:39`), or (b) it is not the last line, ≤ 80 chars, the next line is not a bullet title, it does not end in sentence punctuation and has no `: ` inside; in a "bullet document" (≥ 2 bullet titles) only known titles are headings. Two short lines in a row are text, not two headings. A heading's leading emoji, digits, dots, `)` and bullets are stripped.
   - Per section by its normalised heading (lower case, non letters/marks/digits → space, `:33`): JUNK headings (`focus keyword, seo boost, conversion, product title, meta description, seo, keyword(s)` and two Bangla words, `:35`) are dropped; FAQ headings (`faq, frequently asked` + Bangla, `:36`) become Q/A pairs; a `?`-ending heading right after an FAQ section is a pair too; GENERIC headings (`introduction, product description, full product description, product short description, short description, description, overview, product overview, about this product`, `:37`) lose the heading and keep the text; WHO headings (`who should, suitable for` + Bangla) → `who` (when the product has none); HOW (`how to use, how to take, direction(s), dosage, usage` + Bangla) → `how`; INGREDIENTS (`ingredient` + Bangla) → `ingredients`; WARNINGS (`warning, precaution, safety, side effect, irritation` + Bangla) → `warnings`, keeping the heading as the first line unless the heading is only the section name (`:47`); BENEFITS (`benefit, key features, features` + Bangla) → `highlights` only when every item is ≤ 160 chars, there are 2 or more, and at most 8 are kept (`:186-189`). A repeated section is appended after a blank line (`:177`). A field already filled on the product is never moved into.
   - Q/A pairs (`:91-115`): `Q1: …? 👉 answer` on one line; a `…?` line (optionally prefixed `Q`, `Question`, the Bangla word, or `N.`/`N)`) starts a question; following lines are the answer with an `A:` / `Answer:` / `Ans` / Bangla prefix and leading emoji removed; a pair is kept only when the answer is ≥ 10 characters.
   - Rendering (`:117-126`): heading, blank line, body; bullets normalised to `• `; consecutive bullets single-spaced, other lines double-spaced.
   - Safety valve (`:196-199`): if the remaining description is < 60 characters and anything was moved, nothing is moved: the whole text stays (without junk and FAQ sections), but the FAQ pairs are still returned.

### 4.4 Stock (`counter-stock.ts`)
1. **Status** (`counter-stock.ts:25-31`, `LOW_STOCK = 5` at `counter-rules.ts:40`): sum stocked and reserved over all levels of all inventory items of the variant; available = stocked − reserved. Not `manage_inventory` → `uncounted`; available ≤ 0 → `out`; available ≤ 5 → `low`; else `in`. (The till's grid and bundles divide by `required_quantity` and use `available_quantity`; the Inventory list does not.)
2. **setStock(variant, n)** (`:164-169,194-199`): an absolute count, under `withKeyLock("stock:<variant>")`. Find or create the inventory item (sku and product title; linked to the variant), take the first stock location (none → 404), create or update the level's `stocked_quantity = n`, then set the variant `manage_inventory = true, allow_backorder = false`. Bump version. Use only for a hand count.
3. **changeStock(variant, delta, { floorAtZero })** (`:210-225`): under the same lock. No level yet → behaves as setStock with `max(0, delta)`, returns `{ before: null, after }`. Else `before = stocked`, adjustment = `floorAtZero ? max(delta, −before) : delta`; apply only when ≠ 0 with Medusa `adjustInventory` (stocked += adjustment); always set manage_inventory true / backorder false. Returns `{ before, after: before + adjustment }`. The clone must do this as one conditional `UPDATE … SET stocked = stocked + $d [WHERE stocked + $d >= 0]` with a movement row (rust rule 3).
4. Reserved quantity is not touched by these setters: reservations come from orders (section 7.4). Stock counts include pieces promised to unshipped orders (`:158-163`).
5. **setCost** (`:69-74`): variant metadata `kc_cost = cost` (null allowed); unknown variant → 404. No catalogue bump (cost is not public).
6. **linkBarcode** (`:149-155`): trimmed; used by another variant → 422; else set.
7. **setExpiry(product, ym|null, stamp=true)** (`:138-146`): invalid → 400 "Choose the month and year printed on the pack"; unknown product → 404; writes `kc_expiry` (null clears) and, when stamped, `kc_expiry_at = now ISO`. No catalogue bump.

### 4.5 Purchases (`purchases.ts`)
1. All variants must exist (one read; missing → 404). Line title = product title or variant title (`:28-39`).
2. `total = round(Σ quantity × cost)` to whole taka (`finance.ts:45`). `paid > total` → 400 (`:41`).
3. The purchase row is saved **first** (so a later stock failure keeps the record), with `tax = min(tax || 0, total)` and `expiry` on a line only when given (`:44-48`).
4. Then, **line by line in order** (`:52-62`): read the shelf fresh (`purchaseFacts`: stocked summed over levels, or null when not counted; cost via `costOf`); `onShelf = stocked ?? 0`; new cost = `averageCost(onShelf, oldCost, qty, lineCost)` (4.5.5); `changeStock(+qty)`; `setCost(average)`; if the line has a `price` → `setPrice(price)`; if the line has an expiry **and** `onShelf ≤ 0` → `setExpiry(product, expiry, stamp = false)`. Not one transaction: a failure part-way leaves earlier lines applied (clone: one transaction).
5. **Average cost** (`finance.ts:39-42`): if old cost unknown or onShelf ≤ 0 → `round2(newCost)`; else `round2((onShelf × oldCost + bought × newCost) / (onShelf + bought))`, `round2(n) = round((n + EPSILON) × 100) / 100` (`finance.ts:27`). Note it uses the stocked count, not available, and a negative shelf counts as empty.
6. **Delete** (`:135-148`), under `withKeyLock("purchase:<id>")`: retrieve (gone → 404, so a double click is safe); for each line whose variant is counted, `changeStock(−qty, floorAtZero)`; delete the row. Cost prices are **not** reverted. Returns pieces = Σ quantities.
7. **Reorder list** (`:154-185`): every variant with `manage_inventory = true` of a published product with available (stocked − reserved over levels) ≤ 5. Sold in 30 days = Σ item quantities over orders created since Dhaka midnight 29 days ago that `countsAsSale` (not canceled, `kc_confirmation ≠ cancelled`, courier status ≠ cancelled; `finance.ts:30-33`). Last supplier and cost = the newest purchase (bought_on desc, created desc) holding the variant. `suggest = max(sold_30 − max(0, available), 6)`; `available` shown as `max(0, available)`. Items sorted by sold_30 desc; groups by supplier name, the unknown supplier ("") last, others alphabetical.
8. **Edit** (`:125-129`): supplier trimmed, bought_on, invoice_no / note (empty → null), tax capped at total. Lines and stock untouched.
9. **Owed per supplier** = Σ (total − paid) over all purchases (`:82-84`).

### 4.6 Paying suppliers
1. `payPurchase` (`:95-101`): amount > total − paid → 400; paid += amount.
2. `paySupplier` (`:107-120`): open purchases of that exact supplier name (case-sensitive) with total > paid, oldest first (bought_on asc, created asc). Amount > Σ owed → 400. Allocate greedily: each purchase gets `min(left, its owed)` until nothing is left. Returns still_owed = owed − amount. Neither takes a lock (two payments at once can both pass the check; clone: one transaction with row locks).

### 4.7 Write-offs (`writeoffs.ts`)
1. `writeOff` (`:29-37`): variant must be counted (`manage_inventory`), quantity ≤ stocked (summed levels; reserved not considered). Row first: `{ variant_id, title, quantity, cost: costOf(variant) (may be null), reason, day: Dhaka today, note || null, created_by }`; then `changeStock(−qty, floorAtZero)`. Returns the row plus `loss`.
2. **Loss** = `round2(Σ quantity × (cost ?? 0))` (`finance.ts:90`): an unknown cost is a zero loss. It comes off net profit (dashboard / report specs).
3. `undoWriteOff` (`:40-50`) under `withKeyLock("writeoff:<id>")`: retrieve (gone → 404); if the variant still exists and is counted, `changeStock(+qty)`; delete the row.
4. The list covers `day ≥ dhakaDay(dhakaMidnight(29))` and is capped at 1000 rows (`:54`).

### 4.8 Prices, old prices and automatic sales
1. **Which price the customer pays** = Medusa's calculated price for the region (section 7.2). **The "was" price** shown crossed out = Medusa's original price when the calculated price comes from a `sale` list; otherwise the storefront falls back to `kc_mrp` when higher (`product-price/index.tsx:24-26`).
2. **setPrice(variant, amount)** (`counter-stock.ts:81-112`): no region → 404. Read the calculated price. `sale` = the calculated price row when it comes from a price list. If that list is a kc automatic sale, replace `sale` with the variant's regular price row (4.8.4) when that row is a price-list row, else none. Then:
   - no `sale` → update the base price row (the original price id when an automatic sale is on, else the calculated price id or the original id) to `amount`;
   - a `sale` row → update that price-list price to `amount`; and if `amount > original_amount` also update the base price to `amount` (so "was" never sits below the price).
   - If an automatic sale was on, refresh every automatic sale holding the variant (4.8.7). Bump version.
3. **setOldPrice(variant, amount)** (`:118-135`): allowed only when the calculated price comes from a price list and an original price row exists (else 400 "This product has no old price to change"). If that list is an automatic sale and the variant has no regular price-list price of its own → 400 (change the selling price instead). `amount ≤ calculated amount` → 400 "The old price must be higher than the selling price (৳N)". Sets the base (original) price row. Bump version.
4. **Regular price** (`sales.ts:35-55`): for each variant, among its `bdt` prices with `rules_count = 0` and `min_quantity ≤ 1` (null counts), excluding price-list prices whose list is a kc sale or not live, the **lowest** amount; returns `{ amount, id, price_list_id, price_set_id }`. Live = `status = active` and `starts_at ≤ now` (or null) and `ends_at ≥ now` (or null) (`:22-23`).
5. **Sale price** (`finance.ts:189-193`): raw = percentage ? `regular × (1 − amount/100)` : `regular − amount`; price = `min(max(round(raw), 1), regular)`; returns `null` (product left out) unless price < regular. Whole taka; JS `Math.round` rounds .5 up.
6. **createSale** (`sales.ts:103-113`): setup `{ kind, amount, scope, ids (scope all → []) }`. Variants: scope `all` = every variant of every product (any status); `category` = variants of products in the given categories (exact category ids, no children); `products` = variants of those products (`:58-66`). Prices = one `{ price_set_id, amount: salePrice(regular), bdt }` per variant that gets cheaper; none → 400. Create a price list: title = name, type `sale`, status `active` (or `draft` when `on = false`), starts_at / ends_at or null, `metadata.kc_sale = setup`, with those prices. Bump.
7. **updateSale** (`:116-134`): merge the body over the current setup (`scope all` forces ids `[]`); end ≤ start (after merge) → 400; percentage > 90 → 400. Update title / status (`on` → active, off → draft) / dates only for fields present, metadata always. If kind, amount, scope or ids changed (JSON compare), refresh. Bump. Returns `{ before, after }`.
8. **refreshSale** (`:137-146`): not a kc sale → 404; compute new prices from today's regular prices and today's category members; remove every old price of the list, add the new ones. Bump. Note: the old prices are removed before the new ones are added (a moment with no sale prices).
9. **refreshSalesFor(variant)** (`:149-156`): every kc sale list holding a price for the variant's price set is refreshed (whole list).
10. **Status** (`:77-78`): not active → `off`; ends_at < now → `ended`; starts_at > now → `scheduled`; else `live`.
11. Overlapping sales are allowed: Medusa charges the lowest sale price (section 7.2). The sale prices are a snapshot; they do not follow base price changes except through `setPrice` and refresh.
12. **History line** (`describeSale`, `sales.ts:166-167`): "৳N off" or "N% off" + "the whole shop" / "a category" / "chosen products" + "(P products), status".

### 4.9 Discount codes (Medusa promotions, created from `routes/discounts/page.tsx:37-70`)
1. Code = input trimmed, upper-cased, anything but `A-Z 0-9 -` removed; at least 3 characters; must not equal an existing code in the first 100 listed; value an integer ≥ 1; percentage ≤ 90 (checked in the browser only: the clone should check on the server).
2. Create body: `{ code, type: "standard", status: "active", is_automatic: false, is_tax_inclusive: true, application_method: { type: "percentage"|"fixed", target_type: "items", allocation: "across", value, currency_code: "bdt" } }`. `is_tax_inclusive: true` so "৳100 off" takes ৳100 off the shown price, not ৳100 + VAT.
3. On/off toggles `status` between `active` and `inactive`; edit changes type and value (keeps tax-inclusive); delete removes it. Orders already placed keep their discount. No usage limit, no dates, no rules (any product, any customer) are set by this screen; "More options" links to Medusa's own promotion screens.
4. Loyalty vouchers (`KCL-…`, `limit: 1`) are promotions too, made by the loyalty spec.

### 4.10 Tax (`tax.ts`)
1. Settings default `NO_TAX` merged with `store.metadata.kc_tax` (`:23-28`).
2. **saveTax** (`:30-64`): rate pushed = `on ? rate : 0`. For each tax region (first 50): find the region's default rate directly (`is_default: true`); update it to `{ rate, name, code }` where code = name lower-cased with runs of non `[a-z0-9]` → `-`; if none exists and rate > 0, create it as default. No region and rate > 0 → 404. Then for each region of the shop, upsert price preferences `region_id:<id>` and `currency_code:<cur>` with `is_tax_inclusive = included`. Finally save `kc_tax = { on, country, name (trimmed, "VAT" if empty), rate (as typed, even when off), included, number (trimmed) }`. Takes effect on the next cart and sale.
3. **Per-product rate** (`:75-86`): for each tax region: rate null → delete the rate with code `kc-product-<product_id>`; else update it or create `{ rate, name: shop tax name, code, is_default: false, rules: [{ reference: "product", reference_id }] }`. Rate 0 = exempt. Switching the shop's tax off does not remove product rates, and Medusa's rate choice prefers a product-rule rate over the default (section 7.5), so a product rate > 0 is still charged in carts while the shop's tax is off; the till, by contrast, shows a line's rate as 0 when the shop's tax is off (`counter-catalogue.ts:60`). Open question 10.4.
4. **Category rate** (`:108-114`): every product currently in the category (exact id) gets `setProductTax`, one by one; later additions are not covered.
5. **List** (`:89-101`): rates of the first tax region whose code starts `kc-product-`.
6. **Monthly report** (`tax-report.ts:17-36`): for this and last Dhaka month: orders that `countsAsSale` created in that month; collected = round2(Σ order.tax_total); paid = round2(Σ purchase.tax for purchases with bought_on in that month); sales = round2(Σ order.total); `taxDue`: net = round2(collected − paid), `to_pay = max(0, net)`, `credit = max(0, −net)` (`finance.ts:147-150`).
7. Profit and the till use sales net of tax (`item.total − item.tax_total`); the storefront must use its own shelf helpers for tax-inclusive display (`CLAUDE.md`, Sales tax).

### 4.11 Shopify CSV import (`shopify-csv.ts`, `import-catalogue.ts`)
1. **CSV reader** (`shopify-csv.ts:15-35`): strips a BOM; quotes, doubled quotes, CR/LF/CRLF inside quoted cells; rows that are a single empty cell are dropped; first row is the header (trimmed); a missing cell = "".
2. **Rows**: a row with a non-empty `Title` is a product; rows with only `Image Src` add pictures to their `Handle` (`:74-83`).
3. **Column mapping** (`:84-104`):

| Shopify column | Result |
|---|---|
| `Handle` | handle with every char outside `A-Za-z0-9-_.~` removed; a change is noted |
| `Title` | title (trimmed) |
| `Body (HTML)` | description via `htmlToText` (block tags → newline, `<li>` → "- ", tags dropped, `&nbsp; &amp; &quot; &#39; &rsquo; &lt; &gt;` decoded, spaces collapsed, ≥ 3 newlines → 2, trimmed; `:37-46`) |
| `Image Src`, `Image Position` | all rows' pictures for the handle, query string removed, sorted by position (missing = 1); first = thumbnail |
| `Variant SKU` | leading `'` removed, trimmed; blank when used by more than one product in the file, or (preview) already used by any variant in the shop |
| `Variant Price` | `parseFloat` or 0; ≤ 0 noted "no price" |
| `Variant Grams` | weight when > 0 |
| `Variant Inventory Policy` | `continue` → allow_backorder true |
| `Option1 Name` / `Option1 Value` | kept as the option when the name is set and not `Title`; else option `Pack` = `Default` |
| `Product Category`, `Tags`, `Title` | category guess (4.11.4) |
| everything else (compare-at price, tags, cost, barcode, stock, vendor/brand, other variants' rows) | ignored; only the first row's variant is imported |

4. **Category guess** (`categoryFor`, `:52-68`), case-insensitive, first match wins: path or title contains `condom`, tags contain `sexual`, or path contains `erotic` → Sexual Wellness; path `medical` → Medical Devices; path starts `baby` → Baby & Mom Care; tags or path `orthop`, or path `surgical` → Orthopedic & Surgical; tags `medical devices` → Medical Devices; path `supplement` → Supplements; path `medicine & drugs` → Health Care; path `nutrition` → Nutrition; path has `skin care`, `cosmetics`, `hair care`, `personal care` or `bath & body` → Beauty; path starts `food` or has `grocery` → Grocery; path starts `health & beauty > health care` → Health Care; title `melatonin` → Supplements; title has `facial`, `cream`, `crème`, `soap`, `tonic`, `minoxidil` or `scrub` → Beauty; else none. A guessed name that is not an existing category name (first 500 categories) becomes none, noted.
5. **Preview** (`import-catalogue.ts:26-58`): `existing` = handles already in the shop (skipped, never changed). Checks, each shown only when non-empty: `dup` (warn; same title case-insensitive, "title: ৳a and ৳b"), `have` (info), `price` (warn), `cat` (warn), `pic` (info), `fix` (info; web address or SKU notes). A new preview replaces the staged one.
6. **Start** (`:67-115`): only the staged id; one job at a time. Creates products not in `existing`, 10 per `createProductsWorkflow` call; if a batch fails, each of its products is retried alone and failures are listed with the message (≤ 200 chars). Each product: title, handle, description, **status `published` when price > 0, else `draft`**, the default shipping profile and sales channel, the category id when known, thumbnail and images, the option, one variant (title = option value when a real option, else the title; sku; weight; allow_backorder; `manage_inventory: false`; price `{ bdt, price }`). Runs in the background; `done` and `recent` (last 8) update per batch; status `done` and finished_at at the end. The import does not bump the catalogue version itself (Medusa's product events do, section 5.2).

### 4.12 Bundles (`bundles.ts`, `bundle-guards.ts`, `api/store/bundles/[id]/add/route.ts`)
1. **Live** (`bundles.ts:33-34`): `active` and `starts_at ≤ now` (or null) and `ends_at ≥ now` (or null). `liveBundles` reads up to 200 active rows (rank asc, created desc), optionally by handle or id, keeps live ones and, with `product_id`, those containing that product (`:100-108`).
2. **Pricing** (`:37-98`) for a region: each line's variant must exist and its product be published; unit = Medusa's calculated amount (0 if none); qty = max(1, quantity); available = min over inventory items of floor(Σ available_quantity of levels / max(1, required_quantity)) (∞ with no items); in stock = not managed, or backorder allowed, or available ≥ qty. Skip the bundle when fewer than 2 lines remain or any line was dropped, or original = Σ unit × qty is 0.
3. **Factor**: `fixed_price` → `min(1, discount_value / original)`; `percent` → `max(0, 1 − min(90, discount_value)/100)`. `bundle_unit_price = round(unit × factor)` per line (whole taka). bundle_total = Σ bundle_unit × qty (may differ from a fixed price by rounding); saving = original − total; saving_percent = round(saving / original × 100); available = every line in stock. Stores and the add route drop bundles with saving ≤ 0.
4. **Add to cart**: cart must exist and not be completed; the bundle priced in the **cart's** region and currency; group = `<bundle_id>:<base36 ms>`; one `addToCartWorkflow` call with every line: `{ variant_id, quantity, unit_price: bundle_unit_price, compare_at_unit_price: unit_price, metadata: { kc_bundle_id, kc_bundle_title, kc_bundle_group } }`. This bypasses the cart line middlewares, so the route checks restricted products itself.
5. **Quantity lock** (`bundle-guards.ts:12-25`, on `POST /store/carts/:id/line-items/:line_id`): a line with `kc_bundle_group` may only be sent `quantity: 0`; anything else → 400 `{ type: "not_allowed", message: "Bundle items can't be changed one by one. Remove the bundle and add it again." }`. If the cart cannot be read → 503 (fail closed). Note: `quantity: 0` passes, and Medusa's update workflow deletes the line at 0 (`core-flows/dist/cart/workflows/update-line-item-in-cart.js:182-184`) without removing the rest of the group (see 8).
6. **Whole removal** (`bundle-guards.ts:28-43`, on `DELETE /store/carts/:id/line-items/:line_id`): removing a bundle line first deletes the other lines with the same group, then Medusa deletes the one asked; cart unreadable → 503.
7. The shopper cannot write `kc_bundle_*` keys themselves: cart and line metadata keep only `kc_note, kc_sms_ok, kc_phone, kc_source, kc_attr` among `kc_` keys (`lib/cart-guard.ts:10-18`).

### 4.13 Restricted, showable, popular, bought together
1. **Restricted** (`restricted.ts`): `kc_restricted === true || === "true"`. Middleware on `POST /store/carts` and `POST /store/carts/:id/line-items` reads `variant_id` and every `items[].variant_id` (strings, de-duplicated); if any belongs to a restricted product → 400 `{ type: "not_allowed", message }` (message: this medicine cannot be ordered online, call or message the shop). A lookup error lets the request through so Medusa reports the bad id (`:36-38`).
2. **Showable** (storefront `lib/util/showable.ts:7-15`, copied by the fast read `fast-catalog.ts:257-279`): has a thumbnail, not restricted, not in category handle `sexual-wellness` (unless asking for intimate products), and some variant in stock (`!manage_inventory || allow_backorder || inventory_quantity > 0`).
3. **Popular** (`popular.ts:21-43`): product ids ranked by Σ order item quantity over orders created in the last `days × 1 day` (from `now()`), excluding orders with `canceled_at` set or `kc_confirmation = cancelled`, deleted rows, unpublished or deleted products and restricted products; order items joined at the order's current `version`; ties by number of distinct orders, then product id; limit. Cached 10 minutes per `days:limit` in process.
4. **Bought together** (`reviews.ts:51-76`): other products (non-null, ≠ this) in orders (current version, status ≠ `canceled`, not deleted) that contain this product, ranked by distinct order count, top 6; `sold` = Σ quantity of this product over the same orders. Not cached; does not exclude `kc_confirmation = cancelled` (differs from popular), restricted or unpublished products (the storefront filters).

### 4.14 Fast catalogue read (`fast-catalog.ts`, `fast-catalog-serve.ts`, `fast-catalog-fallback.ts`, `catalog-cache.ts`)
1. **Products**: not deleted, `status = published`, optional exact handle, collection by handle, category by exact handle (no children), ids, and, when the publishable key names sales channels, linked to one of them (`fast-catalog.ts:119-141`). Total counted before paging; order `newest` = `created_at DESC, id` or `title` = `lower(title), id`.
2. **Price per variant** (`:93-111`): candidate rows = prices of the variant's price set, not deleted, in the region's currency, `min_quantity IS NULL AND max_quantity IS NULL`, and either no rules or exactly one rule `region_id eq <region>`; for the calculated price also price-list rows whose list is not deleted, `active`, started (null or ≤ now), not ended (null or **> now**) and has no rules. Pick the first by: price-list rows first, then more rules, then lowest amount. The "plain" price = the same without price-list rows. `original_price` = calculated amount when the chosen list is `override`, else plain amount (or calculated when there is no plain one).
3. **Stock per variant** (`:189-198`): for each linked inventory item, available = Σ (raw stocked − raw reserved) over its levels, restricted to the stock locations of the key's channels; per item `floor(available / required_quantity)`; quantity = the minimum over items (null with no items). In stock = `!manage_inventory || allow_backorder || quantity > 0` (`:235-237`).
4. **Product shape** (`:257-279`): price and original_price = the cheapest priced variant's; `on_sale` when original > price; `in_stock` any variant; `restricted` from metadata; `intimate` = in category handle `sexual-wellness`; `showable` = photo && !restricted && !intimate && in stock; `showable_intimate` = photo && !restricted && in stock. Variants ordered by `variant_rank` (nulls last), then id.
5. **Region**: unknown region → 404, not cached, no fallback (`fast-catalog-serve.ts:27,32`).
6. **Cache** (`catalog-cache.ts`): key = `kc:fast:v<version>:<endpoint "list"|"one">:<first 20 hex of sha1(JSON of sorted non-empty params, arrays sorted)>` where params include the sorted channel ids (`:140-147`). Version = integer at `kc:catalog_version` ("0" when absent); unreadable version or no store → build, do not cache (`uncached`). TTL 60 s for every entry. A bad JSON value is rebuilt. Concurrent builds for one key share one promise. A build error is not cached.
7. **Fallback** (`fast-catalog-fallback.ts:64-80`): on any error of the fast path, ask Medusa's own `/store/products` on `http://127.0.0.1:$PORT` (10 s timeout) with the same publishable key, translating collection and category handles to ids first (unknown handle → empty list), and shape the answer identically (`fromMedusa`, `:34-53`). Not cached. Fails too → 503.
8. **What bumps the version**: section 5.2 events, plus the shop's own direct writes: `setStock`, `changeStock`, `setPrice`, `setOldPrice`, `createSale`, `updateSale`, `refreshSale`, `deleteSale`, `addProduct`, `editProduct` (`grep bumpCatalogVersion`). Every bump is fire-and-forget (never throws). A sale starting or ending on its date needs no event: the 60 s TTL covers it.

### 4.15 Expiry and batches (`expiry.ts`, `batches.ts`)
1. A month `YYYY-MM` is good until the last day of the month; days to expiry = (UTC last day − UTC today) / 1 day, rounded; < 0 `expired`, ≤ 90 `soon`, else `ok` (`expiry.ts:5-21`).
2. **Batches** = every purchase line with a valid expiry: `{ expiry, quantity, at: purchase.created_at ISO }` per variant (`batches.ts:11-20`). Batches with `at ≤ kc_expiry_at` (string compare of ISO times) are ignored once an expiry was typed by hand (`:23-24`).
3. **batchesLeft(stock, batches, base)** (`expiry.ts:31-42`): `left = max(0, floor(stock))`; walk batches from the **newest expiry** to the oldest, each taking `min(left, quantity)` (same months add up); anything left over is attributed to `base` (`kc_expiry`) when set, otherwise dropped; result sorted by expiry ascending. Assumes the oldest stock sells first. Inventory shows batches only for counted variants.

### 4.16 Page checklist (`page-checklist.ts:7-27`)
Nine details: description (≥ 1 non-empty line), `kc_highlights` (≥ 2), `kc_how_to_use`, `kc_ingredients`, `kc_who`, `kc_warnings`, `kc_origin`, `kc_net_qty`, `kc_batch` (each ≥ 1). Lines = split on `\n`, trimmed, non-empty. Inventory filter `missing=page` = done < 9. The admin keeps an identical copy (`admin/lib/page-checklist.ts`), checked against this one by a test.

### 4.17 Locks and bulk reads
1. `withKeyLock(key, work)` (`key-lock.ts:9-18`): FIFO per key, other keys run freely, a failure passes to its own caller only and does not block the next. In memory, single process. Clone: database row locks or advisory locks in one transaction.
2. `readRows` / `graphAll` (`read-all.ts:9-18`): page 1000 at a time (graph ordered by id) until a short page; throw past 200,000 rows. A fixed large `take` is banned outside an allow-list (test). Exceptions in this domain that still cap: write-off list (1000), bundles (200), import categories (500), tax regions (50), price preferences (200).

## 5. Background jobs and event handlers

### 5.1 `kc-back-in-stock`, every 30 minutes (`jobs/back-in-stock.ts:10-38`)
1. Read every alert with `notified_at = null`, oldest first (created_at, id), all pages.
2. Read their products (id, title, handle, status, variants with manage_inventory, allow_backorder and level `available_quantity`).
3. Per alert: skip when the product is missing or not published. Variants = the alert's variant when set, else all. Available when any variant is not managed, allows backorder, or has **any single level** with available_quantity > 0 (no required-quantity division, no channel filter).
4. Send the back-in-stock SMS (product title and the product link `<storefront>/<country path>/products/<handle>`; Bangla text from `SMS.backInStock`). Set `notified_at = now` **only when the send returned true**; a failed send is retried next run. Alerts for products that never return stay open forever.

### 5.2 Catalogue version subscriber (`subscribers/catalog-version.ts:12-45`)
On every event named `<thing>.<kind>` and `<module>.<thing>.<kind>` for things `product, product-variant, product-category, product-collection` (module `product`), `price-list` (`pricing`), `inventory-item, inventory-level, reservation-item` (`inventory`) and kinds `created, updated, deleted`, plus `order.placed` and `order.canceled`: increment the catalogue version. The clone has no event bus for this: increment the version (or write an outbox row) in the same transaction as any write that changes a product, variant, category, collection, price, price list, stock level or reservation.

### 5.3 Related elsewhere
`order.placed` → `subscribers/order-cost.ts` copies each variant's `kc_cost` to `order_line_item.metadata.kc_cost` (profit spec). Medusa reserves inventory when a cart completes (section 7.4).

## 6. Outside services
- **SMS gateway** (back-in-stock only), through `lib/sms` `sendSms(container, phone, text, kind)`, which never throws and returns whether it was sent (SMS spec).
- **Cache Redis** (`CACHE_REDIS_URL`, `allkeys-lru`, separate from the job Redis): ioredis with `maxRetriesPerRequest 1`, no offline queue, connect timeout 1.5 s, command timeout 0.5 s, retry backoff 500 ms × n up to 5 s (`catalog-cache.ts:91-97`). Without it, an in-process LRU of 500 entries.
- **Medusa itself over loopback** (the fast-read fallback, 10 s timeout). The clone has no equivalent; its fallback is to run the general (slower) product query in-process.
- **File storage** for uploads (`POST /admin/uploads`, Medusa's file module: local `static/` or S3); the URL is stored in product images, thumbnails, category metadata and bundle images.
- No call to Shopify from the admin import (the CSV is uploaded). The script `scripts/import-shopify.ts` reads the live shop's public `products.json` (one-off migration tool, not an endpoint).

## 7. Behaviour Medusa provides that the clone must reimplement

Paths under `backend/node_modules/@medusajs/`.

### 7.1 Product model
- Product → options → values; variants carry one value per option; one price set per variant; images with rank; categories many-to-many with a tree (`parent_category_id`, `rank`, `is_active`, `is_internal`); one collection; sales channels many-to-many. Handles unique (product, category, collection). Store APIs show only published products of the key's sales channels, and categories that are active and not internal.
- Product delete is a soft delete (`deleted_at`); the fast SQL and popular query filter on it.
- `inventory_quantity` on a store variant = available quantity at the channel's locations (used by the storefront's showable test and the fallback; not traced in Medusa's code here, but the e2e comparison in `e2e/tests/api/fast-catalog.spec.ts` treats it as equal to the fast read's sum of stocked − reserved over the channel's locations divided by required quantity).

### 7.2 Calculated price (`pricing/dist/repositories/pricing.js`, `pricing/dist/services/pricing-module.js:158-205`)
1. Context: `region_id` and `currency_code` (and optional `quantity`). Candidates: prices in the currency; with no quantity in the context, `min_quantity ≤ 1 or null` (`pricing.js:78`); with a quantity, the matching tier (`:66-72`). Price-list prices only for lists that are `active`, started (`starts_at ≤ now` or null), not ended (`ends_at >= now` or null), and whose list rules (if any) all match (`:133-141,183-191`). Price rules must all match the context (rule count = matched count).
2. Order: price-list prices first, then more rules (price + list), then lowest amount (`pricing.js:203-205`). The first list price and the first plain price are taken.
3. Original price = a matching **non-sale** (override) list price if any, else the plain price. Calculated: list type `override` → the list price (and original = it); type `sale` → the lower of the sale price and the original (`pricing-module.js:176-201`). So with several sale lists the lowest sale amount wins, and a sale price above the base never raises the price.
4. Each price is flagged tax-inclusive from the price preferences matching `region_id` or `currency_code` (`:207-238`).
5. The clone's divergences to avoid: the fast SQL uses `ends_at > now` (Medusa `>=`), requires `min_quantity IS NULL` (Medusa accepts ≤ 1), and does not take min(sale, original). Use one price function for the card, the product page, the cart and the till.

### 7.3 Price lists
Fields: title, description, type (`sale` | `override`), status (`active` | `draft`), starts_at, ends_at, rules (customer group etc.; the shop uses none), prices (`price_set_id` or `variant_id`, amount, currency). Operations used: create with prices, update (title/status/dates/metadata), list prices, remove prices, add prices, update a list price, delete list.

### 7.4 Inventory (`inventory/dist/`)
- Item ↔ variant link with `required_quantity`; level per (item, location) with `stocked_quantity`, `reserved_quantity`, and a computed `available_quantity = stocked − reserved` (`models/inventory-level.js:19`).
- `adjustInventory(item, location, delta)`: stocked += delta (`services/inventory-module.js:347-372`; read then write, not atomic).
- Reservations: created when a cart completes (`core-flows/dist/cart/workflows/complete-cart.js:534`, `reserveInventoryStep`), one per line item for managed variants; released or converted when an order is fulfilled (stocked and reserved both go down) or canceled (reserved goes down) (standard Medusa behaviour; the fulfillment and cancel steps were not traced for this spec). Adding to a cart checks availability for managed, non-backorder variants (`add-to-cart.js:221`, `confirmVariantInventoryWorkflow`).
- `manage_inventory = false` → unlimited; `allow_backorder = true` → can sell below zero.

### 7.5 Tax (`tax/dist/services/tax-module-service.js`)
- Candidate rates for a line: rates of the region (and parent) that are default or whose rules match `product` (product id) or `product_type`; for a shipping line, `shipping_option` (`:333-357`).
- Priority (`:417-447`): product/shipping rule match in a province region 1, product-type match province 2, default province 3, product/shipping match country 4, product-type country 5, default country 6. The best is used; combined with the parent's only when `is_combinable` (`:313-332`).
- Consequence: a product's own rate beats the default; shipping lines (delivery charge) are taxed at the default rate when tax is on.
- Tax-inclusive prices (price preference): the line's tax is the part of the price, `price × rate / (100 + rate)`; tax-exclusive: added on top, `price × rate / 100`. Totals store `tax_total` per line and order. Rounding of tax per line versus per total differs by up to a few paisa (the till drift test allows 5 paisa).

### 7.6 Metadata
- Product and variant updates **merge** metadata: a key sent as `""` is deleted, any other value (including `null`) is set (`utils/dist/common/merge-metadata.js:15-33`; variant at `product/dist/services/product-module-service.js:323`).
- Category and store updates **replace** metadata (`CLAUDE.md`, tried 28 Nov 2026). The clone should pick one documented rule per entity and keep the admin's callers working.
- Never name a key `raw_*` (Medusa treats it as a BigNumber).

### 7.7 Promotions (`utils/dist/totals/promotion/index.js`, `promotion/dist/utils/compute-actions/`)
- A code applies to the cart's items (`target_type: items`). `allocation: across`: the value is spread over the applicable lines in proportion to their amount (`:54-98`). Percentage: `value% × line amount` per line (`:9-11`). Fixed across: `value × line amount / all lines' amount`, never more than the line (`:12-20`).
- Line amount base: `is_tax_inclusive` → the line's original total (tax included); else the subtotal (`:83-88`). Applied amounts already on the line are subtracted first, so two codes stack on what is left.
- Status `active` only; `is_automatic: false` means it must be typed. Usage limits and budgets (`limit`, used by loyalty vouchers) are counted when the order is placed (`complete-cart.js:534`, `registerUsageStep`; `compute-actions/usage.js`).
- The shop's codes have no rules, no dates and no limits; the clone needs: code (unique, upper case), percentage or fixed, value, on/off, tax-inclusive flag, optional usage limit (loyalty), and adjustments stored per line on the order.

### 7.8 Regions, sales channels, publishable keys
One region (currency `bdt`, country `bd`), one tax region for `bd`, one sales channel, one stock location linked to it, one shipping profile (`scripts/setup-store.ts`). The publishable key scopes store reads to its sales channels (the fast read's `channels`).

## 8. Edge cases and past bugs the clone must not reintroduce

1. **Read-then-write stock** overwrote sales and lost the first of two lines for one product (10 + 3 + 4 gave 14). Stock moves by delta only, one product at a time (`counter-stock.ts:201-209`, `purchases.ts:49-51`).
2. **Half-made product**: cost or count failing after the product was live left a product selling without limit, and a retry made a second copy. Roll back (`quick-product.ts:89-97`); in the clone, one transaction.
3. **Double delete / double undo** of a purchase or write-off took or put back the pieces twice; the second call must find the record gone (`purchases.ts:137-139`, `writeoffs.ts:42-44`).
4. **Default tax rate not found** past 500 rates: a second default was made and switching tax off left customers paying it. Look up the default directly (`tax.ts:41-45`).
5. **Imported product with no price** was published at ৳0 and orderable for free: import it as a draft (`import-catalogue.ts:83-84`).
6. **One bad product sank its batch** ("®" in a handle failed the whole import): sanitise handles (`shopify-csv.ts:70-71`) and retry a failed batch one by one (`import-catalogue.ts:105-110`).
7. **SKU clash** failed a product: blank a SKU shared in the file or already in the shop (`shopify-csv.ts:91`, `import-catalogue.ts:32-35`).
8. **Back-in-stock alerts closed on a failed SMS**, and an unordered first 1000 hid newer alerts behind ones that never come back: read all, oldest first, close only on success (`jobs/back-in-stock.ts:12-14,33-34`).
9. **Bundle guards that "carry on" on error** let a bundle line's quantity change alone at the bundle price: fail closed with 503 (`bundle-guards.ts:19-23,37-41`).
10. **Restricted check skipped on cart create with items**: check both `variant_id` and `items[]` (`restricted.ts:24-27`), and the bundle route separately.
11. **Category metadata replaced**: saving one picture removed the other. Read, change one key, write back (`category-pictures.tsx:21-28`).
12. **Edit form and `kc_who`**: the edit body has no `details.who` (`products/validators.ts:38-41`). The admin's edit form sends no `details`, so `before.details` (with `who`) is used and nothing is lost. But a client that sends `details` without `who` gets `kc_who` deleted (`product-content.ts:83-87`). Clone: include `who` in the edit body.
13. **Edit clears the barcode** when the body has no barcode (`quick-product.ts:139,164`) and replaces all categories with one (`:157`). The admin always sends both; keep or fix deliberately.
14. **Sale end-date boundary**: the fast read ends a list at `ends_at > now`, Medusa and `live()` / `isLive()` at `>= now`. One rule in the clone.
15. **Bundle `quantity: 0` on one line** passes the lock and deletes that line only, leaving the rest at bundle prices (`bundle-guards.ts:15`). Treat quantity 0 like a delete of the whole group.
16. **Bundle `discount_value` is an integer column** (`kc_bundle.discount_value integer`, migration) but the validator allows decimals; a fractional percent would fail on save. Clone: integer percent, or paisa for a fixed price.
17. **Stock alert duplicates**: de-duplicated on product + phone + open, not on variant; the product id is not verified.
18. **No locks on supplier payments** (`purchases.ts:95-120`): two payments at once can overpay. Clone: row locks.
19. **Purchase not atomic**: the row is saved, then each line applied; a failure part-way leaves some lines applied and the purchase recorded in full.
20. **`refreshSale` removes before adding**: for a moment the products have no sale price. Clone: one transaction.
21. **Back-in-stock availability** ignores `required_quantity` and sales-channel locations, unlike the fast read and the till.
22. **Popular vs bought-together** use different cancel filters (popular also excludes `kc_confirmation = cancelled` and restricted / unpublished products).
23. **Inventory list status** ignores `required_quantity` (sum of levels) while the till divides by it.
24. **Two old prices**: `kc_mrp` (metadata) and the price-list original (`setOldPrice`). The storefront prefers the price-list original when on a sale list; Add keeps `kc_mrp` only above the price, Edit keeps any positive value.
25. **Medusa `take` caps**: never read a list with a fixed cap that silently cuts (`read-all.ts`); the write-off list (1000) and bundles (200) still cap.
26. **`ids` order in the fast read** is the database order, not the order asked (`CLAUDE.md`, fast catalogue "Not done").
27. **Field lists**: a Medusa field list with any plain name drops the defaults; `categories.id` returns nothing (needs `*categories`). The clone's API returns fixed shapes, so this disappears, but the storefront's expectations of which fields exist on a list must be met.

## 9. Tests to port (one line each)

`backend/src/lib/__tests__/`:
- `catalog-cache.unit.spec.ts`: same key for reordered params and lists; empty params ignored; key changes with version, endpoint, each param; memory store expires, evicts LRU, counter never expires; redis set uses EX; cachedJson builds once then serves 60 s; rebuilds after a version bump; keeps requests apart; store down → built, not failed; unkeepable answer still served; no store → no cache; bad JSON → rebuild; concurrent builds share one; build error reaches caller, nothing kept; version starts 0, unreadable from a down store; bump never throws; subscriber lists both event spellings, no duplicates.
- `description-tidy.unit.spec.ts`: moves benefits/how/ingredients/warnings; Bangla headings and heading-only warning; drops scaffolding and keyword lists, extracts who; FAQ from Q/A lines or question headings; no move into a filled field; keeps everything when too little is left; lone dash and doubled bullets; idempotent; bulleted headings, SEO section and top keyword lines; repeated section appended, one-line Q and answer.
- `expiry.unit.spec.ts`: good until month end; expired / soon (90 days) / ok; only real months; batchesLeft keeps all with no sales, sells oldest first, leftover gets the product date, falls back to it with no deliveries.
- `fast-catalog.unit.spec.ts`: region required and defaults; limit/offset bounds; safe handles and ids; unknown param refused; storefront's extra params accepted; handle checked; binding order; no request value in SQL text; read-only SQL; sort; raw stock columns; no location filter without channels; variantInStock rules; mapRows shape, cheapest priced variant, no price, collection fields, empty page total and region, unknown region, showable exclusions; fallback shape equals the SQL shape; restricted/intimate flags; channelsOf; serveFast caches, rebuilds on version, separates pages and channels, falls back and says so, does not cache fallback, 503 when both fail, 404 for unknown region without fallback, works with the store down; on_sale only when was > price.
- `key-lock.unit.spec.ts`: FIFO per key; other keys free; failure isolated; two quick stock changes add up; key forgotten after work.
- `page-checklist.unit.spec.ts` (and `admin/lib/__tests__/page-checklist.unit.spec.ts`): 0 of 9; description counts and benefits need 2 lines; 9 of 9; server and admin lists match.
- `popular.unit.spec.ts`: params clamped; one DB query per window per 10 minutes.
- `product-content.unit.spec.ts`: empty product; typed details, expiry and MRP above price kept; pasted description organised; typed wins; edit keeps unshown keys and own FAQ; emptied box and cleared MRP deleted; paste fills empty sections only; emptied description cleared.
- `read-all.unit.spec.ts`: pages past 10,000; exact multiples and empty; throws past ceiling; graphAll orders by id; fixed big `take` only in the allow-list.
- `restricted.unit.spec.ts`: single line; every item of a cart created with items; junk and repeats ignored.
- `shopify-csv.unit.spec.ts`: quoted cells, doubled quotes, line breaks; picture rows folded in order; ® handle fixed; shared SKU blanked and missing price/picture/category flagged; real option and backorder kept; duplicate titles found; category by path, then tags, then title.
- `counter-rules.unit.spec.ts` (domain part): `costOf` reads only a valid non-negative number.
- `finance.unit.spec.ts` (domain part): average cost (empty shelf or unknown cost → new price; weighted otherwise; 2 decimals); purchase total in whole taka; write-off loss at cost, unknown cost zero; sale price never below ৳1 and omitted when not lower; tax due and credit.
- `admin/lib/__tests__/handle.unit.spec.ts`: lower case dashes; accents dropped; fallback for non-Latin; Latin part of a mixed name kept; ≤ 60, no trailing dash.
- `admin/lib/__tests__/photo-fit.unit.spec.ts`: fit inside 4% margin, never stretched, enlarge ≤ 2x, white or even-backdrop fill.
- `e2e/tests/api/fast-catalog.spec.ts`: every product's price, was-price, stock and showable equal Medusa's own answer; second request from cache and identical; by handle and unknown handle; 400/404 shapes; count and pages add up.
- New for the clone (from section 8): stock delta under concurrency; purchase with two lines of one product; double delete of a purchase and of a write-off; product create rollback; supplier payment race; sale refresh atomic; bundle line quantity 0; restricted on cart create.

## 10. Open questions

1. **Middleware matcher overlap (unverified):** `validateAndTransformBody(PurchaseEditBody)` is registered on `/admin/kc/purchases/:id` (`middlewares.ts:98`); whether Medusa's router also applies it to `POST /admin/kc/purchases/pay-supplier` (which would demand `bought_on` and fail) was not checked. The clone should route static paths before `:id`.
2. Should the fast read, the cart and the till share one price rule (Medusa's: lowest of sale and original, `ends_at >= now`, `min_quantity ≤ 1`)? Recommended yes.
3. Should write-offs check available (stocked − reserved) rather than stocked? Today a write-off can take pieces promised to unshipped orders.
4. Product tax rates while the shop's tax is off: cart charges them, the till shows 0. Which is intended?
5. Bundle quantity-0 line update: block it, or delete the whole group?
6. Should Add and Edit treat `kc_mrp` the same (only when above the price)?
7. Should `paySupplier` match supplier names case-insensitively (names are typed by hand)?
8. Delivery charges are taxed at the default rate by Medusa when tax is on (section 7.5). Is that wanted?
9. `GET /store/fast-products/:handle` ignores unknown query keys while the list refuses them. Keep the difference?
10. The import guesses categories by fixed English names; a shop whose categories are renamed loses the guess. Keep the table, or make it configurable?
11. Not covered here: how the storefront's own `/store/products` field lists map to the clone's product endpoints (storefront spec), and promotion validation messages at checkout (cart spec).
