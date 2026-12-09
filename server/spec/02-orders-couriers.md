# 02 — Website orders after checkout: life cycle, Order desk, couriers, tracking, printing, messages

Placeholders used below: `{SHOP}` = the shop's display name (env `STORE_NAME`), `{STOREFRONT}` = env `STOREFRONT_URL` (no trailing slash), `{CC}` = env `STORE_COUNTRY` (default `bd`), `{API}` = the backend's public address. All paths are relative to `backend/src/` unless they start with another top folder. Money in the current system is whole BDT as a decimal number (Medusa v2); the clone stores paisa `i64` and must format with the same `taka()` rule (§4.R60).

## 1. Scope

Covers everything that happens to a **website (or app) order** after the cart is completed: the order-phone rule enforced at completion, the `order.placed` handlers, the stage machine, the Order desk list, staff confirm / cancel, the customer's SMS confirm link, courier booking (Steadfast, Pathao, CarryBee), courier status sync job and webhooks, "Delivered by hand", returned-parcel restock, the risk card, the guest tracking page, printable documents (invoice, packing slip, delivery label, till receipt, barcode labels), the customer invoice, e-mail preview, and every SMS / e-mail / Telegram text these send. Courier settings (keys, on/off, sealing) are included because booking depends on them.

Not covered (other specs): checkout and payment gateways, counter sale internals (only where they touch these files), loyalty rules (only the call from `markDelivered`), dashboard figures (they consume `stageOf`), finance formulas.

Read in full: `lib/order-lifecycle.ts`, `lib/orders.ts`, `lib/couriers.ts`, `lib/carrybee.ts`, `lib/courier-settings.ts`, `lib/courier-sync.ts`, `lib/restock.ts`, `lib/risk.ts`, `lib/print.ts`, `lib/barcode.ts`, `lib/sms-texts.ts`, `lib/sms.ts`, `lib/telegram.ts`, `lib/emails.ts`, `lib/order-meta.ts`, `lib/order-feed.ts`, `lib/order-access.ts`, `lib/confirm.ts`, `lib/order-rules.ts`, `lib/key-lock.ts`, `lib/http-timeout.ts`, `lib/tokens.ts`, `lib/phone.ts`, `lib/flags.ts`, `lib/urls.ts`, `lib/taka.ts`, `workflows/hooks/complete-cart.ts`, `subscribers/{order-sms,order-telegram,order-cost}.ts`, `jobs/courier-sync.ts`, every route file and validator listed in §3, `modules/sms/service.ts`, `modules/email/service.ts`, `lib/__tests__/carrybee-hook.unit.spec.ts`, Medusa's core-flows workflows create-fulfillment, create-shipment, mark-order-fulfillment-as-delivered, cancel-order, capture-payment (comments stripped).

Read in part: `api/middlewares.ts` (lines 1-80 and 125-172; 81-124 only through grep), `lib/roles.ts` (15-100), `lib/rate-limit.ts` (1-60), `lib/activity.ts` (1-33), `lib/session-guard.ts` (1-40), `lib/counter-stock.ts` (`changeStock`, `linkBarcode`), `lib/counter-catalogue.ts` (`pricedVariants`), `lib/loyalty.ts` (`awardForOrder`), `lib/cart-guard.ts` (allow list), `tools/mock-gateways/server.js` (86-135, courier reply shapes), Medusa `framework/dist/http/router.js` (auth defaults) and `middlewares/error-handler.js`, `core-flows` complete-cart (reservation step only) and `utils/dist/core-flows/events.js` (event names), e2e specs `admin/order-desk.spec.ts` (15-116), `admin/sales-and-couriers.spec.ts` (90-130), `api/orders.spec.ts` (30-47, 112-140). §9 is otherwise built from test titles (`describe`/`it`/`test` lines), not test bodies. Not opened: the admin UI pages (Order desk, order cockpit widget, Courier settings page) and the storefront track / confirm / order pages, apart from the API wrappers in `admin/lib/kc.ts` and `storefront/src/lib/data/kc.ts`.

## 2. Data

### 2.1 Order (Medusa entity) — fields this domain reads
`id` (string `order_…`), `display_id` (int, shown as `KC-{n}` / `#{n}`; invoices and couriers use `KC{n}` with no dash), `email`, `status` (`pending` | `canceled` | … — **nothing in this shop ever moves it to `completed`**: no `completeOrderWorkflow` call exists, so delivered orders stay `pending`), `created_at`, `total`, `subtotal`, `item_subtotal`, `item_total`, `shipping_total`, `discount_total`, `tax_total`, `currency_code`, `metadata` (§2.2), `customer_id`, `cart.id`, `shipping_address.{first_name,last_name,phone,address_1,address_2,city,province,postal_code}`, `shipping_methods[0].name`, `items[].{id,title,product_title,variant_title,variant_sku,quantity,product_id,product_handle,variant_id,thumbnail,unit_price,total,metadata,compare_at_unit_price,product.metadata,detail.fulfilled_quantity,detail.return_received_quantity}`, `fulfillments[].{id,labels[].tracking_number,delivered_at,shipped_at,created_at}`, `payment_collections[].{id,status,payments[].{id,provider_id,amount,captured_at}}`. The standard read list is `ORDER_FIELDS` (lib/orders.ts:14-25).

Payment provider ids: `pp_system_default` = cash on delivery (`COD_PROVIDER`, lib/orders.ts:12), `pp_bkash_bkash`, `pp_sslcommerz_sslcommerz`.

### 2.2 `order.metadata` keys (type in lib/order-meta.ts:28-60; registry `KNOWN_KC_NAMES` lib/order-meta.ts:66-75)
Cart metadata is copied onto the order at completion, so the first group originates in the cart. A shopper may only set `kc_note`, `kc_sms_ok`, `kc_phone`, `kc_source` (only `"web"`/`"app"`), `kc_attr` (lib/cart-guard.ts:10-19); every other `kc_` key is stripped from cart writes.

| Key | Type | Written by | Meaning |
|---|---|---|---|
| `kc_note` | string ≤300 (storefront slices to 300) | checkout (cart) | rider note; printed on slip and label |
| `kc_sms_ok` | bool | checkout | consent to marketing/reminder SMS (other domain) |
| `kc_phone` | string | checkout | phone as typed/normalised (other domain) |
| `kc_source` | `"web"`/`"app"` | checkout | shown on the desk (`source`) |
| `kc_attr` | `{utm_source?,utm_medium?,utm_campaign?,utm_content?,fbclid?,gclid?,ref?}`/null | checkout | ad attribution (other domain) |
| `kc_confirmation` | `"pending"`/`"confirmed"`/`"cancelled"` | `order-sms` subscriber (initial), `decideOrder`, booking route (pending→confirmed), counter sale (`confirmed`) | the confirm-by-phone decision |
| `kc_confirmed_by` | `"customer"`/`"staff"` | `decideOrder` (also counter sale: staff) | who decided |
| `kc_confirmed_at` | ISO string | `decideOrder` | when decided (tracking step time) |
| `kc_payment` | `"cod"`/`"prepaid"` | `order-sms` subscriber; counter sale (`prepaid`) | COD or paid online |
| `kc_staff_note` | string ≤500 | `decideOrder` when a note is given (overwrites) | staff note from the confirm/cancel call |
| `kc_courier` | object, below | booking route, `applyCourierStatus`, delivered-by-hand | the parcel record |
| `kc_restocked` | `{at: ISO, by: user id or null, lines:[{variant_id,quantity,title}]}` or `null` | `restockReturned` / `undoRestock` | goods of a returned parcel put back on the shelf |
| `kc_channel` | `"counter"` | counter sale only | marks a till sale; exempts from phone rule, desk, SMS, Telegram, cashier print rule |
| `kc_counter_payment` | `"cash"`/`"bkash"`/`"card"`/`"due"` | counter domain | receipt "Paid by" |
| `kc_counter_parts` | `Record<method, number>` e.g. `{cash:300, bkash:200}` or `{due:790}` | counter domain | receipt rows per part |
| `kc_counter_trx` | string or null | counter domain | receipt bKash TrxID |
| `kc_returns` | `[{at, amount, by: cash/bkash/card/due, staff, note, items:[{id,quantity}]}]` (lib/order-meta.ts:23) | counter domain | receipt "Returned" line = Σ amount |
| `kc_counter_discount` (number), `kc_sale_key` (string), `kc_staff` (string/null), `kc_due_paid` (`[{at, amount, by, staff}]`, :21), `kc_offline` (`{id, receipt, sold_at, charged}`) | — | counter domain | not read in this domain |
| `kc_refill_sms`, `kc_abandoned_sms` | ISO | reminder jobs | other domain |
| `kc_paid_unplaced` | — | payment domain | lives on the **cart**, not the order (registered under `order` in `KNOWN_KC_NAMES`) |

`kc_courier` (`CourierInfo`, lib/order-meta.ts:15-19, plus fields the code writes that the type omits):

| Field | Type | Notes |
|---|---|---|
| `name` | string | `"steadfast"`/`"pathao"`/`"carrybee"`, or a free text name typed by hand (≤40), or `"manual"` |
| `consignment_id` | string or null | courier's id; key for webhook/sync lookup; hand delivery: the typed tracking or null |
| `tracking_code` | string or null | Steadfast: its tracking code; Pathao and CarryBee: = consignment_id |
| `tracking_url` | string, optional | Steadfast `https://steadfast.com.bd/t/{tracking_code}`; Pathao `https://merchant.pathao.com/tracking?consignment_id={id}&phone={01XXXXXXXXX}`; CarryBee none |
| `status` | `"booked"`/`"in_transit"`/`"delivered"`/`"cancelled"` | **`"returned"` is never written** (a courier's return is stored as `"cancelled"`); readers still accept `"returned"` |
| `courier_status` | string | the courier's own last word (raw). Never name a key `raw_*` (Medusa corrupts it) |
| `fulfillment_id` | string or null | null between "courier accepted" and "shipped in the books" (= resumable) |
| `booked_at` | ISO | set at booking / hand delivery |
| `updated_at` | ISO | set on every applied status change (not in the type) |
| `delivered_at` | ISO | only the "never booked, delivered by hand" path writes it |

**setOrderMeta rule.** Writes always go through `setOrderMeta` (lib/orders.ts:54-62): re-read the order's metadata (falls back to the given object if the re-read throws), shallow-merge the patch over it, write the whole metadata. The clone should do a single `UPDATE … SET metadata = metadata || $patch` (or typed columns) inside the per-order serialisation.

### 2.3 Other stored things
- **Order line item metadata** `kc_cost` (number ≥0): snapshot of `variant.metadata.kc_cost` written on `order.placed` (subscribers/order-cost.ts:10-23; `costOf` counter-rules.ts:52-55: null/""/non-finite/negative → none). Existing line metadata is kept (merge).
- **Fulfillment** (Medusa): created with `labels:[{tracking_number, tracking_url||"", label_url||""}]`, `packed_at`, then `shipped_at` (shipment), `delivered_at`. Item detail counters `fulfilled_quantity` (on fulfillment), `shipped_quantity` (shipment), `delivered_quantity` (delivery), `return_received_quantity` (returns, other domain).
- **Inventory**: reservations made at cart completion for variants with `manage_inventory`; fulfillment deletes the reservation and lowers `stocked_quantity` (§7).
- **Payment** capture records (`captured_at`) and an order transaction `reference:"capture"`.
- **store.metadata.kc_couriers** (lib/courier-settings.ts:12): `{ steadfast?: Entry, pathao?: Entry, carrybee?: Entry }`, `Entry = { on?: bool, <field>: string }`. Secret fields are stored sealed as `"enc:" + base64url(iv[12] ‖ gcmTag[16] ‖ ciphertext)`, AES-256-GCM, key = SHA-256 of env `COOKIE_SECRET` (the code has a hard-coded fallback when the env is unset; the clone must refuse to start without a secret instead). **If existing data is migrated, this format must stay byte-compatible.** Fields per courier (lib/courier-settings.ts:30-56):
  - steadfast: `api_key`🔒 (env `STEADFAST_API_KEY`), `secret_key`🔒, `webhook_token`🔒, `base_url`.
  - pathao: `client_id`🔒, `client_secret`🔒, `username`, `password`🔒, `store_id`, `base_url`.
  - carrybee: `client_id`🔒, `client_secret`🔒, `client_context`🔒, `store_id`, `sandbox` ("true"/empty), `webhook_secret`🔒, `webhook_reply`🔒, `base_url`. (Env names: `CARRYBEE_` + upper-case key.)
  - "Ready" key (`NEEDS`, :58): steadfast `api_key`, pathao `client_id`, carrybee `client_id`.
- **Variant**: `barcode` may be written by the barcode-label route (a generated shop code).
- **History** (`kc_activity` rows: `actor` = login e-mail or id or "someone", `kind`, `title` ≤200, `detail` ≤300), written by `record()` (lib/activity.ts:24-31), never throws.
- **In-memory state** (single process): per-order lock map, per-key lock map, courier config cache (30 s), Pathao token, SMS daily counter, sync "last alert" time, rate-limit buckets, role cache (30 s).

## 3. Endpoints (20 method + path pairs)

Auth defaults applied by the framework (framework/dist/http/router.js:86-104): every `/admin/*` route needs a signed-in staff **user** (session cookie, bearer or API key) else 401; every `/store/*` route needs the `x-publishable-api-key` header and optionally authenticates a customer; `/hooks/*` has **no** auth (each hook checks its own secret). On top, `cashierGuard` on `/admin/*` (lib/roles.ts:70-86): a removed login → 401 `{type:"unauthorized", message:"This login was removed. Ask the owner."}`; a cashier (or a user whose role lookup failed) may only call paths matching `TILL` = `/admin/kc/(counter/(items|sales|returns|barcode|customer|closing|dues|held|offline|loyalty)|print)(/|$)` (lib/roles.ts:45) plus a few GET shell paths, else 403 `{type:"not_allowed", message:"This login can only use the counter. Ask the owner if you need more."}`. So in this domain **cashier-callable: `GET /admin/kc/print` and `GET /admin/kc/print/barcodes`; everything else under /admin is owner only.**

Validation failures from `validateAndTransformBody` (zod) answer 400 `{type:"invalid_data", message}`. Thrown `MedusaError` maps to (error-handler.js:46-88): NOT_ALLOWED/INVALID_DATA 400, NOT_FOUND 404, DUPLICATE_ERROR 422, UNAUTHORIZED 401, UNEXPECTED_STATE and INVALID_ARGUMENT 500 **with the message kept**, anything else 500 "An unknown error occurred.". Body `{code?, type, message}`. A 5xx on `/store*`, `/admin*`, `/auth*` is also reported to the owner's Telegram (`reportServerErrors`, middlewares.ts route list); `/hooks/*` is not.

### E1. GET /admin/kc/cod-queue — the Order desk (owner)
api/admin/kc/cod-queue/route.ts:9-49. No input.
- Reads every order with `created_at >= now − 30 days` (`readOrders`, all pages, `ORDER_FIELDS`) plus `readOldOpenOrders(since)` = orders with `status = "pending"` and `created_at` in `[since − 335 days, since)` (lib/order-feed.ts:51-54). Because delivered orders keep status `pending`, old delivered orders are read too and then dropped by stage. Counter orders (`kc_channel = "counter"`) are filtered out. Throws (500) past 200,000 rows.
- Row: `{id, display_id, created_at, name: first+" "+last (empties skipped), phone: shipping phone as stored, city, total, items: ["{qty} × {product_title||title}"], address: address_1+", "+address_2, confirmation: status==="canceled" ? "cancelled" : kc_confirmation||"pending", stage: stageOf(o), source: kc_source||null, payment: kc_payment||"cod", courier: kc_courier||null, restocked: !!kc_restocked}`.
- Response: `{couriers: offeredCouriers(), to_confirm[], to_ship[], in_transit[], returned[], cancelled[]}` — lists cut by `DESK_LISTS` (§4.R5). Delivered orders appear on none. Order within a list = read order (newest first, then the older open ones newest first).
- `offeredCouriers` = `{ [c]: config[c].on }` for each `bookableCouriers()` in that order (lib/couriers.ts:26-29).

### E2. POST /admin/kc/orders/:id/confirmation — staff confirm or cancel (owner)
Body (api/admin/kc/orders/validators.ts:11-14, middleware middlewares.ts:129): `decision: "confirmed"|"cancelled"` (required, anything else 400), `note?: string` trimmed ≤500, nullable.
- Runs `decideOrder(id, decision, "staff", note)` (§4.R20-R26) under the order lock.
- 200 `{ok:true, confirmation: decision}` (also when the call was a no-op, e.g. confirming a Medusa-cancelled order); 404 `{message:"Order not found"}`; 400 `{message}` on any thrown error (e.g. "Order is already with the courier", Medusa cancel errors).
- Side effects: Medusa cancel (cancel only), metadata, SMS `order-confirmed` / `order-cancelled`. No History row.

### E3. POST /admin/kc/orders/:id/courier — book a parcel (owner)
Body (validators.ts:5-8, middlewares.ts:128): `courier?: "steadfast"|"pathao"|"carrybee"|null` (default = `bookableCouriers()[0]`), `note?: string` trimmed ≤300 nullable (sent to the courier as the rider note; **not** saved on the order).
Whole handler runs inside `withOrderLock(id)` (route.ts:17-76):
1. Re-read order; none → 404 `{message:"Order not found"}`.
2. `resume = resumableBooking(order)`; if not resume, `canBook(order)`; refused → 400 `{message: reason}` ("Order is cancelled" / "Parcel already booked").
3. If not resuming: call `bookParcel(courier, Parcel)` with `invoice: "KC{display_id}"`, `name: customerName` (first+last or "Customer"), `phone: shipping phone`, `address: fullAddress` (address_1, address_2, city, province, postal_code joined ", "), `cod: codAmount` (order total if COD else 0), `note`, `itemCount: Σ quantities || 1`, `description: "{product_title||title} x{qty}"` joined ", ". Then **immediately** save `kc_courier = {name, consignment_id, tracking_code, tracking_url, status:"booked", courier_status: booking raw status || "", fulfillment_id: null, booked_at: now}` and `kc_confirmation`: `"confirmed"` if it was `"pending"`, else unchanged (note: undefined stays undefined).
4. Fulfillment: reuse `fulfillments[0].id` if one exists, else `shipWholeOrder` (fulfil all items at their quantity with the tracking label, then create shipment with `no_notification: true`).
5. Save `kc_courier.fulfillment_id`.
6. SMS `order-shipped` (`SMS.shipped` with `courierLabel(name)`, tracking code, URL), e-mail `shipped`.
7. 200 `{courier: info}`. No History row. (No rate limit on any admin route or webhook in this domain.)
- Any throw in 3-6 → 400 `{message}` where message = `"{error}.{held}"` with the first `..` collapsed to `.`; `held` (only when the courier already accepted) = ` The parcel IS booked with {Label} (tracking {code}); press Book again to finish recording it. Do not book it in the courier's panel.` Logged as a warning. (So courier time-outs, refusals and Medusa workflow failures all answer 400.)
- A resumed booking re-sends the shipped SMS and e-mail.
- The API allows booking a `pending` order (booking confirms it, silently: no confirmed SMS, no `kc_confirmed_by/at`). The admin UI hides Book until confirmed (e2e order-desk.spec.ts:87-92).

### E4. POST /admin/kc/orders/:id/delivered — mark delivered by hand (owner)
Body (validators.ts:18-21): `courier?: string` trimmed ≤40, `tracking?: string` trimmed ≤40 (both nullable, any text).
api/admin/kc/orders/[id]/delivered/route.ts:18-57:
- Read order; none → 404. `canMarkDelivered` (outside the lock) refused → 400 `{message: reason}`.
- **With a `kc_courier` record:** `applyCourierStatus(order, "delivered", "reported by hand (courier did not update)", "staff", patch)` where patch = `{name: courier}` if given, plus `{tracking_code: tracking, consignment_id: tracking}` if given. Its boolean result is ignored.
- **Without one:** inside the order lock, re-read; if gone, not deliverable or a courier record appeared → return false → 400 `{message:"Order is already delivered, booked or cancelled: refresh the page"}`. Else: name = typed courier or `"manual"`; if `tracking` given and the order has no fulfillment → `shipWholeOrder(label tracking)`; save `kc_courier = {name, consignment_id: tracking||null, tracking_code: tracking||null, status:"delivered", courier_status:"delivered by hand", booked_at: now, delivered_at: now}`; `markDelivered` on a fresh read; SMS `order-delivered`; e-mail `delivered`.
- Then History `sale.delivered`, title `Order KC-{n} marked delivered by hand`, detail `{courier||"no courier given"}{" · tracking "+tracking}` + ` — cash, SMS and loyalty points recorded as delivered`. 200 `{ok:true}`.

### E5. POST /admin/kc/orders/:id/restock — returned goods back on the shelf (owner)
No body. `restockReturned(id, by = auth actor id or null)` under the order lock (lib/restock.ts:25-55), see §4.R40-R44. 200 `{display_id, pieces, uncounted: string[] (titles), failed: string[] (titles)}`. Errors: 404 "Order not found"; 400 `canRestock` reasons or "Nothing to add: no stock left the shelf for this parcel". History `stock.restock`, title `Returned parcel KC-{n}`, detail `{pieces} pieces back on the shelf` + `; failed: {titles}` if any.

### E6. DELETE /admin/kc/orders/:id/restock — undo (owner)
`undoRestock` (lib/restock.ts:57-71). 200 `{display_id, pieces (actually taken off), short (asked − taken)}`. 400 "Nothing was added back for this order"; 404. History `stock.restock`, detail `Undone: {pieces} pieces taken off the shelf` + `; {short} were no longer there` if short>0.

### E7. GET /admin/kc/orders/:id/risk — the order card ("cockpit") (owner)
api/admin/kc/orders/[id]/risk/route.ts:11-64. 404 `{message:"Order not found"}`. Response:
`{id, display_id, created_at, stage: cardStage(o), cod: isCod, paid: !cod || any payment captured, payment_label: {"Cash on Delivery"|"bKash"|"Card / mobile banking"} by first payment's provider (default COD; unknown → raw id), confirmation: kc_confirmation||"pending", confirmed_by|null, confirmed_at|null, staff_note: ""|text, rider_note: ""|kc_note, courier: kc_courier|null, restocked: Σ kc_restocked.lines.quantity | null, couriers: offeredCouriers(), risk: phoneRisk(shipping phone, exclude this order) (§4.R50), phone|null, customer:{name, phone|null, email: real e-mail or null (hasRealEmail: has "@" and not ending "@phone.invalid"), address: address_1+", "+address_2, city|""}, money:{items: item_subtotal ?? subtotal ?? 0, delivery: shipping_total, discount: discount_total, total}, items:[{id, title: product_title||title, variant: variant_title unless in ["Default","Default variant", product_title] → null, thumbnail, quantity, unit_price, bundle: metadata.kc_bundle_title|null}]}`.

### E8. POST /admin/kc/courier-sync — "check courier updates now" (owner)
api/admin/kc/courier-sync/route.ts:5-8. Runs `syncCourierStatuses` synchronously (§5.J1). 200 `{changed: n}`. No History row.

### E9. GET /admin/kc/couriers — courier settings view (owner)
api/admin/kc/couriers/route.ts:13-15. 200 `{couriers: {[c]: {on, ready, saved, fields: {[key]: {secret:true, source} | {secret:false, source, value, env_value}}}}}` for **only** the offered couriers, in `bookableCouriers()` order. `source` ∈ `saved`/`env`/`none`. Secrets never returned (lib/courier-settings.ts:102-114). `saved` = an entry exists in `kc_couriers`. Note `env_value` exposes the env value of non-secret fields.

### E10. POST /admin/kc/couriers — save one courier card (owner)
Body (couriers/validators.ts:4-9): `courier: enum(all three)` (a hidden courier is accepted), `on: bool` (required), `values?: Record<string, string ≤500>`, `clear?: bool`. `saveCourier` (lib/courier-settings.ts:157-165; rules §4.R33). 404 "The store is not set up yet" if no store. History `couriers.edit`, title `Courier settings: {courier}`, detail = changed **field names** joined ", " (never values), only when something changed. 200 `{couriers}` as E9. Config cache replaced in this process.

### E11. POST /admin/kc/couriers/check — test connection (owner)
Body `{courier: enum(all three)}` (validators.ts:12). `testCourier` with the keys in force. Always 200: `{ok:true, ...result}` or `{ok:false, message: error message || "Could not reach the courier"}`. Results: steadfast `{balance}`; pathao `{no_store_id: !store_id}`; carrybee `StoreCheck` (`{no_store_id?, store_problem?, stores?:[{id,name}] ≤20}`). See §6.

### E12. POST /hooks/carrybee — CarryBee webhook (public, own secret)
api/hooks/carrybee/route.ts:13-31; auth §4.R37. Body JSON `{event: string, consignment_id?: string, …}`.
- 401 `{status:"error", message:"unauthorized"}`, no header, when neither secret header holds the saved `webhook_secret`, except `event === "webhook.integration"` may instead hold the saved `webhook_reply`.
- Otherwise sets response header `X-CB-Webhook-Integration-Header: carrybeeReply(webhook_reply, webhook_secret)` and answers **202** `{status:"success"}` for every event (registration, unknown events, unknown parcels).
- If `event` starts with `order.` and maps to a status (`mapCarrybee`) and `consignment_id` is set: find the first order among `recentOrders(60 days)` (+ old open orders with a courier record) whose `kc_courier.name === "carrybee"` and `String(consignment_id)` equals it; `applyCourierStatus(order, status, raw = event without "order.")`. An exception there → 500 (no Telegram report on /hooks).

### E13. POST /hooks/steadfast — Steadfast webhook (public, own token)
api/hooks/steadfast/route.ts:12-31.
- Token = effective `steadfast.webhook_token`; request `Authorization` with an optional, case-insensitive `Bearer ` prefix must equal it exactly (plain comparison, not constant time). No token saved or mismatch → 401 `{status:"error", message:"unauthorized"}`.
- `notification_type` present and ≠ `"delivery_status"` → 200 `{status:"success"}` (ignored).
- `cid = consignment_id`, `raw = status || delivery_status`; either empty → 400 `{status:"error", message:"missing consignment_id/status"}`.
- Lookup as E12 with name `steadfast`; if found and `mapSteadfast(raw)` non-null → `applyCourierStatus(order, status, raw)`.
- 200 `{status:"success", message:"Webhook received successfully."}`.

### E14. POST /store/kc/track — guest order tracking (public, publishable key)
api/store/kc/track/route.ts:7-49. Rate limit 20 per 10 min per IP+path (middlewares.ts:157) → 429 `{message:"Too many attempts. Please wait a few minutes."}`.
- Body `{phone?: string, order?: string|number}`. `phone` normalised (§4.R1); `order` → digits only → number. Either missing/invalid/0 → 400 `{message:"Enter your mobile number and order number"}`.
- Find order by `display_id`; not found **or** its shipping phone (normalised) ≠ phone → 404 `{message:"No order found with that phone and order number"}` (identical answer, no probing). Counter orders are **not** excluded.
- 200 `{order:{display_id, name: first_name, city, total, currency_code, cancelled: status==="canceled" || kc_confirmation==="cancelled", steps:[…4], courier: kc_courier ? {name, tracking_code, tracking_url, status: courier_status || status} : null, items:[{title: product_title, quantity, thumbnail}]}}`. Never returns phone or street address (but a Pathao `tracking_url` contains the phone).
- Steps (f = first fulfillment, c = kc_courier):
  1. `{key:"placed", label:"Order placed", at: created_at, done:true}`
  2. `{key:"confirmed", label: kc_payment==="prepaid" ? "Paid & confirmed" : "Confirmed", at: kc_confirmed_at||null, done: kc_confirmation==="confirmed" || !!c}`
  3. `{key:"shipped", label: c ? "With {courierLabel(c.name)}" : "Handed to courier", at: f.shipped_at || c.booked_at || null, done: !!(f.shipped_at || c)}`
  4. `{key:"delivered", label:"Delivered", at: f.delivered_at||null, done: !!f.delivered_at || c.status==="delivered"}`
  This is its own logic, not `stageOf` (a returned parcel shows step 3 done, step 4 not, `cancelled:false`).

### E15. GET /store/order-confirmations/:id — SMS confirm link, view (public with token)
api/store/order-confirmations/[id]/route.ts:19-37. Token from query `t`. `verifyToken(id, t)` false → 403 `{message:"This link is not valid"}`; order missing → 404 `{message:"Order not found"}`. No rate limit on GET. 200 `{order: view}`, view = `{id, display_id, status, confirmation: kc_confirmation||"pending", total, currency_code, name: first_name, address: address_1+", "+city, items:[{title: product_title||title, quantity, thumbnail}], shipped: fulfillments.length>0}`. The token never expires.

### E16. POST /store/order-confirmations/:id — customer confirms or cancels (public with token)
Rate limit 10 per 10 min per IP + normalised `req.path` (middlewares.ts:158; lib/rate-limit.ts:36-54). Whether that path includes the order id depends on how Medusa mounts the matcher (unverified); the clone should limit per IP and per order id. Token from query `t` or body `t`. Body `decision`: exactly `"cancel"` → cancel; **anything else (or nothing) → confirm**. `decideOrder(id, decision, "customer")`; a thrown error → 400 `{message}` (e.g. "Order is already with the courier"). 200 `{order: view}` of a fresh read.

### E17. GET /store/kc/orders/:id/invoice — customer invoice HTML (customer or checkout browser)
Middlewares (middlewares.ts:56-60, also used for Medusa's `GET /store/orders/:id`): `authenticate("customer", session|bearer, allowUnauthenticated)`, `freshSession` (refuses a customer token issued >30 s before `customer.metadata.kc_pw_changed_at`), `requireOrderAccess` (lib/order-access.ts:5-19: sets `Cache-Control: private, no-store`; allowed when the authenticated customer id equals `order.customer_id`, or header `x-kc-order-cart` equals the order's `cart.id`; otherwise 404 JSON `{message:"Order not found"}`). The storefront keeps the cart id in an httpOnly cookie `_kc_order_{orderId}` (7 days, lax) and forwards it as that header.
Route (store/kc/orders/[id]/invoice/route.ts:5-13): id must match `/^order_[A-Z0-9]+$/i` else 404 text `Not found`; order missing → 404 `Not found`; else 200 `text/html; charset=utf-8`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, body `renderPrint("invoice", [order])`.

### E18. GET /admin/kc/print — printable documents (owner; cashier for counter sales only)
api/admin/kc/print/route.ts:7-23. Query: `doc` ∈ `invoice|slip|label|receipt` (anything else → `invoice`), `ids` comma-separated (trimmed, empties dropped, first 100), `auto=1` optional (read by the page's script).
- No ids → 400 text `No orders selected`; none found → 404 text `Orders not found` (ids not found are silently skipped; the rest keep the given order).
- If the caller's role is cashier and any order is not a counter sale → 403 text `This login can only print counter sales. Ask the owner to print website orders.`
- 200 HTML, `Cache-Control: no-store`. Documents §4.R70-R76.

### E19. GET /admin/kc/print/barcodes — product barcode labels (owner, cashier)
api/admin/kc/print/barcodes/route.ts:11-29. Query `variant_id`, `count`, `size`, `auto`.
- `pricedVariants({id: variant_id}, 1)` (published products only, price = calculated price in the shop region). None → 404 text `Product not found` (no region → 404 "The shop's region is not set up…").
- code = variant `barcode` || `sku`. If none: up to 5 tries of `"20" + 10 random digits` (zero-padded) saved with `linkBarcode` (refuses a barcode another variant has); all fail → 500 text `Could not make a barcode. Try again.` **Side effect: writes `variant.barcode`** (no History row).
- `size` ∈ `38x25|50x30` else `38x25`; `count` = floor(number) clamped 1..500, default 1.
- 200 HTML `renderBarcodeLabels({title: product title, price, code}, count, size)`.

### E20. GET /admin/kc/email-preview — see an e-mail as sent (owner)
api/admin/kc/email-preview/route.ts:7-25. Query `template` ∈ `placed|shipped|delivered|welcome` (default/other → placed), `order?` id (default: the newest order of any kind).
- `welcome`: rendered with the order's first name or a fixed placeholder first name.
- Other templates with no order → 404 text `Place an order first to preview order e-mails`.
- `shipped` on an order without a courier record uses a sample Steadfast record (tracking `SF123456`, URL `https://steadfast.com.bd/t/SF123456`).
- 200 HTML; `<body` gets `data-subject="{subject with " escaped}"`.

## 4. Business rules

### Phone and order completion
- **R1 Phone normalisation** (lib/phone.ts:2-11): map Bangla digits ০-৯ to ASCII first (always), drop every non-digit; a leading `880` or `88` loses its first two characters; a 10-digit number starting `1` gets a leading `0`; valid only if it matches `^01[3-9]\d{8}$`, else null. `toIntlBd` = `"88" + phone` (SMS gateways).
- **R2 Order phone rule** (lib/order-rules.ts:11-15, hook workflows/hooks/complete-cart.ts:10-13): on every cart completion (website, app, direct Store API, till), before the order is created and before any payment is authorised: if `cart.metadata.kc_channel === "counter"` → allowed; else the shipping address phone must normalise, otherwise refuse with INVALID_DATA (400) `A valid Bangladeshi mobile number (01XXXXXXXXX) is needed to place an order`. Only the exact value `"counter"` exempts; shoppers cannot set it (cart guard).
- **R3** `orderPhone(o)` = normalised shipping phone (lib/orders.ts:36). `isCod(o)` = the order has no payments, or any payment has provider `pp_system_default` (lib/orders.ts:38-41). `codAmount` = `total` if COD else 0 (:49-52). `customerName` = first+last, empties skipped, or `"Customer"` (:42-43).

### Stage machine (lib/order-lifecycle.ts — the clone's `domain::order`)
- **R4 `stageOf(o)`** (:32-43), first match wins:
  1. `status === "canceled"` or `kc_confirmation === "cancelled"` → `cancelled`.
  2. `kc_courier.status === "delivered"` or any fulfillment has `delivered_at` → `delivered`.
  3. a courier status exists: `"cancelled"` or `"returned"` → `returned`; `"booked"` → `booked`; anything else (incl. `in_transit` and unknown words) → `in_transit`.
  4. `kc_confirmation === "confirmed"` → `confirmed`; else `pending`.
  Note: a hand-shipped order (fulfillment, no courier record, not delivered) is `confirmed` or `pending` here.
- **R5 `DESK_LISTS`** (:46-52): `to_confirm=[pending]`, `to_ship=[confirmed]`, `in_transit=[booked,in_transit]`, `returned=[returned]`, `cancelled=[cancelled]`. Every stage except `delivered` must be on exactly one list (spec order-desk.unit.spec.ts).
- **R6 `cardStage(o)`** (:55-60): `cancelled`/`delivered`/`returned` as `stageOf`; `booked`, `in_transit`, or any fulfillment present → `shipped`; `confirmed` → `confirmed`; else `placed`.
- **R7 `courierMove(from, to, by="courier")`** (:72-79) → `apply`/`same`/`blocked`:
  1. no `from` (no parcel) → blocked;
  2. `from === to` → same;
  3. `from === "delivered"` → blocked (final);
  4. `from` is `cancelled` or `returned` → `apply` only if `by==="staff"` and `to==="delivered"`, else blocked;
  5. `to === "booked"` → blocked (nothing goes back to booked);
  6. else apply (booked→in_transit, booked/in_transit→delivered, booked/in_transit→cancelled).
- **R8 `canBook(o)`** (:84-88): refuse `Order is cancelled` if stage cancelled; refuse `Parcel already booked` if any `kc_courier`; else ok (pending allowed).
- **R9 `resumableBooking(o)`** (:95-98): `kc_courier` exists, its `status === "booked"`, `fulfillment_id` falsy, and stage ≠ cancelled.
- **R10 `canCancel(o)`** (:101-104): refuse `Order is already with the courier` when there is any fulfillment or any `kc_courier`.
- **R11 `canMarkDelivered(o)`** (:107-113): refuse `Order is cancelled` (stage cancelled); `Order is already delivered` (`kc_courier.status === "delivered"`; a fulfillment `delivered_at` alone does not refuse); `The goods were put back on the shelf. Undo that first.` (`kc_restocked` truthy).
- **R12 `canRestock(o)`** (:116-120): refuse `Only a parcel the courier returned or cancelled can be put back` unless stage is `returned`; refuse `These goods are already back on the shelf` if `kc_restocked` truthy.
- **R13 `restockLines(items, counted)`** (:129-140): per item, `q = fulfilled_quantity − return_received_quantity` (missing = 0); skip if no `variant_id` or `q ≤ 0`; title = `product_title || title || "Product"`; if the variant's stock is not counted (`manage_inventory` false) → title goes to `uncounted`, else line `{variant_id, quantity:q, title}`.
- **R14 Per-order lock `withOrderLock(id, work)`** (:148-163): FIFO queue per order id; each piece of work starts after the previous one finished (success or failure); a failure is returned only to its own caller; other orders are not blocked; the entry is dropped when the queue empties. In memory, one process, **not re-entrant** (calling it again for the same id from inside its work deadlocks). Work under it: `decideOrder`; the whole booking route (including the courier HTTP call, up to 20 s, SMS and SMTP); `applyCourierStatus`; the no-courier branch of delivered-by-hand; `restockReturned`; `undoRestock`. Each re-reads the order inside the lock. The clone may replace it with `SELECT … FOR UPDATE` / an advisory lock, but must keep "network call outside the DB transaction" (rust-shop rule 6): e.g. reserve-then-call-then-record with a booking state row.
- **R15 Per-key lock `withKeyLock(key, work)`** (lib/key-lock.ts:9-18): same semantics, any key (`stock:{variantId}`, `loyalty-award:{orderId}`, …).

### On `order.placed`
- **R16 order-sms subscriber** (subscribers/order-sms.ts:15-36): skip counter orders. `cod = isCod`. Confirm URL (COD only) = `{STOREFRONT}/{CC}/confirm/{order.id}?t={signToken(order.id)}`. Set `kc_confirmation` only if absent (`pending` for COD, `confirmed` for prepaid) and always `kc_payment` (`cod`/`prepaid`). Send SMS `order-placed`, then e-mail `placed`.
- **R17 order-telegram subscriber** (subscribers/order-telegram.ts:7-15): skip counter orders; `TG.order({no: display_id, total, cod: isCod, name: customerName, place: province || city || "", items: number of LINES})`.
- **R18 order-cost subscriber** (subscribers/order-cost.ts:10-23): never throws; for lines with a variant whose `kc_cost` is valid, write line metadata `{...existing, kc_cost}`.
- **R19 Signed token** (lib/tokens.ts:5-13): `signToken(v)` = first 16 chars of base64url(HMAC-SHA256(key = env `COOKIE_SECRET`, v)) (hard-coded fallback key in code; clone must require the secret). `verifyToken` compares in constant time after a length check. No expiry.

### Confirm / cancel (`decideOrder`, lib/confirm.ts:11-40)
- **R20** Runs under the order lock; reads the order; missing → returns null (admin → 404; store route never gets here because it loads first).
- **R21** If `kc_confirmation` already equals the decision → return unchanged (no SMS: idempotent).
- **R22** If Medusa status is `canceled` and the decision is `confirmed` → return unchanged (cannot re-confirm).
- **R23** Cancel: `canCancel` must pass (else throw its reason) → Medusa `cancelOrderWorkflow` (§7; refunds captured payments, cancels uncaptured ones, deletes reservations).
- **R24** Save `kc_confirmation = decision`, `kc_confirmed_by = by`, `kc_confirmed_at = now ISO`, and `kc_staff_note = note` only when a note is given.
- **R25** SMS to the order phone: `SMS.orderConfirmed(display_id)` template `order-confirmed`, or `SMS.cancelled(display_id)` template `order-cancelled`.
- **R26** Customer link path: only COD orders get the link; prepaid orders start `confirmed` (subscribers/order-sms.ts:21-27).

### Couriers
- **R30 `bookableCouriers(env KC_COURIERS)`** (lib/courier-settings.ts:23-27): split by comma, trim, lower-case, keep known names, de-duplicate keeping first position; empty result → `["carrybee"]`. First = default for booking. Decides booking buttons (`offeredCouriers`), the booking route (a hidden courier is refused in `bookParcel`) and the GET settings view. Hidden couriers keep working for existing parcels (status sync, webhook, labels, risk record).
- **R31 `courierLabel(name)`** (:29): `steadfast→Steadfast`, `pathao→Pathao`, `carrybee→CarryBee`; another non-empty name other than `manual` → as typed; empty or `manual` → `our courier`. Used in SMS, e-mail, track page, label. Never default an unknown courier to another courier's name.
- **R32 Effective config** (:90-98): per field, saved value (secret: unsealed, "" if it cannot be opened) || env || "". `on = !!values[ready key] && saved.on !== false` (missing `on` = on when keys exist). Cached per process for 30 s (`savedCouriers`, :148-153); a save replaces the cache in that process.
- **R33 Saving a card `apply(saved, change, env)`** (:121-142): `clear` → delete that courier's entry entirely, changed = `["everything saved here (back to the server's .env)"]`. Else entry = existing ∪ `{on}`; for each field: value trimmed; secret: non-empty and different from the unsealed current → seal and store, record name (a blank secret keeps the old one); plain: if different from the saved value → set (or delete when empty: back to env), record name. If the effective `on` changed, prepend `switched on`/`switched off`. Saved through `saveStoreMeta` (re-reads the store, replaces only key `kc_couriers`; never POST partial store metadata).
- **R34 Status maps.**
  - Steadfast `mapSteadfast(s)` (lib/couriers.ts:216-219), case-sensitive: empty or `unknown` → null (no news); `delivered`, `partial_delivered` → delivered; `cancelled` → cancelled; anything else → in_transit. (A partial delivery records the whole cash — see §8.)
  - Pathao `mapPathao(s)` (:220-226), lower-cased: empty/`unknown` → null; contains `delivered` and not `partial` → delivered; contains `return` or `cancel` → cancelled; else in_transit.
  - CarryBee `mapCarrybee(raw)` (lib/carrybee.ts:30-61): normalise = trim, lower-case, strip leading `order.`, runs of spaces/underscores → `-`; look up (unknown → null):

    | word | status | word | status |
    |---|---|---|---|
    | created | booked | at-central-warehouse | in_transit |
    | create-failed | null | in-transit | in_transit |
    | updated | null | received-at-last-mile-hub | in_transit |
    | pickup-requested | booked | assigned-for-delivery | in_transit |
    | assigned-for-pickup | booked | delivery-on-hold | null |
    | picked | in_transit | delivered | delivered |
    | pickup-failed | null | partial-delivery | null |
    | pickup-cancelled | cancelled | delivery-failed | null |
    | at-the-sorting-hub | in_transit | returned | cancelled |
    | on-the-way-to-central-warehouse | in_transit | paid-return | null |
    | exchange | null | paid | null |
    | returned-at-sorting | cancelled | returned-in-transit | cancelled |
    | returned-to-merchant | cancelled | | |

    `carrybeeKnows(raw)` = the normalised word is in the table (used to log unknown words).
- **R35 `applyCourierStatus(order, status, raw, by="courier", patch?)`** (lib/courier-sync.ts:53-75), under the order lock: re-read the order; `move = courierMove(current kc_courier.status, status, by)`; blocked → return false; same → if `courier_status ≠ raw` save `{...kc_courier, courier_status: raw}` only; return false. Apply: **if delivered, run `markDelivered` first** (§4.R38); then save `kc_courier = {...current, ...patch, status, courier_status: raw, updated_at: now}`; if delivered, SMS `order-delivered` and e-mail `delivered`; return true. `in_transit` and `cancelled` send nothing to anyone.
- **R36 Webhook lookup** (api/hooks/carrybee/route.ts:26, api/hooks/steadfast/route.ts:23, lib/courier-sync.ts:27-43): the order is found by scanning `recentOrders(60)` (orders of the last 60 days, paged 500 at a time, plus older `pending` orders up to a year that have a courier record) for `kc_courier.name === <courier>` and `String(consignment_id) === cid`; first match. The clone should index `(courier_name, consignment_id)`.
- **R37 CarryBee webhook auth** (lib/carrybee.ts:108-125): headers checked: `x-cb-webhook-integration-header` and `x-carrybee-webhook-signature`. `carrybeeSigned(value, secret)`: false if secret empty or the header is not a non-empty string; else true when SHA-256(header) or SHA-256(header with one pair of surrounding `"` removed) equals SHA-256(secret), constant-time. Accept if any header holds `webhook_secret`; or if `event === "webhook.integration"` and any header holds `webhook_reply`. Reply header value = `webhook_reply` with non-printable-ASCII removed and trimmed, or `webhook_secret` when that is empty.
- **R38 `markDelivered(order)`** (lib/orders.ts:89-109): for each fulfillment without `delivered_at` → Medusa mark-delivered workflow (throws on failure, stopping the rest); for each payment without `captured_at` → capture workflow, a failure is **only logged** (open decision); then `awardForOrder` (loyalty), failure only logged (a 30-minute backfill job retries). Idempotent: skips what is done. An order with no fulfillment gets no delivery record (only capture + points).
- **R39 `shipWholeOrder(order, label)`** (lib/orders.ts:65-86): Medusa create-fulfillment for every item at its full quantity with `labels:[{tracking_number, tracking_url||"", label_url||""}]`, then create-shipment for the same items with `no_notification:true`; returns the fulfillment id.

### Restock (lib/restock.ts)
- **R40** `restockReturned` under the order lock: load order (fields at :12-15; missing → 404); `canRestock`; read the variants' `manage_inventory`; `restockLines`. Both lists empty → 400 `Nothing to add: no stock left the shelf for this parcel`. Only uncounted products → still marked (with zero lines).
- **R41** Write `kc_restocked = {at, by, lines}` **before** moving stock (a half failure must not let a second press add twice).
- **R42** For each line `changeStock(variant, +quantity)` (per-variant key lock; uses inventory `adjustInventory`; turns tracking on; creates a level when none). Failures collected (logged); if any failed, rewrite `kc_restocked` with only the done lines, or `null` if none were done.
- **R43** `undoRestock`: `kc_restocked` missing → 400 `Nothing was added back for this order`; set it to `null` first; for each line `changeStock(−quantity, floorAtZero)`; `taken += max(0, (before ?? after) − after)`; `short = Σ quantities − taken`.
- **R44** (lib/restock.ts:8-11) Order, money and books do not change on restock; a prepaid customer is refunded separately (other domain). "Delivered by hand" is refused while restocked (R11).

### Risk score (lib/risk.ts)
- **R50 `scoreRisk({orders, delivered, cancelled, courier})`** (:22-37): start 60; if delivered>0: `+min(30, 10·delivered)`, reason `{n} delivered order(s) with us`; if cancelled>0: `−min(40, 15·cancelled)`, reason `{n} cancelled order(s) with us`; if courier and `courier.total > 0`: `rate = successful/total`, `score = round(0.5·score + 50·rate)`, reason `Courier record: {s}/{t} parcels accepted ({round(100·rate)}%)`; clamp 0..100; `isNew = orders==0 && !(courier && courier.total)` → reason `First order from this number`; level = `new` if isNew, else `low` (≥70), `medium` (≥45), `high`. Clone in integers: use round-half-up as JS `Math.round` (x.5 → up).
- **R51 `phoneRisk(phone, excludeOrderId)`** (:40-61): invalid phone → `{level:"high", score:0, orders:0, delivered:0, cancelled:0, courier:null, reasons:["Invalid phone number"]}`. Else list up to 200 orders whose shipping phone is any of `[p, "+88"+p, "88"+p, p without leading 0, "+880"+p without leading 0]`, minus the current order (counter sales included); `delivered` = orders with any fulfillment `delivered_at`; `cancelled` = orders with Medusa `status === "canceled"` (a desk-cancel always also cancels in Medusa); `courier = pathaoSuccessRate(phone)` — only when Pathao is on (keys + on), even if Pathao is hidden from booking; any error → null.

### Sending messages
- **R55 `sendSms(to, text, template)`** (lib/sms.ts:15-38): never throws. Invalid phone → skip (log), false. Daily cap per Dhaka day, default 1000 (`SMS_DAILY_CAP`), in memory; at the cap skip and tell the owner once that day (`TG.smsCapHit`). Sends through the notification module, channel `sms`, `data.text`; counts only successful sends. The gateway call itself: §6.
- **R56 `sendEmail` / `emailOrder(orderId, kind)`** (lib/emails.ts:161-178): re-read the order; skip unless `hasRealEmail(email)`; channel `email`, template `order-{kind}`, data `{subject, html}`; never throws. SMTP timeouts: connect 10 s, greeting 10 s, socket 20 s.
- **R57 `tellOwner(text)`** (lib/telegram.ts:18-42): needs env `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (comma-separated ids); otherwise logs `[telegram:dev] …` (tags stripped, newlines → ` | `) and returns false. POST `https://api.telegram.org/bot{token}/sendMessage` `{chat_id, text, parse_mode:"HTML", link_preview_options:{is_disabled:true}}`, 8 s timeout per chat; never logs the URL (it carries the token); returns true if any chat succeeded. Text escapes `& < >` in anything customers typed.

### Templates
- **R58 SMS texts** (lib/sms-texts.ts; Bangla; segments are 70 characters). `{SHOP}` is the shop name; `{n}` the display id; amounts via `taka()`:
  - `order-placed`: `{SHOP}: অর্ডার #{n} পেয়েছি, মোট {total}।` + (COD with link: ` নিশ্চিত করুন: {confirmUrl}` | otherwise: ` শীঘ্রই কল করে নিশ্চিত করব।`)
  - `order-confirmed`: `{SHOP}: অর্ডার #{n} নিশ্চিত হয়েছে। প্যাক করে কুরিয়ারে দেওয়া হবে।`
  - `order-shipped`: `{SHOP}: অর্ডার #{n} {courierLabel}-এ পাঠানো হয়েছে।` + (tracking ? ` ট্র্যাকিং: {tracking}`) + (url ? ` {url}`)
  - `order-delivered`: `{SHOP}: অর্ডার #{n} ডেলিভারি হয়েছে। ধন্যবাদ!`
  - `order-cancelled`: `{SHOP}: অর্ডার #{n} বাতিল করা হয়েছে। প্রশ্ন থাকলে কল করুন।`
  (Other templates in that file — otp, abandoned, backInStock, refill, dayClosed, ticket — belong to other domains.) e2e waits for these template names and for the Bangla words নিশ্চিত হয়েছে / পাঠানো হয়েছে / ডেলিভারি হয়েছে / বাতিল করা হয়েছে.
- **R59 Telegram texts used here** (lib/telegram.ts; `<b>` bold, each starts with one symbol):
  - New order: line 1 `🛒 <b>New order #{n}</b>`; line 2 `<b>{taka(total)}</b>  ·  Cash on delivery|Paid online`; blank line; `{name}{", "+place}`; `{items} item(s)` (`1 item` / `N items`).
  - Courier sync down: `⚠️ <b>Courier status check is failing</b>` / `The courier did not answer for <b>{failed} of {tried}</b> parcels on the way. Delivered orders will not be marked until this works.` / `Check the courier key and balance on admin Courier settings.`
  - SMS cap: `⚠️ <b>SMS limit reached</b>` / `<b>{cap}</b> messages have gone out today — no more SMS will be sent until midnight (Dhaka).` / a line advising to raise `SMS_DAILY_CAP` only if genuine.
  - The morning summary (`owner-morning` job, other domain) counts "to confirm" and "to send" from the dashboard, which uses `stageOf`.
- **R60 `taka(n)`** (lib/taka.ts:2-5): round to 2 decimals; `"৳"` + Indian digit grouping (`en-IN`: ৳1,02,640); show exactly 2 decimals only when the amount is not whole (৳544.05).
- **R61 E-mails** (lib/emails.ts): 600-px table layout, inline styles, Arial; header colour strip, logo image `{STOREFRONT}/<logo file>` linked to `{STOREFRONT}/{CC}`, a coloured hero (kicker, title, intro), a white body, footer (a one-line promise, `Call {STORE_PHONE or SUPPORT_PHONE}` if set, a WhatsApp link `https://wa.me/{WHATSAPP_NUMBER}` if set, a Track link, `{STORE_NAME} · {STORE_ADDRESS}`). Hidden preheader text. Links are `{STOREFRONT}/{CC}{path}`. Blocks: items table (thumbnail 56 px, title, bundle chip from `kc_bundle_title`, `{qty} × {unit price}`), totals (Items = item_subtotal ?? subtotal; Discount if ≠0 as `−`; Delivery or "Free"; last row "Pay on delivery" if COD else "Paid", total), address block (name · phone, address_1, address_2, city). Subjects and content:
  - `order-placed`: subject `Order #{n} received — thank you, {first_name or "there"}!`; intro differs COD vs paid; body items + totals + address + button "Track my order" → `/track` + link "Download invoice" → `/order/{id}/invoice`.
  - `order-shipped`: subject `Your {SHOP} order #{n} is on the way 🚚`; intro names `courierLabel` and, for COD, the amount to keep ready; a box with "{Label} tracking number" and the code (or —); a "Track with {Label}" button only when `tracking_url` exists; items; address.
  - `order-delivered`: subject `Delivered! How was your {SHOP} order, {name}?`; up to 4 items each with a "★ Review" link → `/products/{product_handle}#reviews`; button "Shop again" → `/store`.
  - `welcome` (preview only here): subject with shop name and first name; three perk tiles; buttons to `/store`, link to `/bundles`.
  Rewrite the marketing wording for the new shop; keep the structure, fields and links.

### Printing (lib/print.ts, lib/barcode.ts)
- **R70 Shared** (lib/print.ts:13-52, 166-171): `ordersForPrint(ids)` (:29-44) reads `ORDER_FIELDS` + subtotal, item_subtotal, shipping_total, discount_total, tax_total, shipping_methods.name, items.variant_sku, variant_title, product.metadata, metadata, compare_at_unit_price; keeps the given id order; attaches the shop's tax settings (`store.metadata.kc_tax`: `name`, `included`, `number`). Shop block from env: `STORE_NAME`, `STORE_ADDRESS`, `STORE_PHONE` or `SUPPORT_PHONE`, `STORE_EMAIL`, `STORE_BIN`, `STORE_TRADE_LICENSE`, web = `{STOREFRONT}` without scheme. Date format `dd Mon yyyy` in Asia/Dhaka. Variant label shown unless it is `Default`, `Default variant` or the product title. Payment labels: COD "Cash on Delivery", bKash "bKash", SSLCommerz "Card / mobile banking (SSLCommerz)" (unknown → provider id). **Print "paid" rule** `isPaid` (:46-48) = first payment's provider ≠ COD **or** any payment captured (differs from `isCod`; a delivered COD order prints as paid). Tax label = `{tax name or "VAT"}` + ` (included in the prices)` if included (no rate shown). Tax number line = `{name or "VAT"} no. {number}` if a number is set, else `BIN {STORE_BIN}` if set. Everything user-typed is HTML-escaped (`& < > " '`).
- **R71 Page** (lib/print.ts:255-266): `<title>{Invoice|Packing slip|Delivery label|Receipt}{" #"+n if one order else " × "+count} · {SHOP}</title>`; loads the body font from Google Fonts; a sticky toolbar `{title} · {N} order(s)` with a Print button; one `<section class="page">` per order with a page break after each; page size A4 (invoice, slip), `100mm 150mm` (label), `80mm auto` (receipt), margin 0. Script: if `window.KcPrint` exists (Android app bridge) `window.print` calls `KcPrint.print()`; on load, if the URL has `auto=1`, print after 300 ms.
- **R72 Invoice (A4)** (lib/print.ts:54-97): logo, "INVOICE" with a Bangla subtitle (cash memo); three columns: Invoice `KC-{n}` + date; Bill & ship to: name, phone, address_1, address_2, city; Payment: label + stamp `PAID` or `CASH ON DELIVERY`. Item table `# | Product (title, variant, "Bundle: …" chip, "SKU …") | Qty | Price | Amount = unit_price × qty`. Totals: Items (item_subtotal ?? subtotal), Discount (if ≠0, `−`), `Delivery ({shipping method name})` amount or `Free`, tax line if tax_total ≠0, grand line `Total paid` / `Amount to pay` = total. Code 128 of `KC{n}` (height 40, module 1.6) and QR of `KC{n}` (72 px). Footer: a thank-you sentence with the shop name and a returns note; `{SHOP} · address · phone · e-mail · web · tax number · Trade licence {…}` (each only if set).
- **R73 Packing slip (A4)** (lib/print.ts:99-134): "PACKING SLIP", date · `{units} unit(s)`; big `#{n}`; Code 128 `KC{n}` (46, 1.8). Customer (name · phone, address); Delivery / payment (shipping method name; `PAID online` or `COD: collect {total}`). Rider note box if `kc_note`. Table: tick box ☐ | Product (+variant, bundle chip) | SKU | Batch / expiry (`product.metadata.kc_batch`, `exp {kc_expiry}`) | Qty. Signature lines Picked by / Checked by / Packed at; a packing checklist line (seal intact, expiry ≥ 6 months, invoice inside, fragile items wrapped).
- **R74 Delivery label (100 × 150 mm)** (lib/print.ts:136-163): logo + courier name upper-cased (`courierLabel`, or the shipping method name when no courier record); TO: name, phone (large), address, city badge; COD box: `COLLECT CASH {taka(total)}` or `PAID — DO NOT COLLECT` (cod = 0 when isPaid); Code 128 of `kc_courier.tracking_code` or `KC{n}` (60, module 2); meta: `Order #{n}`, `{units} item(s)`, date; note line if `kc_note`; `From: {SHOP} · address · phone`.
- **R75 Till receipt (80 mm)** (lib/print.ts:173-202): shop name, address, phone, tax number; `Receipt KC-{n}` + date-time (Dhaka, `dd Mon yyyy, HH:MM`); customer name · phone unless name is empty or `Walk-in customer`; lines `title variant / {qty} × {price}` and amount; Items, Discount, tax, `Returned, money given back −{Σ kc_returns.amount}` if any; total line (`Total after returns` if returns else `Total`) = order total; paid rows: if `kc_counter_parts` has more than one part or its first part is `due`, one row per part (`Cash`, `bKash`, `Card`, `On credit (due)`), else `Paid by {method of kc_counter_payment, else provider label, else "Cash"}`; `bKash TrxID` if `kc_counter_trx`; Code 128 `KC{n}` (36, 1.4); QR `KC{n}` (88 px); thank-you + "keep this receipt for returns: we scan the code above" + web.
- **R76 Barcode labels** (lib/print.ts:269-287): `LABEL_SIZES` `38x25` = 38 × 25 mm, `50x30` = 50 × 30 mm; one label per page, `count` copies: product name (8 px, max 2 lines), Code 128 of the code (height 40, module 1.4, max height = round(0.5 × label height) mm), price `taka()`; toolbar `{count} label(s) · {w} × {h} mm`; same print script.
- **R77 Code 128** (lib/barcode.ts:8-28): set B only; each char code clamped to 32..126 (value = code − 32, 0..94); checksum = (104 + Σ value·position) mod 103; symbols = START_B(104), values, checksum, STOP(106); bar widths from the standard pattern table × module; quiet zone 10 modules each side; optional text under it (monospace 14 px bold, +20 px height). QR (:37-44): error correction M, quiet zone 4 modules, one `path` of 1×1 squares, crisp edges. The clone can use any library producing the same symbology/content.

## 5. Background jobs and event handlers

- **J1 `kc-courier-sync`** — cron `*/30 * * * *` (jobs/courier-sync.ts:8), also on demand (E8). `syncCourierStatuses` (lib/courier-sync.ts:78-107):
  1. Rows = all orders created in the last 45 days (id, metadata; newest first, paged 500) + `pending` orders 45 days to ~1 year old that have a `kc_courier` (counter sales included but they have no courier record).
  2. Skip rows with no `kc_courier` or status `delivered`/`cancelled` (so returned parcels are never polled again). `tried += 1`.
  3. `parcelStatus(courier name, consignment_id)` — works for hidden couriers too (no on/bookable check; missing keys simply fail). A name that is not `steadfast`/`carrybee` falls to the Pathao branch.
  4. `status === null` → no news; if CarryBee and the word is not in the table, warn `[courier-sync] {orderId}: CarryBee says "{first 40 chars}", a status the shop does not know`. Continue.
  5. Else re-read the order and `applyCourierStatus` (lock, re-read, `courierMove`); count `changed` when it returns true.
  6. Any throw → `failed += 1`, warn, continue.
  7. Alert: `syncLooksDown(tried, failed, lastAlertAt, now)` (:112-115) is true when `tried ≥ 3` and `failed ≥ tried` and (never alerted or ≥ 6 h since the last alert, in memory) → `TG.courierSyncDown`.
  8. Returns `changed`. Idempotent: `courierMove` blocks repeats; `markDelivered` skips done steps; delivery SMS only on an applied change.
- **J2 `order.placed`** → order-sms (R16), order-telegram (R17), order-cost (R18). (Other `order.placed` handlers — Meta conversions, catalogue version — belong to other domains.) Medusa delivers events at least once; the handlers are not idempotent (a repeat would text again); the clone's outbox should key messages by `(order_id, template)`.
- **J3 Loyalty backfill** (other domain) retries `awardForOrder` for delivered orders every 30 min; relevant because `markDelivered` swallows award failures.

## 6. Outside services

All courier calls go through `courierFetch(who, url, init)` (lib/couriers.ts:37-44): `fetch` with a 20 s abort (`PROVIDER_TIMEOUT_MS`, lib/http-timeout.ts:6; a caller's signal wins); a timeout (`TimeoutError`/`AbortError`) becomes UNEXPECTED_STATE `{who} did not answer in time. If you were booking a parcel, check {who}'s panel before booking again`. Replies are parsed as JSON; unreadable → `{}` (Steadfast, Pathao) or `null` (CarryBee). A `base_url` override (saved or env) is ignored in production when it points at the local machine (`localhost`, `127.*`, `::1`, `0.0.0.0`, `host.docker.internal`, `*.localhost`, `*.local`), logged loudly (lib/flags.ts:31-49). Flags accept true/1/yes/on and false/0/no/off/"" (any case, trimmed); anything else = false, warned once (lib/flags.ts:7-28).

### 6.1 Steadfast (hidden by default)
Base `https://portal.packzy.com/api/v1` (or `base_url`). Headers `Api-Key`, `Secret-Key`, `Content-Type: application/json`.
- Book `POST /create_order` `{invoice:"KC{n}", recipient_name ≤100 chars, recipient_phone 01XXXXXXXXX, recipient_address ≤250, cod_amount: round(cod), note: note||"", item_description ≤250}`. Reply `{status, message, consignment:{consignment_id, invoice, tracking_code, status, cod_amount}}`. No `consignment.consignment_id` → UNEXPECTED_STATE `Steadfast: {message || "booking failed"}`. Booking = `{consignment_id: String, tracking_code: String, tracking_url: "https://steadfast.com.bd/t/{tracking_code}", raw_status: consignment.status}`.
- Status `GET /status_by_cid/{cid}` → `delivery_status`; field missing/null → throw `Steadfast: no status in the reply ({message or "empty reply"} ≤80)`.
- Test `GET /get_balance`: keys missing → INVALID_DATA `Enter the API key and the secret key first`; `status ≠ 200` → `Steadfast: {message || error || "the keys were not accepted"}`; ok → `{balance: current_balance}`.
- Webhook E13 (auth token in `Authorization`, optional `Bearer`).

### 6.2 Pathao (hidden by default)
Base live `https://api-hermes.pathao.com`, sandbox `https://courier-api-sandbox.pathao.com` when env `PATHAO_SANDBOX` is true (or `base_url`); paths under `/aladdin/api/v1`.
- Token `POST /issue-token` `{client_id, client_secret, username, password, grant_type:"password"}` → `access_token`, `expires_in` (default 3600 s). Cached in memory per (base, client_id, username, password), reused until 60 s before expiry; the connection test discards it first. No token → `Pathao login failed: {message || HTTP status}`.
- Requests: `Authorization: Bearer {token}`, JSON, `Accept: application/json`.
- Book `POST /orders` `{store_id: Number(store_id), merchant_order_id:"KC{n}", recipient_name ≤100, recipient_phone, recipient_address ≤220, delivery_type:48, item_type:2, special_instruction: note||"", item_quantity, item_weight:0.5, amount_to_collect: round(cod), item_description ≤250}` → `data.{consignment_id, order_status}`; missing → `Pathao: {message || "booking failed"}`. tracking_code = consignment_id; tracking_url as §2.2.
- Status `GET /orders/{cid}` → `data.order_status`; missing → `Pathao: no status in the reply (…)`.
- Delivery record `POST /user/success {phone}` → `data.customer.{total_delivery, successful_delivery}`; only when Pathao is on; any failure or no customer → null (risk without courier record).
- Test: needs client_id, client_secret, username, password (`Enter the client id, client secret, username and password first`); success `{no_store_id: !store_id}`. No webhook.

### 6.3 CarryBee (the one offered by default)
Base live `https://developers.carrybee.com`, sandbox `https://sandbox.carrybee.com` when the effective `sandbox` field (saved or env `CARRYBEE_SANDBOX`) is a true flag; `base_url` wins (lib/carrybee.ts:16-17). Headers on every call: `Client-ID`, `Client-Secret`, `Client-Context`, `Content-Type: application/json`, `Accept: application/json`. A call is ok when HTTP 2xx and `json.error` is falsy.
- Book `POST /api/v2/orders` (needs client_secret, client_context, store_id, else INVALID_DATA `CarryBee needs the client secret, client context and Store ID (admin Courier settings)`) body (:69-82): `{store_id (string), merchant_order_id:"KC{n}", delivery_type:1, product_type:1, recipient_name ≤99, recipient_phone, recipient_address ≤200, item_weight:500 (grams), item_quantity: clamp(round(itemCount), 1, 200), collectable_amount: round(cod), special_instruction: note ≤254 or omitted, product_description ≤254 or omitted}`. City/zone/area not sent. Reply `data.order.consignment_id`. When missing: if HTTP ≥500, unreadable JSON, or HTTP ok (2xx "success" with no id) → UNEXPECTED_STATE `CarryBee gave no clear answer (HTTP {status}). Look for KC{n} in CarryBee's panel before booking again`; else (a clear refusal, e.g. 422) → `CarryBee: {carrybeeProblem}`. Booking = `{consignment_id, tracking_code: consignment_id}`, no tracking URL, no raw status.
- `carrybeeProblem(json, status)` (:85-91): message = `json.message` (≤160) or `the keys were not accepted (HTTP s)` for 401/403 else `the request failed (HTTP s)`; causes = for each `json.causes` field `"{field} ({types joined ", "})"` joined `"; "` (≤200); result `message: causes` (causes part omitted when empty).
- Status `GET /api/v2/orders/{cid}/details` → `data.transfer_status` (string); not ok or not a string → throw `CarryBee: no status in the reply ({problem ≤80})`. Values seen in the sandbox: `Pickup requested`, `Pickup cancelled`.
- Test `GET /api/v2/stores` → `data.stores[]` `{id, name, is_active?, is_approved?}`; keys missing → `Enter the client ID, client secret and client context first`; not ok or not an array → `CarryBee: {problem}`. `carrybeeStoreCheck(stores, store_id)` (:97-105): no store id → `{no_store_id:true, stores: first 20 {id,name}}`; id not in list → `{store_problem:"Store ID {id} is not one of your stores", stores}`; `is_approved === false` → `Store {name} is not approved by CarryBee yet`; `is_active === false` → `Store {name} is switched off in CarryBee`; else `{}`.
- No idempotency key exists on booking; no customer tracking page.
- Webhook E12: CarryBee wants 202 and the header back, including for `{"event":"webhook.integration"}`. Payload `{event: "order.<word>", consignment_id}`.

### 6.4 SMS gateway (modules/sms/service.ts)
Env `SMS_PROVIDER` (`bulksmsbd` default, or `alpha`), `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_BASE_URL`. No API key → log `[sms:dev] to {phone}: {text}` and succeed. Number sent as `88` + 01XXXXXXXXX. Form-encoded POST, 20 s timeout.
- BulkSMSBD: `{base or https://bulksmsbd.net}/api/smsapi` `api_key, senderid, number, message, type=text`; success iff `response_code == 202` (id = `message_id`); else error `{error_message || success_message || "SMS failed"} ({response_code or HTTP})`.
- Alpha: `{base or https://api.sms.net.bd}/sendsms` `api_key, msg, to, [sender_id]`; success iff `error == 0` (id = `data.request_id`); else `{msg || "SMS failed"} ({error or HTTP})`.
A failure throws inside the provider and is caught/logged by `sendSms`.

### 6.5 E-mail (modules/email/service.ts)
SMTP via env `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_SECURE` flag, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` (code has a default sender address; the clone should require it), `EMAIL_REPLY_TO`. No host → log `[email:dev] to {to}: {subject}`. Needs `to`, `subject`, `html`.

### 6.6 Telegram — R57.

## 7. Medusa behaviour this domain relies on (the clone must reimplement)

Sources: the five core-flows workflows named in §1 were read; reservation creation at completion was seen only as the `reserveInventoryStep` call in `cart/workflows/complete-cart.js:534`; event names come from `utils/dist/core-flows/events.js` (`order.placed`, `order.canceled`, `order.fulfillment_created`, `shipment.created`, `delivery.created`); that the register fulfillment / shipment / delivery steps raise `fulfilled_quantity` / `shipped_quantity` / `delivered_quantity` on the order item detail is inferred from the step names and `order/steps/register-fulfillment.js` (not read line by line); the zod 400 body shape is Medusa's documented behaviour (not read).

- **Cart completion** (`completeCartWorkflow`): creates the order from the cart (metadata copied), authorises payment, creates **stock reservations** for variants with `manage_inventory`, emits `order.placed`. The phone hook (R2) runs in its `validate` step.
- **Create fulfillment** (`createOrderFulfillmentWorkflow`, core-flows order/workflows/create-fulfillment.js): refuses with no items / a cancelled order / items not in the order; picks the order's first shipping method's shipping option, whose service zone's stock location is required (else "Cannot create fulfillment without stock location…"); checks shipping profile match; for each item with reservations: lowers the inventory level's **stocked quantity** by `quantity × required_quantity`, reduces or deletes the reservation (more than reserved → error); an item with `manage_inventory` but **no reservation → error** "No stock reservation found for item …"; registers the fulfilment on the order (item detail `fulfilled_quantity` += qty); creates the fulfillment with `labels`, `packed_at`, `delivery_address` = the order's shipping address; emits `order.fulfillment_created`, inventory level / reservation events.
- **Create shipment** (`createOrderShipmentWorkflow`, create-shipment.js): refuses a cancelled order or unknown fulfillment; sets the fulfillment's `shipped_at` and labels, registers `shipped_quantity`; emits `shipment.created` (here `no_notification: true`).
- **Mark delivered** (`markOrderFulfillmentAsDeliveredWorkflow`, mark-order-fulfillment-as-delivered.js): refuses a cancelled order or a fulfillment not on the order; takes Medusa's own lock on the order id (2 s timeout); sets `delivered_at`; registers `delivered_quantity`; emits `delivery.created`. It does **not** change `order.status` (stays `pending`).
- **Capture payment** (`capturePaymentWorkflow`, payment/workflows/capture-payment.js): captures through the payment provider (COD = system provider: just records it), writes an order transaction `reference: "capture"` with the amount, emits `payment.captured`.
- **Cancel order** (`cancelOrderWorkflow`, cancel-order.js): refuses an already cancelled order, a `completed` order, or one with any non-cancelled fulfillment ("All fulfillments must be canceled before canceling an order"); **refunds captured payments** through their providers (a prepaid order cancelled by staff is refunded automatically) and records refund credit lines; cancels uncaptured payments; deletes the line items' reservations (stock released); marks payment collections `canceled`; sets order status `canceled`, `canceled_at`; emits `order.canceled`.
- **Returns** (other domain) set `return_received_quantity` and restock; `restockLines` subtracts them.
- **Query of orders** by filters (`created_at` ranges, `status`, `display_id`, `shipping_address.phone` in list) with pagination ordered by `created_at` then `id` (lib/order-feed.ts:37-44; throws above 200,000 rows).
- **Notification module**: `createNotifications({to, channel, template, data})` dispatches to the provider for that channel (sms / email) — the clone replaces this with the outbox.
- **Auth**: staff session/bearer on `/admin`, publishable key + optional customer auth on `/store`, error-to-status mapping (§3).

## 8. Edge cases and past bugs the clone must not reintroduce

1. **Double Book** called the courier twice (two riders collecting the same cash): "already booked" was checked before the call and written after. Now the check, the call and the write are serialised per order and the parcel is written the moment the courier accepts (route.ts:15-53).
2. **Failure after the courier accepted** left no record, and the next Book made a second parcel. Now `fulfillment_id: null` marks a resumable booking; Book again finishes it without calling the courier and reuses an existing fulfillment (R9, route.ts:55-61). The error message tells staff not to book in the courier's panel.
3. **Late webhook reopened a delivered parcel** and the job then delivered and texted again. Delivered and returned are final for courier reports (R7).
4. **Status saved before bookkeeping**: when the delivery bookkeeping threw, the order stayed "delivered" forever with its cash uncaptured. Now `markDelivered` runs first; a failure leaves the parcel as it was and the next report retries (R35).
5. **Garbage courier replies** (wrong key, 429, HTML page) moved every booked parcel to "in transit". Now a reply with no status field throws and counts as a failure; the word "unknown" or empty is no news (R34, couriers.ts:196-214).
6. **CarryBee part delivery** must never record the whole cash: `partial-delivery`, `paid-return`, failed/held attempts, exchange and payment events map to null. (Steadfast's `partial_delivered` still maps to delivered — open question.)
7. **CarryBee "success" with no consignment id**, a 5xx or an unreadable reply is not a refusal: the parcel may exist; say so (couriers.ts:153-159).
8. **Courier named wrongly**: `name === "pathao" ? "Pathao" : "Steadfast"` once told customers a third courier was Steadfast. Always `courierLabel` (R31).
9. **Hidden couriers**: refused for new bookings only; existing parcels keep syncing and webhooks keep working.
10. **Cancel during booking**: a cancel could read "no fulfillment yet" while a booking was creating one; both now run under the order lock, and `canCancel` also refuses when only a courier record exists.
11. **Medusa-screen cancel** must count as cancelled everywhere (`status === "canceled"` wins in `stageOf`, desk `confirmation`, track `cancelled`).
12. **A courier's cancel/return must not sit as "booked"/"with courier"**: stored `cancelled` → stage `returned`, its own desk list. A stage no list takes drops orders off the desk silently.
13. **Fixed caps on order lists** (`take: 300/1000/5000`) silently lost orders. Read every page; throw past the ceiling (lib/order-feed.ts). Old open orders (>30/45 days) must stay on the desk and in the sync.
14. **Hand-entered courier/tracking corrections** reverted a status that arrived in between; they are now applied inside the same locked step (`patch`).
15. **Two quick "Delivered by hand" presses** sent the thank-you twice; the no-courier branch re-reads inside the lock.
16. **Restock twice / half restock**: mark before moving stock; on partial failure keep only the done lines (R41-R42). Undo reports pieces that were no longer there instead of going negative.
17. **Delivered while restocked** would count goods twice — refused (R11).
18. **Typo in `decision`** used to confirm and text the customer on the admin route; it is now validated. (The **customer** route still treats anything but `"cancel"` as confirm.)
19. **Silent provider**: a courier/SMS/SMTP server that accepted the connection and never answered froze the order lock until restart. Every outgoing call has a time limit (couriers 20 s, SMS 20 s, Telegram 8 s, SMTP 10/10/20 s).
20. **Tracking probe**: wrong phone and unknown order give the same 404 body; the track reply carries no phone or street address.
21. **Order phone missing**: the Store API used to complete carts with no or a junk phone; enforced at completion for every channel except the till (R2).
22. **Metadata key `raw_*`** corrupts metadata in Medusa (`raw_status` once broke); the courier's word is `courier_status`.
23. **Metadata overwrite**: always merge into a fresh read (the setOrderMeta rule, §2.2), never write a stale copy.
24. **Cashier printing website orders** (customer name, phone, address) — refused with 403 (E18).
25. **Delivered by hand, never booked, no tracking number** (api/admin/kc/orders/[id]/delivered/route.ts:36-51): no fulfillment is created, so the stock reservation made at cart completion is never turned into a shelf decrement (nor released); cash is captured and points awarded; `stageOf` says delivered (courier record) but `phoneRisk` does not count it as delivered (it reads `fulfillments.delivered_at`), and the track page's step 3 has no `shipped_at`. The clone must decide: create a fulfillment for the hand-over, or at least consume the reservation.
26. Still-open behaviours to decide on, not to copy blindly: a captured-payment failure on delivery is only logged; a booking resume re-sends SMS/e-mail; with a courier record, the hand-delivered route returns `ok` and writes History even when `applyCourierStatus` was blocked; staff confirm of a Medusa-cancelled order answers `ok`; a resumable (fulfillment-less) booking that the courier reports delivered gets cash captured and points but no fulfillment, so its stock reservation is never turned into a shelf decrement; undo restock clears the flag before moving stock, so a failure mid-way leaves pieces on the shelf with no record.

## 9. Tests to port

Unit (`backend/src/lib/__tests__/`):
- `order-lifecycle.unit.spec.ts` — stageOf walks the life; Medusa-cancel wins; fulfillment `delivered_at` counts as delivered; courier cancel/return → returned, unknown word → in_transit; empty metadata; courierMove (no parcel blocked, same, forward moves, never back to booked, delivered final, returned final except staff→delivered); canBook/canCancel/canMarkDelivered; withOrderLock order, isolation, failure isolation, cleanup, two simultaneous deliveries deliver once; resumableBooking true/false cases.
- `order-desk.unit.spec.ts` — every non-delivered stage on exactly one list; courier-cancelled under returned; cardStage words.
- `restock.unit.spec.ts` — canRestock only for returned, once; delivered-by-hand refused while restocked; restockLines subtracts returns, counted only, nothing when nothing was fulfilled.
- `courier-status.unit.spec.ts` — Steadfast/Pathao unknown/empty → null, other mappings; syncLooksDown needs ≥3 all failing and 6 h spacing.
- `carrybee.unit.spec.ts` — event map (plain moves, no-news events, spelling-insensitive, sandbox words, knows/unknown); base URL live/sandbox/override; order body limits; carrybeeProblem; store check; webhook proof (needs saved password, exact match); reply value; courier name never another's; shipped e-mail says CarryBee; booking call headers/no tracking link; refusal passed on; unclear answer and success-without-id warn the parcel may exist; status from details, unknown no news; no status = failure; connection test lists stores.
- `carrybee-hook.unit.spec.ts` — 401 with no/wrong password and no header; registration 202 + reply header; registration may carry the reply value, events may not; delivery reaches the matching order with raw `delivered`; signature header, quoted or not; part delivery or unknown parcel changes nothing.
- `courier-offered.unit.spec.ts` — CarryBee alone by default; KC_COURIERS order; hidden courier refuses booking but still reports status.
- `courier-settings.unit.spec.ts` — env fallback; saved wins, blank falls back, off switches off; sealed secrets, unopenable = not saved; view never shows secrets; save rules (blank secret keeps, clear); CarryBee fields.
- `courier-sync.unit.spec.ts` — `pageAll` reads past the first page, stops on short page / exact multiples / empty.
- `order-feed.unit.spec.ts` — readAll all pages, no 5k/10k cut, empty/short/exact, throws past ceiling; no bulk order read with take ≥100 outside order-feed.
- `orders.unit.spec.ts` — orderPhone normalises; isCod rules; codAmount; customerName/fullAddress; setOrderMeta merges into fresh, patch wins, falls back when re-read fails.
- `order-meta.unit.spec.ts` — every `kc_` name in the source is registered, once; metaOf safe.
- `order-rules.unit.spec.ts` — valid forms accepted; missing/short/non-numeric refused; counter exempt; other channel values not exempt.
- `order-access.unit.spec.ts` — owner customer allowed; checkout cart header allowed.
- `risk.unit.spec.ts` — new at 60; +10 each up to +30; −15 each up to −40; courier averaged; zero-parcel record ignored; courier record means not new; clamped and explained.
- `key-lock.unit.spec.ts`, `http-timeout.unit.spec.ts` (20 s; aborts a silent server; recognises timeouts only), `sms-cap.unit.spec.ts` (cap then skip), `sms-gateway.unit.spec.ts` (both gateways' request and reply parsing, custom base), `telegram.unit.spec.ts` (order text, escaping, morning, closing, no bot = no send, no throw).

E2E (`e2e/tests/`):
- `admin/order-desk.spec.ts` — new COD order under To confirm with phone; confirm (SMS) → book Steadfast (shipped SMS has tracking, steps [T,T,T,F]) → courier delivered → check now → delivered SMS and step 4; Pathao the same ("With Pathao"); CarryBee booked, webhook 401 wrong secret, registration 202 + reply header, part delivery no change, delivery via signature header → delivered; CarryBee status check without webhook; Book hidden before confirm (UI); staff cancel texts and track shows cancelled; customer-confirmed order shows Book; customer-cancelled order cannot be shipped; admin routes refuse no session and customer tokens.
- `admin/sales-and-couriers.spec.ts` (Courier settings part) — sources shown, secrets never returned; saved value wins, check uses it, clear goes back to env.
- `orders/track-and-confirm.spec.ts` — guest tracking by phone + number; wrong phone = not found; SMS link confirm; cancel after "are you sure"; tampered/missing token shows expired.
- `api/orders.spec.ts` — tracking steps; `#123` and `+880` formats; wrong phone same body as missing; no address/phone leak; incomplete input 400 (5 cases); order SMS carries signed link, starts pending; tampered/truncated/missing token refused; one order's token does not open another; confirm idempotent with SMS; cancel cancels, texts, cannot re-confirm; checkout browser keeps invoice access; fresh browser 404 on invoice; Store API order by id 404 without access; another customer's token 404.
- `api/order-rules.spec.ts` — no-phone cart cannot complete, with phone can; shopper cannot write shop `kc_` keys.
- `checkout/cod.spec.ts` — COD order + order SMS; blocked without valid phone. `checkout/order-details.spec.ts` — SMS total equals page total; double click places one order.
- `account/orders.spec.ts` — guest order visible after registering; another customer's order not openable.

## 10. Open questions

1. Steadfast `partial_delivered` → delivered (whole COD captured), while CarryBee part delivery is no news. Keep or align?
2. COD capture failure on delivery is only logged (retry-and-alert vs flag) — the owner's decision is pending.
3. The customer confirm link: never expires, GET has no rate limit, POST treats any value but `"cancel"` as confirm. Keep the contract, or tighten (expiry, explicit `"confirm"`)?
4. Booking a `pending` order via the API confirms it silently (no SMS, no `kc_confirmed_by/at`); the UI hides Book until confirmed. Which is the rule?
5. Resumed booking re-sends the shipped SMS/e-mail — acceptable, or dedupe by outbox key?
6. `/store/kc/track` does not exclude counter sales and returns Pathao's `tracking_url` with the phone in it.
7. The print `isPaid` vs `isCod` difference (a delivered COD order's invoice says PAID). Intended?
8. A fulfillment-less resumable booking reported delivered: should the clone create the fulfillment first (so stock moves) or refuse?
9. Multi-instance: the per-order lock, courier-config cache, Pathao token, SMS cap, sync alert time and rate limits are all in-process. The clone should move them to Postgres (row locks / advisory locks, tables) if more than one process will run.
10. The webhook order lookup scans 60 days of orders in memory; the clone should add a unique index on `(courier_name, consignment_id)` — confirm consignment ids are unique per courier.
11. CarryBee: which secret header and reply value real events use is still unknown (both accepted); the lookup's `transfer_status` vocabulary beyond the two sandbox words is unpublished.
12. `courier-sync` sends a name other than steadfast/carrybee to the Pathao code path; harmless today (only hand-delivered records have other names and they are final) — make explicit in the clone.
13. Medusa error mapping turns courier "no clear answer" / timeout into a 400 on the booking route (caught) but webhook failures into 500; the clone should decide whether webhooks should answer 5xx (so the courier retries) or 2xx.
14. Hand delivery without a tracking number creates no fulfillment (§8.25): stock stays reserved and risk ignores the delivery. Should the clone always fulfil on hand delivery?
