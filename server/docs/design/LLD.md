# GeekCommerce: low-level design (as built)

Describes the code at commit `0ee88cb` (`till-layouts`), written 1 December 2026.

This is what the code does **now**. What it should become is in [PLAN.md](../plans/PLAN.md), and is not described here as if it
existed. The feature list and the two overview diagrams are in [README.md](../../README.md#how-it-fits-together).

## How far to trust each part

| Mark | Meaning |
|---|---|
| **Read** | Taken from reading the code or the database that its migrations build. |
| **Outline** | Known from file names, addresses and tables. The code inside was not read. |

What is said here about repeats and clashes comes from the locks and keys in the code. Which of them a test proves is
not mapped yet (PLAN.md, step 1). The whole test suite (689 tests) passed on this commit.

## 1. The system (Read)

One Rust program and one PostgreSQL database for one shop. A React admin and, later, a customer website talk to it over
HTTP. There is one Cargo package and one server binary.

| Command | Does |
|---|---|
| (none) | serves HTTP and runs the background loops |
| `migrate` | applies `migrations/` |
| `staff-add <email> <owner\|cashier> <name>` | adds a login and prints its password once |
| `staff-password <email>` | gives a new password and ends that person's sessions |
| `openapi` | prints the admin API description |

Serving starts without waiting for the database. It starts the message worker, the courier check and the loyalty loop,
and stops on request after finishing requests in progress (at most 25 seconds).

## 2. Code layout (Read)

| Place | Holds |
|---|---|
| `src/domain/` | pure rules: money, totals, order status, phone, tax, counter, loyalty and so on. No database or network. |
| `src/db/` | database queries; `db/stock.rs` is where stock quantities change |
| `src/http/` | routes, login checks, input checks, errors; `admin/` and `store/` handlers |
| `src/orders.rs`, `src/shipping.rs`, `src/carts.rs` | actions on website orders, parcels and carts |
| `src/accounts.rs`, `src/secrets.rs` | logins, password hashes, tokens |
| `src/jobs/` | message worker, senders, daily reminders, courier check loop |
| `src/couriers/`, `src/meta.rs` | outside services |
| `src/sheet.rs` | CSV and Excel files |
| `admin/` | React and TypeScript admin: `src/screens/`, shared pieces in `src/components/`, pure rules with tests beside them |

**Where actions live is not uniform.** Website orders and parcels have their own action code outside the handlers. The
till sale, till return, due collection, day close, payment correction, purchases, supplier payment, write-off and stock
count each run their whole transaction **inside an HTTP handler**.

### Areas (a grouping for reading, proposed in PLAN.md; the code has no such folders)

| Area | Main code | Tables |
|---|---|---|
| Catalogue | `http/admin/products.rs`, `categories.rs`, `bundles.rs`, `sales.rs`, `discounts.rs`, `import.rs` | `products`, `variants`, `categories`, `product_categories`, `product_images`, `shop_barcodes`, `bundles`, `bundle_items`, `automatic_sales`, `automatic_sale_categories`, `automatic_sale_products`, `discount_codes`, `product_tax_rates`, `product_imports` |
| Stock | `db/stock.rs`, `http/admin/inventory.rs`, `purchases.rs` | `stock_movements`, `write_offs`, `purchases`, `purchase_items`, `supplier_payments`, and the quantities in `variants` |
| Orders | `orders.rs`, `carts.rs`, `domain/order.rs`, `domain/totals.rs` | `carts`, `cart_items`, `orders`, `order_items`, `order_events` |
| Counter | `http/admin/counter.rs`, `counter_books.rs`, `db/counter.rs` | `counter_sales`, `counter_sale_items`, `counter_returns`, `counter_return_items`, `counter_due_payments`, `counter_due_parts`, `counter_closings`, `counter_held` |
| Delivery | `shipping.rs`, `couriers/`, `http/hooks.rs` | `shipments`, `courier_accounts`, `courier_payouts` |
| Money | `http/admin/expenses.rs`, `reports.rs`, `dashboard.rs` | `expenses` |
| People | `accounts.rs`, `http/auth.rs`, `db/loyalty.rs`, `db/crm.rs` | `staff_users`, `sessions`, `loyalty_balances`, `loyalty_entries`, `crm_contacts`, `product_lasts` |
| Messaging | `jobs/`, `db/messages.rs`, `domain/messages.rs` | `outbox`, `messages`, `message_templates` |
| Website | `http/admin/banners.rs`, `blog.rs`, `reviews.rs`, `support.rs`, `http/store/` | `banners`, `popups`, `blog_posts`, `reviews`, `review_votes`, `support_tickets`, `support_replies`, `site_events` |
| Shared | `db/settings.rs`, `db/activity.rs` | `settings`, `activity` |

## 3. HTTP layer (Read)

### Who may call

Every address is in one group in `src/http/mod.rs`; anything not listed is refused. The full list is in Appendix A.

| Group | Proof needed |
|---|---|
| anyone | none: health checks and picture files |
| courier | a secret set on the server; none set means every call is refused. Body at most 64 KB |
| website (`/store/…`) | the `x-publishable-api-key` header. It is not a secret |
| sign-in | e-mail and password, with attempt limits |
| staff | a session token |
| till | a session token, owner or cashier |
| owner | a session token whose login is an owner now |

### Logins and sessions

- Passwords are stored as Argon2id hashes. A wrong e-mail takes the same work as a wrong password.
- A session token is 256 random bits; only its SHA-256 is stored. It lasts 10 hours from sign-in.
- The role and whether the login is disabled are read on every request.
- The admin keeps the token in `sessionStorage` and sends it as `Authorization: Bearer`. No cookies.
- A browser on another address may call `/admin/…` only if that address is configured (`ADMIN_ORIGIN`).

### Limits

| What | Limit |
|---|---|
| sign-in, per e-mail | 8 in 15 minutes |
| sign-in, per internet address | 30 in 10 minutes |
| website orders | 20 in 10 minutes |
| visitor events | 120 a minute |
| one cart | 100 of one item, 50 lines; kept 7 days after its last change |

The attempt limits are kept in memory: a restart forgets them, and a second copy of the program would count on its own.
Reviews, uploads, bundles and tracking have their own limits (Outline).

### Answers

- A refusal is JSON with `type`, `message` and sometimes `fields` (which box is wrong).
- Inside, money is whole paisa. The website API sends taka as a JSON number; public ids look like `order_<32 hex>`.

## 4. Rules that hold everywhere (Read)

| Rule | Where it is held |
|---|---|
| Money is `i64` paisa; rounding is `Money::rounded_share`, half goes up | `domain/money.rs` |
| Prices, discounts, tax and delivery are worked out on the server | `orders.rs`, `http/admin/counter.rs` |
| Phones are `01XXXXXXXXX` | `domain/phone.rs`, database checks |
| A business day is a day in `Asia/Dhaka` | queries |
| No floats, no `unwrap`, no `as` on numbers outside tests | clippy settings in `Cargo.toml`, `clippy.toml` |
| Histories can only be added to | database triggers on `order_events`, `stock_movements`, `activity` and the returns, dues and replies tables |

The database refuses, among other things: negative stock, more reserved than on hand, an order or counter sale whose
total does not add up, a counter sale whose payment parts do not equal the total, and a due without a phone number.

## 5. Order status (Read)

Only `domain::order::transition` decides. Asking for the status an order already has changes nothing. `cancelled` and
`delivered` are final.

| Who | From | To | Stock |
|---|---|---|---|
| staff | pending | confirmed | none |
| staff | pending, confirmed | booked | taken off the shelf |
| staff | pending, confirmed | cancelled | released |
| staff | pending, confirmed | delivered (by hand) | taken off the shelf |
| staff | booked, in transit | delivered | none |
| staff | booked, in transit | returned | none |
| staff | returned | delivered | none; refused if already restocked |
| courier | booked | in transit, delivered, returned | none |
| courier | in transit | delivered, returned | none |

The table follows the code. The shorter diagram in README.md leaves out some moves, such as returned to delivered.

Everything else is refused. Staff cannot set "in transit". An order with a parcel booked, or being booked, cannot be
cancelled. A courier's report about a returned order changes nothing.

`orders::write_status` writes every change: the status, one `order_events` row, one `outbox` row and, on delivery, the
loyalty points, all in the caller's transaction.

## 6. Stock (Read)

`variants` holds `on_hand` (on the shelf) and `reserved` (held for orders). Free to sell = `on_hand − reserved`. Each
change below is a conditional update that also writes a `stock_movements` row. A search found no other code that changes
the quantities. An uncounted product is never short.

| Function in `db/stock.rs` | Effect | Reason recorded | Used by |
|---|---|---|---|
| `reserve` | reserved up, only if enough is free | `order` | checkout |
| `release` | reserved down | `release` | cancel |
| `ship` | on hand and reserved down | `deliver` | booking, delivery by hand |
| `came_back` | on hand up | `return` | restock of a returned parcel |
| `sell` | on hand down, only if enough is free | `counter_sale` | till sale |
| `take_back` | on hand up | `counter_return` | till return |
| `set_count` | on hand set; never below reserved | `count` | stock count, new product |
| `take` | on hand down, only free pieces | `writeoff` | write-off |
| `put_back` | on hand up | `writeoff_undo` | undo a write-off |
| `receive` | on hand up; the product becomes counted | `purchase` | new purchase |
| `unreceive` | on hand down, at most the free pieces | `purchase_removed` | removing a purchase |

Because `unreceive` takes only free pieces, removing a purchase can take back fewer than it added.

## 7. Actions, step by step (Read)

"One transaction" means everything is saved or nothing is. Variants are handled in id order where several are locked,
so two requests for the same goods do not wait on each other.

### 7.1 Website checkout: `orders::place`

One transaction.
1. Lock the cart. If it already made an order, return that order.
2. Hold the cart's bundles. A bundle that is no longer on offer is removed from the cart and the shopper is told.
3. Check name, phone, address, district; the delivery zone must match the district; every item must still be sellable.
4. Take one use of a limited discount code, then read the code. A code no longer valid is removed and the shopper told.
5. Work out prices, delivery, discount and tax.
6. Write the order (status `pending`, cash on delivery), then for each line reserve stock and copy name, price and cost.
   Any short line fails the whole order.
7. Write the first history row and the `order_placed` outbox row, and mark the cart done.

### 7.2 Confirm and cancel: `orders::decide`

One transaction: lock the order, ask `transition`, refuse a cancel if a parcel exists, release each line's reserved
quantity, write the status and an activity line.

### 7.3 Booking a courier: `shipping::book`

Three parts, because no network call may sit inside a transaction.
1. **Claim:** lock the order, check it may be booked, write a `shipments` row in state `booking`, commit.
2. **Ask** the courier with nothing locked.
3. **Record:** lock the order, store tracking, take stock off the shelf, set `booked`.

A clear refusal deletes the claim. An unclear answer keeps it, and Book can be pressed again after 120 seconds. A
second press during a live claim is refused. A shipment can be a placeholder when the courier is not connected.

### 7.4 By hand, returns and restock: `shipping.rs`

| Action | Does, in one transaction |
|---|---|
| delivered by hand | records a `by_hand` parcel if there was none, takes stock if it had not left, sets `delivered` |
| mark returned | sets `returned`; stock does not move |
| restock | only for a returned order and only once (`restocked_at`); puts counted pieces back |

### 7.5 What couriers say

The check every 30 minutes and the Steadfast and CarryBee webhooks both end in `shipping::apply_report`: lock the order,
ignore it unless still booked or in transit, save the courier's word, and change status only if `transition` allows.
Pathao has no webhook address.

### 7.6 Till sale: `http/admin/counter.rs`, `sell`

1. Check the input (1 to 100 lines, 1 to 999 pieces, one line per product; phone for credit or points; transaction ID
   for bKash).
2. If the key already made a sale, return it.
3. One transaction: lock the points balance if points are used; price from the database; apply points; check the
   cashier's discount limit; split the payment; insert the sale (the key is unique, and so is the bKash ID); for each
   line sell stock; spend points; write history lines for a discount or credit.

A till sale queues no message.

### 7.7 Till return: `counter_books.rs`, `take_back`

Lock the sale; check the key again; refund is worked out from what is left on each line; what is still owed comes off
first and only money that came in can go back; mark pieces returned (never more than were sold); put counted pieces back
on the shelf; write history.

### 7.8 Dues, payment correction, day close

| Action | Does |
|---|---|
| collect a due | lock that phone's credit sales; no more than is owed; share it over the oldest first |
| correct a payment | lock the sale; only a sale paid one way and not on credit |
| close the day | one closing at a time (database advisory lock); opening is what was left last time; claim the cash rows not yet counted; expected = opening + cash sales + collections − refunds, to the whole taka (half goes up); queue the owner's SMS |
| correct a closing | only the newest one |

### 7.9 Purchases and write-offs

| Action | Does |
|---|---|
| add a purchase | key checked; receive stock; update cost and expiry |
| remove a purchase | lock it; take back only free pieces |
| pay a supplier | key first; lock their unpaid purchases; no more than is owed; share it over the oldest first |
| write off, and undo | take free pieces off the shelf; undo puts them back |

These were read at the level of which calls they make, apart from paying a supplier, which was read in full.

### 7.10 Loyalty points

Points are given when an order becomes `delivered`, once per order (a unique index). A loop every 30 minutes gives any
that were missed. At the till, points are spent from a locked balance. Redeeming into a voucher code and adjusting by
hand: Outline.

## 8. Doing something twice (Read)

| Action | What stops a double |
|---|---|
| website order | the cart: `orders.cart_id` is unique |
| till sale, return, due collection, day close | a key from the admin, unique in the database |
| supplier payment, write-off, purchase | the same |
| bKash transaction ID at the till | unique across counter sales |
| confirm, cancel, deliver, return, courier report | the status is already so, so nothing is written |
| restock | `restocked_at` |
| courier booking | one `shipments` row per order |
| loyalty for an order | one `earn` entry per order |
| message | one per event, channel and recipient |

For a repeated key the server returns the first result; in the sale, return and collection code it does not compare the
new request with the old one. The admin makes a new key when the sale changes.

## 9. Background work (Read)

| Loop | How often | Does |
|---|---|---|
| message worker | every 5 seconds when idle | turns `outbox` events into `messages`, then sends them |
| daily reminders | once a day after 11:00 Dhaka | queues reminder texts |
| courier check | every 30 minutes | asks about parcels on their way |
| loyalty | every 30 minutes | gives missing points |

- Events and messages are picked with `FOR UPDATE SKIP LOCKED`, so two workers do not take the same one.
- A message being sent is held for 180 seconds. A failed one is retried after 1 minute, 5 minutes, 30 minutes and
  2 hours, then given up.
- Sending happens outside any transaction.
- A channel without keys is a placeholder: nothing leaves the server.

## 10. Outside services

| Service | Time limit (Read) | Details |
|---|---|---|
| Steadfast, Pathao, CarryBee | 20 s, 10 s to connect | Outline |
| SMS, e-mail | 20 s, 10 s to connect | Outline |
| Telegram | 8 s | Outline |
| Meta | its own limit | Outline |

The database pool gives up after 5 seconds, and the deep health check after 3. No overall time limit on incoming
requests was found.

Online payment is not built: website orders are cash on delivery, and bKash and card at the till are recorded by hand.

## 11. Settings, build and running (Read, names only)

Settings come from the environment; `.env.example` explains them.

| Group | Names |
|---|---|
| server | `DATABASE_URL`, `BIND_ADDR`, `PUBLIC_URL`, `ADMIN_ORIGIN`, `PUBLISHABLE_KEY`, `UPLOAD_DIR` |
| couriers | `COURIERS`, `STEADFAST_*`, `PATHAO_*`, `CARRYBEE_*` |
| messages | `SMS_*`, `EMAIL_*`, `TELEGRAM_*`, `STOREFRONT_URL`, `STORE_COUNTRY` |
| Meta | `META_*` |

- Shop-editable settings are rows in `settings`.
- `compose.yaml` runs the database, migrations, server and admin; `compose.vps.yaml` adds HTTPS in front.
- `scripts/backup.sh` and `scripts/restore.sh` copy and put back the database and pictures.
- GitHub checks (`.github/workflows/ci.yml`): format, clippy, tests, both container images, admin type check and tests.
- `scripts/api-types.sh` makes the admin's TypeScript types from the server's API description.

## 12. Defects, gaps and open questions

### Defect, reproduced on a test copy

**Since fixed** on branch `day-closed-sms` (from commit `a120bc4`), not merged yet. The text below describes commit `0ee88cb`.

**The day-closed SMS to the owner is never sent, and the queued event is not kept waiting.** Closing the day queues an
event named `sms_day_closed`. Sending it was knowingly left unbuilt: a `PLACEHOLDER` comment in `counter_books.rs` says
the message waits in the outbox until an SMS provider is connected. What is wrong is that it does not wait. The message
worker has no wording for that name, so it marks the event finished and failed ("No message is written for
`sms_day_closed`") and makes no message. Adding SMS keys would not send it, then or later. The existing test only checks
that the event is queued. The Shop rules screen says each closing sends one SMS, or, with no SMS provider, that the
message is kept until one is added. Neither happens.

### Open questions for the owner (found by searching the code, not tried)

1. Cancelling a website order does not give back the use of its discount code. A loyalty voucher is such a code, so the
   customer's voucher stays used. Intended?
2. A till return does not give back loyalty points spent on that sale. Intended?
3. After an unclear courier answer, Book can be pressed again after 120 seconds. Whether each courier refuses a second
   parcel for the same order number was not checked.

### Structural gaps

- Many actions keep their transaction and SQL inside HTTP handlers (section 2).
- The message worker imports `http::wire`, so a background job depends on the HTTP layer.
- No request id in the logs was found.
- No warning for stopped messages or courier checks was found, beyond log lines.
- Attempt limits are per running program.

### Not read for this document

Cart editing, product import, reports and dashboard sums, advertising figures, reminders, reviews, support, blog,
banners, popups, picture uploads, the courier and sender clients, and the admin front end beyond its layout and the till.

## 13. Check this document

Run these in the project folder. Each should print the number shown.

```sh
grep -h '^CREATE TABLE' migrations/*.sql | wc -l      # 55 tables (Appendix B)
grep -c '\.route(' src/http/mod.rs                    # 158 route entries; Appendix A has 204 rows, one per method
grep -c 'sms_day_closed' src/jobs/mod.rs              # 0: the defect above; not 0 once fixed
```

## Appendix A: every address

Made from `src/http/mod.rs`.

### anyone (3)

| Method | Address | Handler |
|---|---|---|
| GET | `/health` | `health::alive` |
| GET | `/health/deep` | `health::deep` |
| GET | `/static/{file}` | `admin::uploads::serve` |

### courier (2)

| Method | Address | Handler |
|---|---|---|
| POST | `/hooks/steadfast` | `hooks::steadfast` |
| POST | `/hooks/carrybee` | `hooks::carrybee` |

### website (42)

| Method | Address | Handler |
|---|---|---|
| GET | `/store/regions` | `store::shop::regions` |
| GET | `/store/regions/{id}` | `store::shop::region` |
| GET | `/store/products` | `store::products::list` |
| GET | `/store/product-categories` | `store::categories::list` |
| GET | `/store/kc/delivery` | `admin::delivery::printed` |
| GET | `/store/kc/shop-details` | `admin::shop::for_website` |
| GET | `/store/kc/loyalty` | `admin::loyalty::for_website` |
| POST | `/store/kc/loyalty/redeem` | `admin::loyalty::redeem_for_website` |
| GET | `/store/kc/tax` | `admin::tax::for_website` |
| GET | `/store/kc/display` | `admin::website_words::display_for_website` |
| GET | `/store/kc/product-page` | `admin::website_words::product_page_for_website` |
| GET | `/store/banners` | `admin::banners::for_website` |
| GET | `/store/popups` | `admin::popups::for_website` |
| POST | `/store/carts` | `store::cart::create` |
| GET | `/store/carts/{id}` | `store::cart::read` |
| POST | `/store/carts/{id}` | `store::cart::update` |
| POST | `/store/carts/{id}/line-items` | `store::cart::add_line` |
| POST | `/store/carts/{id}/line-items/{line_id}` | `store::cart::update_line` |
| DELETE | `/store/carts/{id}/line-items/{line_id}` | `store::cart::delete_line` |
| POST | `/store/carts/{id}/shipping-methods` | `store::cart::choose_delivery` |
| POST | `/store/carts/{id}/complete` | `store::orders::complete` |
| GET | `/store/orders/{id}` | `store::orders::read` |
| POST | `/store/kc/track` | `store::orders::track` |
| GET | `/store/shipping-options` | `store::checkout::shipping_options` |
| GET | `/store/payment-providers` | `store::checkout::payment_providers` |
| POST | `/store/payment-collections` | `store::checkout::payment_collection` |
| POST | `/store/payment-collections/{id}/payment-sessions` | `store::checkout::payment_session` |
| GET | `/store/reviews` | `store::reviews::list` |
| POST | `/store/reviews` | `store::reviews::write` |
| GET | `/store/reviews/summary` | `store::reviews::summaries` |
| POST | `/store/reviews/uploads` | `store::reviews::upload` |
| POST | `/store/reviews/{id}/helpful` | `store::reviews::helpful` |
| POST | `/store/support-tickets` | `store::support::send` |
| POST | `/store/analytics` | `store::analytics::record` |
| GET | `/store/bundles` | `store::bundles::list` |
| POST | `/store/bundles/{id}/add` | `store::bundles::add` |
| GET | `/store/collections` | `store::shop::collections` |
| GET | `/store/product-tags` | `store::shop::product_tags` |
| GET | `/store/kc/popular` | `store::shop::popular` |
| GET | `/store/kc/products/{id}/together` | `store::shop::bought_together` |
| GET | `/store/blog-posts` | `store::blog::list` |
| GET | `/store/blog-posts/{slug}` | `store::blog::one` |

### sign-in (1)

| Method | Address | Handler |
|---|---|---|
| POST | `/admin/login` | `admin::session::login` |

### staff (6)

| Method | Address | Handler |
|---|---|---|
| GET | `/admin/me` | `admin::session::me` |
| POST | `/admin/logout` | `admin::session::logout` |
| POST | `/admin/logout-everywhere` | `admin::session::logout_everywhere` |
| GET | `/admin/settings` | `admin::shop::read` |
| GET | `/admin/language` | `admin::language::read` |
| GET | `/admin/colour` | `admin::colour::read` |

### till (15)

| Method | Address | Handler |
|---|---|---|
| GET | `/admin/counter` | `admin::counter::day` |
| GET | `/admin/counter/items` | `admin::counter::items` |
| POST | `/admin/counter/barcode` | `admin::counter::barcode` |
| GET | `/admin/counter/customer` | `admin::counter::customer` |
| POST | `/admin/counter/sales` | `admin::counter::sell` |
| GET | `/admin/counter/sales/{id}` | `admin::counter::sale` |
| GET | `/admin/counter/returns` | `admin::counter_books::find` |
| POST | `/admin/counter/returns` | `admin::counter_books::take_back` |
| GET | `/admin/counter/dues` | `admin::counter_books::dues` |
| POST | `/admin/counter/dues` | `admin::counter_books::collect` |
| GET | `/admin/counter/closing` | `admin::counter_books::drawer` |
| POST | `/admin/counter/closing` | `admin::counter_books::close` |
| GET | `/admin/counter/held` | `admin::counter_books::held` |
| POST | `/admin/counter/held` | `admin::counter_books::hold` |
| DELETE | `/admin/counter/held/{id}` | `admin::counter_books::unhold` |

### owner (135)

| Method | Address | Handler |
|---|---|---|
| GET | `/admin/staff` | `admin::staff::list` |
| POST | `/admin/staff` | `admin::staff::add` |
| POST | `/admin/staff/{id}` | `admin::staff::change` |
| POST | `/admin/staff/{id}/password` | `admin::staff::password` |
| GET | `/admin/products` | `admin::products::list` |
| POST | `/admin/products` | `admin::products::add` |
| GET | `/admin/products/{id}` | `admin::products::one` |
| POST | `/admin/products/{id}` | `admin::products::change` |
| DELETE | `/admin/products/{id}` | `admin::products::remove` |
| POST | `/admin/products/{id}/variants` | `admin::products::add_variant` |
| POST | `/admin/variants/{id}` | `admin::products::change_variant` |
| DELETE | `/admin/variants/{id}` | `admin::products::remove_variant` |
| POST | `/admin/variants/{id}/stock` | `admin::products::count` |
| GET | `/admin/categories` | `admin::categories::list` |
| POST | `/admin/categories` | `admin::categories::add` |
| POST | `/admin/categories/{id}` | `admin::categories::change` |
| DELETE | `/admin/categories/{id}` | `admin::categories::delete` |
| POST | `/admin/categories/{id}/products` | `admin::categories::products` |
| POST | `/admin/categories/{id}/move` | `admin::categories::move_one` |
| POST | `/admin/uploads` | `admin::uploads::upload` |
| GET | `/admin/dashboard` | `admin::dashboard::read` |
| GET | `/admin/courier-money` | `admin::dashboard::owed` |
| POST | `/admin/courier-money` | `admin::dashboard::received` |
| GET | `/admin/history` | `admin::history::list` |
| POST | `/admin/settings` | `admin::shop::change` |
| POST | `/admin/language` | `admin::language::change` |
| POST | `/admin/colour` | `admin::colour::change` |
| GET | `/admin/stock` | `admin::inventory::stock_list` |
| POST | `/admin/labels` | `admin::labels::print` |
| GET | `/admin/customers` | `admin::customers::list` |
| GET | `/admin/expenses` | `admin::expenses::month` |
| POST | `/admin/expenses` | `admin::expenses::add` |
| POST | `/admin/expenses/{id}` | `admin::expenses::change` |
| DELETE | `/admin/expenses/{id}` | `admin::expenses::remove` |
| POST | `/admin/products/{id}/expiry` | `admin::inventory::expiry` |
| GET | `/admin/writeoffs` | `admin::inventory::write_offs` |
| POST | `/admin/writeoffs` | `admin::inventory::write_off` |
| DELETE | `/admin/writeoffs/{id}` | `admin::inventory::undo` |
| GET | `/admin/orders` | `admin::orders::list` |
| GET | `/admin/orders/{id}` | `admin::orders::one` |
| POST | `/admin/orders/{id}/confirm` | `admin::orders::confirm` |
| POST | `/admin/orders/{id}/cancel` | `admin::orders::cancel` |
| POST | `/admin/orders/{id}/book` | `admin::orders::book` |
| POST | `/admin/orders/{id}/delivered` | `admin::orders::delivered` |
| POST | `/admin/orders/{id}/returned` | `admin::orders::returned` |
| POST | `/admin/orders/{id}/restock` | `admin::orders::restock` |
| GET | `/admin/couriers` | `admin::couriers::read` |
| POST | `/admin/couriers/sync` | `admin::couriers::sync` |
| POST | `/admin/couriers/{courier}` | `admin::couriers::change` |
| POST | `/admin/couriers/{courier}/check` | `admin::couriers::check` |
| GET | `/admin/delivery` | `admin::delivery::read` |
| POST | `/admin/delivery` | `admin::delivery::change` |
| GET | `/admin/purchases` | `admin::purchases::month` |
| POST | `/admin/purchases` | `admin::purchases::add` |
| GET | `/admin/purchases/reorder` | `admin::purchases::reorder` |
| GET | `/admin/tax` | `admin::tax::read` |
| POST | `/admin/tax` | `admin::tax::change` |
| GET | `/admin/tax/products` | `admin::tax::products` |
| POST | `/admin/tax/products` | `admin::tax::set_product` |
| POST | `/admin/tax/category` | `admin::tax::set_category` |
| GET | `/admin/banners` | `admin::banners::list` |
| POST | `/admin/banners` | `admin::banners::add` |
| POST | `/admin/banners/{id}` | `admin::banners::change` |
| DELETE | `/admin/banners/{id}` | `admin::banners::remove` |
| GET | `/admin/popups` | `admin::popups::list` |
| POST | `/admin/popups` | `admin::popups::add` |
| POST | `/admin/popups/{id}` | `admin::popups::change` |
| DELETE | `/admin/popups/{id}` | `admin::popups::remove` |
| GET | `/admin/blog-posts` | `admin::blog::list` |
| POST | `/admin/blog-posts` | `admin::blog::add` |
| GET | `/admin/blog-posts/{id}` | `admin::blog::one` |
| POST | `/admin/blog-posts/{id}` | `admin::blog::change` |
| DELETE | `/admin/blog-posts/{id}` | `admin::blog::remove` |
| GET | `/admin/discounts` | `admin::discounts::list` |
| POST | `/admin/discounts` | `admin::discounts::add` |
| POST | `/admin/discounts/{id}` | `admin::discounts::change` |
| DELETE | `/admin/discounts/{id}` | `admin::discounts::remove` |
| POST | `/admin/purchases/pay-supplier` | `admin::purchases::pay_supplier` |
| POST | `/admin/purchases/{id}` | `admin::purchases::change` |
| DELETE | `/admin/purchases/{id}` | `admin::purchases::remove` |
| GET | `/admin/ads` | `admin::ads::report` |
| POST | `/admin/ads/rate` | `admin::ads::change_rate` |
| GET | `/admin/visits` | `admin::ads::visits` |
| GET | `/admin/reviews` | `admin::reviews::list` |
| POST | `/admin/reviews/{id}` | `admin::reviews::change` |
| GET | `/admin/reports/month` | `admin::reports::month` |
| GET | `/admin/reports/month/file` | `admin::reports::month_file` |
| GET | `/admin/exports/{list}` | `admin::reports::export` |
| GET | `/admin/support-tickets` | `admin::support::list` |
| POST | `/admin/support-tickets/{id}` | `admin::support::change` |
| POST | `/admin/support-tickets/{id}/reply` | `admin::support::reply` |
| GET | `/admin/messages` | `admin::messages::read` |
| POST | `/admin/messages/preview` | `admin::messages::preview_one` |
| POST | `/admin/messages/colour` | `admin::messages::colour` |
| POST | `/admin/messages/templates/{key}` | `admin::messages::change` |
| DELETE | `/admin/messages/templates/{key}` | `admin::messages::standard` |
| POST | `/admin/messages/templates/{key}/test` | `admin::messages::test` |
| GET | `/admin/messages/log` | `admin::messages::log` |
| GET | `/admin/messages/log/{id}` | `admin::messages::one` |
| POST | `/admin/messages/log/{id}/retry` | `admin::messages::retry` |
| GET | `/admin/reminders` | `admin::reminders::read` |
| POST | `/admin/reminders` | `admin::reminders::contact` |
| GET | `/admin/reminders/customer` | `admin::reminders::customer` |
| POST | `/admin/reminders/settings` | `admin::reminders::change_settings` |
| GET | `/admin/reminders/lasts` | `admin::reminders::lasts` |
| POST | `/admin/reminders/lasts` | `admin::reminders::set_lasts` |
| GET | `/admin/sales` | `admin::sales::list` |
| POST | `/admin/sales` | `admin::sales::add` |
| POST | `/admin/sales/{id}` | `admin::sales::change` |
| DELETE | `/admin/sales/{id}` | `admin::sales::remove` |
| GET | `/admin/bundles` | `admin::bundles::list` |
| POST | `/admin/bundles` | `admin::bundles::add` |
| GET | `/admin/bundles/{id}` | `admin::bundles::one` |
| POST | `/admin/bundles/{id}` | `admin::bundles::change` |
| DELETE | `/admin/bundles/{id}` | `admin::bundles::remove` |
| GET | `/admin/loyalty` | `admin::loyalty::read` |
| POST | `/admin/loyalty` | `admin::loyalty::change` |
| POST | `/admin/loyalty/adjust` | `admin::loyalty::adjust` |
| POST | `/admin/loyalty/redeem` | `admin::loyalty::redeem` |
| GET | `/admin/loyalty/customers/{phone}` | `admin::loyalty::customer` |
| GET | `/admin/products/{id}/page` | `admin::page_details::one` |
| POST | `/admin/products/{id}/page` | `admin::page_details::change` |
| GET | `/admin/imports` | `admin::import::list` |
| POST | `/admin/imports` | `admin::import::check` |
| GET | `/admin/imports/{id}` | `admin::import::one` |
| POST | `/admin/imports/{id}/start` | `admin::import::start` |
| GET | `/admin/product-page` | `admin::website_words::product_page` |
| POST | `/admin/product-page` | `admin::website_words::change_product_page` |
| GET | `/admin/display` | `admin::website_words::display` |
| POST | `/admin/display` | `admin::website_words::change_display` |
| GET | `/admin/counter-sales` | `admin::counter_past::list` |
| POST | `/admin/counter/sales/{id}/payment` | `admin::counter::change_payment` |
| POST | `/admin/counter/closing/{id}` | `admin::counter_books::correct` |
| GET | `/admin/shop-rules` | `admin::counter_books::rules` |
| POST | `/admin/shop-rules` | `admin::counter_books::change_rules` |

## Appendix B: every table

Made from a database built by `migrations/`: columns, unique rules and check rules.

### `activity`

`id`, `staff_id`, `kind`, `area`, `title`, `detail`, `created_at`

- check: `((area = ANY (ARRAY['sales'::text, 'stock'::text, 'buying'::text, 'customers'::text, 'settings'::text])))`
- check: `((char_length(detail) <= 300))`
- check: `((char_length(title) <= 200))`

### `automatic_sale_categories`

`sale_id`, `category_id`

### `automatic_sale_products`

`sale_id`, `product_id`

### `automatic_sales`

`id`, `idempotency_key`, `name`, `kind`, `percent`, `amount_paisa`, `scope`, `active`, `starts_at`, `ends_at`, `staff_id`, `created_at`, `updated_at`, `deleted_at`

- unique: `(idempotency_key)`
- check: `((((kind = 'percent'::text) AND ((percent >= 1) AND (percent <= 90)) AND (amount_paisa IS NULL)) OR ((kind = 'fixed'::text) AND (percent IS NULL) AND (amount_paisa >= 100) AND ((amount_paisa % (100)::bigint) = 0))))`
- check: `(((char_length(name) >= 1) AND (char_length(name) <= 80)))`
- check: `(((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at)))`
- check: `((kind = ANY (ARRAY['percent'::text, 'fixed'::text])))`
- check: `((scope = ANY (ARRAY['all'::text, 'category'::text, 'products'::text])))`

### `banners`

`id`, `idempotency_key`, `title`, `image`, `image_mobile`, `link`, `button_label`, `placement`, `active`, `starts_at`, `ends_at`, `rank`, `staff_id`, `created_at`, `updated_at`, `deleted_at`

- unique: `(idempotency_key)`
- check: `(((char_length(title) >= 1) AND (char_length(title) <= 200)))`
- check: `(((placement = 'pill'::text) = (image IS NULL)))`
- check: `(((rank >= 0) AND (rank <= 9999)))`
- check: `((char_length(button_label) <= 40))`
- check: `((char_length(link) <= 500))`
- check: `((ends_at > starts_at))`
- check: `((placement = ANY (ARRAY['after_hero'::text, 'after_best_sellers'::text, 'after_why'::text, 'after_categories'::text, 'after_reviews'::text, 'after_trending'::text, 'after_shelves'::text, 'after_order_story'::text, 'after_new_arrivals'::text, 'after_faq'::text, 'after_blog'::text, 'strip'::text, 'deals'::text, 'brands'::text, 'offers'::text, 'concerns'::text, 'app'::text, 'pill'::text, 'slide'::text])))`

### `blog_posts`

`id`, `idempotency_key`, `title`, `slug`, `excerpt`, `content`, `words`, `cover_image`, `tags`, `author`, `lang`, `status`, `published_at`, `seo_title`, `seo_description`, `created_at`, `updated_at`

- unique: `(idempotency_key)`
- unique: `(slug)`
- check: `(((char_length(slug) >= 1) AND (char_length(slug) <= 120)))`
- check: `(((char_length(title) >= 1) AND (char_length(title) <= 200)))`
- check: `(((status = 'draft'::text) OR (published_at IS NOT NULL)))`
- check: `((char_length(author) <= 100))`
- check: `((char_length(content) <= 200000))`
- check: `((char_length(cover_image) <= 500))`
- check: `((char_length(excerpt) <= 500))`
- check: `((char_length(seo_description) <= 300))`
- check: `((char_length(seo_title) <= 120))`
- check: `((lang = ANY (ARRAY['en'::text, 'bn'::text])))`
- check: `((status = ANY (ARRAY['draft'::text, 'published'::text])))`
- check: `((words >= 0))`

### `bundle_items`

`bundle_id`, `variant_id`, `quantity`, `position`

- check: `(((quantity >= 1) AND (quantity <= 20)))`

### `bundles`

`id`, `idempotency_key`, `title`, `handle`, `description`, `image`, `badge`, `theme`, `deal`, `percent`, `price_paisa`, `active`, `rank`, `starts_at`, `ends_at`, `staff_id`, `created_at`, `updated_at`, `deleted_at`

- unique: `(handle) WHERE (deleted_at IS NULL)`
- unique: `(idempotency_key)`
- check: `((((deal = 'percent'::text) AND ((percent >= 1) AND (percent <= 90)) AND (price_paisa IS NULL)) OR ((deal = 'fixed_price'::text) AND (percent IS NULL) AND (price_paisa >= 100) AND ((price_paisa % (100)::bigint) = 0))))`
- check: `(((char_length(title) >= 2) AND (char_length(title) <= 120)))`
- check: `(((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at > starts_at)))`
- check: `((char_length(badge) <= 40))`
- check: `((char_length(description) <= 1000))`
- check: `((char_length(image) <= 500))`
- check: `((deal = ANY (ARRAY['percent'::text, 'fixed_price'::text])))`
- check: `((handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))`
- check: `((theme = ANY (ARRAY['green'::text, 'lime'::text, 'rose'::text, 'sky'::text, 'sun'::text, 'cobalt'::text, 'ink'::text])))`

### `cart_items`

`id`, `cart_id`, `variant_id`, `quantity`, `created_at`, `bundle_id`, `bundle_group`

- unique: `(cart_id, bundle_group, variant_id)`
- unique: `(cart_id, variant_id) WHERE (bundle_group IS NULL)`
- check: `(((bundle_id IS NULL) = (bundle_group IS NULL)))`
- check: `((quantity > 0))`

### `carts`

`id`, `token_hash`, `first_name`, `last_name`, `phone`, `address`, `area`, `district`, `division`, `email`, `note`, `sms_ok`, `source`, `attribution`, `delivery_zone`, `completed_order_id`, `expires_at`, `created_at`, `updated_at`, `discount_code_id`

- unique: `(completed_order_id)`
- unique: `(token_hash)`
- check: `((delivery_zone = ANY (ARRAY['inside_dhaka'::text, 'outside_dhaka'::text])))`
- check: `((source = ANY (ARRAY['web'::text, 'app'::text])))`

### `categories`

`id`, `parent_id`, `name`, `handle`, `description`, `position`, `active`, `created_at`, `updated_at`, `image`, `hero_image`

- unique: `(handle)`

### `counter_closings`

`id`, `idempotency_key`, `day`, `opening_paisa`, `sales`, `cash_sales_paisa`, `cash_collected_paisa`, `cash_refunds_paisa`, `expected_paisa`, `counted_paisa`, `difference_paisa`, `carried_paisa`, `note`, `closed_by`, `created_at`, `updated_at`

- unique: `(idempotency_key)`
- check: `(((counted_paisa >= 0) AND ((counted_paisa % (100)::bigint) = 0) AND (carried_paisa >= 0) AND ((carried_paisa % (100)::bigint) = 0) AND ((expected_paisa % (100)::bigint) = 0)))`
- check: `((carried_paisa <= counted_paisa))`
- check: `((char_length(note) <= 200))`
- check: `((difference_paisa = (counted_paisa - expected_paisa)))`

### `counter_due_parts`

`payment_id`, `sale_id`, `amount_paisa`

- check: `((amount_paisa > 0))`

### `counter_due_payments`

`id`, `idempotency_key`, `phone`, `amount_paisa`, `method`, `staff_id`, `closing_id`, `created_at`

- unique: `(idempotency_key)`
- check: `((amount_paisa > 0))`
- check: `((method = ANY (ARRAY['cash'::text, 'bkash'::text, 'card'::text])))`

### `counter_held`

`id`, `lines`, `phone`, `discount`, `created_by`, `created_at`

- check: `((char_length(discount) <= 10))`
- check: `((char_length(phone) <= 20))`

### `counter_return_items`

`id`, `return_id`, `sale_item_id`, `quantity`, `refund_paisa`, `tax_paisa`, `to_shelf`

- check: `(((refund_paisa >= 0) AND ((tax_paisa >= 0) AND (tax_paisa <= refund_paisa))))`
- check: `(((to_shelf >= 0) AND (to_shelf <= quantity)))`
- check: `((quantity > 0))`

### `counter_returns`

`id`, `idempotency_key`, `sale_id`, `amount_paisa`, `refund_by`, `off_due_paisa`, `note`, `staff_id`, `closing_id`, `created_at`

- unique: `(idempotency_key)`
- check: `(((off_due_paisa >= 0) AND (off_due_paisa <= amount_paisa)))`
- check: `(((refund_by <> 'due'::text) OR (off_due_paisa = amount_paisa)))`
- check: `((amount_paisa >= 0))`
- check: `((char_length(note) <= 200))`
- check: `((refund_by = ANY (ARRAY['cash'::text, 'bkash'::text, 'card'::text, 'due'::text])))`

### `counter_sale_items`

`id`, `sale_id`, `variant_id`, `product_id`, `title`, `variant_title`, `sku`, `thumbnail`, `quantity`, `from_shelf`, `returned`, `unit_price_paisa`, `discount_paisa`, `tax_paisa`, `unit_cost_paisa`, `position`

- check: `(((from_shelf = 0) OR (from_shelf = quantity)))`
- check: `(((returned >= 0) AND (returned <= quantity)))`
- check: `(((unit_price_paisa >= 0) AND (discount_paisa >= 0) AND (tax_paisa >= 0) AND ((unit_cost_paisa >= 0) IS NOT FALSE)))`
- check: `((quantity > 0))`

### `counter_sales`

`id`, `number`, `idempotency_key`, `staff_id`, `phone`, `name`, `items_paisa`, `discount_paisa`, `tax_paisa`, `tax_included`, `total_paisa`, `payment`, `cash_paisa`, `bkash_paisa`, `card_paisa`, `due_paisa`, `bkash_trx`, `received_paisa`, `closing_id`, `created_at`, `points_used`, `points_paisa`

- unique: `(bkash_trx)`
- unique: `(idempotency_key)`
- unique: `(number)`
- check: `(((((cash_paisa + bkash_paisa) + card_paisa) + due_paisa) = total_paisa))`
- check: `(((bkash_paisa > 0) = (bkash_trx IS NOT NULL)))`
- check: `(((char_length(name) >= 1) AND (char_length(name) <= 80)))`
- check: `(((due_paisa = 0) OR (phone IS NOT NULL)))`
- check: `(((items_paisa >= 0) AND (discount_paisa >= 0) AND (tax_paisa >= 0) AND (total_paisa >= 0) AND (cash_paisa >= 0) AND (bkash_paisa >= 0) AND (card_paisa >= 0) AND (due_paisa >= 0) AND ((received_paisa >= 0) IS NOT FALSE)))`
- check: `(((points_used = 0) = (points_paisa = 0)))`
- check: `(((points_used = 0) OR (phone IS NOT NULL)))`
- check: `((bkash_trx ~ '^[A-Z0-9]{8,12}$'::text))`
- check: `((discount_paisa <= items_paisa))`
- check: `((payment = ANY (ARRAY['cash'::text, 'bkash'::text, 'card'::text, 'due'::text])))`
- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((points_paisa <= discount_paisa))`
- check: `((points_paisa >= 0))`
- check: `((points_used >= 0))`
- check: `((total_paisa = ((items_paisa - discount_paisa) + CASE WHEN tax_included THEN (0)::bigint ELSE tax_paisa END)))`

### `courier_accounts`

`courier`, `on`, `store_id`, `updated_at`, `updated_by`

- check: `((courier = ANY (ARRAY['steadfast'::text, 'pathao'::text, 'carrybee'::text])))`

### `courier_payouts`

`id`, `idempotency_key`, `orders`, `amount_paisa`, `staff_id`, `received_at`

- unique: `(idempotency_key)`
- check: `((amount_paisa >= 0))`
- check: `((orders > 0))`

### `crm_contacts`

`id`, `idempotency_key`, `phone`, `product_id`, `order_id`, `how`, `note`, `due_on`, `staff_id`, `created_at`

- unique: `(idempotency_key)`
- unique: `(phone, product_id, order_id) WHERE (staff_id IS NULL)`
- check: `(((char_length(note) >= 1) AND (char_length(note) <= 500)))`
- check: `(((due_on IS NULL) OR (how = 'followup'::text)))`
- check: `(((how <> 'note'::text) OR (note IS NOT NULL)))`
- check: `(((how = ANY (ARRAY['sms'::text, 'whatsapp'::text, 'call'::text])) = ((product_id IS NOT NULL) AND (order_id IS NOT NULL))))`
- check: `((how = ANY (ARRAY['sms'::text, 'whatsapp'::text, 'call'::text, 'note'::text, 'stop'::text, 'resume'::text, 'followup'::text])))`
- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`

### `discount_codes`

`id`, `idempotency_key`, `code`, `kind`, `percent`, `amount_paisa`, `active`, `staff_id`, `created_at`, `updated_at`, `deleted_at`, `uses_left`, `loyalty_phone`, `starts_at`, `ends_at`, `max_uses`, `min_order_paisa`

- unique: `(code) WHERE (deleted_at IS NULL)`
- unique: `(idempotency_key)`
- check: `((((kind = 'percent'::text) AND ((percent >= 1) AND (percent <= 90)) AND (amount_paisa IS NULL)) OR ((kind = 'fixed'::text) AND (percent IS NULL) AND (amount_paisa >= 100) AND ((amount_paisa % (100)::bigint) = 0))))`
- check: `(((loyalty_phone IS NULL) OR (uses_left IS NOT NULL)))`
- check: `(((max_uses IS NULL) OR (uses_left IS NOT NULL)))`
- check: `(((min_order_paisa >= 100) AND ((min_order_paisa % (100)::bigint) = 0)))`
- check: `(((staff_id IS NOT NULL) OR (loyalty_phone IS NOT NULL)))`
- check: `((code ~ '^[A-Z0-9-]{3,30}$'::text))`
- check: `((ends_at > starts_at))`
- check: `((kind = ANY (ARRAY['percent'::text, 'fixed'::text])))`
- check: `((loyalty_phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((max_uses >= 1))`
- check: `((uses_left >= 0))`

### `expenses`

`id`, `idempotency_key`, `spent_on`, `category`, `amount_paisa`, `note`, `staff_id`, `created_at`, `updated_at`, `deleted_at`

- unique: `(idempotency_key)`
- check: `(((amount_paisa > 0) AND (amount_paisa <= '10000000000'::bigint) AND ((amount_paisa % (100)::bigint) = 0)))`
- check: `((category = ANY (ARRAY['rent'::text, 'salaries'::text, 'ads'::text, 'courier'::text, 'packaging'::text, 'utilities'::text, 'payment_fees'::text, 'stock_purchase_other'::text, 'other'::text])))`
- check: `((char_length(note) <= 200))`

### `loyalty_balances`

`phone`, `points`, `name`, `updated_at`

- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((points >= 0))`

### `loyalty_entries`

`id`, `phone`, `kind`, `points`, `spend_paisa`, `value_paisa`, `order_id`, `code_id`, `note`, `name`, `staff_id`, `idempotency_key`, `created_at`, `counter_sale_id`

- unique: `(counter_sale_id)`
- unique: `(idempotency_key)`
- unique: `(order_id) WHERE (kind = 'earn'::text)`
- check: `(((kind <> 'earn'::text) OR ((order_id IS NOT NULL) AND (points > 0) AND (spend_paisa >= 0))))`
- check: `(((kind <> 'redeem'::text) OR (((code_id IS NOT NULL) OR (counter_sale_id IS NOT NULL)) AND (points < 0) AND (value_paisa > 0))))`
- check: `((kind = ANY (ARRAY['earn'::text, 'redeem'::text, 'adjust'::text])))`
- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((points <> 0))`

### `message_templates`

`key`, `subject`, `body`, `enabled`, `updated_at`, `updated_by`

- check: `(((char_length(body) >= 1) AND (char_length(body) <= 5000)))`
- check: `((char_length(subject) <= 200))`

### `messages`

`id`, `outbox_id`, `template`, `channel`, `recipient`, `subject`, `body_text`, `body_html`, `status`, `attempts`, `run_at`, `locked_until`, `last_error`, `sent_via`, `provider_id`, `sent_at`, `created_at`

- unique: `(outbox_id, channel, recipient)`
- check: `((channel = ANY (ARRAY['sms'::text, 'email'::text, 'telegram'::text, 'meta'::text])))`
- check: `((status = ANY (ARRAY['waiting'::text, 'sent'::text, 'not_connected'::text, 'failed'::text])))`

### `order_events`

`id`, `order_id`, `from_status`, `to_status`, `actor`, `note`, `created_at`

- check: `(((to_status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'booked'::text, 'in_transit'::text, 'delivered'::text, 'returned'::text, 'cancelled'::text])) AND ((from_status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'booked'::text, 'in_transit'::text, 'delivered'::text, 'returned'::text, 'cancelled'::text])) IS NOT FALSE)))`

### `order_items`

`id`, `order_id`, `variant_id`, `product_id`, `product_handle`, `thumbnail`, `title`, `variant_title`, `sku`, `quantity`, `reserved_quantity`, `unit_price_paisa`, `compare_at_paisa`, `discount_paisa`, `tax_paisa`, `unit_cost_paisa`, `position`, `sale_id`, `bundle_id`, `bundle_title`, `bundle_group`

- check: `((((bundle_id IS NULL) = (bundle_title IS NULL)) AND ((bundle_id IS NULL) = (bundle_group IS NULL))))`
- check: `(((reserved_quantity >= 0) AND (reserved_quantity <= quantity)))`
- check: `(((unit_price_paisa >= 0) AND ((compare_at_paisa >= 0) IS NOT FALSE) AND (discount_paisa >= 0) AND (tax_paisa >= 0) AND ((unit_cost_paisa >= 0) IS NOT FALSE)))`
- check: `((quantity > 0))`

### `orders`

`id`, `number`, `idempotency_key`, `cart_id`, `first_name`, `last_name`, `phone`, `address`, `area`, `district`, `division`, `email`, `note`, `sms_ok`, `source`, `attribution`, `payment_method`, `status`, `restocked_at`, `subtotal_paisa`, `discount_paisa`, `delivery_paisa`, `tax_paisa`, `total_paisa`, `created_at`, `updated_at`, `tax_included`, `discount_code_id`, `discount_code`, `delivered_at`, `payout_id`

- unique: `(cart_id)`
- unique: `(idempotency_key)`
- unique: `(number)`
- check: `(((discount_code_id IS NULL) = (discount_code IS NULL)))`
- check: `(((subtotal_paisa >= 0) AND (discount_paisa >= 0) AND (delivery_paisa >= 0) AND (tax_paisa >= 0) AND (total_paisa >= 0)))`
- check: `((discount_paisa <= subtotal_paisa))`
- check: `((payment_method = 'cod'::text))`
- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((source = ANY (ARRAY['web'::text, 'app'::text])))`
- check: `((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'booked'::text, 'in_transit'::text, 'delivered'::text, 'returned'::text, 'cancelled'::text])))`
- check: `((total_paisa = (((subtotal_paisa - discount_paisa) + delivery_paisa) + CASE WHEN tax_included THEN (0)::bigint ELSE tax_paisa END)))`

### `outbox`

`id`, `kind`, `payload`, `run_at`, `attempts`, `locked_until`, `done_at`, `last_error`, `created_at`, `failed_at`, `idempotency_key`

- unique: `(idempotency_key)`

### `popups`

`id`, `idempotency_key`, `name`, `active`, `trigger`, `delay_seconds`, `pages`, `frequency_days`, `headline`, `body`, `image`, `code`, `cta_label`, `cta_url`, `theme`, `style_picture`, `style_align`, `style_button`, `starts_at`, `ends_at`, `staff_id`, `created_at`, `updated_at`, `deleted_at`

- unique: `(idempotency_key)`
- check: `(((cardinality(pages) >= 1) AND (pages <@ ARRAY['all'::text, 'home'::text, 'product'::text, 'category'::text, 'blog'::text])))`
- check: `(((char_length(code) <= 40) AND (code = upper(code))))`
- check: `(((char_length(headline) >= 1) AND (char_length(headline) <= 200)))`
- check: `(((char_length(name) >= 1) AND (char_length(name) <= 200)))`
- check: `(((delay_seconds >= 0) AND (delay_seconds <= 600)))`
- check: `(((frequency_days >= 0) AND (frequency_days <= 365)))`
- check: `((char_length(body) <= 1000))`
- check: `((char_length(cta_label) <= 40))`
- check: `((char_length(cta_url) <= 500))`
- check: `((ends_at > starts_at))`
- check: `((style_align = ANY (ARRAY['left'::text, 'center'::text])))`
- check: `((style_button = ANY (ARRAY['filled'::text, 'outline'::text])))`
- check: `((style_picture = ANY (ARRAY['top'::text, 'side'::text])))`
- check: `((theme = ANY (ARRAY['green'::text, 'lime'::text, 'ink'::text, 'white'::text])))`
- check: `((trigger = ANY (ARRAY['delay'::text, 'exit_intent'::text, 'after_order'::text])))`

### `product_categories`

`product_id`, `category_id`

### `product_images`

`id`, `product_id`, `url`, `position`

### `product_imports`

`id`, `idempotency_key`, `file_name`, `staff_id`, `status`, `plan`, `total`, `created`, `skipped`, `failed`, `published`, `imported_by`, `created_at`, `imported_at`

- unique: `(idempotency_key)`
- check: `((((status = 'checked'::text) AND (created IS NULL) AND (imported_at IS NULL)) OR ((status = 'imported'::text) AND (created IS NOT NULL) AND (skipped IS NOT NULL) AND (failed IS NOT NULL) AND (published IS NOT NULL) AND (imported_at IS NOT NULL))))`
- check: `((char_length(file_name) <= 200))`
- check: `((status = ANY (ARRAY['checked'::text, 'imported'::text])))`
- check: `((total >= 0))`

### `product_lasts`

`product_id`, `days`, `updated_at`, `updated_by`

- check: `(((days >= 1) AND (days <= 730)))`

### `product_tax_rates`

`product_id`, `rate_bp`, `updated_at`

- check: `(((rate_bp >= 0) AND (rate_bp <= 5000)))`

### `products`

`id`, `handle`, `title`, `subtitle`, `description`, `status`, `created_at`, `updated_at`, `deleted_at`, `expiry`, `expiry_set_at`, `page_details`, `restricted`, `pictures_to_fetch`, `import_id`

- unique: `(handle)`
- check: `((expiry ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))`
- check: `((jsonb_typeof(page_details) = 'object'::text))`
- check: `((status = ANY (ARRAY['draft'::text, 'published'::text])))`

### `purchase_items`

`id`, `purchase_id`, `variant_id`, `title`, `quantity`, `cost_paisa`, `expiry`, `position`

- check: `((cost_paisa >= 0))`
- check: `((expiry ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text))`
- check: `((quantity > 0))`

### `purchases`

`id`, `idempotency_key`, `supplier`, `bought_on`, `invoice_no`, `note`, `total_paisa`, `paid_paisa`, `tax_paisa`, `staff_id`, `created_at`, `updated_at`, `deleted_at`

- unique: `(idempotency_key)`
- check: `(((char_length(supplier) >= 1) AND (char_length(supplier) <= 120)))`
- check: `(((paid_paisa >= 0) AND ((paid_paisa % (100)::bigint) = 0)))`
- check: `(((tax_paisa >= 0) AND (tax_paisa <= total_paisa)))`
- check: `(((total_paisa >= 0) AND ((total_paisa % (100)::bigint) = 0)))`
- check: `((char_length(invoice_no) <= 60))`
- check: `((char_length(note) <= 200))`
- check: `((paid_paisa <= total_paisa))`

### `review_votes`

`review_id`, `voter`, `created_at`

### `reviews`

`id`, `product_id`, `phone`, `name`, `rating`, `title`, `body`, `images`, `helpful`, `verified`, `status`, `reply`, `created_at`, `updated_at`

- unique: `(product_id, phone)`
- check: `(((char_length(body) >= 10) AND (char_length(body) <= 2000)))`
- check: `(((char_length(name) >= 2) AND (char_length(name) <= 60)))`
- check: `(((char_length(reply) >= 1) AND (char_length(reply) <= 1000)))`
- check: `(((rating >= 1) AND (rating <= 5)))`
- check: `((cardinality(images) <= 4))`
- check: `((char_length(title) <= 120))`
- check: `((helpful >= 0))`
- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((status = ANY (ARRAY['pending'::text, 'published'::text, 'hidden'::text])))`

### `sessions`

`id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`, `created_at`

- unique: `(token_hash)`

### `settings`

`key`, `value`, `updated_at`, `updated_by`

### `shipments`

`id`, `order_id`, `courier`, `state`, `placeholder`, `consignment_id`, `tracking_code`, `tracking_url`, `courier_status`, `rider_note`, `started_at`, `booked_at`, `checked_at`, `staff_id`

- unique: `(courier, consignment_id) WHERE (consignment_id IS NOT NULL)`
- unique: `(order_id)`
- check: `(((length(courier) >= 1) AND (length(courier) <= 40)))`
- check: `(((state <> 'booked'::text) OR (consignment_id IS NOT NULL)))`
- check: `((state = ANY (ARRAY['booking'::text, 'booked'::text, 'by_hand'::text])))`

### `shop_barcodes`

`code`, `variant_id`, `staff_id`, `created_at`

- unique: `(variant_id)`
- check: `((code ~ '^20[0-9]{11}$'::text))`

### `site_events`

`id`, `session_id`, `type`, `path`, `product_id`, `referrer`, `utm_source`, `utm_medium`, `utm_campaign`, `country_code`, `created_at`

- check: `(((path ~ '^/'::text) AND (char_length(path) <= 300)))`
- check: `((char_length(product_id) <= 100))`
- check: `((char_length(referrer) <= 200))`
- check: `((char_length(utm_campaign) <= 200))`
- check: `((char_length(utm_medium) <= 200))`
- check: `((char_length(utm_source) <= 200))`
- check: `((country_code ~ '^[a-z]{2}$'::text))`
- check: `((session_id ~ '^[A-Za-z0-9_-]{8,64}$'::text))`
- check: `((type = ANY (ARRAY['page_view'::text, 'product_view'::text, 'add_to_cart'::text, 'checkout_start'::text, 'order_complete'::text])))`

### `staff_users`

`id`, `email`, `name`, `password_hash`, `role`, `disabled_at`, `created_at`

- unique: `(email)`
- check: `((email = lower(email)))`
- check: `((role = ANY (ARRAY['owner'::text, 'cashier'::text])))`

### `stock_movements`

`id`, `variant_id`, `on_hand_delta`, `reserved_delta`, `reason`, `order_id`, `staff_id`, `created_at`, `counter_sale_id`

- check: `((reason = ANY (ARRAY['count'::text, 'order'::text, 'release'::text, 'deliver'::text, 'return'::text, 'writeoff'::text, 'writeoff_undo'::text, 'purchase'::text, 'purchase_removed'::text, 'counter_sale'::text, 'counter_return'::text])))`

### `supplier_payments`

`id`, `idempotency_key`, `supplier`, `amount_paisa`, `staff_id`, `created_at`

- unique: `(idempotency_key)`
- check: `((amount_paisa > 0))`

### `support_replies`

`id`, `idempotency_key`, `ticket_id`, `channel`, `message`, `staff_id`, `created_at`

- unique: `(idempotency_key)`
- check: `(((char_length(message) >= 1) AND (char_length(message) <= 1000)))`
- check: `((channel = ANY (ARRAY['sms'::text, 'email'::text])))`

### `support_tickets`

`id`, `number`, `name`, `phone`, `email`, `order_number`, `topic`, `message`, `status`, `due_at`, `resolved_at`, `staff_note`, `created_at`, `updated_at`

- unique: `(number)`
- unique: `(phone, md5(message)) WHERE (status = 'open'::text)`
- check: `(((char_length(email) >= 3) AND (char_length(email) <= 120)))`
- check: `(((char_length(message) >= 10) AND (char_length(message) <= 3000)))`
- check: `(((char_length(name) >= 2) AND (char_length(name) <= 80)))`
- check: `(((char_length(order_number) >= 1) AND (char_length(order_number) <= 30)))`
- check: `(((char_length(staff_note) >= 1) AND (char_length(staff_note) <= 3000)))`
- check: `(((status = 'resolved'::text) = (resolved_at IS NOT NULL)))`
- check: `((number ~ '^T-[0-9]{6}-[0-9A-F]{4}$'::text))`
- check: `((phone ~ '^01[3-9][0-9]{8}$'::text))`
- check: `((status = ANY (ARRAY['open'::text, 'resolved'::text])))`
- check: `((topic = ANY (ARRAY['order'::text, 'delivery'::text, 'product'::text, 'refund'::text, 'other'::text])))`

### `variants`

`id`, `product_id`, `title`, `sku`, `barcode`, `price_paisa`, `compare_at_paisa`, `cost_paisa`, `stock_tracked`, `on_hand`, `reserved`, `position`, `created_at`, `updated_at`, `deleted_at`

- unique: `(product_id, title) WHERE (deleted_at IS NULL)`
- unique: `(sku)`
- check: `(((NOT stock_tracked) OR (reserved <= on_hand)))`
- check: `((compare_at_paisa >= 0))`
- check: `((cost_paisa >= 0))`
- check: `((on_hand >= 0))`
- check: `((price_paisa >= 0))`
- check: `((reserved >= 0))`

### `write_offs`

`id`, `idempotency_key`, `variant_id`, `title`, `quantity`, `cost_paisa`, `reason`, `note`, `day`, `staff_id`, `created_at`, `undone_at`

- unique: `(idempotency_key)`
- check: `((cost_paisa >= 0))`
- check: `((quantity > 0))`
- check: `((reason = ANY (ARRAY['damaged'::text, 'expired'::text, 'lost'::text, 'own_use'::text, 'other'::text])))`
