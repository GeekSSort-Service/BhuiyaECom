# Couriers: choices made overnight, and questions for the owner

## What was built
- Order statuses after `confirmed`: `booked` (booked with a courier), `in_transit`, `delivered`, `returned`. They change only through `domain::order::transition`.
- Book (one order, or the ticked orders on the To ship tab), Delivered by hand, Came back (marked returned), Goods are back (restock), Check courier updates (button), and a background check every 30 minutes.
- Courier settings screen: per offered courier, connected or not (with the missing setting names), on/off, store ID, Test the keys.
- Order desk tabs: To confirm, To ship, With courier, Returned, Cancelled, All, each with its count.
- Delivery label: the courier's name at the top, its tracking code under the barcode.
- Dashboard API: `collected` = orders delivered in the range and their totals (cash on delivery counts as paid when delivered).

## Keys (environment only, never in the database, never shown)
- `COURIERS` (which are offered, default first; default `carrybee`)
- `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY`
- `PATHAO_CLIENT_ID`, `PATHAO_CLIENT_SECRET`, `PATHAO_USERNAME`, `PATHAO_PASSWORD`, `PATHAO_STORE_ID`, `PATHAO_SANDBOX`
- `CARRYBEE_CLIENT_ID`, `CARRYBEE_CLIENT_SECRET`, `CARRYBEE_CLIENT_CONTEXT`, `CARRYBEE_STORE_ID`, `CARRYBEE_SANDBOX`
- `STEADFAST_BASE_URL`, `PATHAO_BASE_URL`, `CARRYBEE_BASE_URL` (only to point at a test server)

## Defaults chosen
- Default chosen: secrets come only from the environment. The old shop could also save keys on its settings screen (sealed with AES); not built, so no encryption key is needed. The screen saves only on/off and the store ID.
- Default chosen: with no keys a courier is "Not connected". Book still works and records a test parcel (`TEST-ORD<n>`, marked `placeholder`), moves the stock and the status, and the screens say "test parcel: not connected". Test parcels are never asked about by the status check, and the label prints the order code, not the test code.
- Default chosen: CarryBee is the only courier offered unless `COURIERS` says otherwise (as in the old shop).
- Default chosen: the order number couriers receive is `ORD<n>` (the old shop's prefix is not used).
- Default chosen: the cash to collect is the order total in whole taka, rounded by the money module (half a taka goes up).
- Default chosen: booking takes the goods off the shelf (on hand and held both go down). Delivered by hand without a booking does the same, once, and records the hand-over as the order's parcel (this fixes spec/02 §8.25, where the stock stayed held forever).
- Default chosen: one parcel per order (a unique row per order). Pressing Book twice, or two people at once, books once: the courier is asked once.
- Default chosen: a clear refusal from the courier frees the order to be booked again. An unclear answer (no reply in time, a server error, "success" with no parcel number) keeps the order blocked for 2 minutes and the message says to look in the courier's panel first, because the parcel may exist there. Cancel is refused meanwhile.
- Default chosen: "Came back" (staff mark a parcel returned) is allowed from booked or on the way. The goods go back in stock only when "Goods are back" is pressed, once, however often it is pressed.
- Default chosen: a returned order whose goods are back cannot be marked delivered by hand (as the old shop).
- Default chosen: Steadfast `partial_delivered` and every CarryBee part delivery are "no news": the whole cash is never recorded for a part. Pathao words containing "partial" too.
- Default chosen: a courier reply with no status counts as a failure, never as "on the way".
- Default chosen: the Pathao login token is asked for on every call (no cache yet). Fine for a small shop.
- Default chosen: "Delivered" in the dashboard's `collected` figure counts by the day it was delivered (Dhaka day). The dashboard screen does not show it yet (left to the reports work, to keep each figure once).

## Owner to decide
- Owner to decide: Steadfast `partial_delivered`: no news (chosen) or delivered with the whole cash (old shop)?
- Owner to decide: may a still-pending order be booked straight away? The API allows it (booking confirms it, as DATABASE.md says); the order page shows Book only after confirming.
- Owner to decide: should a booked parcel's SMS/e-mail be sent? Messages are written to the outbox (`order_booked`, `order_delivered`, `order_returned`), but nothing sends them yet.
- Owner to decide: keys typed on the screen (sealed in the database) like the old shop, or environment only (chosen)?
- Owner to decide: undo for "Goods are back" (the old shop had it). Not built: once back in stock, use Inventory to correct a mistake.

## Left undone
- Courier webhooks (`/hooks/steadfast`, `/hooks/carrybee`) for instant updates: not built; the 30-minute check and the button cover it.
- The risk score from Pathao's delivery record, the guest tracking page, SMS and e-mail texts: other work.
- The website's `/store/orders/{id}` still shows booked/delivered orders as `pending` + confirmed (unchanged).
- A courier record for an order booked outside the shop cannot be added by hand except through "Delivered by hand" with a tracking ID.
