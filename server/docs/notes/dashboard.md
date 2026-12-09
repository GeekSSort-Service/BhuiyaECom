# Dashboard (wave 2) notes

- Default chosen: "Needs you now" replaces the old "Orders to confirm" tile and the out-of-stock / running-low / expired /
  expiring tiles under "Your stock", so each count is shown once. Only items with something in them show; when nothing
  waits, the dashboard says "Nothing is waiting for you."
- Default chosen: each "needs" count is read with the same query and rule as its own page (orders tabs, Support's
  overdue count, Reviews' pending count, Reminders' "Remind now" tab, Purchases' supplier dues, the till's Dues), and a
  test checks each figure against its page. Stock counts still come from Inventory's own answer (`/admin/stock`).
- Default chosen: links go to the right tab: `#/orders` (To confirm), `#/orders?status=confirmed` (To ship),
  `#/support?tab=overdue`, `#/reviews`, `#/reminders`, `#/stock?status=out|low`, `#/purchases`, `#/counter?dues`
  (opens the Dues drawer). Small hooks were added to the Orders, Support and Counter screens so they accept a start tab.
- Default chosen: "Cash in the till drawer" is what the till's Close the day screen expects now: counted since the last
  closing (not strictly since midnight), whole taka. If the day was closed in the evening, the figure is what was left
  in the drawer plus what came in after.
- Default chosen: "Cash collected" (cash on delivery from orders delivered in the range, counted on the day they were
  delivered) is a tile in the range section, next to Sales.
- Default chosen: "Sales" already counts website orders and counter sales together (less counter returns); the Today
  tile now says "website and counter". No separate split is shown, to keep the screen simple.
- Owner to decide: should the dashboard also show the split of sales between website and counter? The Reports page is
  the better place for that.
- Website order view: once an order has left the shop (booked, on the way, delivered, returned), the order answer now
  carries `metadata.kc_courier` with the courier's name, its status and the tracking code and link. The old website
  reads its stage from this (delivered → "Delivered", else "On the way"). `status` stays "pending" / "canceled" as the
  website expects.
- Owner to decide: a returned order shows "On the way" on the old website's order card, because the website has no
  "returned" word (spec/01 §3.7). The server sends the truthful `returned`; the website should show it as "Returned".
- Owner to decide: delivered orders stay `status: "pending"` on the website (as in the old shop, spec/02). Should they
  become "completed"? Left as is, since the website reads the stage from metadata.

# Dashboard, wave 4 (30 Nov)

- Default chosen: today's Sales tile now says "Website ৳X · Counter ৳Y" on one line (this replaces the wave-2 choice
  of showing no split). Each day of the chart carries `website_paisa` and `counter_paisa`; the sales chart stacks them
  (website the darker part at the bottom, counter above it) and the tooltip shows both.
- Default chosen, "Money still with couriers": there was no record of courier payouts, so migration 0024 adds
  `courier_payouts` (one row per "Money received", its key UNIQUE) and `orders.payout_id`. The rule: an order is
  money still with a courier when it is delivered, its parcel's courier is not `manual` (the shop's own hand-over,
  where the cash is already in the shop), and no payout points at it. The Needs item "Cash of N delivered orders
  still with couriers ৳X" opens a panel listing them; tick what the courier paid for and press "Money received".
  One conditional UPDATE marks only orders still waiting, so two people pressing at once count an order once (the
  second gets "already marked"); the same key twice returns the first answer. A History line is written.
- Owner to decide: orders delivered before this change all show as still with couriers until marked once. Mark them
  in one go with "Tick all" if the couriers have already paid.
- Owner to decide: the payout records the orders' full totals. Couriers usually take their charge off before paying;
  that charge belongs in Expenses (kind Courier). Should the screen ask for the amount actually received instead?
- Owner to decide: the Couriers/Orders screens (other agents) could later show "paid by courier" on an order; the
  server keeps `orders.payout_id` for that.
- Default chosen: "refunds today" = money handed back at the till today (cash, bKash, card); what was only taken off a
  customer's credit is not counted. Website orders are cash on delivery, so they have no refunds. Shown inside the
  Sales tile ("৳X handed back at the till"), only when there is some.
- Default chosen, "Not selling" (in More): published products with counted stock on the shelf and no sale (website
  order that counts, or counter sale not fully returned) in the last 30 days, whatever range is picked; most money
  tied up (at cost) first, those with no cost price after. Products added in the last 30 days are left out (the old
  shop did not leave them out; a new product has not had time to sell). Five shown, "Show all N" for the rest (up to 50).
- Default chosen: Running low lists the first five products with pieces left under the Needs item; Expired and
  Expiring link to `#/stock?expiry=expired` and `#/stock?expiry=soon` (the stock agent builds those filters).
- Default chosen: order rates (in More, with the outcome bars): confirmed = answered calls not cancelled, delivered =
  delivered ÷ (delivered + returned), cancelled = (cancelled + returned) ÷ placed; red below 80% delivered or above 20%
  cancelled, the old shop's limits. Our order status does not record whether a cancelled order was cancelled on the
  call or later, so every cancel counts as a refusal in the confirmed rate.
- Default chosen: an "Add expense" button at the top of the dashboard opens `#/expenses?add=1`; Expenses then brings
  the kind buttons into view with the first one ready.
- Default chosen: Profit by product is in Reports (month section and a "Profit by product" sheet in the Excel/CSV),
  not on the dashboard. It uses the same lines as the month's "Profit on the products" (website orders only), so the
  products add up to that figure. Products with no cost price show "No cost price" and go last.
- Owner to decide: the month report still counts website orders only (counter sales are on the dashboard but not in
  Reports). Should counter sales go into the month report and profit by product too?
- Simplified (Wave-4 rules): dashboard chart lost its "Previous period" switch (the earlier period is always drawn
  dashed, with a legend); Best sellers lost its sortable column headers (most pieces first); the More fold now holds
  rates + outcomes, not selling, and the calendar. Expenses: the three stat boxes (Spent, Entries, Biggest, the
  last repeating the first bar) became one line "৳X spent, N payments" on top of the bars. Reports: the long Each day
  table is folded.
