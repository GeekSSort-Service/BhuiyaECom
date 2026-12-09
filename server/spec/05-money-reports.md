# 05 — Money and reports: the shop's books

Status: first full version, 29 Nov 2026. Source of truth is the code; paths are relative to `backend/src/` unless they start with `storefront/` or `node_modules/`.

## 1. Scope

This file covers:
- every money formula (`lib/finance.ts`)
- gross profit and the line cost snapshot
- the admin dashboard (`GET /admin/kc/dashboard`)
- the month books (Excel workbook and CSV)
- the tax report
- expenses
- ads attribution (cookie, then cart, then order)
- the Ads report and the Meta Marketing API connection
- the Meta Conversions API purchase event
- the owner's morning Telegram summary

**Files read**
- `lib/`: `finance.ts`, `profit.ts`, `dashboard.ts`, `report.ts`, `report-books.ts`, `report-xlsx.ts`, `tax-report.ts`, `ads.ts`, `meta-ads.ts`, `taka.ts`, `dates.ts`, `read-all.ts`, `order-feed.ts`, `counter-rules.ts` (parts), `counter-sale.ts` (`movesSince`, `listDues`), `cashup.ts` (`cashState`), `writeoffs.ts` (`listWriteOffs`), `expiry.ts`, `batches.ts`, `order-lifecycle.ts` (`stageOf`), `tax.ts` (`getTax`), `order-meta.ts`, `courier-settings.ts` (`seal` / `open`), `store-meta.ts`, `activity.ts` (`record`, `tk`, `auditNative`), `telegram.ts` (`tellOwner`, `TG.morning`), `roles.ts` (`cashierGuard`), `orders.ts` (`getOrder`, `orderPhone`), `couriers.ts` / `carrybee.ts` (the status words), `cart-guard.ts`
- `subscribers/order-capi.ts`, `subscribers/order-cost.ts`, `jobs/owner-morning.ts`
- `modules/kc/models/{expense,purchase,write-off}.ts` and the `kc_expense` migration
- the routes listed in section 3, and `api/middlewares.ts`
- the admin screens' data: `admin/routes/dashboard/{types.ts,hooks.ts,page.tsx}`, and the calls made by `admin/routes/{ads,expenses}/page.tsx`
- `storefront/src/modules/layout/components/attribution/index.tsx` and `storefront/src/lib/data/checkout.ts` (`savedAttribution`)
- the specs: `finance`, `ads`, `meta-ads`, `report-xlsx`, `read-all`, `order-feed`, `expiry` and `telegram` unit specs, and the e2e specs `admin/dashboard`, `admin/shop-books` and `admin/attribution`
- Medusa's own total helpers: `node_modules/@medusajs/utils/dist/totals/{line-item,cart}/index.js` (Medusa 2.22.2)

**Branding.** The code prints the shop's brand name in the CSV first row, the download file names, the workbook title, the workbook creator and the first sheet's title. This spec writes `<shop>` for it. It must be configurable in the clone.

---

## 2. Data

### 2.1 Medusa order (read only here, except through the `order-cost` subscriber)

| Field | Type (as returned) | Used by |
|---|---|---|
| `id`, `display_id`, `created_at`, `updated_at` | text, int, timestamptz | everywhere; `updated_at` is used by `movesSince` (`lib/counter-sale.ts:203`) |
| `status` | `"pending" \| "completed" \| "canceled" \| …` | `countsAsSale`, `orderRates`, `stageOf`; `readOldOpenOrders` filters `status="pending"` |
| `total` | decimal taka. Medusa BigNumber, not rounded; the current total after received returns (§7) | sales sums, COD unpaid, ads, tax-report `sales`, CAPI `value` |
| `tax_total` | decimal (items and shipping tax) | tax collected (report and tax report) |
| `items[]` | `id`, `variant_id`, `product_id`, `product_title`, `title`, `thumbnail`, `quantity`, `unit_price`, `total`, `tax_total`, `detail.return_requested_quantity`, `detail.return_received_quantity` | profit, best sellers, not-selling |
| `payment_collections[].payments[]` | `amount`, `captured_at` | COD unpaid (no captured payment), counter money by method (`paidOn`) |
| `shipping_address.phone` / `first_name` / `last_name` | text | dues list; CAPI hashed phone |

`metadata` keys read (typed in `lib/order-meta.ts:27-58`):

| Key | Type | Written by | Read here for |
|---|---|---|---|
| `kc_confirmation` | `pending\|confirmed\|cancelled` | order desk / customer confirm | `countsAsSale` (`finance.ts:32`), `orderRates`, `stageOf` |
| `kc_courier.status` | `booked\|in_transit\|delivered\|cancelled` ("returned" is accepted by `stageOf`, but no courier code writes it; a returned parcel is written as `"cancelled"`: `carrybee.ts:49`, `couriers.ts:218,224`) | courier flows | `countsAsSale`, `orderRates`, `stageOf` |
| `kc_channel` | `"counter"` | till | `isCounterOrder` (`counter-rules.ts:22`) |
| `kc_counter_parts` | `Record<method, number>` (method: cash, bkash, card, due) | till (`splitPayment`) | `partsOf` (`counter-rules.ts:28`), dues |
| `kc_counter_payment` | `cash\|bkash\|card\|due` | till (older sales) | the `partsOf` fallback `{[payment or "cash"]: paid}` |
| `kc_due_paid[]` | `{at ISO, amount, by: cash\|bkash\|card, staff}` | dues collection | `movesSince.collected`, `dueLeftOn` |
| `kc_returns[]` | `{at ISO, amount, by: cash\|bkash\|card\|due, staff, note, items}` | till returns | `movesSince.refunds`, `dueLeftOn` (`by="due"`) |
| `kc_attr` | `{utm_source?, utm_medium?, utm_campaign?, utm_content?, fbclid?, gclid?, ref?}` or null | checkout (from the cookie, §2.6) | `channelOf` |
| `kc_phone` | `01XXXXXXXXX` | checkout / till | dues grouping |

### 2.2 Order line item (`order_line_item` entity)
- `metadata.kc_cost` is a number: the cost per piece at the moment of sale.
- It is written once by `subscribers/order-cost.ts:10-23` on `order.placed`, for every line whose variant has a valid cost.
- It is merged into the existing line metadata, and never throws.
- It must be read from the `order_line_item` entity, not from `order.items.metadata`, which is the versioned order-item metadata (`lib/profit.ts:10-14`).

### 2.3 Variant and product
- **Variant:**
  - `metadata.kc_cost` is the cost price. It is valid only when it is present, not `""`, finite and ≥ 0; otherwise null (`costOf`, `counter-rules.ts:52-55`).
  - Also read: `manage_inventory`, `allow_backorder`, `product.{id,title,thumbnail,status}`, `inventory_items[].required_quantity`, `inventory_items[].inventory.location_levels[].{available_quantity,stocked_quantity}`.
- **Product:**
  - `status`, `title`, `thumbnail`.
  - `metadata.kc_expiry` (`YYYY-MM`) and `metadata.kc_expiry_at` (an ISO time when the expiry was typed by hand).
  - `variants[]` as above.

### 2.4 Shop tables (module `kc`)

**`kc_expense`** (`modules/kc/models/expense.ts`; migration `Migration20261004150629`):

| Column | Type | Notes |
|---|---|---|
| `id` | text, prefix `exp` | primary key |
| `spent_on` | text `YYYY-MM-DD` (a Dhaka day) | indexed (`WHERE deleted_at IS NULL`) |
| `category` | text | one of `rent, salaries, ads, courier, packaging, utilities, payment_fees, stock_purchase_other, other` (`api/admin/kc/expenses/validators.ts:3`) |
| `amount` | integer, whole taka | 1..100,000,000 |
| `note` | text, nullable | ≤ 200 chars, trimmed |
| `created_by` | text, nullable | admin `actor_id` at create |
| `created_at`, `updated_at`, `deleted_at` | timestamptz | Medusa standard |

**Also read** (owned by other specs):
- **`kc_purchase`**: `supplier`, `bought_on` (`YYYY-MM-DD`), `invoice_no`, `items` json `[{variant_id, title, quantity, cost, expiry?}]`, `total` (int), `paid` (int), `tax` (float, already inside `total`), `created_at`.
- **`kc_writeoff`**: `variant_id`, `title`, `quantity`, `cost` (float or null), `reason`, `day` (`YYYY-MM-DD`), `created_at`.
- **`kc_cash_closing`**: `created_at`, `carried`.
- **`kc_support_ticket`**: `status`, `due_at`.
- **`kc_review`**: `status`.

**Written:**
- **`kc_activity`**: `{actor, kind, title ≤200, detail ≤300}` (`lib/activity.ts:24-31`), for `expense.edit`, `expense.delete` and `meta.edit`.

### 2.5 Store settings (`store.metadata`)
- **`kc_meta`**: `{ token?: "enc:<base64url(iv12‖tag16‖ciphertext)>", account?: digits, rate?: number>0 }` (`lib/meta-ads.ts:44`).
  - It is sealed with AES-256-GCM. The key is `sha256(COOKIE_SECRET)` (`lib/courier-settings.ts:66-84`).
  - An unreadable value opens as `""` and falls back to the environment.
  - It is written only through `saveStoreMeta` (`lib/store-meta.ts:11-19`): the store is read again under a lock and only `kc_meta` is replaced.
  - It is hidden from cashiers on `GET /admin/stores` (`roles.ts:51`).
- **`kc_tax`**: `{on, country, name, rate, included, number}`. It is read by `getTax` (`lib/tax.ts:25-28`), with the defaults `NO_TAX = {on:false,country:"bd",name:"VAT",rate:0,included:true,number:""}`.

### 2.6 Attribution path (storefront)
1. **Cookie writer** (`storefront/src/modules/layout/components/attribution/index.tsx:10-24`). It runs once on mount of the shop layout.
   - It reads `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `fbclid` and `gclid` from the query, each cut to 200 chars.
   - `clicked` is true when any of those six is non-empty.
   - `ref` is `document.referrer`'s hostname when it differs from the current host.
   - It writes nothing when not clicked and (`ref` is empty or a `kc_attr=` cookie already exists).
   - Otherwise it writes cookie `kc_attr=encodeURIComponent(JSON of all 7 keys, empty strings included)` with `Max-Age=2592000; Path=/; SameSite=Lax`, plus `Secure` on https.
   - So an ad click always replaces the cookie, and a referrer only fills an empty one.
2. **Checkout** (`storefront/src/lib/data/checkout.ts:11-23,93`):
   - Parse the cookie, falling back to `decodeURIComponent`.
   - Keep only the 7 keys that are non-empty strings, cut to 200.
   - If none is left, the value is `undefined`.
   - Put it in cart `metadata.kc_attr`. Medusa copies cart metadata onto the order.
3. **Cart guard** (`lib/cart-guard.ts:10`): `kc_attr` is one of the five `kc_` keys a shopper may write.

### 2.7 Environment read in this domain

| Variable | Use |
|---|---|
| `META_GRAPH_VERSION` | Insights API version, default `v25.0` |
| `META_ADS_TOKEN`, `META_AD_ACCOUNT_ID` | fallback when nothing is saved |
| `META_PIXEL_ID`, `META_CAPI_TOKEN` | Conversions API; off unless both are set |
| `STOREFRONT_URL` | CAPI `event_source_url` (trailing `/` stripped; default `http://localhost:8000`) |
| `COOKIE_SECRET` | seal key |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | morning summary |

---

## 3. Endpoints

**Who may call.** Every `/admin/*` route needs an authenticated admin user (Medusa admin auth: session or bearer).
- Then `cashierGuard` runs (`api/middlewares.ts:71`, `lib/roles.ts:70-87`).
- A login whose user was removed gets **401** `{type:"unauthorized", message:"This login was removed. Ask the owner."}`.
- A cashier gets **403** `{type:"not_allowed", message:"This login can only use the counter. Ask the owner if you need more."}` on every route below. None of them is in `TILL` or `SHELL` (`roles.ts:45-47`).
- So all ten are **owner only**.
- `auditNative` skips `/admin/kc/*` (`activity.ts:111`).
- A 5xx from any of them is reported to Telegram by `reportServerErrors` (`middlewares.ts:54`).

**Body validation** uses zod (`validateAndTransformBody`, `middlewares.ts:83,131,132`). A failure gives Medusa's 400 `{type:"invalid_data", message}`; see the open questions for the exact text.

**Count: 10 endpoints** (method + path).

### E1. `GET /admin/kc/dashboard`
- `api/admin/kc/dashboard/route.ts:5-7`. No parameters.
- Response: the object of §4.4, matching `admin/routes/dashboard/types.ts:8-28`.
- The admin refetches it every 60 s (`admin/routes/dashboard/page.tsx:21`).
- No side effects.

### E2. `GET /admin/kc/report?month=YYYY-MM[&format=csv]`
- `api/admin/kc/report/route.ts:10-22`.
- **`month`:** must match `^\d{4}-(0[1-9]|1[0-2])$`. Anything else (or missing) silently becomes the current Dhaka month, `dhakaDay(now)[0..7]`.
- **Headers:** always `Cache-Control: no-store`.
- **`format=csv`** (exactly that string):
  - `Content-Type: text/csv; charset=utf-8`
  - `Content-Disposition: attachment; filename="<shop>-YYYY-MM.csv"`
  - body as in §4.9
- **Otherwise:**
  - `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
  - `filename="<shop>-YYYY-MM.xlsx"`
  - body is the workbook of §4.8
- No side effects.

### E3. `GET /admin/kc/expenses?month=YYYY-MM`
- `api/admin/kc/expenses/route.ts:8-18`.
- **`month`:** must match `^\d{4}-\d{2}$`. It is looser than E2: `2026-13` is accepted. Otherwise it becomes the current Dhaka month.
- **Rows:** every expense with `spent_on` between `"${month}-01"` and `"${month}-31"` as text, read fully with `readRows`. Order: `spent_on DESC, created_at DESC, id DESC`.
- **Response:**
  - `month: string`
  - `expenses: Expense[]`: whole rows (`id, spent_on, category, amount, note, created_by, created_at, updated_at, deleted_at`)
  - `total: number`: the sum of `amount`
  - `by_category: Record<category, number>`
  - `last: Record<category, number>`: the amount of the most recent expense of each category. It is taken from the newest **300** expenses of any month (`take: 300`, order `spent_on DESC, created_at DESC`); the first one seen per category wins. It powers "Same as last time".

### E4. `POST /admin/kc/expenses`
- `route.ts:21-24`.
- **Body** (`ExpenseBody`, `validators.ts:5-10`):

  | Field | Rule | Message |
  |---|---|---|
  | `spent_on` | `^\d{4}-\d{2}-\d{2}$` | "Choose the date" |
  | `category` | enum of the 9 categories | — |
  | `amount` | integer | "Use whole taka" |
  | `amount` | ≥ 1 | "Enter the amount" |
  | `amount` | ≤ 100000000 | — |
  | `note` | trimmed string ≤ 200, null or missing | — |

- **Creates:** `{...body, note: note || null, created_by: actor_id || null}`.
- **Response:** **201** `{expense}`.
- **No History line is written** (unlike edit and delete).

### E5. `POST /admin/kc/expenses/:id`
- `expenses/[id]/route.ts:8-13`. Same body schema as E4 (all fields required).
- Steps:
  1. Retrieve the row first. An unknown id gives Medusa NOT_FOUND, **404**.
  2. Update with the body, `note: note || null`. `created_by` is unchanged.
  3. Record `kind:"expense.edit"`, `title:"Expense corrected"`, `detail:"<cat words> <tk(amount)> on <spent_on> → <same for the new row>"`. `<cat words>` is the category with every `_` turned into a space. `tk(n)` is `"৳" + round2(n).toLocaleString("en-IN")`, or `"nothing"` for null (`activity.ts:47`).
- **Response:** `{expense}`.

### E6. `DELETE /admin/kc/expenses/:id`
- `expenses/[id]/route.ts:15-20`. Unknown id gives 404.
- Steps: `deleteExpenses(id)`, then record `expense.delete` / "Expense deleted" / `words(before)`.
- **Response:** `{id, object:"expense", deleted:true}`.

### E7. `GET /admin/kc/ads?days=7|30|90`
- `api/admin/kc/ads/route.ts:5-8`. Any other value means 30.
- **Response** (`loadAds`, `lib/ads.ts:67-80`): `{ days, channels[], campaigns[], ads{}, tagged, total, meta }`. See §4.10–4.11.
- Side effect: it may call Meta (cached for 15 min).

### E8. `GET /admin/kc/meta`
- `meta/route.ts:7-9`.
- **Response:** `{connected: boolean, account: string (digits), rate: number|null, token_source: "saved"|"env"|"none"}`. The token itself is never returned.

### E9. `POST /admin/kc/meta`
- `meta/route.ts:12-17`.
- **Body** (`MetaBody`, `meta/validators.ts:4-9`):

  | Field | Rule |
  |---|---|
  | `token?` | string ≤ 1000 |
  | `account?` | string ≤ 40 |
  | `rate?` | number > 0 and ≤ 10000, or null |
  | `clear?` | boolean |

- Applies `saveMeta` (§4.12). If anything changed, records `meta.edit` / "Meta ads connection" with the changed **names** only (`token`, `account`, `rate` or `everything saved here`).
- **Response:** the same shape as E8.
- Clears the in-process Meta cache.

### E10. `POST /admin/kc/meta/check`
- `meta/check/route.ts:5-11`. No body.
- Always **200**:
  - success: `{ok:true, name:string, currency:string, active: account_status===1}`
  - failure: `{ok:false, message}`. The message is Meta's own message, or "Add the ad account id and the access token first", or "Meta answered <status>", or "Could not reach Meta".

---

## 4. Business rules and formulas

### 4.1 Money helpers and rounding

**Rounding helpers**

| Name | Definition | Where |
|---|---|---|
| `round2(n)` | `Math.round((n + EPSILON) * 100) / 100` | `finance.ts:27`, `meta-ads.ts:17` |
| `r2(n)` | `Math.round(n * 100) / 100`, with no epsilon | `report.ts:12`, `report-books.ts:37`, `ads.ts:41`, `tax-report.ts:30-32`, `dashboard.ts:185,189`, `counter-sale.ts:233,238` |

JS `Math.round` is round half **toward +∞**: `-12.5` gives `-12` and `12.5` gives `13`. In the clone (i64 paisa) most `round2` calls disappear, because sums of paisa are exact. A rounding step is needed only where a division or a non-paisa input occurs (listed below). Use one rounding function: half toward +∞, to match.

**Whole-taka results**
- `drawer().expected`: `Math.round` (`finance.ts:113`)
- `purchaseTotal`: `Math.round` (`:45`)
- `salePrice`: `Math.round` (`:191`)
- `maxDiscount`: `Math.floor` (`:109`)
- dashboard `money.stock_value`: `Math.round` (`dashboard.ts:197`)
- dashboard `attention.*.value`: `Math.round(cost × stocked)` (`:131`)
- ads `average`: `Math.round(sales/kept)` (`ads.ts:41`)

**Whole-percent results** (`Math.round`)
- `margin` (`finance.ts:82`)
- the order rates (`:156`)
- ads `cancel_rate` (`ads.ts:41`)
- `profit_coverage` (`report-books.ts:90`)

**Paisa-exact results:** everything else.

**Display**
- `taka(n)` (`lib/taka.ts:2-5`) gives `"৳" + v.toLocaleString("en-IN", …)` with `v = Math.round(n×100)/100`.
- The `en-IN` grouping is Indian (lakh): `1,02,640` and `1,31,769.25`.
- Two decimals are shown only when `v` is not whole (`৳544.05`); a whole amount shows no decimals (`৳295`).

**Days**
- Dhaka is UTC+6 with no daylight saving.
- `dhakaMidnight(k)` is the UTC instant of 00:00 Dhaka, `k` days before today (`dates.ts:4-7`).
- `dhakaDay(t)` is the `YYYY-MM-DD` of `t + 6h` (`dates.ts:9`).

**Reading lists**
- `readOrders` (`order-feed.ts:37-44`) pages 1000 at a time, ordered by `created_at` then `id`, both in the same direction (default `DESC`). It throws past 200,000 rows.
- `readRows` / `graphAll` (`read-all.ts:12-18`) page 1000 at a time; `graphAll` orders by `id ASC`. They throw past 200,000 rows.

### 4.2 Pure formulas (`lib/finance.ts`)

1. **`countsAsSale(o)`** (`:30-33`): `status ≠ "canceled"` AND `kc_confirmation ≠ "cancelled"` AND `kc_courier.status ≠ "cancelled"`.
   - Counter orders count.
   - A COD order counts on its `created_at` day, whether or not it has been paid.
2. **`averageCost(onShelf, oldCost, bought, newCost)`** (`:39-42`):
   - When `oldCost` is null or `onShelf ≤ 0`: `round2(newCost)`.
   - Otherwise: `round2((onShelf·oldCost + bought·newCost)/(onShelf+bought))`.
3. **`purchaseTotal(lines)`** (`:45`): `Math.round(Σ quantity·cost)`.
4. **`lineRefund(lineTotal, remaining, qty)`** (`:52-55`):
   - 0 when `remaining ≤ 0` or `qty ≤ 0`.
   - Otherwise `round2(lineTotal·min(qty,remaining)/remaining)`.
5. **`refundTotal(lines, paid, already)`** (`:58-61`): `round2(max(0, min(Σ lineRefund, paid − already)))`.
6. **`grossProfit(lines: {sales, pieces, unitCost|null}[])`** (`:71-84`):
   - Skip lines with `pieces ≤ 0`.
   - A line with `unitCost === null` adds to `unknown_units` and `unknown_sales` only.
   - Every other line adds `units += pieces`, `sales += sales`, `cost += unitCost·pieces`.
   - Then `sales`, `cost` and `unknown_sales` are `round2`ed, and `profit = round2(sales − cost)`.
   - `margin = sales ? Math.round(profit/sales·100) : 0`.
   - Returns `{sales, cost, profit, margin, units, unknown_units, unknown_sales}`.
7. **`netProfit(gross, expenses, writtenOff=0)`** (`:87`): `round2(gross − expenses − writtenOff)`.
8. **`writeOffLoss(rows)`** (`:90`): `round2(Σ quantity·(cost ?? 0))`. An unknown cost counts as ৳0.
9. **`splitPayment(total, main, also?)`** (`:97-103`):
   - `second = (also && also.method ≠ main) ? round2(clamp(also.amount, 0, total)) : 0`.
   - `parts[main] = round2(total − second)`, set when that is > 0 or when `second` is 0.
   - `parts[also.method] = second`, set when > 0.
10. **`dueLeft(due, collected, returnsByDue)`** (`:106`): `round2(max(0, due − collected − returnsByDue))`.
11. **`maxDiscount(worth, pct|null)`** (`:109`): null means `worth`; otherwise `floor(worth·max(0,pct)/100)`.
12. **`drawer(opening, cashTaken, cashRefunded, counted?)`** (`:112-115`):
    - `expected = Math.round(opening + taken − refunded)`.
    - `difference = counted − expected`, or null.
13. **`changeDue(received, total)`** (`:118`): `round2(received − total)`.
14. **`spreadDiscount(lineTotals, d)`** (`:125-135`):
    - `give = clamp(d, 0, Σ)`. If `give` or `Σ` is 0, every share is 0.
    - Otherwise each line except the last gets `min(round2(left), round2(give·t/Σ))`, and the last line gets `round2(left)`.
15. **`taxPart(amount, rate, included)`** (`:138-141`):
    - 0 when `rate ≤ 0` or `amount ≤ 0`.
    - Otherwise `round2(included ? amount·rate/(100+rate) : amount·rate/100)`.
16. **`taxDue(collected, paid)`** (`:147-150`): `net = round2(collected − paid)`; returns `{to_pay: max(0,net), credit: max(0,−net)}`.
17. **`netSales(productSales, refunds)`** (`:153`): `round2(productSales − refunds)`.
18. **`orderRates(orders)`** (`:164-182`). Per order:
    - `answer = (status="canceled" && kc_confirmation≠"confirmed") ? "cancelled" : kc_confirmation`.
    - `confirmed++` when `answer` is `confirmed`; `refused++` when it is `cancelled`.
    - `delivered++` when `kc_courier.status` is `delivered`; `returned++` when it is `cancelled`.
    - `cancelled++` when `!countsAsSale`.
    - `pct(a,b) = b>0 ? Math.round(a/b·100) : null`.
    - Returns `{placed: n, confirmed, refused, delivered, returned, cancelled, confirmation_rate: pct(confirmed, confirmed+refused), delivery_rate: pct(delivered, delivered+returned), cancellation_rate: pct(cancelled, n)}`.
19. **`salePrice(regular, kind, amount)`** (`:189-193`):
    - `raw` is `regular·(1−amount/100)` for a percentage, or `regular − amount` for fixed.
    - `price = min(max(Math.round(raw),1), regular)`.
    - Returns `price` when `price < regular`, else null.
20. **`roas(sales, spend)`** (`:196`): `spend>0 ? round2(sales/spend) : null`.
21. **`costPerOrder(spend, orders)`** (`:198`): `orders>0 ? round2(spend/orders) : null`.

### 4.3 Profit inputs (`lib/profit.ts`)

22. **`costLookup(since)`** (`:15-27`):
    - `costNow`: variant id → `costOf(variant)`, for every variant.
    - `costThen`: line id → `costOf(line)`, for every `order_line_item` with `created_at ≥ since − 60 s`.
    - `unitCost(item) = costThen[item.id] ?? costNow[item.variant_id] ?? null`. The snapshot wins; an old order falls back to today's cost; otherwise the line is unknown.
23. **`profitLine(item)`** (`:33-37`):
    - `pieces = quantity − detail.return_requested_quantity − detail.return_received_quantity`. When `pieces ≤ 0`, the line is dropped (null).
    - `sales = item.total − item.tax_total`. This is net of tax and includes the line's discounts.
    - Returns `{sales, pieces, unitCost}`.
    - Delivery charges are in neither side. See §7 on how `item.total` already shrinks for received returns.

### 4.4 Dashboard (`lib/dashboard.ts:27-239`)

**Constants:** `DAYS=30`, `CHART_DAYS=14`, `LOW=5` (`:18-20`).

**Reads**
- `data` (`:30-35`): every order with `created_at ≥ dhakaMidnight(29)`.
- `orders = data.filter(countsAsSale)`.
- `lost = data.length − orders.length`.

**Helpers**
- `sum(list) = {total: Σ Number(o.total), orders: list.length}`, not rounded (`:40`).
- `onDay(k)`: orders whose `dhakaDay(created_at) == dhakaDay(dhakaMidnight(k))` (`:41`).
- `since(k)`: orders with `created_at ≥ dhakaMidnight(k)` (`:42`).
- `productSales(list) = Σ_orders Σ_items Number(i.total || 0)`. This includes item tax, excludes shipping and is not rounded (`:174`).

**Response fields** (all in taka unless noted):

| Field | Definition | Line |
|---|---|---|
| `today`, `yesterday` | `sum(onDay(0))`, `sum(onDay(1))` | 223-224 |
| `week` | `sum(since(6))`: 7 Dhaka days including today | 225 |
| `month` | `sum(since(29))`: 30 days including today | 226 |
| `month_counter` | `sum` of the counter orders in `month` | 227 |
| `days[14]` | oldest first, `i=0..13`, `k=13−i`: `{date: dhakaDay(dhakaMidnight(k)), online: total(list) − total(counter in list), counter: total(counter in list), orders: list.length}` with `list = onDay(k)` | 44-48 |
| `today_split` | `{online: days[13].online, counter: days[13].counter, refunds: r2(Σ refundsSince(dhakaMidnight(0)) over all methods, "due" included)}` | 189 |
| `kpis.net_today` | `netSales(productSales(onDay(0)), refundsToday)` | 202 |
| `kpis.net_month` | `netSales(productSales(month), refundsMonth)`, where `refundsMonth` is all methods since `dhakaMidnight(29)` | 203 |
| `kpis.orders_today` | `{all: onDay(0).length, counter: counter count}` | 204 |
| `kpis.rates` | `orderRates(data.filter(not counter))`: all 30-day website orders, uncounted ones included | 206 |
| `lost` | `{orders: lost, all: data.length}` | 200 |
| `waiting` | `{to_confirm, to_ship, in_transit}` over the non-counter orders of `orders` + `olderOpen`, by `stageOf`: `pending`→`to_confirm`, `confirmed`→`to_ship`, `booked`/`in_transit`→`in_transit` | 51-61 |
| `profit.today` / `.week` / `.month` | `grossProfit` over `profitLine` of every item of `onDay(0)`, `since(6)` and `since(29)` | 211-213 |
| `profit.expenses` | Σ amount of the expenses with `spent_on ≥ dhakaDay(dhakaMidnight(29))`: the **last 30 days** | 180-181 |
| `profit.written_off` | `listWriteOffs(30).loss`, i.e. `writeOffLoss` of the write-offs with `day ≥ dhakaDay(dhakaMidnight(29))` (**`take: 1000` cap**, `writeoffs.ts:54`) | 183 |
| `profit.net` | `netProfit(month.profit, expenses, written_off)` | 217 |
| `profit.costed` | the number of **variants** with a known cost | 218 |
| `profit.best` | per product title, over the month's lines with a known cost: `{title, thumbnail(first seen), units Σpieces, sales Σ(not rounded), cost r2(Σ unitCost·pieces), profit r2(sales−cost)}`, sorted by profit descending, first 6 | 79-93, 185, 219 |
| `profit.losing` | the same rows with `profit<0`, reversed (most negative first), first 6 | 221 |
| `setup` | `{products: costNow.size (the number of variants), without_cost: variants with null cost}` | 209 |
| `top_products` | per title over `orders`: `{title, thumbnail, units Σquantity, value Σ unit_price·quantity}` (returns and discounts **not** taken off), sorted by units descending, first 6 | 63-70, 232 |
| `money.drawer` | `cashState().expected` (§4.6) | 191 |
| `money.cod_due` | over `orders` that are not counter orders and have **no** payment with `captured_at`: `{total Σ order.total, orders n}`. Only the 30-day window | 160, 192 |
| `money.supplier_due` | Σ (total − paid) over **all** purchases. Not clamped; not rounded | 168, 193 |
| `money.customer_due` | `{total: listDues().total, customers: n}` (§4.6) | 184, 195 |
| `money.expenses_month` | Σ amount with `spent_on ≥ "<current Dhaka YYYY-MM>-01"`: the **calendar month**, not 30 days | 169-170, 196 |
| `money.stock_value` / `stock_units` | over the variants with `manage_inventory=true` (any product status): when `costNow[v] ≠ null` and `stocked = Σ levels.stocked_quantity > 0`, add `cost·stocked` and `stocked`. Value is `Math.round`ed | 161-167, 197 |
| `stock.counted` | variants with `manage_inventory`, product `published`, not `allow_backorder`. `available = min over inventory_items of floor(Σ levels.available_quantity / max(1, required_quantity))`; no items means 0 | 103-106, 234 |
| `stock.out` | the count of counted variants with `available ≤ 0` | 235 |
| `stock.low` | `0 < available ≤ 5`, ascending, first 8: `{product_id,title,thumbnail,available}` | 236 |
| `support` | `{open: tickets with status "open", overdue: open and due_at < now}` | 110-111, 230 |
| `reviews_pending` | reviews with status "pending" | 112, 231 |
| `tax` | `taxReport()` (§4.7) | 187 |
| `attention` | see below | 115-156 |

**`attention`**
- **`shelf`:** one row per published product (`:125-137`):
  - `counted = any variant has manage_inventory`
  - `stocked = Σ stocked_quantity over the tracked variants' levels`
  - `value = round(costOf(first variant)·stocked)`, or null
  - `expiry = metadata.kc_expiry` when it is a valid `YYYY-MM`, else null
  - `sold = Σ quantity of this product_id in orders` (not net of returns)
  - `batches = purchase lines with a valid expiry for its variants, created after kc_expiry_at` (`batches.ts:11-24`)
- **`dated`** (`:140-143`):
  - A counted row expands to `batchesLeft(stocked, batches, expiry)`, one row per date with `pieces`.
  - `batchesLeft` assumes the oldest stock sells first: what is left fills the newest dates, then the remainder goes to `base` (`expiry.ts:31-42`).
  - An uncounted row with an expiry becomes one row with `pieces:null`.
  - `days = daysToExpiry(expiry, todayDhaka)`: days to the last day of the month, negative once past (`expiry.ts:11-16`).
  - Rows are sorted by days ascending.
- **Lists and counts:**
  - `expired`: `days<0`, first 8. `expiring`: `0 ≤ days ≤ 90`, first 8. Both have `*_count` totals.
  - `with_expiry` = shelf rows with an expiry or batches. `products` = the shelf length.
  - `out`: counted and `stocked ≤ 0`, by `sold` descending, first 8, plus `out_count`.
  - `not_selling`: counted, `stocked>0` and `sold=0`, by `value` descending, first 8, plus `not_selling_count`.
- Shelf row shape (`types.ts:6`): `{product_id,title,thumbnail,stocked,value,expiry,sold,days?,counted,pieces?}`.

**`olderOpen`** (`order-feed.ts:51-54`): orders with `status="pending"`, `created_at < dhakaMidnight(29)` and `≥ that − 335 days`, filtered by `countsAsSale`.

**Admin-side derivations** (not on the server):
- average order = `month.total/month.orders` (`bento.tsx:22`)
- counter share = `round(month_counter.total/month.total·100)` (`bento.tsx:23`)
- the chart scale is the maximum of `online+counter`

### 4.5 Which window each figure uses (summary)
- **Today / yesterday:** Dhaka calendar day.
- **Week:** 7 Dhaka days including today.
- **"Month" and profit:** 30 Dhaka days including today.
- **`expenses_month`:** the Dhaka calendar month.
- **`supplier_due`:** all time.
- **`customer_due`:** all time.
- **COD unpaid:** 30 days.
- **Waiting:** 30 days plus open orders up to 365 days old.

### 4.6 Money held elsewhere (inputs; full rules in the counter spec)
- **`movesSince(since, until?)`** (`counter-sale.ts:201-212`):
  - Reads the orders with `updated_at ≥ since`.
  - Sums `kc_returns[].amount` by `.by`, and `kc_due_paid[].amount` by `.by`, where `since ≤ at < until`.
  - The buckets are initialised for `cash`, `bkash` and `card`. `"due"` refunds add a `due` key.
- **`listDues()`** (`:220-239`):
  - Reads every non-cancelled order, ascending.
  - `left = dueLeftOn(o) = dueLeft(parts.due, Σ kc_due_paid, Σ kc_returns where by="due")` (`counter-rules.ts:34-37`).
  - Keeps `left > 0` and groups by `kc_phone` or the normalised shipping phone.
  - Each group's `owed` is `r2`'d as it is accumulated. `total = r2(Σ owed)`.
- **`cashState()`** (`cashup.ts:16-34`):
  - `since` is the last closing's `created_at`, or today's Dhaka midnight.
  - `cash_sales = Σ partsOf(o, paidOn).cash` over the counter, non-cancelled orders since then.
  - `expected = drawer(opening=last.carried, cash_sales + cash_collected, cash_refunds).expected`.

### 4.7 Tax report (`lib/tax-report.ts:17-36`)

**Inputs**
- `settings = getTax()`.
- `thisMonth = dhakaDay(now)[0..7]`; `lastMonth` = the month before it.
- Orders with `created_at ≥ (lastMonth-01T00:00Z − 24h)`.
- Purchases with `bought_on ≥ "<lastMonth>-01"`.

**`period(ym)`**
- `sales` = orders that count and whose Dhaka month of `created_at` equals `ym`.
- `collected = r2(Σ order.tax_total)`. This includes shipping tax, and it is "after returns" only in the sense that Medusa's `tax_total` already shrinks (§7).
- `paid = r2(Σ purchase.tax)` where `bought_on[0..7] == ym`.
- `sales(gross) = r2(Σ order.total)`.
- Returns `{month, orders, sales, collected, paid, to_pay, credit}`, the last two from `taxDue`.

**Response:** `{settings, this_month, last_month}`.

### 4.8 Month books (`lib/report.ts:20-77`, `lib/report-books.ts:41-93`)

**Window**
- `from = new Date("ym-01T00:00:00+06:00")`; `to` is the first of the next month at the same offset.
- Text window for the shop tables: `{$gte:"ym-01", $lte:"ym-31"}`.
- `orders` = `readOrders(created_at in [from,to), ASC)`, filtered by `countsAsSale`. `counter` = the counter orders among them.

**Figures** (`Figures`, `report-books.ts:28-35`)

| Figure | Definition |
|---|---|
| `orders` | the number of orders that count |
| `salesTotal` | `r2(Σ order.total)` |
| `counterTotal` | `r2(Σ counter order.total)` |
| `notCounted` | `data.length − orders.length` |
| `profit` | `grossProfit(profitLine of every item, costLookup(from))` → `{sales, cost, profit, margin, unknown_sales}` |
| `spent` | Σ expense.amount (month) |
| `lost` | `writeOffLoss` (month write-offs) |
| `net` | `netProfit(profit.profit, spent, lost)` |
| `collected` | `r2(Σ order.tax_total)` |
| `paidTax` | `r2(Σ purchase.tax)` |
| `taxToPay`, `taxCredit` | `taxDue(collected, paidTax)` |
| `cash`, `bkash`, `card`, `onCredit` | for each counter order, `partsOf(o, paidOn(o))`, where `paidOn` = Σ captured payment amounts; summed per method and `r2`'d (`onCredit` is the `due` part) |
| `creditCollected` | `r2(cash+bkash+card)` of `movesSince(from,to).collected` |
| `refunds` | `r2(cash+bkash+card)` of `movesSince(from,to).refunds` (refunds by `due` are left out) |
| `owing` | `listDues().total`, **as of now**, not as of the month end |
| `stockTotal`, `stockPaid` | Σ purchase.total, Σ purchase.paid (month) |
| `byKind` | per category in order of first appearance (expenses sorted by spent_on ascending); kind = category with every `_` turned into a space |
| `days` | per Dhaka day of `created_at` in order of appearance (ascending): `{day, website r2, counter r2, orders}`, using `order.total` |
| `expenses` | `{day: spent_on, kind, amount, note: note or ""}` |
| `purchases` | `{day: bought_on, supplier, invoice: invoice_no or "", total, paid, tax or 0}` |
| `writeoffs` | `{day, product: title, pieces: quantity, reason: reason.replace("_"," ")` (**the first underscore only**)`, loss: r2(qty·(cost or 0))}` |

**`assembleBooks(f)`** produces `{month, headline[5], summary[5 groups], by_kind, days, expenses, purchases, writeoffs, profit_coverage, unknown_sales}`.
- A row is `{label, value, kind: taka|count|percent, tone: good|bad|warn|info, note, sub?}`.
- `profit_coverage = (p.sales + p.unknown_sales) > 0 ? Math.round(p.sales/(p.sales+p.unknown_sales)·100) : null`.
- `owedToSuppliers = r2(stockTotal − stockPaid)`.

**Summary groups, in order** (label → value, tone):

1. **"Sales: what customers ordered"**
   - "Total sales" → `salesTotal`, good. Note: "The value of all orders this month. Cancelled, refused and returned orders are not counted."
   - "from the website" (sub) → `r2(salesTotal − counterTotal)`, good. Note: "Orders customers placed on the website."
   - "from the shop counter" (sub) → `counterTotal`, good. Note: "Sales rung up at the shop till."
   - "Number of orders" → `orders`, count, info. Note: "How many orders are in the total above."
   - "Orders that did not count" → `notCounted`, count, info. Note: "Cancelled, refused at the door, or sent back by the courier."
2. **"Profit: what is really left"**
   - "Sales of products with a cost price" → `p.sales`, info. Note: "What these products sold for, with tax left out. Only products you entered a cost price for."
   - "What those products cost you" → `p.cost`, bad. Note: "The price you paid to buy them."
   - "Profit on the products" → `p.profit`, good if ≥ 0, else bad. Note: "Sales minus what the products cost. Rent, salaries and other expenses are not taken off yet."
   - "Profit per ৳100 sold" → `p.margin`, percent, info. Note: "Out of every ৳100 of sales, this much is profit."
   - "Sales we cannot work profit out for" → `p.unknown_sales`, warn if > 0, else info. Note: "No cost price was entered for these products, so they are left out of the profit. Add cost prices on the Inventory page."
   - "Running costs (expenses)" → `spent`, bad. Note: "Rent, salaries, ads and other costs entered this month."
   - "Stock thrown away" → `lost`, bad. Note: "The value of stock that was damaged, expired or lost."
   - "Profit after all costs" → `net`, good if ≥ 0, else bad. Note: "What is left: profit on the products, minus running costs, minus stock thrown away."
3. **"Tax: money that belongs to the government"**
   - "Tax collected from customers" → `collected`, info. Note: "Tax that was part of this month's sales. It is not your money."
   - "Tax you paid when buying stock" → `paidTax`, info. Note: "This is taken off what you have to pay."
   - "Tax to hand over" → `taxToPay`, warn if > 0, else info. Note: "Collected minus paid. This is what you need to pay."
   - "Tax credit for next month" → `taxCredit`, info. Note: "If you paid more than you collected, the difference carries over."
4. **"Money at the shop counter"**
   - "Cash taken" → `cash`, good. Note: "Notes and coins received at the till."
   - "bKash taken" → `bkash`, good. Note: "Received by bKash at the till."
   - "Card taken" → `card`, good. Note: "Received by card at the till."
   - "Sold on credit (pay later)" → `onCredit`, warn. Note: "Counter sales where the customer will pay later."
   - "Credit paid back by customers" → `creditCollected`, good. Note: "Money customers paid this month for earlier credit sales."
   - "Refunds given back" → `refunds`, bad. Note: "Money handed back to customers for returned products."
   - "Customers still owe you (today)" → `owing`, warn if > 0, else info. Note: "All credit that customers have not paid yet."
5. **"Stock bought from suppliers"**
   - "Total bought" → `stockTotal`, info. Note: "The value of everything you bought this month."
   - "already paid" (sub) → `stockPaid`, info. Note: "The part you have paid the suppliers."
   - "You still owe suppliers" → `owedToSuppliers`, bad if > 0, else info. Note: "This month's purchases that are not paid for yet."

**`headline`** is these rows, picked by label in this order: "Total sales", "Profit after all costs", "Tax to hand over", "Customers still owe you (today)", "You still owe suppliers".

**Workbook** (`report-xlsx.ts:159-195`)
- Properties:
  - `creator = <shop>`
  - `title = "<shop> <Month YYYY>"`, where the month name is en-GB long month plus year, in UTC
  - `calcProperties.fullCalcOnLoad = true`
- **Colours:**

  | Name | ARGB |
  |---|---|
  | green | `FF00873F` |
  | greenSoft | `FFE3F4EA` |
  | red | `FFC62828` |
  | redSoft | `FFFDE8E8` |
  | amber | `FFB45309` |
  | amberSoft | `FFFFF1D6` |
  | blue | `FF2563EB` |
  | slate | `FF475569` |
  | ink | `FF10201A` |
  | grey | `FF6B7280` |
  | greySoft | `FFF4F6F5` |
  | line | `FFE2E8E4` |

- **Tone to colours:** good = green font on greenSoft fill; bad = red on redSoft; warn = amber on amberSoft; info = ink font with no fill.
- **Number formats:** taka is `"৳"#,##0.00;-"৳"#,##0.00`; count is `#,##0`; percent is `0%`. A percent cell holds `value/100`.

*Sheet 1, "Month at a glance"* (`:57-91`)
- Tab colour green; gridlines off; column widths 46 / 20 / 84.
- **Row 1:** merged A:C, `"<shop>: how <Month YYYY> went"`, white bold 18 on green, height 38.
- **Row 2:** merged A:C, a rich-text legend: "Amounts are in taka (৳).", then ■ chips for Green / Red / Orange / Black. Height 26.
- **Coverage warning** (from row 4, only when `profit_coverage !== null && < 100`):
  - Merged A:C: `"Careful: the profit below covers only N% of product sales. ৳X of sales has no cost price entered, so the real profit is different. Add cost prices on the Inventory page."`
  - `X` is `unknown_sales.toLocaleString("en-IN", {maximumFractionDigits:2})`.
  - Amber bold on amberSoft, height 36. The rows below then start 2 rows later.
- **Headline block:** bar "The month in one look" (ink), then the 5 headline rows drawn big, then a blank row.
- **Summary groups:** each group's bar in the colours green, green, amber, blue, slate, then its rows, then a blank row.
- **Expenses by kind:** bar "Running costs by kind" (red). Each kind is a row with the first letter capitalised, tone bad and an empty note. If there are none: "No expenses were entered this month." in grey.
- **`line()`** (`:37-55`):
  - A label, B value, C note.
  - The label is indented 3 for a sub row, else 1.
  - Bold when tone ≠ info and the row is not a sub row.
  - Font size 13 (label) / 14 (value) when big, else 11.
  - The label colour is ink for info, else the tone font. The value colour is the tone font.
  - The note is grey, size 10, wrapped.
  - The tone fill goes on all 3 cells, with a thin bottom border in the line colour.
  - Height `max(big?28:20, 15·ceil(note.length/84))`.

*Table sheets* (`tableSheet`, `:100-157`)
- Frozen at row 4, gridlines off.
- **Row 1:** title bar, white bold 16 in the sheet colour, height 34.
- **Row 2:** merged hint, italic grey, height 30.
- **Row 4:** headers in white bold on the sheet colour, right-aligned when the column has a format.
- **No rows:** A5 says "Nothing this month." (grey italic). There is no totals row and no filter.
- **Data rows** (from row 5):
  - Odd indices get the greySoft fill.
  - Taka columns listed in `totals` get the tone font.
  - `shade(i)` rows become greenSoft and bold.
  - Height 20.
- **Totals row** (row `end+1`):
  - "Total", then `{formula:"SUM(Xfirst:Xend)", result}` for each totals column.
  - Bold, fill = the tone fill (greenSoft for info), a medium top border in the sheet colour.
- **Auto-filter** from A4 to the last data row.
- Day cells are `Date("YYYY-MM-DDT00:00:00Z")` with format `ddd d mmm yyyy`.

| Sheet (tab) | Title | Colour / tone | Columns | Totals |
|---|---|---|---|---|
| Sales each day | Sales each day | green / good | Day, Website sales, Counter sales, Total sales (`=B+C`), Orders | B, C, D, E |
| Running costs | Running costs (expenses) | red / bad | Day, What it was for (capitalised kind), Amount, Note | C |
| Stock bought | Stock bought from suppliers | slate / info | Day, Supplier, Invoice no., Total, Paid, Still owed (`=D−E`), Tax in it | D, E, F, G |
| Stock thrown away | Stock thrown away | amber / bad | Day, Product, Pieces, Why (capitalised reason), Value lost | C, E |

- **"Sales each day" shading:** every day whose `website+counter` equals the month's maximum is shaded, when that maximum is > 0. Ties are all shaded.
- **Hint texts** (`:171,178,184,190`):
  - Sales each day: "One row for every day that had orders. Website = orders from the website, Counter = sales at the shop till. Your best day is shaded green. Cancelled orders are not counted."
  - Running costs: "Everything you spent to run the shop this month: rent, salaries, ads and the rest. Buying stock is not in here; see the Stock bought sheet."
  - Stock bought: "Each delivery you recorded this month. 'Still owed' is what you have not paid the supplier yet."
  - Stock thrown away: "Products that were damaged, expired or lost. The value lost comes off your profit."

### 4.9 Month CSV (`report.ts:80-105`)
- **Rows, in order:**
  1. `["<shop> month report", ym]`
  2. `[]`
  3. `["SUMMARY","Taka"]`
  4. For each summary group: a blank row before every group but the first. Each row is `[(sub ? "  " : "") + label, value]`. Group titles and the headline are **not** in the CSV. The margin value is the whole percent (e.g. `60`), not 0.6.
  5. `[]`, then `["EXPENSES BY KIND","Taka"]`, then `[kind, amount]`.
  6. `[]`, then `["SALES BY DAY","Website","Counter","Orders"]`, then `[day, website, counter, orders]`.
  7. `[]`, then `["EXPENSES","Kind","Taka","Note"]`, then `[day, kind, amount, note]`. The kind stays lower case here; it is not capitalised.
  8. `[]`, then `["PURCHASES","Supplier","Invoice","Total","Paid","Tax"]`, then `[day, supplier, invoice, total, paid, tax]`.
  9. `[]`, then `["WRITTEN OFF","Product","Pieces","Reason","Loss"]`, then `[day, product, pieces, reason, loss]`.
- **Cells** (`:13`):
  - `String(v ?? "")`.
  - If the text contains `"`, `,` or `\n`, it is wrapped in `"…"` with `"` doubled. A `\r` alone does not trigger quoting.
  - Numbers are printed with JS `String(n)`: no grouping and no fixed decimals.
- **File:** cells joined with `,`, rows with `\r\n`, prefixed with the UTF-8 BOM `﻿`.

### 4.10 Ads (`lib/ads.ts`)

24. **`channelOf(attr)`** (`:27-35`). Let `s = lower(utm_source)`, `m = lower(utm_medium)`, `r = lower(ref)`. Apply these in order:
    1. If `attr` is missing or null, the channel is `direct`.
    2. If there is a `gclid`, it is `google_ads`.
    3. If there is an `fbclid`, or `s` matches `^(facebook|fb|ig|instagram|meta)`, or `r` matches `(facebook|instagram)\.`:
       - `facebook_free` when `m` matches `/organic|social|post|share|page|bio/` and does **not** match `/cpc|ppc|paid|display|ad/`;
       - otherwise `facebook`.
       - Note that `ad` matches inside "paid", "paid_social" and "ad-hoc".
    4. If `s` starts with `google`:
       - `google_ads` when `m` matches the paid pattern or a `utm_campaign` is set;
       - otherwise `search`.
    5. If `r` matches `(^|\.)(google|bing|duckduckgo|yahoo)\.`, it is `search`.
    6. Otherwise it is `other` when `s` or `r` is non-empty, else `direct` (so `{}` is direct).
    - Labels (`:20`):

      | Channel | Label |
      |---|---|
      | `facebook` | Facebook / Instagram ads |
      | `facebook_free` | Facebook (free) |
      | `google_ads` | Google Ads |
      | `search` | Search (free) |
      | `other` | Other sites |
      | `direct` | Direct / unknown |

    - `PAID = [facebook, google_ads]`.
25. **`adsReport(orders: {total, counts, attr}[], spend)`** (`:44-64`):
    - Each order adds `orders++`, then `kept++` and `sales += total` when it counts, else `cancelled++`.
    - It is grouped by channel, and by campaign under the key `"<channel>|<trimmed utm_campaign>"`, which is case-sensitive; an empty campaign is skipped.
    - **`done(row)`** gives `{orders, kept, cancelled, sales: r2, cancel_rate: orders ? round(cancelled/orders·100) : 0, average: kept ? round(sales/kept) : 0}`.
    - **`channels[]`** is `{channel, label, paid, ...done}`, sorted by sales descending.
    - **`campaigns[]`** is `{...done, channel, campaign, label}`, sorted by sales descending.
    - **`ads`** is `{...done(the sum of the PAID channels), spend, roas: roas(paid.sales, spend), cost_per_order: costPerOrder(spend, paid.kept)}`.
    - **`tagged`** is the count of orders with a truthy `attr`; **`total`** is `orders.length`.
26. **`loadAds(days)`** (`:67-80`):
    - `from = dhakaMidnight(days−1)`.
    - Orders: created at or after `from`, not counter, mapped to `{total: Number(total) || 0, counts: countsAsSale, attr: metadata.kc_attr || null}`.
    - `spend` = Σ amount of the expenses with `category="ads"` and `spent_on ≥ dhakaDay(from)`. This is all ad spend (Facebook and Google), compared with the PAID channels together.
    - `meta = metaReport(days)`:
      - not connected: `{connected:false}`
      - on error: `{connected:true, error}`
      - otherwise: `{...m, rows: joinMeta(m.rows, report.campaigns), roas: m.totals.spend_bdt===null ? null : roas(sales of the "facebook" channel only (0 if absent), spend_bdt)}`
    - Returns `{days, channels, campaigns, ads, tagged, total, meta}`.

### 4.11 Meta Insights (`lib/meta-ads.ts`)

27. **`accountId(v)`**: every non-digit is removed (`:19`).
28. **`parseInsights(data)`** (`:23-29`):
    - Each row becomes `{campaign: trim(campaign_name), spend, impressions, clicks, reach}` as `Number(x) || 0`.
    - `purchases` = the value of the first action type found in this preference order: `omni_purchase`, `purchase`, `offsite_conversion.fb_pixel_purchase`.
    - Spend is in the account's currency.
29. **`toTaka(amount, cur, rate)`** (`:31`): `round2(amount)` when the currency is `BDT`; else `round2(amount·rate)` when there is a rate; else null.
30. **`joinMeta(rows, real)`** (`:35-41`):
    - Real campaigns of channel `facebook` are keyed by lower-cased name. When two differ only by case, the later one wins.
    - Each Meta row gets `real: {orders, kept, cancelled, sales, cancel_rate}` or null, and `roas: (real && spend_bdt!==null) ? roas(real.sales, spend_bdt) : null`.
31. **`metaReport(days)`** (`:103-124`). It never throws.
    - **Config:** missing token or account → `{connected:false}`.
    - **Cache:** in process, key `"<account>|<days>"`, 15 min; only successes are cached.
    - **Load:** `testMeta` (to learn the currency), then the Insights call and pages (§6.1).
    - **Rows:** `rows[].spend_bdt = toTaka(...)`; `needs_rate = currency≠"BDT" && !rate`.
    - **Totals:** `{spend: round2 Σspend, spend_bdt: needs_rate ? null : round2 Σ(spend_bdt ?? 0), clicks Σ, impressions Σ, purchases Σ}`.
    - **Success response:** `{connected:true, currency, needs_rate, rows, totals}`.
    - **Any thrown error:** `{connected:true, error: message or "Could not reach Meta"}`.
32. **`metaConfig`** (`:51-55`):
    - `token = open(saved.token) || env META_ADS_TOKEN || ""`
    - `account = accountId(saved.account || env META_AD_ACCOUNT_ID || "")`
    - `rate = saved.rate > 0 ? Number(saved.rate) : null` (there is no environment rate)
    - `token_source` is `saved` when a saved token opened, else `env` when the variable is set, else `none`
    - `metaView` returns `{connected: !!(token && account), account, rate, token_source}`

### 4.12 Saving the Meta connection (`saveMeta`, `meta-ads.ts:61-74`)
- Start from `next = {...saved}`.
- **`clear`:** `next = {}`, changed = `["everything saved here"]`. Everything else in the body is ignored.
- Otherwise:
  - **token:** when the trimmed token is non-empty and differs from the opened saved token, `next.token = seal(trimmed)` and `"token"` is changed. A blank token keeps the saved one; a token cannot be removed except with `clear`.
  - **account:** when `account !== undefined` and `accountId(account) ≠ accountId(saved.account)`, `next.account = digits || undefined` and `"account"` is changed.
  - **rate:** when `rate !== undefined` and `(rate || undefined) !== saved.rate`, `next.rate = rate || undefined` and `"rate"` is changed (null removes it).
- **Always** writes `saveStoreMeta({kc_meta: next})`, even with no change; undefined keys disappear in JSON.
- Clears the Insights cache.
- Returns `changed`.

### 4.13 Expenses rules
- An amount is whole taka, ≥ 1.
- A day is a Dhaka calendar day typed by staff.
- The category must be one of the 9 values.
- Product purchases are **not** expenses; they come in through the cost price.
- Ad spend is expenses with category `ads`.
- `money.expenses_month` uses the calendar month; profit uses the last 30 days.

---

## 5. Background jobs and event handlers

1. **`kc-owner-morning`** (`jobs/owner-morning.ts`). Cron `0 3 * * *`, read in **UTC**, which is 09:00 Dhaka.
   - It returns at once when `TELEGRAM_BOT_TOKEN` is unset. It does not check `TELEGRAM_CHAT_ID`; `tellOwner` then only logs.
   - It runs the full `dashboard()` and sends `TG.morning` (`lib/telegram.ts:165-191`). The text is Telegram HTML.
   - Lines, joined with `\n`:
     1. `☀️ <b>Good morning</b>`
     2. `Yesterday:  <b>{taka(yesterday.total)}</b>  from {plural(n,"order")}` (two spaces each side of the figure)
     3. Either the "To do" block or `\nNothing is waiting.`
     4. The "Money" block, if any line in it applies.
   - **To do** lists only the non-zero items, each `•  ` prefixed, under `\n<b>To do</b>`: "N order(s) to confirm", "N order(s) to send", "N open ticket(s)", "N product(s) out of stock", "N product(s) expired", "N product(s) expiring soon".
   - **Money** lists only the amounts > 0: "Cash on delivery to come:  <b>৳…</b>", "Customers owe you:  <b>৳…</b>", "You owe suppliers:  <b>৳…</b>".
   - `plural(n, one) = "${n} ${n===1 ? one : one+"s"}"`.
   - Inputs: `yesterday`, `waiting.to_confirm`, `waiting.to_ship`, `support.open`, `attention.out_count`, `expired_count`, `expiring_count`, `money.cod_due.total`, `customer_due.total`, `supplier_due`.
   - Sending (`tellOwner`, `telegram.ts:18-41`): `POST https://api.telegram.org/bot<token>/sendMessage` with `{chat_id, text, parse_mode:"HTML", link_preview_options:{is_disabled:true}}`, a timeout of 8 s, once per comma-separated chat id. It never throws.
2. **`order.placed` → `order-cost`** (`subscribers/order-cost.ts`): writes the line `kc_cost` snapshot (§2.2). A missed snapshot only means today's cost is used.
3. **`order.placed` → `order-capi`** (`subscribers/order-capi.ts`): see §6.2.

---

## 6. Outside services

### 6.1 Meta Marketing API (Graph)
- **Base:** `https://graph.facebook.com/{META_GRAPH_VERSION||"v25.0"}/{path}?{params}`. A full URL (a `paging.next`) is used as given.
- **Auth:** the header `authorization: Bearer <token>`. The token is never in the URL the shop builds.
- **Timeout:** 20 s per call (`AbortSignal.timeout(20000)`).
- **Errors:** an unreadable body is treated as `{}`. When `!res.ok || json.error`, throw `json.error.message || "Meta answered <status>"` (`meta-ads.ts:77-83`).
- **Account check:** `GET act_{account}?fields=name,currency,account_status` → `{name, currency, active: account_status===1}`.
- **Insights:** `GET act_{account}/insights` with:
  - `level=campaign`
  - `fields=campaign_name,spend,impressions,clicks,reach,actions`
  - `limit=200`
  - `time_range={"since":"<dhakaDay(dhakaMidnight(days−1))>","until":"<dhakaDay(now)>"}` (JSON)
- **Paging:** follow `paging.next` at most 4 more times, so at most 5 pages and 1000 campaign rows. Rows past that are silently dropped.
- **Calls:** each report load makes 2 or more calls (the account check, then the Insights pages).
- **Untried:** this has never been run with a real token. App Review or business verification may be needed.

### 6.2 Meta Conversions API (`subscribers/order-capi.ts:13-37`)
- **When:** on `order.placed`, only when both `META_PIXEL_ID` and `META_CAPI_TOKEN` are set. It loads the order (`getOrder`) and skips counter orders.
- **Request:** `POST https://graph.facebook.com/v21.0/{pixel}/events?access_token={urlencoded token}`. The version is **hard-coded v21.0**, and the token **is in the query string**.
  - Content type JSON, timeout **8 s**.
- **Body:** `{data:[{...}]}` with one event:

  | Field | Value |
  |---|---|
  | `event_name` | `"Purchase"` |
  | `event_time` | `floor(created_at/1000)` |
  | `event_id` | `order.id` |
  | `action_source` | `"website"` |
  | `event_source_url` | `STOREFRONT_URL` |
  | `user_data.ph` | `[sha256hex("88"+01XXXXXXXXX)]`, only when a phone is known |
  | `user_data.country` | `[sha256hex("bd")]` |
  | `custom_data.currency` | `"BDT"` |
  | `custom_data.value` | `Number(order.total)` (shipping and tax included) |
  | `custom_data.order_id` | `String(display_id)` |
  | `custom_data.contents` | `[{id: product_id, quantity, item_price: unit_price}]` |

- **Deduplication:** the storefront pixel fires `Purchase` with `eventID = order.id` (`storefront/src/modules/order/templates/order-completed-template.tsx:51`, `modules/layout/components/analytics/index.tsx:21`), so Meta counts the purchase once.
- **Failure:** a non-2xx answer is logged as `[capi] <order id>: <status> <first 200 chars of the body>`, and an exception is logged the same way. Nothing is retried, and the order flow is never blocked.
- **Not sent:** e-mail, IP address, user agent, `fbp`/`fbc`, or a test event code.

---

## 7. Behaviour Medusa provides that this domain relies on

The clone must compute these itself.

1. **Line item totals** (`node_modules/@medusajs/utils/dist/totals/line-item/index.js:45-105`):
   - `currentQty = quantity − return_received_quantity − return_dismissed_quantity`. Requested-but-not-received pieces still count.
   - With tax-inclusive prices, `subtotal = unit_price·currentQty/(1+Σrates/100)`; otherwise `unit_price·currentQty`.
   - `discount_subtotal = adjustmentSubtotalPerItem·currentQty`.
   - `tax_total = tax(subtotal − discount_subtotal)`.
   - `total = subtotal − discount_subtotal + tax_total`.
   - These are BigNumbers with no rounding to paisa (e.g. a tax of 25.434782…).
   - So `items.total` and `items.tax_total` already shrink when a return is received.
2. **Order totals** (`node_modules/@medusajs/utils/dist/totals/cart/index.js:106-116`):
   - `tax_total = items tax + shipping tax`.
   - `total = subtotal(items+shipping) + tax_total − discount_subtotal − credit_lines_total`.
   - So `order.total` also drops after a received return. `cashup.ts:24` relies on this: the drawer uses payment amounts instead.
3. **`item.detail.return_requested_quantity` and `return_received_quantity`:** set by Medusa's return workflows (request, confirm, receive). The till runs all three at once.
4. **`payment_collections.payments.{amount, captured_at}`:** for COD orders the payment is captured on delivery (`markDelivered`); counter sales are captured at once.
5. **`order.status`:** Medusa's own `canceled` (one l) from its cancel screen. Delivered website orders stay `pending` (the lifecycle lives in metadata).
6. **Cart metadata is copied onto the order** at `completeCartWorkflow`; this carries `kc_attr`.
7. **The `order.placed` event**, which feeds `order-cost` and `order-capi`.
8. **Inventory levels:**
   - `stocked_quantity` and `available_quantity` (`= stocked − reserved`) per location.
   - `required_quantity` per variant–inventory link.
   - `manage_inventory` and `allow_backorder` on the variant.
9. **Variant and product status and metadata;** support-ticket and review counts are the shop's own tables.
10. **Order fields this domain does not use.** It reads none of `subtotal`, `discount_total` or `shipping_total`. `ORDER_FIELDS` (`lib/orders.ts:14-20`) fetches them for the CAPI order, but only `total` is used.
    - Delivery charges reach the books only inside `order.total`; they are absent from profit and from `productSales`.
    - Discounts reach the books only inside `items.total`.
11. **Refunds are the shop's own records.** Refund figures come from `metadata.kc_returns` (`counter-sale.ts:201-212`), never from Medusa refund records or `refundable_total`.
12. **How sections 7.1 and 7.2 were established.** They come from Medusa's totals helper and the comment at `cashup.ts:24`; the call path from an order `query.graph` read into the helper was not traced. Confirm on a running Medusa that a read order's `items.total` shrinks after a received return.

---

## 8. Edge cases and past bugs the clone must not reintroduce

1. **A fixed `take` cap stops without a word.**
   - Before `readOrders`, `readRows` and `graphAll`, the dashboard's stock figures (2,000 variants), the profit's cost snapshots (20,000 lines: profit quietly used today's cost) and the month report were short, with no error anywhere.
   - Read every row, or throw. `read-all.unit.spec.ts` and `order-feed.unit.spec.ts` fail on a new cap.
   - Still capped: `listWriteOffs` `take:1000` (the dashboard's 30-day loss) and the expenses `last` read `take:300`. Keep them, or fix them on purpose.
2. **Old open orders must stay on the desk.** The dashboard's `waiting` counts used to stop at 30 days; they now also read pending orders up to 365 days old.
3. **Products with no cost price are never treated as free.** They are left out and reported (`unknown_sales`, the coverage warning).
4. **The cost snapshot comes from the `order_line_item` entity.** `order.items.metadata` does not carry it.
5. **Tax is not the shop's money.** Profit sales are `item.total − item.tax_total`.
6. **The refund books keep paisa** (the ৳544.05 case). Only the drawer is whole taka.
7. **A refund by `due` is not money.** It is left out of the report's `refunds` and `creditCollected`, but it **is** included in the dashboard's `today_split.refunds`, `net_today` and `net_month` (`refundsSince` sums every key). Keep or fix this deliberately (§10).
8. **Possible double deduction:** `net_today` and `net_month` subtract refunds from `Σ items.total`, which Medusa has already reduced for received returns, so a return of a sale from the same window is taken off twice. This is not verified on data (§10).
9. **Rates are null, never 0%,** when there is nothing to divide. The admin shows "–".
10. **A courier return is stored as `kc_courier.status = "cancelled"`.**
    - `countsAsSale` and `orderRates` look only for `"cancelled"`.
    - `stageOf` also accepts `"returned"`.
    - If the clone ever stores `"returned"`, it must update both rules, or returned parcels will count as sales.
11. **An order cancelled on Medusa's own screen after it was confirmed** counts as confirmed in the confirmation rate and as cancelled in the cancellation rate.
12. **The dashboard's `stageOf` sees no `fulfillments`,** because they are not in the fields read. An order delivered by hand counts as delivered only through `kc_courier.status`.
13. **The month parameter fails silently.** An invalid `month` returns the current month, not 400. The two routes use different regexes (E2 is strict; E3 accepts `13`).
14. **The text window `"ym-01".."ym-31"`** works because the days are `YYYY-MM-DD` text compared as text.
15. **Write-off reason:** `"reason".replace("_"," ")` replaces only the first underscore. Expense kinds replace every one (`/_/g`).
16. **The CSV percent is 60, the workbook's is 0.6** (shown as 60%).
17. **Campaign names:** case-sensitive in `adsReport`, case-insensitive in `joinMeta`.
18. **ROAS bases:**
    - The Meta-side ROAS uses only the `facebook` channel's sales (not `facebook_free`).
    - `ads.roas` uses all PAID channels against all `ads` expenses.
19. **Meta errors are not cached**, so every page load retries. A save clears the cache.
20. **The Meta token never goes back to the browser,** and History records only the names of the changed fields.
21. **Secrets sealed with `COOKIE_SECRET`** are lost if it changes. The value then reads as empty and the environment is used.
22. **Settings writes go through `saveStoreMeta`** (read again and merge one key). A read-then-write of the whole metadata once reverted another screen's save.
23. **Creating an expense writes no History line;** edit and delete do. An exact clone keeps this, or adds a line on purpose.
24. **`money.supplier_due` can go negative** if a purchase was overpaid; it is not clamped.
25. **Medusa returns unrounded BigNumber line taxes.** Sums are rounded once at the end. A paisa clone that rounds per line can differ by a paisa per line from today's figures; the `till-math-drift` tolerance (5 paisa) is the precedent.
26. **`setup.products` counts variants, not products,** despite its name.

---

## 9. Tests to port (one line each, numbers kept)

**`finance.unit.spec.ts`**
- `countsAsSale`:
  - pending with `{}` → true
  - completed + confirmed + delivered → true
  - status `canceled` → false
  - `kc_confirmation` cancelled → false
  - courier `cancelled` → false
  - metadata null → true
- `averageCost`:
  - (6,150,10,100) = 118.75
  - (10,100,10,200) = 150
  - (0,150,10,100) = 100
  - (−2,150,10,100) = 100
  - (6,null,10,100) = 100
  - (3,100,4,133.33) = 119.05
- `purchaseTotal`: 12×300 + 5×412.5 = 5663; empty = 0
- `lineRefund`:
  - (390,2,1) = 195
  - (390,2,2) = 390
  - (1000,3,3) = 1000
  - three single returns of ৳1000 / 3 → [333.33, 333.34, 333.33], summing to exactly 1000
  - 544.05 → 181.35 ×3
  - (390,2,0) = 0
  - (390,0,1) = 0
  - (390,2,5) = 390
- `refundTotal`:
  - lines 390/2/2 + 395/1/1: paid 785 → 785; already 195 → 590; paid 0 → 0; paid 500 already 600 → 0
  - 544.05 cases → 544.05 and 181.35
- `grossProfit`:
  - [390/2/120, 395/1/450] → sales 785, cost 690, profit 95, margin 12, units 3
  - [395/1/450] → profit −55, margin −14
  - [390/2/120, 2550/1/null] → sales 390, cost 240, profit 150, margin 38, unknown_units 1, unknown_sales 2550
  - pieces 0 → all zero; [] → 0
  - 585/3/118.75 → cost 356.25, profit 228.75, margin 39
- `netProfit`: (250,450) = −200; (250,0) = 250; (1000,300,356.25) = 343.75
- `writeOffLoss`: [3×118.75, 2×null] = 356.25
- `drawer`:
  - (0,22225,7170) → 15055
  - (1000,195,0,1195) → diff 0
  - (500,1000,200,1280) → −20
  - (500,1000,200,1370) → 70
  - (1000,544.05,0) → 1544
  - (1000,544.05,181.35,1363) → 1363, diff 0
  - 0.1+0.2 → 0
- `changeDue`: (600,544.05) = 55.95; (7000,6580) = 420; (6000,6580) = −580
- `spreadDiscount`:
  - [390,395],50 → [24.84,25.16]
  - [585],50 → [50]
  - [200,200,200],100 → [33.33,33.33,33.34]
  - [195,2940,3290,150],777 sums to 777
  - 0 → zeros
  - [] → []
  - [100,50],500 → [100,50]
  - −20 → zeros
- `taxPart`:
  - (115,15,incl) = 15
  - (195,15,incl) = 25.43
  - (105,5,incl) = 5
  - (118,18,incl) = 18
  - (100,15,top) = 15
  - (195,9,top) = 17.55
  - rate 0 or amount 0 → 0
- `taxDue`: (1500,400) → to_pay 1100; (300,450) → credit 150; (0,0) → 0/0
- `splitPayment`:
  - 500 cash + bkash 200 → {cash 300, bkash 200}
  - 544.05 cash + due 44.05 → {cash 500, due 44.05}
  - 500 card → {card 500}
  - same method → {cash 500}
  - due 900 of 500 → {due 500}
  - 333.33 with card 111.11 adds up exactly
- `dueLeft`: (500,200,0) = 300; (500,200,300) = 0; (500,600,0) = 0
- `maxDiscount`: (585,10) = 58; null → 585; 0 → 0
- `netSales`: (5100.4,309.69) = 4790.71
- `orderRates`, ten orders:
  - placed 10, confirmed 6, refused 2, delivered 3, returned 1, cancelled 3
  - rates 75 / 75 / 30
  - [] → all null; one waiting order → confirmation null
- `salePrice`:
  - (295,%,10) = 266
  - (300,%,15) = 255
  - (300,fixed,50) = 250
  - (40,fixed,100) = 1
  - (1,%,10) = null
  - (4,%,10) = null
- `roas`: (3000,1500) = 2; (1000,300) = 3.33; (1000,0) = null
- `costPerOrder`: (1500,2) = 750; (1500,0) = null

**`ads.unit.spec.ts`**
- `channelOf`:
  - fbclid → facebook
  - gclid → google_ads
  - fbclid + social → facebook_free
  - facebook + paid_social → facebook
  - google + cpc → google_ads
  - ref www.google.com → search
  - ref l.facebook.com → facebook
  - ref www.youtube.com → other
  - null and {} → direct
- `adsReport`, five orders, spend 1500:
  - facebook {orders 2, kept 1, cancelled 1, sales 1000, cancel_rate 50}
  - direct {orders 1, sales 300}
  - campaign "eid" {facebook, 2 orders, 1000}
  - ads {sales 3000, kept 2, spend 1500, roas 2, cost_per_order 750}
  - empty → roas and cpo null
  - tagged 4 of total 5

**`meta-ads.unit.spec.ts`**
- `parseInsights`:
  - " Eid Sale " with spend "123.45" → {Eid Sale, 123.45, 1000, 20, 900, purchases 3}
  - omni_purchase 4 is preferred over purchase 1
  - no actions → purchases 0, clicks 0
- `toTaka`: (500,BDT) = 500; (10,USD,122.5) = 1225; no rate → null
- `accountId`: "act_1234567890" → "1234567890"; " 123-456 " → "123456"
- `joinMeta`:
  - "eid sale" matches the facebook "Eid Sale" (orders 11, sales 13200); roas 13200/1200 = 11
  - an unmatched row → real null, roas null
  - spend_bdt null → roas null

**`report-xlsx.unit.spec.ts`** (fixture: Oct 2026, salesTotal 439069.95, counterTotal 213824.95, profit.sales 104999.65, unknown_sales 246111.3, margin 60, nine days, three expenses, one purchase of 5663, no write-offs)
- the five sheet names, in order
- A1 = "<shop>: how October 2026 went"
- "Total sales" B = 439069.95, with a ৳ format, in green
- the cost row is red; "Tax to hand over" is orange
- the margin cell is 0.6 with format `0%`
- the note text sits in column C
- A4 contains "covers only 30%"; net −1500 shows red; with `unknown_sales` 0 there is no "Careful"
- "Sales each day": ySplit 4; header B4 "Website sales"; Total D is `SUM(D5:D13)`; the B total result is 225245; row 9 (2026-10-05) shaded `FFE3F4EA`; A5 is a Date
- "Stock thrown away" A5 = "Nothing this month."

**Other unit specs**
- `read-all.unit.spec.ts`: 12,345 rows read in full; 3000 and 0 rows; throws past a ceiling of 3000; `graphAll` skips 0..7000 ordered by id ASC; no new `take: 2000|3000|5000|10000|20000`
- `order-feed.unit.spec.ts`: 25,321, 10,001 and 20,001 rows read in full; an empty fourth page; throws past `max`; no order list read with a take of 100 or more
- `expiry.unit.spec.ts`:
  - daysToExpiry("2026-10","2026-10-31") = 0, ("2026-10","2026-10-05") = 26, ("2026-10","2026-11-01") = −1, ("2028-02","2028-02-01") = 28
  - expiryState("2026-12" on 2026-10-05) = soon; "2027-01" = ok
  - batchesLeft: stock 20 → 10+10; 14 → 4+10; 7 → 7 of the newest; 25 with base 2026-11 → 5+10+10; 0 → []
- `telegram.unit.spec.ts`: morning with yesterday 131769.25 / 84 → "Yesterday:  ৳1,31,769.25  from 84 orders", "3 orders to confirm", "5 products out of stock", "Customers owe you:  ৳295", and no expired / suppliers / to send; a quiet morning → "Nothing is waiting."; no bot → false and no throw

**End-to-end specs**
- `e2e admin/dashboard.spec.ts`:
  - every rate is null or an integer 0..100
  - confirmed + refused ≤ placed
  - counter today ≤ all today
  - `net_today ≤ today.total + 0.005`
  - adding an expense of N raises `money.expenses_month` by N; deleting it restores it
- `e2e admin/shop-books.spec.ts`: `GET /admin/kc/report?format=csv` → 200, `text/csv`, and it contains "Profit on the products", "Profit after all costs", "Cash taken" and "Customers still owe you"
- `e2e admin/attribution.spec.ts`: visiting with `utm_source=facebook&utm_medium=paid&utm_campaign=E2E Eid&fbclid=…` sets the `kc_attr` cookie; the COD order then carries those 4 keys; `/admin/kc/ads?days=7` shows facebook orders > 0 and campaign "E2E Eid" under facebook

**Missing today:** there is no unit spec for `assembleBooks`, `dashboard()`, `taxReport`, `monthReport` (CSV) or `loadAds`. Add them in the clone, using §4.

---

## 10. Open questions

1. **`net_today` / `net_month` deduction:** do they subtract a same-window counter return twice (once through Medusa's reduced `items.total`, once as a refund), and do they wrongly include `due` refunds? Clone it exactly, or fix it? The owner decides.
2. **Paisa rounding of Medusa's line tax:** round per line in the clone (simpler, may move figures by a paisa), or keep exact rationals and round the sums?
3. **Returns that were requested but not received:**
   - Medusa's `item.total` still includes them, while `profitLine` drops them from `pieces`, so sales and cost are briefly mismatched.
   - Dismissed returns go the other way.
   - Which should the clone follow?
4. **Courier `"returned"` status:** should a courier `"returned"` status be treated like `"cancelled"` in `countsAsSale` and `orderRates`?
5. **`owing` in the month report** is the balance as of now. Should it be the balance at the month end?
6. **COD unpaid** only sees orders from the last 30 days. Should it be all time?
7. **Medusa's error shapes:** the exact 400 body of a zod failure and the 404 message for an unknown expense id were not read from Medusa's source. Confirm them against a running Medusa before cloning.
8. **Delete:** `MedusaService` generates `delete` and `softDelete` as separate methods (`node_modules/@medusajs/utils/dist/modules-sdk/medusa-service.js:18,154`), so `deleteExpenses` is a **hard** delete, and `deleted_at` is never set from this route. The clone may hard delete too. Read only, not run.
9. **Meta API versions:** Insights uses v25.0 and CAPI v21.0. Should they be unified? Should the CAPI token move from the query string to the body or a header?
10. **Insights paging:** should it be raised past 5 pages, or report when there are more?
11. **Whether the Expo app sends `kc_attr`** was not checked (the storefront does; the app sends `kc_source:"app"`).
12. **`listWriteOffs` `take:1000` cap:** keep it or remove it.
