# pricing: automatic sales and loyalty points (wave 1, overnight)

Database change: `migrations/0012_pricing.sql`.

## Automatic sales

- Default chosen: a sale is kept as a **rule** (percentage or whole taka off; whole shop / categories / chosen
  products; on/off; optional start and end) and the price is worked out each time it is read, in
  `domain::sale::best`. Nothing is copied into the products. Reason: a price change, a product put in a category, or
  a sale switched off shows at once, and there is no "Refresh prices" button to forget (the old shop's copied prices
  went stale, spec/04 4.8.8, 4.8.11). The order still keeps what was charged: `order_items.unit_price_paisa` is the
  sale price, `compare_at_paisa` the regular price, and the new `order_items.sale_id` names the sale.
- Default chosen: the sale price rule is the old shop's (spec/04 4.8.5): a percentage is rounded to the whole taka
  (half a taka goes up), an amount is taken off as it is, never below ৳1, never above the regular price; a product the
  sale does not make cheaper keeps its price.
- Default chosen: overlapping sales give the lowest price; with two at the same price, the older sale is named.
- Default chosen: a category sale covers the products in that category only, not the categories under it (as the old
  shop did). Owner to decide: should a sale on a parent category cover its children?
- Default chosen: the crossed-out price during a sale is the regular price (not the product's "old price"/MRP, even
  when that is higher), as Medusa did (spec/04 4.8.1). Outside a sale the old price shows as before.
- A discount code comes off what is left after the sale price, and VAT is worked out on what is paid (the existing
  `totals::priced` rule; tested with VAT added on top).
- Status: `off` (switched off), `scheduled` (start not yet come), `live`, `ended` (end passed; the end moment itself
  is no longer in the sale).
- Default chosen: History kinds `autosale.add|edit|delete` in the "stock" group, as the old admin (spec/06 H2).
- Default chosen: deleting a sale hides it (kept for the orders that name it); prices go back to normal at once.
- Owner to decide: a sale on draft products counts them in "N products" but the website only shows published ones.
- The screen: Discount codes page now has two tabs, "Codes" and "Automatic sales". No "Refresh prices" button is
  needed (prices follow automatically); the page says so.

## Loyalty points

- Default chosen: the programme starts **switched off** (the old shop's default was on). The other defaults are the
  old shop's: ৳100 spent = 1 point, 1 point = ৳1, a voucher from 500 points. Owner to decide: switch it on.
- Default chosen: switching on with "Orders from" empty sets it to **today** (Dhaka), so the orders delivered before
  do not all earn at once at the next catch-up. To give points for past orders, the owner sets an earlier day (that
  is retroactive: every delivered order since that day earns at the next catch-up, within 30 minutes).
- Owner to decide: a voucher worth more than the bag is used up whole; the rest is lost (as in the old shop). Should
  the rest go back as points, or should a voucher refuse a bag that costs less than it?
- Points are kept per mobile number in `loyalty_balances` (one row per phone, can never go below zero) with every
  change written to `loyalty_entries` in the same transaction. Spending holds the balance row first, so two presses at
  once are one after the other: points are never spent twice (race tests for redeem, for taking points by hand, and
  for two orders using one voucher).
- Earning: a delivered order earns `floor(spend ÷ spend-per-point)` points, where spend = products after the discount,
  VAT in, delivery out (spec/06 L2, the old bug 8.12 not repeated). Once per order (a unique index). Orders placed
  before the start day earn nothing (the order's creation date, spec/06 Q7: kept as the old shop did).
- **Nothing marks an order delivered yet** (the order desk refuses it until couriers come). So points are given by
  `db::loyalty::award_missing`, which the server runs every 30 minutes (`src/main.rs`), like the old shop's backfill
  job. Hook for the couriers agent: when an order becomes `delivered`, call
  `geekcommerce::db::loyalty::award(&mut transaction, order_id)` inside the same transaction; it is safe to call twice.
- Redeeming (spec/06 L6): the whole balance becomes a **voucher**: a discount code `KCL-` + six letters/digits, a fixed
  amount, usable for **one** order, for the products only. It is a row in `discount_codes` (`uses_left = 1`,
  `loyalty_phone`), so the website's existing promo-code box takes it with no change. Placing the order takes the one
  use with one conditional update; a second order with the same voucher is told "The promotion code … is invalid now".
  Vouchers are not shown in the Discount codes list; they are on the Loyalty page (history shows "used / not used yet").
- Default chosen: the same voucher works for any phone (whoever has the code), like the old shop. Owner to decide:
  tie a voucher to the phone that earned it?
- Owner to decide: when an order that used a voucher is cancelled, the voucher is **not** given back (as in Medusa).
  The owner can give the points back by hand (Adjust).
- Owner to decide: returned orders do not take earned points back (delivered → returned is refused by the order rules
  today; the till's return is not built). spec/06 Q11.
- Taking points by hand ("Adjust") holds the balance like a redeem, so the old defect (spec/06 8.22: adjust not locked,
  could over-spend together with a redeem) is not repeated. A balance cannot go below zero.
- Adjust and redeem each carry an idempotency key (UNIQUE): the same press sent twice does it once (redeem gives the
  same voucher again).
- Website: the storefront's `GET /store/kc/loyalty` and `POST /store/kc/loyalty/redeem` need a **signed-in customer with
  a proven phone**; the website has no customer sign-in yet, and points on a number anyone can type could be spent by a
  stranger (spec/06 8.4). So both answer `401 "Sign in to see your points"` for now, documented in
  `openapi/store-phase1.yaml`. Until sign-in exists, a customer's points are redeemed at the shop: the owner opens the
  number on the Loyalty page and presses "Make voucher". The redeem logic the website will use is already built
  (`db::loyalty::redeem` with `by = None`).
- Default chosen: History kinds `loyalty.settings|adjust|redeem` in the "customers" group (spec/06 H2). Earning writes
  no History line (it is automatic).
- Owner to decide: the till's loyalty (`/admin/kc/counter/loyalty`, spec/03) waits for the counter sale page.

## Outside services

None: no keys are needed for this work.
