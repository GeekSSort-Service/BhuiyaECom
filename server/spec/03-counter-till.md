# 03 — The physical shop's till (counter sale)

Spec of the till as the current system runs it, for an exact functional clone. "The code wins" over CLAUDE.md; where they differ it is said.
Paths are relative to `backend/src/` unless they start with `desktop/`, `e2e/` or `admin/` (= `backend/src/admin/`). `path:line` cites the line where the thing starts.

---

## 1. Scope

**Covers:** ringing up a sale (online till), the hidden "Shop counter" delivery option, how a sale becomes a paid, delivered order, split payment, credit (dues) and collecting it, the till discount and the cashier's cap, bKash TrxID rules, `sale_key` idempotency, loyalty voucher at the till, returns and refunds at the till, cash closing (close the day), held sales, the offline till (desktop app) catalogue and sync, the till's product search/grid, price / old price / cost / stock / expiry / barcode edits reachable from the till routes, correcting how a sale was paid, the till receipt, the cashier guard as it applies to the till, the History lines written.

**Not covered here (other specs):** purchases, write-offs, Inventory list (`GET /admin/kc/stock`), Add product (`POST /admin/kc/products`), automatic sales internals (`lib/sales.ts`), dashboard figures used in the day-closed message, month report, loyalty admin page, print of invoices/labels/barcode labels (only the receipt is described), website order lifecycle.

**Files read:**
`lib/counter-rules.ts`, `lib/counter-sale.ts`, `lib/counter-returns.ts`, `lib/counter-catalogue.ts`, `lib/counter-stock.ts`, `lib/cashup.ts`, `lib/offline.ts`, `lib/finance.ts`, `lib/key-lock.ts`, `lib/expiry.ts`, `lib/batches.ts`, `lib/shop-rules.ts`, `lib/loyalty.ts`, `lib/roles.ts`, `lib/barcode.ts`, `lib/print.ts` (receipt), `lib/orders.ts` (getOrder, setOrderMeta, shipWholeOrder, markDelivered), `lib/order-meta.ts` (types, KNOWN_KC_NAMES), `lib/order-feed.ts` (readOrders), `lib/dates.ts`, `lib/phone.ts`, `lib/activity.ts`, `lib/tax.ts` (getTax, listProductTax), `lib/telegram.ts` / `lib/sms-texts.ts` (texts used), `lib/double-payment.ts` (not till-related: SSLCommerz double payment; listed in the brief, nothing for the till), `workflows/hooks/complete-cart.ts`, `lib/order-rules.ts`, `subscribers/order-cost.ts` and the `isCounterOrder` skips in `subscribers/order-{sms,telegram,capi}.ts`, `api/middlewares.ts`, every route under `api/admin/kc/counter/` + `validators.ts`, `api/admin/kc/loyalty/validators.ts`, `api/admin/kc/print/route.ts`, `modules/kc/models/{cash-closing,held-sale,loyalty-entry}.ts` and their migrations, `desktop/till-math.js`, `desktop/till-queue.js`, `desktop/main.js` (offline parts), `desktop/till.html` (what it sends), `admin/routes/counter/page.tsx` + `payment-step.tsx` (what the admin till sends), unit specs (`counter-rules`, `counter-search`, `offline`, `finance`, `till-math-drift`, `till-queue`, `till-safety`, `loyalty-reverse`, `key-lock`, `roles`, `expiry`), e2e `e2e/tests/admin/shop-books.spec.ts`, `till-safety.spec.ts`, `sales-and-couriers.spec.ts` (till price part). Medusa: `@medusajs/framework/dist/http/middlewares/error-handler.js` (status mapping), `@medusajs/core-flows/dist/cart/steps/get-promotion-codes-to-apply.js`.

**Money today:** amounts are JS floats in **taka** (Medusa v2 stores whole currency units). Prices are whole taka; a discount spread or a percentage promotion can leave paisa. The Rust plan stores `i64` paisa; every rounding below is named so it can be ported exactly:
- `round2(n) = Math.round((n + EPSILON) * 100) / 100` (finance.ts:27): half-up to the paisa (JS `Math.round` rounds .5 towards +∞; all amounts here are ≥ 0).
- some places use `Math.round(x * 100) / 100` without EPSILON (counter-sale.ts:233, 238, 255, 260, 262, 264, 299, 300) — same intent.
- drawer: `Math.round` to whole taka (finance.ts:113); closing row columns are integers (cashup.ts:56).
- cashier cap: `Math.floor` to whole taka (finance.ts:109); points: `Math.floor` (loyalty.ts:74).
- offline discount: `Math.round` to whole taka (offline.ts:86).

---

## 2. Data

### 2.1 Order (Medusa `order`) — a counter sale is an ordinary order
Written from the cart's metadata at creation (counter-sale.ts:133; Medusa copies cart metadata onto the order) and later by `setOrderMeta` (orders.ts:54: re-reads `metadata`, shallow-merges the patch, writes the whole object; no lock).

| key (order.metadata) | type | written by | meaning |
|---|---|---|---|
| `kc_channel` | `"counter"` | sale (cart) | marks a counter sale; `isCounterOrder` (counter-rules.ts:22) |
| `kc_confirmation` | `"confirmed"` | sale | website-desk state, pre-set so the desk ignores it |
| `kc_confirmed_by` | `"staff"` | sale | |
| `kc_payment` | `"prepaid"` | sale | |
| `kc_counter_payment` | `"cash"\|"bkash"\|"card"\|"due"` | sale; edit-payment | the **main** method chosen (stays the main method even when `parts` lacks it, see R-S9) |
| `kc_counter_trx` | string \| null | sale; edit-payment | upper-cased bKash TrxID when bKash is one of the methods, else null. An offline bKash sale with no ID stores `""` |
| `kc_counter_discount` | number \| null | sale | the till discount in taka (`input.discount \|\| null`); for offline sales the computed discount |
| `kc_staff` | string \| null | sale | admin user id of the login that rang it up |
| `kc_phone` | string \| null | sale | normalized `01XXXXXXXXX` or null |
| `kc_sale_key` | string (trimmed) | sale, only when given | idempotency key |
| `kc_offline` | `{ id: uuid, receipt: "OFF-…", sold_at: ISO, charged: number }` | offline sync | `charged` = the offline receipt's payable |
| `kc_counter_parts` | `Record<method, number>` | sale, after completion (counter-sale.ts:165); edit-payment | how the total was paid, e.g. `{cash:130,bkash:50}`, `{due:400}`; parts add up to `order.total` at sale time |
| `kc_due_paid` | `[{ at: ISO, amount: number, by: "cash"\|"bkash"\|"card", staff: string\|null }]` | dues collection | append-only |
| `kc_returns` | `[{ at: ISO, amount: number, by: "cash"\|"bkash"\|"card"\|"due", staff: string\|null, note: string\|null, items: [{ id: line_item_id, quantity }] }]` | till return | append-only |

Types: order-meta.ts:20-23 (DuePayment, CounterReturn), :44-54. All keys are in `KNOWN_KC_NAMES.order` (order-meta.ts:67). Older sales may lack `kc_counter_parts`; `partsOf` falls back to `{ [kc_counter_payment || "cash"]: paid }` where `paid` = sum of captured payment amounts (counter-rules.ts:28).

Order fields set at creation (counter-sale.ts:118-131):
- `email`: `${phone}@phone.invalid`, or `counter@phone.invalid` with no phone.
- `customer_id`: the account customer whose phone matches (any of `p`, `+88p`, `88p`) and `has_account = true`; else none.
- `shipping_address` = `billing_address` = `{ first_name, last_name, phone, address_1: "Shop counter", city: "Dhaka City", country_code: "bd" }`. Name = `input.name` or the account's name, split on whitespace: first word → first_name, rest → last_name. No name: `first_name "Walk-in"`, `last_name "customer"`. With one word: last_name `""`. `phone` = normalized phone or `""`.
- `region` = the first region (`regionFor`, bundles.ts:110), currency = region currency (bdt).
- `sales_channel_id` = the oldest sales channel (counter-sale.ts:113).
- one shipping method: name `"Shop counter"`, amount 0, option = the hidden option (2.2).
- one payment collection, one session with provider `pp_system_default` (orders.ts:12), captured on hand-over.
- one fulfillment for all items, label tracking number `COUNTER-<display_id>`, shipped (no notification) and marked delivered.
- Order line metadata `kc_cost` (unit cost snapshot) is written by the `order.placed` subscriber (subscribers/order-cost.ts:10) for counter sales too.
- Line adjustments with code `COUNTER` for the till discount (R-D*).

### 2.2 Hidden delivery option "Shop counter"
Created on first sale if no shipping option named exactly `"Shop counter"` exists (counter-sale.ts:18): `price_type flat`, provider / service zone / shipping profile copied from **any** existing shipping option (`take 1`; none → 404 "No delivery options are set up yet…"), type `{label:"Shop counter", description:"Handed over in the shop", code:"shop-counter"}`, prices `[{currency bdt, 0}, {region_id, 0}]`, rules `enabled_in_store = "false"`, `is_return = "false"` (so the storefront can never list it). Looked up by name on every sale.

### 2.3 `kc_cash_closing` (modules/kc/models/cash-closing.ts; migration: all money columns `integer`)
| column | type | notes |
|---|---|---|
| id | text PK, prefix `cash` | |
| day | text, indexed | Dhaka day `YYYY-MM-DD` of the cutoff |
| opening | int default 0 | `round(previous closing's carried)` (0 for the first ever) |
| cash_sales | int default 0 | **round(cash part of sales + cash collected on dues)** in the window (the column name hides the dues part) |
| cash_refunds | int default 0 | round(cash refunds in the window) |
| expected | int default 0 | `drawer(opening, cash_sales+collected, refunds).expected` from unrounded parts |
| counted | int not null | what the cashier counted (whole taka) |
| difference | int default 0 | counted − expected (negative = short) |
| carried | int default 0 | `min(carried, counted)`: left in the drawer → next opening |
| note | text null | |
| closed_by | text null | admin user id |
| created_at | timestamptz | **set explicitly to the cutoff** (cashup.ts:58); the next window starts here |
Plus updated_at, deleted_at (soft-delete column, unused here).

### 2.4 `kc_held_sale` (modules/kc/models/held-sale.ts)
`id` text PK prefix `hs`; `data` jsonb not null = the validated body `{ lines: [{variant_id, quantity, …passthrough}], phone: string, discount: string, promo: {code, taka} | null }`; `created_by` text null (user id); timestamps. Shared by every till computer; no stock is held.

### 2.5 `kc_loyalty_entry` (used by the till's redeem and by return reversal; modules/kc/models/loyalty-entry.ts)
`id` prefix `loy`; `phone` (indexed, `01XXXXXXXXX`); `customer_id` null; `order_id` null; `kind` `earn|redeem|adjust`; `points` int signed; `taka` null; `code` null; `name` null; `note` null; `actor` null. Append-only; balance = Σ points.

### 2.6 Product / variant data the till reads or writes
- `variant.metadata.kc_cost`: unit cost (number ≥ 0, decimals allowed) or null; `costOf` (counter-rules.ts:52) accepts only a finite number ≥ 0, not `""`.
- `product.metadata.kc_expiry` `"YYYY-MM"` or null; `kc_expiry_at` ISO stamp written when typed by hand.
- `variant.barcode` (unique by app rule, not DB), `ean`, `upc`, `sku` (matched by the scanner).
- Stock: Medusa inventory item linked to the variant, one level at the first stock location; `manage_inventory`, `allow_backorder` on the variant.
- Prices: Medusa price set (base price) + price lists (sale / automatic sale); `calculated_amount` = what the customer pays, `original_amount` = "was".

### 2.7 Store settings read by the till
- `store.metadata.kc_rules.cashier_discount_max` (percent or null = no limit), `owner_phone` (shop-rules.ts:11). Hidden from cashiers on `GET /admin/stores*` (roles.ts:51).
- `store.metadata.kc_tax` `{on, country, name, rate, included, number}` default `{on:false, name:"VAT", rate:0, included:true}` (tax.ts:22).
- `store.metadata.kc_loyalty` default `{on:true, earn_per_taka:100, point_taka:1, min_redeem:500, since:"2026-10-07"}` (loyalty.ts:46).
- Receipt header from env: STORE_NAME, STORE_ADDRESS, STORE_PHONE (or SUPPORT_PHONE), STORE_BIN, web = storefront URL without scheme (print.ts:13).

### 2.8 Client-side state (admin till; not server data, listed for the clone of the admin)
- `localStorage["kc-recent-items"]`: last 12 variant ids added (page.tsx:100).
- `localStorage["kc-held-sales"]`: legacy held sales, POSTed to `/held` once and removed (page.tsx:89).
- view `grid|list`, sound on/off.

### 2.9 Desktop app files (desktop/main.js:81-82)
`userData/catalog.json` (the offline catalogue as returned by GET /offline) and `userData/offline-sales.json` `{ next: int, pending: Sale[], sent: [{receipt_no, order, total, notes}] (≤200) }`, with `.bak` kept on each save and `.damaged` for an unreadable file (till-queue.js:21). A pending Sale = `{offline_id (uuid), receipt_no "OFF-yymmdd-hhmm-n", sold_at ISO, items [{variant_id, quantity, unit_price, title, tax_rate}], discount int, payment cash|bkash|card, transaction_id|null, payable, received|null, error?}` (main.js:262-272).

---

## 3. Endpoints

All are under the admin session (Medusa admin auth: cookie session or bearer). `cashierGuard` runs on every `/admin/*` (middlewares.ts:71, roles.ts:70):
- not a user actor → passes to the route's own auth;
- user removed → **401** `{type:"unauthorized", message:"This login was removed. Ask the owner."}`;
- owner → passes;
- cashier → passes only paths matching `TILL` = `^/admin/kc/(counter/(items|sales|returns|barcode|customer|closing|dues|held|offline|loyalty)|print)(/|$)` (roles.ts:45), or GET of `users/me|product-categories|stores|notifications|feature-flags` (stores responses scrubbed of `kc_couriers`, `kc_meta`, `kc_rules`); else **403** `{type:"not_allowed", message:"This login can only use the counter…"}`.
- Role lookup cached 30 s per process; a failed lookup = cashier, not cached; role = `user.metadata.kc_role === "cashier"` else owner (roles.ts:18).

Consequences: **owner only by the guard:** `/counter/stock`, `/counter/cost`, `/counter/price`, `/counter/expiry`. **Cashier passes the guard but the route refuses:** `POST /counter/sales/:id`, `POST /counter/closing/:id` (403 in the route). **Open to cashiers:** everything else listed below, including `/counter/barcode`.

Error mapping (Medusa error handler): `INVALID_DATA`, `NOT_ALLOWED` → **400**; `NOT_FOUND` → **404**; `DUPLICATE_ERROR` → **422** (body `code:"invalid_request_error"`); `UNEXPECTED_STATE` → **500** with its message; a plain `Error` → **500** `"An unknown error occurred."`. Body `{type, message, code?}`. Zod validation failures → 400 `invalid_data`. Body validation is `validateAndTransformBody(<zod>)` registered per route (middlewares.ts:88-145, 167); strings are `.trim()`ed where marked.

"History" = one `kc_activity` row via `record(req, kind, title, detail)` (activity.ts:24): actor = the user's e-mail (or id), title ≤200 chars, detail ≤300; never throws. `tk(n)` prints `৳` + round2 with en-IN grouping, `"nothing"` for null.

### 3.1 `GET /admin/kc/counter/sales` — today's till summary (sales/route.ts:16)
Who: owner, cashier. Response (counter-sale.ts:271 + route):
```
{ since: ISO (Dhaka midnight today),
  tax: { on, name, included },
  count: number of counter sales created today (not cancelled),
  taken:   { cash, bkash, card }  // Σ parts by method for today's sales (due excluded) + dues collected today by method
  refunds: { cash, bkash, card, [due] } // Σ kc_returns amounts with `at` today, by `by`; a "due" key appears when a return was by due
  credit:  number  // Σ due parts of today's sales, round2
  collected: number // Σ dues collected today (cash+bkash+card), round2
  by_payment: { cash, bkash, card } // taken − refunds per method (not rounded)
  total: number // Σ taken − Σ refunds over cash/bkash/card (not rounded)
  recent: up to 10 newest of today's counter sales [{ id, display_id, created_at, total, payment: kc_counter_payment, parts, transaction_id, phone }],
  discount_max: number|null // the caller's cap: cashier → kc_rules.cashier_discount_max; owner → null }
```
Refunds/collections are read from orders with `updated_at ≥ since` (so returns/collections today on older orders count) and filtered by each entry's `at` (counter-sale.ts:201). Refunds and collections are counted for **any** order carrying `kc_returns`/`kc_due_paid`, including website orders returned at the till.

### 3.2 `POST /admin/kc/counter/sales` — ring up a sale (sales/route.ts:21)
Who: owner, cashier. Body `CounterSaleBody` (validators.ts:4):
| field | type / validation |
|---|---|
| items | array 1..100 of `{ variant_id: string min 1, quantity: int 1..999 }` ("Add at least one product") |
| payment | `"cash"\|"bkash"\|"card"\|"due"` |
| also | `{ method: same enum, amount: number > 0, ≤ 10,000,000 }` \| null \| absent — a second method that took a fixed part |
| phone | string trimmed ≤ 20, nullish |
| name | string trimmed ≤ 80, nullish |
| promo_code | string trimmed ≤ 40, nullish (upper-cased by the server) |
| discount | int ≥ 0 ≤ 10,000,000 ("Use whole taka"), nullish |
| transaction_id | string trimmed ≤ 40, nullish |
| sale_key | string trimmed 8..80, nullish |
Server-set (never from the body): `staffId` = auth actor id; `discount_max_percent` = cashier cap or null.

Response **201** always on success: `{ order_id, display_id, total: order.total, parts: kc_counter_parts, warning?: string }`; a repeat of a known `sale_key` → **201** `{ order_id, display_id, total, parts, warning: undefined, already: true }` (counter-sale.ts:94).

Errors (in check order):
1. Zod → 400.
2. No region → 404 "No region is set up".
3. phone given but invalid → 400 "That mobile number is not valid (01XXXXXXXXX)".
4. `due` as main or `also` method and no valid phone → 400 "Enter the customer's mobile number to sell on credit".
5. bKash among methods (not offline) and TrxID (trimmed, upper-cased) not `^[A-Z0-9]{8,12}$` → 400.
6. TrxID already in `kc_counter_trx` of any order created in the last 90 Dhaka days → **422** "This bKash transaction ID was already used for sale KC-<n>".
7. No shipping option to copy → 404.
8. Invalid promo code → 400 "The promotion code X is invalid" (Medusa, inside cart creation).
9. Discount problems (only when discount > 0): line total not finite → 500 (UNEXPECTED_STATE) "Could not work out the sale total…"; discount > worth → 400 "The discount (৳d) is more than the sale (৳w)"; above cap → 400 "This login can give up to p% off (৳m on this sale). Ask the owner for more."
10. Not enough stock at completion (Medusa error message matching `/required inventory/i`) → 400 "There is not enough stock left for this sale. Check the quantities and try again." (counter-sale.ts:81).
11. Phone hook: `completeCartWorkflow.hooks.validate` → `orderPhoneProblem` returns null for `kc_channel = "counter"` (order-rules.ts:12), so no phone rule here.
A failure after the order exists is **not** an error: see R-S12 (`warning`). Note a cart created before a later failure (e.g. discount refused) is left behind as an abandoned cart (no order).

Side effects: order created (stock reserved then fulfilled = shelf down for counted products), payment captured, fulfillment delivered, loyalty points awarded (if on and phone), `order.placed` event (subscribers: cost snapshot; SMS/Telegram/Meta CAPI skip counter orders; catalogue version bump). History: `sale.discount` "Sale KC-n" / "Discount of ৳d given; the sale came to ৳t" when `body.discount` truthy; `sale.credit` "৳due of ৳t sold on credit to <phone>" when `parts.due` truthy. **Both are written again on an `already` repeat** (route does not check `already`).
Locks: see R-S1.

### 3.3 `POST /admin/kc/counter/sales/:id` — correct how a sale was paid (sales/[id]/route.ts:9)
Who: **owner only** (cashier → 403 `{type:"not_allowed", message:"Only the owner can change how a sale was paid."}`). Body `CounterPaymentEditBody`: `payment: "cash"|"bkash"|"card"` (no due), `transaction_id` trimmed ≤40 nullish.
Errors: not a counter order / not found → 404 "That is not a counter sale"; sale paid in two parts or main part `due` → 400 "A sale paid in two parts or on credit cannot be changed here…"; bKash with bad TrxID → 400; TrxID used by another order in 90 days (this order excluded) → 422.
Effect (counter-sale.ts:180): `setOrderMeta` `{ kc_counter_payment: payment, kc_counter_trx: bkash ? trx : null, kc_counter_parts: { [payment]: first value of old parts } }` (parts only rewritten when the order has parts). Medusa payment untouched. **No `trx:` lock** here. Response 200 `{ order_id, payment }`. History `sale.payment` "Sale KC-n" / "Paid by <old> → <new>".

### 3.4 `GET /admin/kc/counter/items` — the till's product finder (items/route.ts:9)
Who: owner, cashier. Query, first match wins:
- `ids=a,b,c` (comma list, empty parts dropped, first 24): those variants in the given order (duplicates kept as given, unknown/unpublished dropped). Response `{ items: CounterItem[] }`. Used by the "Recent" pill.
- `q=<text>`: `findCounterItems` (counter-catalogue.ts:66). Trim; empty → `{exact:false, more:false, items:[]}`. Exact first: variants with `barcode = q` OR `ean` OR `upc` OR `sku` (take 5, then unpublished dropped). Any → `{ exact:true, more:false, items }`. Else Medusa product search `q` (free-text over product) with `status published`, take **9**; show first **8** products (`SEARCH_SHOWN`), `more = found 9`; their variants priced (take 40). Response `{ exact:false, more, items }`.
- else grid: `category_id` (optional, exact category, no children), `offset` (default 0), `limit` (default 40, max 100). Published products ordered by title ASC, paged; their variants priced (take 400) then sorted by `title.localeCompare`. Response `{ items, count: total products matching, offset, limit }`.
`CounterItem` (counter-catalogue.ts:7): `{ variant_id, product_id, title (product title), variant_title (null when "Default variant"/"Default"/= product title), sku, barcode, thumbnail (product), price: calculated_amount, was: original_amount, available: int|null, tax_rate }`.
- `available` = null when not `manage_inventory` or `allow_backorder`; else min over the variant's inventory items of `floor(Σ level.available_quantity / max(1, required_quantity))`; no inventory items → null (Infinity→null).
- `tax_rate` = 0 when tax off; else the product's own rate (tax rate code `kc-product-<product_id>`) or the shop rate.
- Prices computed for the first region and its currency (anonymous context).
- No region → 404 "The shop's region is not set up, so prices cannot be read. Tell the owner." (counter-catalogue.ts:30).
Pills (admin client, page.tsx:91): "All" (no category), "Recent" (when any), then top-level categories (`parent_category_id` null, from `GET /admin/product-categories?limit=100`). Client refuses to add an item with `available ≤ 0` or beyond `available` (client-only; server enforces stock at completion).

### 3.5 `POST /admin/kc/counter/barcode` — remember a pack's barcode (barcode/route.ts:6)
Who: owner, **cashier**. Body `{ variant_id: string min 1, barcode: string trimmed 4..64 }`. Another variant already has this exact barcode → 422 "Another product already uses this barcode". Else variant.barcode = code. Response `{ ok: true }`. No History. Does not bump the catalogue version.

### 3.6 `GET /admin/kc/counter/customer?phone=` (customer/route.ts:5)
Who: owner, cashier. Invalid phone → **400** `{ message: "Enter a valid mobile number (01XXXXXXXXX)" }`. Response `{ customer: { phone, customer_id|null, name|null, orders, due, loyalty } }` (counter-sale.ts:51):
- account: customer with phone in `[p, +88p, 88p]` and `has_account = true` (first).
- `orders`: count of orders whose shipping phone is one of those forms, **capped at 200**.
- `due`: what this number owes (from a full `listDues` scan).
- `loyalty`: `null` when programme off, else `{ points, value: voucherTaka|null, min_redeem, point_taka }`.

### 3.7 `GET /admin/kc/counter/loyalty?phone=` (loyalty/route.ts:9)
Who: owner, cashier. `{ loyalty: null | { points, value, min_redeem, point_taka } }`; invalid phone → `{ loyalty: null }` 200.

### 3.8 `POST /admin/kc/counter/loyalty` — redeem the whole balance into a voucher (loyalty/route.ts:20)
Who: owner, cashier. Body `{ phone: string trimmed 10..20 }` (loyalty/validators.ts). Invalid phone → 400. **Every error from redeeming → 400 `{ message }`** (try/catch). Effect: `redeemBalance` under lock `loyalty:<phone>` (loyalty.ts:186): programme off → "Loyalty points are not being given right now"; balance < min_redeem → "A balance reaches the voucher at M points; this number has B"; else create a Medusa promotion `{ code: "KCL-" + 6 chars from "ABCDEFGHJKMNPQRSTUVWXYZ23456789", type standard, status active, is_automatic false, is_tax_inclusive true, limit 1, application_method { type fixed, target_type items, allocation across, value: balance × point_taka, currency bdt } }`, **then** a ledger row `{ kind redeem, points: −balance, taka, code, phone, customer_id, name, actor: user e-mail }`. Response `{ code, points, taka }`. History `loyalty.redeem` "Points redeemed at the till for <phone>" / "<n> pts → <code>". No rate limit. The points are spent at issue; the cashier then puts the code in `promo_code` of the sale.

### 3.9 `GET /admin/kc/counter/dues` (dues/route.ts:7)
Who: owner, cashier. Response `{ customers: [{ phone, name, owed, sales: [{ order_id, display_id, created_at, due, left, paid: DuePayment[] }] }], total }` (counter-sale.ts:220). Reads **every** non-cancelled order oldest first; a sale is listed when `dueLeftOn > 0`. Key = `metadata.kc_phone || normalized shipping phone || ""`. `name` = first non-empty name across the customer's sales, skipping the words "Walk-in" and "customer". `owed` accumulates `round(owed+left, 2)`; customers sorted by owed desc; `total` round2. `due` = `kc_counter_parts.due`.

### 3.10 `POST /admin/kc/counter/dues` — collect credit (dues/route.ts:12)
Who: owner, cashier. Body `{ phone: trimmed 6..20, amount: number > 0 ≤ 1e8 ("Enter the amount"), by: cash|bkash|card }`. Under the global lock `dues` (counter-sale.ts:245), re-reading `listDues`:
- phone not owing → 404 "This number does not owe anything";
- `amount = round(amount,2)`; `amount > owed` → 400 "This customer only owes ৳owed";
- spread oldest sale first: `part = round(min(left, sale.left), 2)`; append `{at: now, amount: part, by, staff}` to that order's `kc_due_paid` (setOrderMeta, written from the list read inside the lock); `left = round(left−part,2)`.
Response **201** `{ phone, name, collected: amount, by, still_owed: round(owed−amount,2) }`. No Medusa payment is created (the order's payment was captured in full at sale). History `due.collect` "<name or Customer> <phone>" / "Paid ৳x by <by>; still owes ৳y". Cash collected goes into the drawer (R-C2).

### 3.11 `GET /admin/kc/counter/returns?code=` — find a receipt (returns/route.ts:7)
Who: owner, cashier. `code`:
- `OFF-[0-9-]+` (upper-cased, trimmed): the order whose `kc_offline.receipt` equals it among orders created in the last 120 Dhaka days; none → 404 "No sale has the offline receipt X. If it was made today, it may not have been sent to the server yet."
- else `receiptNumber` (counter-rules.ts:120): `^(?:KC-?|#)?(\d{1,9})$` case-insensitive → display_id; no match or 0 → 400 "That is not a receipt number…".
- no order with that display_id → 404 "No order has the number KC-n".
**Any** order is returned (website too); `counter` flag says which. Response (counter-returns.ts:42):
```
{ id, display_id, created_at, canceled: status=="canceled", counter: bool, payment: kc_counter_payment|null,
  due_left: dueLeftOn(order), name: first+" "+last, phone: shipping phone|null, total: order.total,
  paid: Σ captured payment amounts, refunded: Σ refunds on captured payments,
  items: [{ id, title (product_title||title), variant_title|null, thumbnail|null, quantity,
            returned: return_requested_quantity + return_received_quantity,
            returnable: max(0, delivered_quantity − returned),
            line_total: item.total, remaining: max(0, quantity − returned),
            unit_refund: lineRefund(line_total, remaining, 1) }] }
```

### 3.12 `POST /admin/kc/counter/returns` — take items back (returns/route.ts:12)
Who: owner, cashier. Body `{ order_id: string, items: 1..100 of { id: line item id, quantity int 1..999 } ("Choose at least one product to return"), refund_by: cash|bkash|card|due, note: trimmed ≤200 nullish }`.
Under lock `return:<order_id>` (counter-returns.ts:84). Errors: order not found → 404; cancelled → 400 "This order was cancelled…"; same item id twice → 400; item not on the order → 400 "That product is not on this receipt"; quantity > returnable → 400 `Only N of "title" can still be returned`; `refund_by = due` and amount > `due_left` → 400 (two messages: "Only ৳x is still owed… Give the money back as cash instead." / "Nothing is owed on this sale…"); no stock location → 404.
Effect, in order: Medusa return flow (begin return at the first stock location, request items with `internal_note = note`, confirm request, begin receive, receive the same items, confirm receive — restocks counted products); if amount > 0, refund across captured payments in order, each `part = min(left, room)` where `room = payment.amount − Σ that payment's refunds`, skipping uncaptured payments (counter-returns.ts:127-135; recorded on the Medusa payment **for every `refund_by`, `due` included**); a refund failure becomes `warning` "Items returned, but the refund of ৳x was not recorded: …"; then append to `kc_returns` `{ at, amount, by: refund_by, staff, note, items }` (**appended even when the refund failed**); then points reversal (R-R7), errors swallowed → 0.
Response **201** `{ order_id, display_id, refunded: amount, refund_by, warning?, points_taken_back }`. History `sale.return` "Return on KC-n" / "<Σ qty> piece(s) taken back; ৳amount given back by <refund_by>".

### 3.13 `GET /admin/kc/counter/closing` — the drawer now (closing/route.ts:12)
Who: owner, cashier. Response `{ since, opening, cash_sales, sales, cash_collected, cash_refunds, expected, last_closed_at, history }` where the first eight are `cashState()` with no cutoff (cashup.ts:16) and `history` = the 14 newest `kc_cash_closing` rows (all columns). `cash_sales`, `cash_collected`, `cash_refunds` are round2 here (not whole taka); `sales` = count of counter sales in the window with a cash part > 0; `expected` whole taka.

### 3.14 `POST /admin/kc/counter/closing` — close the day (closing/route.ts:17)
Who: owner, cashier. Body `{ counted: int 0..1e8 ("Use whole taka"), carried: int 0..1e8, note: trimmed ≤200 nullish }`. Under global lock `cash-closing` (cashup.ts:47):
- if the newest closing is the same press again (R-C6) → **200** `{ closing: <that row>, again: true }`, nothing recorded or sent;
- else cutoff = now; figures from `cashState(until = cutoff)`; insert row (2.3) with `created_at = cutoff` → **201** `{ closing }`.
After a new closing: History `closing.add` "Day closed" / "Counted ৳c, expected ৳e: matched | ৳|d| short | ৳d over". **After** the response is sent: Telegram `TG.dayClosed({sales, orders, profit, diff})` (sales/orders/profit = the dashboard's today figures) and, when `kc_rules.owner_phone` set, SMS `SMS.dayClosed` (Bangla one-liner with the same four figures) with tag `"day-closed"`; failures only logged.

### 3.15 `POST /admin/kc/counter/closing/:id` — correct the last closing (closing/[id]/route.ts:9)
Who: **owner only** (cashier → 403 "Only the owner can correct a closing."). Body `{ counted int 0..1e8, carried int 0..1e8, note trimmed ≤200 nullish }`. `retrieveCashClosing(id)` first (missing → expected Medusa not-found 404; not verified, see Open question 3). Only the newest row may be changed, else 400 "Only the most recent closing can be corrected". Update `{ counted, difference: counted − stored expected, carried: min(carried, counted), note: note || null }` (expected, opening, cutoff unchanged). Response `{ closing }`. History `closing.edit` "Cash closing corrected" / "Counted ৳a → ৳b; left in the drawer ৳c → ৳d".

### 3.16 `GET /admin/kc/counter/held` (held/route.ts:6)
Who: owner, cashier. The 50 oldest held sales (`created_at ASC`, take 50 — beyond 50 silently not listed): `{ held: [{ id, at: created_at epoch ms, ...data }] }` (so `lines`, `phone`, `discount`, `promo` at top level).

### 3.17 `POST /admin/kc/counter/held` (held/route.ts:12)
Who: owner, cashier. Body `HeldBody` (validators.ts:89): `lines` 1..100 of `{ variant_id string min 1, quantity int 1..999, …any other fields kept (passthrough) }`; `phone` string ≤20 default `""`; `discount` **string** ≤10 default `""`; `promo` `{ code ≤40, taka number }` nullish. Creates a row `{ data: body, created_by: actor id|null }`. Response **201** `{ id }`. No stock or price effect; prices inside `lines` are whatever the client sent.

### 3.18 `DELETE /admin/kc/counter/held/:id` (held/[id]/route.ts:5)
Who: owner, cashier. Deletes the row (Medusa service `deleteHeldSales`). Response `{ id, object: "held_sale", deleted: true }`. Taking a held sale back = client re-holds the current sale (if any lines), then DELETEs the taken one.

### 3.19 `GET /admin/kc/counter/offline` — catalogue for the counter PC (offline/route.ts:10)
Who: owner, cashier. Response (offline.ts:22):
`{ fetched_at: ISO, store: { name, address, phone, web }, tax: { on, name, included, number }, items: [{ variant_id, title, variant_title, barcode, sku, price, tax_rate, thumbnail }] }` — variants priced as in 3.4, **at most 5000 variants read (then unpublished removed): a larger catalogue is cut silently**. No stock figures.

### 3.20 `POST /admin/kc/counter/offline` — sync sales made offline (offline/route.ts:18)
Who: owner, cashier (the desktop app uses the admin session cookie). Body `OfflineSalesBody` (validators.ts:74): `sales` 1..50 of
`{ offline_id: uuid, receipt_no: ^OFF-[0-9-]{3,20}$, sold_at: ISO datetime, items: 1..100 of { variant_id, quantity int 1..999, unit_price number 0..1e7 }, discount: int 0..1e7 nullish, payment: cash|bkash|card, transaction_id: trimmed ≤40 nullish, payable: number 0..1e8 }`.
Response **200 always** (unless the body is invalid): `{ results: [...] }`, one per sale, in order, processed one after another:
- success `{ offline_id, order_id, display_id, total, status: "synced"|"already", notes: string[], overCap: bool }`;
- failure `{ offline_id, error: message }`.
Cap = cashier's `cashier_discount_max` or null (owner). Per synced sale: History `sale.offline` "Sale KC-n" / "Made offline as OFF-…; ৳total by <payment>[. notes]"; if `overCap`, Telegram `TG.offlineOverCap({receipt, order, note})`. Per failed sale: Telegram `TG.offlineRejected({receipt, payable, reason})` at most once per offline_id per 6 hours (in-memory map, pruned past 500 entries, lost on restart). Algorithm: R-O*.

### 3.21 `POST /admin/kc/counter/price` (price/route.ts:7)
Who: **owner only** (guard). Body `PriceBody`: `variant_id`; exactly one of `price` (int 1..1e7, "Enter a price") or `was` (int 1..1e7) — both or neither → 400 "Send the selling price or the old price". Effect R-P*. Response `{ ok: true }`. History `price.change` <product title> / "Selling price changed to ৳p" or "Old (crossed-out) price changed to ৳w".

### 3.22 `POST /admin/kc/counter/cost` (cost/route.ts:7)
Who: **owner only** (guard). Body `{ variant_id, cost: number 0..1e7 | null }` (decimals allowed). Variant missing → 404 "Product not found". Sets `variant.metadata.kc_cost = cost` (metadata merged by spreading the old object). Response `{ ok: true }`. History `cost.change` <title> / "Cost price ৳old → ৳new" ("nothing" for null).

### 3.23 `POST /admin/kc/counter/stock` (stock/route.ts:7)
Who: **owner only** (guard). Body `{ variant_id, quantity: int 0..100000 }`. `setStock` (counter-stock.ts:164): absolute shelf count under lock `stock:<variant>`; creates an inventory item (sku, title) and links it when the variant has none; first stock location (none → 404); creates or updates the level's `stocked_quantity = quantity`; sets `manage_inventory = true`, `allow_backorder = false`; bumps the catalogue version. Response `{ ok: true }`. History `stock.change` <title> / "Quantity <old or 'not counted'> → q".

### 3.24 `POST /admin/kc/counter/expiry` (expiry/route.ts:7)
Who: **owner only** (guard). Body `{ product_id, expiry: ^\d{4}-(0[1-9]|1[0-2])$ | null }`. Product missing → 404. `product.metadata = {...old, kc_expiry: expiry, kc_expiry_at: now ISO}` (counter-stock.ts:138; the stamp makes earlier purchase batches stop counting, batches.ts:23). Response `{ ok: true }`. History `expiry.change` <title> / "Expiry <old|none> → <new|none>".

### 3.25 Neighbour: `GET /admin/kc/print?doc=receipt&ids=<order ids>` (print/route.ts:7)
In `TILL`. doc ∈ invoice|slip|label|receipt (default invoice); ids comma list ≤100; none → 400 text; none found → 404 text; a cashier asking for any non-counter order → 403 text "This login can only print counter sales…". HTML, `Cache-Control: no-store`. Receipt content: R-PR*. (Owned by the print spec; listed because the till opens it after every sale.)

**Middleware on every till route:** `reportServerErrors` (middlewares.ts:53, lib/error-alerts.ts) reports any 5xx answer to the owner's Telegram (de-duplicated per kind+route, capped per hour); `auditNative` (activity.ts:109-111) skips `/admin/kc/*`, so the till's History lines are only the explicit `record()` calls listed per endpoint.

**Endpoint count: 24 method+path handlers in 17 route files** (+ the print neighbour).

---

## 4. Business rules

### Sale (S)
- **R-S1 Locks & idempotency** (counter-sale.ts:75-91). With a `sale_key` (trimmed, non-empty): lock `sale:<key>`; inside, `saleByKey` scans orders created in the last **6 hours** for `metadata.kc_sale_key === key` → return it as `already` (counter-sale.ts:94); else continue. If bKash is a method and a TrxID is given: lock `trx:<TRXID>` (nested inside the sale lock) around the whole sale, so the "is the ID used" check and the order creation are serialized. Invariants for the clone: one order per `sale_key` (within 6 h — a key reused after 6 h makes a new sale); one order per bKash TrxID among orders of the last 90 days. Locks are in-process (key-lock.ts:9: FIFO per key, failure does not block the next, key forgotten when idle). Rust: UNIQUE constraints (`sale_key`, `bkash_trx`) give the same answers; keep the 6 h / 90 d windows only if exact behaviour is wanted (see Open questions).
- **R-S2 Client key rule** (page.tsx:199-208): the admin till makes one key per distinct request body (`JSON.stringify` of items, payment, also, phone, transaction_id, discount, promo_code); same body → same key; any change → new key; reset after a finished sale.
- **R-S3 Phone** (counter-rules.ts:85; phone.ts): optional; Bangla digits mapped to ASCII first, non-digits removed, leading `880`/`88` stripped, 10 digits starting `1` get a `0`, must match `^01[3-9]\d{8}$`. Given but invalid → refuse.
- **R-S4 Credit needs a person** (counter-rules.ts:89): `due` as `payment` or `also.method` requires a valid phone.
- **R-S5 bKash TrxID** (counter-rules.ts:78, 91-93): trimmed, upper-cased, `^[A-Z0-9]{8,12}$`, required when bKash is `payment` or `also.method`, except offline sales. Stored as `kc_counter_trx` only when bKash is a method.
- **R-S6 TrxID uniqueness** (counter-sale.ts:106-111): refused (422) if any order created since Dhaka midnight 90 days ago has the same `kc_counter_trx` (online check only, not offline; edit-payment checks too, excluding itself).
- **R-S7 Customer link** (counter-sale.ts:117-119): a phone with an account puts the order on that customer; name from `input.name` or the account.
- **R-S8 Promo code** (counter-sale.ts:131): `promo_code.trim().toUpperCase()` applied at cart creation as Medusa promotion; unknown → 400. The till's only UI source of codes is the loyalty voucher (page.tsx:189), but any active promotion code works.
- **R-S9 Split payment** `splitPayment(total, main, also)` (finance.ts:97), computed on the **final order total** after completion:
  `second = also && also.method ≠ main ? round2(max(0, min(also.amount, total))) : 0`;
  `parts[main] = round2(total − second)` if that is > 0 **or** second is 0; `parts[also.method] = second` if > 0.
  So: `also` with the same method as main is ignored (whole total on main); `also.amount ≥ total` → `parts` has only the second method (main absent) while `kc_counter_payment` still says main; total 0 and no also → `{main: 0}`. Parts always sum to total. Admin client sends `also` only for cash: `also = { method: rest, amount: payable − received }` when received < payable (page.tsx:173-174).
- **R-S10 Order creation** (counter-sale.ts:101-155): region → checks → sales channel → shipping option (2.2) → customer lookup → create cart (items, promo, addresses, email, metadata) → discount adjustments (R-D) → add shipping method directly via the cart module (the option is hidden from the store API) → payment collection → payment session `pp_system_default` → complete cart (creates the order, reserves stock; fails on insufficient stock).
- **R-S11 Hand-over** (counter-sale.ts:161-167): read order; `parts = splitPayment(order.total, …)`; write `kc_counter_parts`; `shipWholeOrder` (fulfillment of every item with its full quantity, label `COUNTER-<display_id>`, shipment, no notification; orders.ts:65); re-read; `markDelivered` (orders.ts:89): every undelivered fulfillment marked delivered; every uncaptured payment captured (capture failure only logged); loyalty `awardForOrder` (failure only logged; backfill job retries).
- **R-S12 Partial failure** (counter-sale.ts:168-171): any error in R-S11 → response still 201 with `warning: "Sale saved, but it could not be marked as handed over: <msg>. Open the order to finish it."`, `parts` = `{}` if it failed before parts were computed. Never an error that invites a second sale.
- **R-S13 Stock** (counter-sale.ts:155, :81): counted products (`manage_inventory`, no backorder) go down by the quantities sold; uncounted ones sell without limit. Insufficient stock → 400 (R error 10).
- **R-S14 Credit value** (counter-sale.ts:164; orders.ts:95-101): a `due` part brings no money; Medusa still records the payment captured in full; the debt lives only in metadata (R-DU*).
- **R-S15 Not texted** (subscribers/order-sms.ts:19, order-telegram.ts:9, order-capi.ts:18): counter orders get no customer SMS, no owner Telegram "new order", no Meta CAPI purchase (subscribers check `isCounterOrder`).

### Discount (D)
- **R-D1** Whole taka, ≥ 0 (validator). 0/null → no discount step at all (counter-sale.ts:139).
- **R-D2 Line worth** (counter-sale.ts:141-146): per cart line `unit_price × quantity − Σ existing adjustment amounts` (so after a promo code). `worth = Σ line totals`.
- **R-D3 Checks** `planDiscount` (counter-rules.ts:109): any non-finite line → 500; `discount > worth` → 400; `maxPercent != null && discount > maxDiscount(worth, maxPercent)` → 400, where `maxDiscount = floor(worth × max(0, pct) / 100)` (finance.ts:109). Exactly the cap is allowed. Cap comes from the role on the server (sales/route.ts:9): cashier → `kc_rules.cashier_discount_max`; owner or no rule → none.
- **R-D4 Spread** `spreadDiscount(lineTotals, discount)` (finance.ts:125): `give = max(0, min(discount, Σ))`; for each line except the last `share = min(round2(left), round2(give × t / Σ))`, last line `round2(left)`; `left −= share`. Shares sum to `give` exactly. Zero shares are dropped.
- **R-D5 Adjustment shape**: `{ item_id, amount: share, code: "COUNTER", description: "Discount at the counter", is_tax_inclusive: line.is_tax_inclusive }`, added with the cart module's `addLineItemAdjustments` (no promotion record). With tax-inclusive shelf prices the discount is inside the tax: ৳15 off = customer pays ৳15 less (without the flag 15% VAT would make it ৳17.25).
- **R-D6 Stored**: `kc_counter_discount = input.discount`; the order's `discount_total` includes both promo and till discount; refunds and profit see the reduced line totals.
- **R-D7 Admin client** (page.tsx:153-170, payment-step.tsx:25): `off = min(total, max(0, floor(discount)))`; `voucher = min(total − off, promo.taka)`; client cap `maxOff = floor(total × limit / 100)` on the **pre-promo** shelf total (server uses post-promo worth — a cashier near the cap can pass the client and be refused by the server); shortcut buttons 5% and 10% (only those ≤ limit) fill `round(total × pct / 100)`; client tax per line on `net = line − (off+voucher) × line / total`, included `net×rate/(100+rate)` else `net×rate/100`, total round2; `payable = round2(total − off − voucher + (tax on & not included ? tax : 0))`; cash quick amounts = `[payable, ceil(payable/100)×100, ceil(/500)×500, ceil(/1000)×1000]` unique, > 0, first 4; change = round2(received − payable).

### Tax (T)
- **R-T1** (counter-sale.ts:291-295; print.ts:193) The order's tax is Medusa's (tax region default rate, product rate `kc-product-<id>`, tax-inclusive price preference), computed per line on the adjusted amount. The till only shows it (`tax` in GET /sales). Receipt shows `tax_total` when non-zero.

### Returns (R)
- **R-R1 Who can be returned** (counter-returns.ts:32-38, :95): any non-cancelled order found by receipt code, not only counter sales; no age or amount limit; cashiers may do it (CLAUDE.md "still open").
- **R-R2 Returnable** (counter-returns.ts:58, :67) = `delivered_quantity − (return_requested + return_received)`, ≥ 0.
- **R-R3 Refund per line** `lineRefund(lineTotal, remaining, q) = round2(lineTotal × min(q, remaining) / remaining)` (0 if remaining or q ≤ 0) (finance.ts:52); `lineTotal = item.total` as Medusa reports it now, `remaining = quantity − already returned`. Designed so several partial returns add to exactly what was paid.
- **R-R4 Refund total** `refundTotal = round2(max(0, min(Σ lineRefund, paid − alreadyRefunded)))` (finance.ts:58); `paid` = captured payment amounts; refunded = Σ refunds on them.
- **R-R5 Refund by `due`** (counter-returns.ts:106, :124-135; counter-rules.ts:36) only when `amount ≤ due_left`; it lowers what is owed (dueLeftOn subtracts returns with `by: "due"`); no money moves but Medusa still records a refund on the payment.
- **R-R6 Refund method is free** (validators.ts:33; counter-returns.ts:143): `refund_by` need not match how the sale was paid (a card sale can be refunded in cash; it then lowers the drawer).
- **R-R7 Points back** (loyalty.ts:132-155): if loyalty on, phone (`kc_phone` or shipping phone) valid and amount > 0: under lock `loyalty:<phone>`, `earned` = Σ `earn` rows of this phone+order, `reversed` = −Σ negative `adjust` rows of this phone+order, `points = max(0, min(floor(amount / earn_per_taka), earned − reversed))`; if > 0 write `{ kind adjust, points: −points, order_id, note: "Return on KC-<display_id>", actor: staff user id }`. Never more than earned, never twice. Note `pointsFor(refund)` floors the refund alone, not the cumulative refunds (two ৳150 refunds on a ৳300 sale take back 1+1 = 2 points, not 3).
- **R-R8 Stock back** (counter-returns.ts:117-120): Medusa's receive step restocks counted products at the first stock location.
- **R-R9** (counter-returns.ts:84) Lock `return:<order_id>`: invariant: total refunded never exceeds paid; `kc_returns` appends are not lost.

### Dues / credit (DU)
- **R-DU1 Owed on a sale** `dueLeftOn` (counter-rules.ts:34) = `dueLeft(parts.due, Σ kc_due_paid.amount, Σ kc_returns[by=due].amount)` = `round2(max(0, due − collected − returnedByDue))` (finance.ts:106).
- **R-DU2 Customer key** (counter-sale.ts:224, :230) = phone (see 3.9). Collection order: oldest sale first (listDues reads ASC).
- **R-DU3** (counter-sale.ts:248) Global lock `dues`: invariant: Σ collected ≤ owed; no lost append.
- **R-DU4** (counter-sale.ts:288; cashup.ts:29) A collection is money in under its method today (GET /sales `taken`, `collected`) and, for cash, in the drawer.

### Cash closing (C)
- **R-C1 Window** (cashup.ts:16-19): `since` = `created_at` of the newest closing, or Dhaka midnight today when there is none; `until` = cutoff (POST) or open (GET).
- **R-C2 Figures** (cashup.ts:20-33):
  - cash sales = Σ `partsOf(o, paid).cash` over orders with `created_at ∈ [since, until)`, counter, not cancelled, cash part > 0 (payment amounts, not `order.total`, which drops after returns); round2;
  - cash collected = Σ `kc_due_paid[by=cash].amount` with `at ∈ [since, until)` over orders `updated_at ≥ since`; round2;
  - cash refunds = Σ `kc_returns[by=cash].amount` likewise; round2 (any order, website ones included);
  - opening = `Number(last.carried)` or 0;
  - `expected = Math.round(opening + cashSales + collected − refunds)` (finance.ts:112) from the round2 values.
- **R-C3 Saved row** (cashup.ts:54-59): `day = dhakaDay(cutoff)`, `opening = round(opening)`, `cash_sales = round(cashSales + collected)`, `cash_refunds = round(refunds)`, `expected` as above, `counted`, `difference = counted − expected`, `carried = min(carried, counted)`, `note || null`, `closed_by = staff id || null`, `created_at = cutoff`.
- **R-C4 Clean cutoff** (cashup.ts:52-58): the cutoff is taken before the figures; only events before it count; the next window starts at it, so nothing is counted twice or missed (the time stamp of the row is the cutoff, not insert time).
- **R-C5** (cashup.ts:48) Global lock `cash-closing`: one closing computed at a time.
- **R-C6 Same press again** `sameClosingAgain` (cashup.ts:65): newest closing created < 60,000 ms ago AND `counted` equal AND `carried` equal to `min(input.carried, input.counted)` AND `closed_by` equal (null-safe) → return it, `again: true`, 200.
- **R-C7 Edit** (cashup.ts:72-76) only the newest; `difference = counted − stored expected`; `carried` capped; changes the next window's opening (the next closing reads `last.carried`).
- **R-C8 Day** = Dhaka (UTC+6, no DST): `dhakaMidnight(n)` and `dhakaDay` (dates.ts:4, 9).
- **R-C9** Change to hand back `changeDue = round2(received − total)` (finance.ts:118; used by the client).

### Offline (O)
- **R-O1 Never refused for a money/limit reason, never booked twice.** Lock `offline:<offline_id>`, then `alreadySynced`: an order created in the last 90 Dhaka days with `kc_offline.id === offline_id` → `already` (offline.ts:48, 131). A sale synced more than 90 days after its first sync would be booked again.
- **R-O2 Refusal before any change** (offline.ts:138-139): price every variant now (published only); any missing → plain Error "A product on this sale is no longer in the shop's catalogue. Ring it up by hand and remove it from the offline list." → result `error`.
- **R-O3 Booked at today's prices, total = money taken** `planOfflineDiscount` (offline.ts:82): `worthNow = Σ priceNow × q`; `worthCharged = Σ unit_price × q − (discount || 0)`; `discount = max(0, Math.round(worthNow − worthCharged))`; note when `worthCharged > worthNow`: "The price went down while the till was offline: ৳x more was taken than this order shows." (x not rounded).
- **R-O4 Oversell lift** (offline.ts:61, 96): for each counted, no-backorder variant on the sale: `stocked = Σ levels stocked`, `available = stocked − Σ reserved`, `wanted = Σ quantities of that variant`; if `wanted > available`, `changeStock(+ (wanted − available))` (applied to the shelf as it is now) and note "<title>: n more sold than the shelf count showed. Recount it." The lift happens **before** `sellAtCounter` and is not undone if the sale then fails.
- **R-O5 Cap reported, not enforced** `overDiscountCap(d, worthNow, cap)` (offline.ts:125): false if cap null, worth ≤ 0 or d ≤ 0; else `(d / worthNow) × 100 > cap + 0.0001`. Adds note "A discount of ৳d on ৳w is more than the p% this login may give."; Telegram to owner.
- **R-O6 Booking** (offline.ts:148-153): `sellAtCounter({ items (no prices), payment, transaction_id || null, discount || null }, staff, { offline: { id, receipt, sold_at, charged: payable } })`: no `sale_key`, no phone (walk-in), no promo, no `also`, no `due`, **no discount cap** (limits has no `discount_max_percent`), bKash TrxID not required and **not checked for reuse**, but a non-empty TrxID is still stored and still takes the `trx:` lock; it then blocks a later online sale with the same ID (R-S6).
- **R-O7 Notes** collected: oversell notes, price-down note, cap note, `warning` from the sale, and "The receipt said ৳payable; the order came to ৳total. Check the tax settings." when `|total − payable| > 0.009` and `worthCharged ≤ worthNow`.
- **R-O8 Day booked**: the order's `created_at` is the sync time; `kc_offline.sold_at` keeps the real time. The drawer/closing counts it in the window it syncs in.
- **R-O9 Desktop contract** (desktop/main.js): every 20 s `GET /health` (6 s timeout); online when ok or fewer than 2 misses in a row; when ok, send pending sales (one send at a time; `pickBatch` 20: fresh sales oldest first, then the ones with an `error` — till-queue.js:10) to `POST /admin/kc/counter/offline` (20 s timeout); a result with `order_id` removes the sale from `pending` into `sent`; a result with `error` stores it on the sale (retried later at the back); 401 → "Sign in on the full till to send them."; other non-2xx → keep all. Catalogue refreshed when older than 5 minutes. Receipt number `OFF-yymmdd-hhmm-n` (local time, `n` = per-PC counter `next`). The server must answer per sale with `offline_id` echoed.
- **R-O10 Offline till sums** `desktop/till-math.js:10`: `items = Σ price × q`; `off = min(items, max(0, floor(discount)))`; tax (when on) = round2 of Σ per line of `net = line − off × line / items` (`line` if items 0) times `rate/(100+rate)` (included) or `rate/100`; `payable = round2(items − off + (on && !included ? tax : 0))`. Must agree with the server: discount and payable exactly when tax is off or included; tax within 5 paisa (till-math-drift spec). The offline page refuses a discount that is not a whole number, negative or above items, and cash received below payable (till.html:164-169). Payment methods offline: cash, bKash, card only.

### Catalogue, prices, stock (P)
- **R-P1 Exact code wins** (counter-catalogue.ts:67-70) over name search; codes match `barcode`, `ean`, `upc` or `sku` exactly (case-sensitive, trimmed).
- **R-P2 Name search shows 8**, asks for 9 to say `more` (counter-catalogue.ts:22-25, 73).
- **R-P3 setPrice** (counter-stock.ts:81): read the variant's calculated price for the region. If the calculated price comes from a price list (`price_list_id`) it is the "sale" price. If that list is an automatic sale (`saleListIds`, lib/sales.ts), look for the variant's own non-automatic sale price (`regularPrices`); use it as the sale price or none. No sale price → update the **base** price: id = `original_price.id` when in an automatic sale, else `calculated_price.id || original_price.id`, to `amount`. Sale price → update that price-list price to `amount`, and if `amount > original_amount` also lift the base price to `amount`. In an automatic sale, recompute that sale's prices for the variant (`refreshSalesFor`). Bump catalogue version. Not found → 404; no region → 404.
- **R-P4 setOldPrice** (counter-stock.ts:118): needs a price-list price and a base price, else 400 "This product has no old price to change"; in an automatic sale with no own sale price → 400 "…change its selling price instead"; `amount ≤ calculated_amount` → 400 "The old price must be higher than the selling price (৳x)"; set the base price to `amount`; bump.
- **R-P5 setStock** absolute (3.23); `changeStock` (counter-stock.ts:210, used by offline lift): relative under `stock:<variant>`; no level → create counted at `max(0, delta)`; else `adjustInventory(delta)` (optionally floored at 0); turns tracking on; returns before/after.
- **R-P6 Stock status** (counter-rules.ts:40; counter-stock.ts:31; used by Inventory): `LOW_STOCK = 5`; `uncounted` (not managed) / `out` (available ≤ 0) / `low` (≤ 5) / `in`.
- **R-P7 Expiry** `validExpiry` `^\d{4}-(0[1-9]|1[0-2])$`; good until the last day of the month; `daysToExpiry`, `expiryState` (expired < 0, soon ≤ 90 days, ok) (expiry.ts:5-21).
- **R-P8 Barcode** (counter-stock.ts:149-154) belongs to one variant (checked by the app, not the DB).

### Receipt (PR) — `doc=receipt` (print.ts:174)
- **R-PR1** (print.ts:174-195) 80 mm page: shop name, address, phone, tax number line (`<tax name> no. <number>` from the Tax settings, else `BIN <STORE_BIN>`), "Receipt KC-<display_id>" with date-time in Asia/Dhaka (en-GB), the customer name + phone unless the name is "Walk-in customer", one row per line "qty × unit price" and `unit_price × quantity`, Items = `item_subtotal ?? subtotal`, Discount (−`discount_total`) when non-zero, tax (`tax_total`, labelled "<name> (included in the prices)" when included) when non-zero, "Returned, money given back" (−Σ kc_returns.amount, including `due` returns) when any, Total (or "Total after returns") = `order.total`.
- **R-PR2 Paid rows** (print.ts:177-182, :197): when parts has more than one method, or its first is `due`: one row per part (labels Cash, bKash, Card, "On credit (due)"); else one "Paid by <method>" row (from `kc_counter_payment`, else the provider name, else Cash). bKash TrxID row when set.
- **R-PR3** Code 128 (set B) barcode and QR of `KC<display_id>` (barcode.ts:8, 37: QR error correction M, 4-module quiet zone); a footer asking to keep the receipt for returns. The offline receipt (desktop) has no barcode; returns use its `OFF-…` number.

---

## 5. Background jobs and event handlers
- None owned by the till. Relied on:
  - `order.placed` → `subscribers/order-cost.ts`: copies each variant's `kc_cost` into `order_line_item.metadata.kc_cost` (counter sales included; never throws).
  - `order.placed` → order SMS / owner Telegram / Meta CAPI: skip counter orders.
  - catalogue-version subscriber bumps on `order.placed`, inventory changes (fast catalogue cache; see catalogue spec).
  - job `kc-loyalty-backfill` (`*/30 * * * *`, jobs/loyalty-backfill.ts:16): awards points for completed orders without an `earn` row (counter sales whose award failed at hand-over).
- Fire-and-forget after the closing response: Telegram + SMS to the owner (3.14).
- Desktop app timer: 20 s tick (R-O9).

## 6. Outside services
- **Telegram** (owner chat; `tellOwner`, never throws; logged when not configured): `TG.dayClosed`, `TG.offlineOverCap`, `TG.offlineRejected` (telegram.ts:96, 104, 155); plus the generic 5xx alert from `reportServerErrors` for any till route that answers 5xx.
- **SMS gateway** (`sendSms(container, owner_phone, SMS.dayClosed(...), "day-closed")`; sms-texts.ts:20): only when `kc_rules.owner_phone` is set; logged in dev.
- No payment gateway: bKash at the till is a TrxID typed from the customer's phone; no server-to-server check. Card is just a label.
- Printers: browser print / desktop silent print of `/admin/kc/print?doc=receipt` (desktop catches `window.open` of print URLs, main.js:38-44).

## 7. Medusa behaviour the clone must reimplement
| behaviour | used at | what it must do |
|---|---|---|
| `createCartWorkflow` with items, promo_codes, addresses, metadata | counter-sale.ts:120 | price lines for the region (price lists, sale prices, tax-inclusive flag), validate & apply promo codes (unknown → 400 "The promotion code X is invalid"; get-promotion-codes-to-apply.js:64), copy metadata to the order |
| Promotion engine | voucher, promo_code | fixed amount across items, tax-inclusive, usage `limit 1` (a used voucher must be refused on the next order), percentage codes leave paisa |
| `cart.addLineItemAdjustments` | counter-sale.ts:147 | add raw adjustments (code `COUNTER`) that survive to the order. Trap: Medusa's own promotion refresh collects adjustment codes; a clone that re-applies promotions must not treat `COUNTER` as a promotion code or drop it |
| `cart.addShippingMethods` | counter-sale.ts:151 | add the ৳0 method bypassing store-visibility rules |
| payment collection + session `pp_system_default` | counter-sale.ts:152-154 | a "system" (manual) payment authorized at completion, amount = order total |
| `completeCartWorkflow` | counter-sale.ts:155 | create the order with display_id (sequence), totals (`item_subtotal`, `discount_total`, `tax_total`, `total`, `item_total`), line totals, reserve inventory for counted variants, fail with "required inventory" when short; run the validate hook; emit `order.placed` |
| `createOrderFulfillmentWorkflow` + `createOrderShipmentWorkflow` | orders.ts:65 | take stock off the shelf (stocked and reserved down), record shipment |
| `markOrderFulfillmentAsDeliveredWorkflow` | orders.ts:93 | set the fulfillment's delivered_at. Whether and when the order's `status` becomes `completed` is not verified (the workflow file has no `completed`); the loyalty backfill filters on `status: "completed"` (loyalty.ts:166-169), see Open question 13 |
| `capturePaymentWorkflow` | orders.ts:98 | capture → `captured_at` set; the payment amount is "money taken" for the drawer fallback |
| Return workflows (`beginReturnOrder`, `requestItemReturn`, `confirmReturnRequest`, `beginReceiveReturn`, `receiveItemReturnRequest`, `confirmReturnReceive`) | counter-returns.ts:113-120 | per-line `detail.return_requested_quantity` / `return_received_quantity`, restock counted products at the location, lower `order.total` (the receipt's "Total after returns" and cashup.ts:24 rely on it); whether `items.total` drops to the remaining pieces is unverified (Open question 2) |
| `refundPaymentWorkflow` | counter-returns.ts:133 | refund record on a captured payment, amount ≤ captured − refunded |
| Inventory: levels, `adjustInventory`, `available_quantity` = stocked − reserved, inventory item ↔ variant link, `required_quantity` | counter-stock.ts, counter-catalogue.ts | as named |
| Pricing `calculated_price` (calculated_amount, original_amount, price_list_id, price ids), `updateProductVariantsWorkflow` prices, `updatePriceListPrices` | counter-stock.ts:81-135 | as named |
| Product free-text search `q` | counter-catalogue.ts:73 | Medusa searches title and other product text; the clone needs an equivalent (at least title, case-insensitive substring) |
| Shipping option create with rules `enabled_in_store=false` | counter-sale.ts:25 | hidden option |
| Order line `metadata` update | order-cost.ts | per-line cost snapshot |
| Display id | everywhere | sequential integer per order; receipts `KC<n>` |

## 8. Edge cases and past bugs the clone must not reintroduce
1. **Lost answer → second sale**: a repeat Confirm made a second order (stock and cash twice). Fixed by `sale_key` (#328). Two requests with one key at the same moment must make one order (e2e till-safety).
2. **One TrxID booked twice**: two tills both passed the check. Needs serialization/UNIQUE (#328).
3. **Closing gap**: figures read, then row inserted with its own "now" → a sale between was in neither closing. Cutoff first, row stamped with the cutoff (#328).
4. **Closing pressed twice** → two closings and two owner messages. Same-press guard (60 s, same count/carry/login).
5. **Offline sale booked twice**: the 20 s timer, a new sale and a retry sent the same sale together; the "already synced" check must be inside the per-sale serialization. Also the desktop sends one batch at a time.
6. **Offline shelf lifted again and again** when a sale was refused after lifting: refusal checks first (product missing). (A refusal *inside* `sellAtCounter` after the lift can still leave one lift; it does not repeat because the next try finds enough stock.)
7. **Offline lookback was 30 days**: a PC back online after a month re-sent old sales as new. Now 90 days.
8. **Twenty refused offline sales at the head blocked every later sale**: refused ones go to the back (till-queue).
9. **Damaged queue file read as empty → next save wiped sales**: keep `.bak`, move aside `.damaged`, report.
10. **Two returns at once** each passed "not more than paid" and one `kc_returns` append was lost: per-order serialization.
11. **Two dues collections at once** lost one `kc_due_paid` append (money taken, not recorded): global serialization, re-read inside.
12. **Stock read-then-write** overwrote sales (purchases/write-offs/offline lift): relative changes only (`changeStock`).
13. **Discount without the tax-inclusive flag** took ৳17.25 off for ৳15 at 15% VAT.
14. **Voucher without `is_tax_inclusive`** took ৳625.60 off a ৳544 voucher.
15. **Points**: two redeems at once spent the balance twice (balance −800); per-phone serialization. A return used to leave the points with the customer; now reversed proportionally, never more than earned.
16. **Failed role lookup became owner** for 30 s; now cashier, not cached. **Removed login kept the till**; now 401.
17. **Cashier read the shop's secrets** via the store record; scrub `kc_couriers`, `kc_meta`, `kc_rules`.
18. **Cashier printed website orders** (customer name/phone/address): print refuses non-counter orders for cashiers.
19. **Name search stopped silently at 8** (a cashier could not find the 9th); now `more`. **No region answered "No product found"**; now 404.
20. **Order totals vs payment**: the drawer uses payment amounts / `kc_counter_parts`, not `order.total` (it drops after a return).
21. **Paisa**: a percentage promo can leave paisa (3 × ৳195 less 7% = ৳544.05); books keep paisa, only the drawer rounds.
22. **Dues list used to stop at 20,000 orders** and dropped the newest credit sales; read every order.
23. **Current quirks to keep or decide** (not fixed): repeat with `sale_key` writes History lines again; `refunds` may carry a `due` key; returns allowed on website orders and by any method; `kc_returns` written even when the refund failed; Medusa refund recorded for `due` returns; offline sales booked on sync day; offline catalogue cut at 5000; held list cut at 50; customer order count capped at 200; `counterCustomer` scans every order for dues; edit-payment has no TrxID lock; a cart is left behind when a sale is refused after cart creation; points reversal floors each refund separately.

## 9. Tests to port (one line each)
Unit (backend/src/lib/__tests__):
- counter-rules: only `kc_channel=counter` is a counter sale; `partsOf` new split vs old single method; `dueLeftOn` = credit − collected − returns by due, ≥ 0.
- counter-rules `checkSale`: plain cash, no customer OK; phone normalized / invalid refused; credit needs a number (main or second method); bKash TrxID upper-cased, 8–12 A-Z0-9 only; offline exempt.
- counter-rules `findUsedTrx`: finds the order with the ID; ignores the order being edited.
- counter-rules `planDiscount`: shares by value sum exactly; carries `is_tax_inclusive` per line; refuses discount > sale; cashier cap enforced, owner none; refuses non-finite line totals.
- counter-rules: `costOf` reads only a valid number; `receiptNumber` reads KC-209, kc209, #581, 581.
- counter-search `firstOf`: 8 shown; <8 all; exactly 8 no more; 9th means more; empty.
- offline `planOversell`: fits → nothing; lifts by shortfall counting reserved, with note; sums same product over lines; ignores untracked/backorder; copes with no level.
- offline `planOfflineDiscount`: unchanged prices → exact; cashier discount + raised price → one discount; price down → note how much more was taken; missing product reported; whole taka.
- till-safety `sameClosingAgain`: same within a minute with same count/carry/login; differs otherwise or after a minute; carry capped at count.
- till-safety `overDiscountCap`: no cap / no discount / nothing sold → false; only above the percent.
- till-safety `saleByKey`: returns the keyed order flagged `already`; null when none.
- till-safety / roles `scrubStoreForCashier`: removes the three keys, keeps the rest, handles lists, does not mutate.
- roles `cashierGuard`: owner everywhere; cashier till + print; cashier read-only shell; cashier 403 elsewhere; look-alike paths refused; customers/anonymous untouched; failed lookup = cashier, not remembered; removed login 401 everywhere.
- finance: refunds (paid price, uneven division adds up, paisa kept, nothing for nothing, capped by paid − refunded); drawer (expected, whole taka with paisa sales, change); spreadDiscount (exact sum, none for none, never more than sale); splitPayment (second part + rest, single method, second capped at total, parts sum); dueLeft; maxDiscount floor; taxPart included / on top / none.
- till-math-drift: 3000 random sales — discount and items equal; payable equal to the paisa (tax off or included); tax within 5 paisa; discount cut to sale, never negative, fractions dropped; tax on top raises payable by the tax.
- till-queue `pickBatch`: fresh oldest first; refused at the back still retried; empty; `readQueue`: main; none → new; missing main → backup silently; damaged main → backup with a message; damaged and no backup → loud; wrong shape = damaged.
- key-lock: serial per key in order; other keys not held; failure isolated; two quick stock changes add up; key forgotten.
- loyalty-reverse `pointsToReverse` and `reversePointsForReturn`: refunded share, never more than earned, never twice, nothing when off / no phone / no refund.
- expiry: last day of month; expired / soon (90 d) / ok; valid formats; `batchesLeft` oldest sold first, base date for the rest.
E2E (e2e/tests/admin):
- shop-books: cash sale: total, parts `{cash}`, no warning, stock −2, drawer +total.
- shop-books: split cash + bKash ৳50 with ৳20 discount: total = price − 20, parts exact, bKash summary +50, drawer cash +rest.
- shop-books: credit without phone → 400; credit sale parts `{due}`; owed; collect ৳150 cash (drawer collected +150, still_owed); return 1 by due (refunded = price, owed down); collect rest by bKash → 0.
- shop-books: cash return: refunded = price, stock +1, drawer refunds +price, returnable down by 1.
- shop-books: offline sale at lower unit price with ৳15 discount: synced, total = payable; resent → `already` same order; stock −2 once; drawer +payable; return lookup by `OFF-…` finds it.
- shop-books: History contains `sale.discount`, `sale.offline`, `sale.credit`, `due.collect`, `sale.return`, `cost.change` (plus other domains' kinds).
- till-safety: same key twice → same order, `already`, stock once; two concurrent same key → one order; different keys → two sales; one TrxID from two concurrent requests → one 2xx, one ≥400; closing pressed twice → same closing id.
- sales-and-couriers: an automatic sale's price shows at the till (`/counter/items`); a new selling price on Inventory (`/counter/price`) carries the sale along.

## 10. Open questions
1. Keep the exact windows (sale_key 6 h, TrxID 90 days, offline id 90 days, offline receipt lookup 120 days) or make the clone's UNIQUE constraints permanent? Permanent is stricter (a TrxID can never be reused; old offline sales never re-booked).
2. `items.total` after a partial return: the refund formula assumes Medusa lowers a line's `total` to the pieces not yet returned (`line_total` over `remaining`). Not verified in Medusa's source here; e2e only covers one partial return per line. The clone must define line "paid for the remaining pieces" explicitly.
3. Does `deleteHeldSales` on a missing id throw, and does `retrieveCashClosing` on a missing id answer 404? The held route's comment says deleting one already gone is fine; neither verified.
4. Used loyalty voucher (`limit 1`) on a second sale: Medusa refuses at cart creation or at completion, with what message/status? Not verified.
5. Should the repeat (`already`) write History again? Should returns be restricted to counter orders / to the original method / by age and amount for cashiers (owner decision pending per CLAUDE.md)?
6. Offline sales: book on `sold_at` day (affects the drawer window and daily figures) or sync day (today)?
7. Offline bKash: should the TrxID be format-checked and reuse-reported (not refused)?
8. Points reversal floors each refund separately (see R-R7): intended?
9. A `due` return records a Medusa refund on a payment that was never really received: keep that accounting, or model credit as an unpaid amount?
10. `cash_sales` column includes dues collected; the clone's schema should probably store them separately while keeping the API figure.
11. Offline catalogue cap (5000) and held list cap (50): keep or remove?
12. The till's client cap uses the pre-promo total while the server uses post-promo worth: align?
13. When does a counter order's Medusa `status` become `completed` (after `markDelivered`)? The loyalty backfill and any "completed" filter depend on it; the clone needs an explicit order state for a handed-over counter sale.
