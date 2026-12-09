# Orders, couriers, support, customers (wave 4, "orders" agent)

- Default chosen: search on the order desk now also matches the delivery address, area, district and any product
  (or its option) on the order. Number and phone searches work as before.
- Default chosen: the "Inside Dhaka / Outside Dhaka" filter uses the same rule as the delivery charge: the district
  "Dhaka City" is inside, every other district is outside. The tab counts stay the whole shop's (not narrowed by the
  filter), as before.
- Default chosen: the waiting time of an order still waiting for its call turns amber at 6 hours and red at 24 hours
  (the old desk's limits).
- Default chosen: the order list looks again every 60 seconds while the page is in view; not while a bulk booking is
  running. The old "Refresh" button is removed (the list keeps itself current).
- Default chosen: bulk "Book" uses one courier for all ticked orders, chosen once in a small list beside the button
  (only couriers that are switched on); it starts on the usual (first) courier. The row's own Book button follows the
  same choice.
- Default chosen: after confirm, cancel, book or "delivered by hand" the server says what the customer is
  told: "The customer will get an SMS." when SMS is connected and that message is switched on; "No SMS sent: SMS is
  not connected." when the SMS key is missing; nothing when the message is switched off or nothing changed.
- Default chosen (risk hint): the old rule (spec/02 R50) is kept for the colour only: start 60, +10 per delivered
  order (30 at most), −15 per cancelled or returned order (40 at most); "high" (below 45) is red. The screen shows only
  the plain sentence "This number cancelled or returned N of M earlier orders". Differences from the old rule, on
  purpose: (1) returned parcels count as well as cancelled ones; (2) the courier's own delivery record (Pathao) is not
  asked, because that is a network call on every order view; (3) "earlier" means orders placed before this one, not
  all other orders. On the desk the sentence shows only for orders waiting for the call and only when the number has
  cancelled or returned before.
- Owner to decide: should the courier's delivery record (Pathao's "success rate" of the number) be added back to the
  risk hint? It needs Pathao keys and one call per order view (could be cached).
- Owner to decide: no database index was added for "orders by phone"; the risk count reads the orders table per page.
  Fine for a small shop; add `CREATE INDEX ON orders (phone, number)` if the list ever feels slow.
- Default chosen: an order number in a support message (`#12`, `order 12`, `order no. 12`) is a link; the ticket's own
  order number is an "Open order #12" button. The link goes to `#/orders?open=12`, which opens that order (or says
  "No order #12").
- Default chosen: Customers show the latest real e-mail a number gave (the phone stand-in `...@phone.invalid` is
  never shown), under the name and as a mail button in the side panel. The "First order" column was folded away (the
  side panel says "customer since").
- Default chosen: Courier settings show, for Steadfast and CarryBee (the couriers that call the shop with news), "Your
  status-update address" with a Copy button, and "Connected" or "Not connected: add STEADFAST_WEBHOOK_TOKEN (or
  CARRYBEE_WEBHOOK_SECRET) on the server". Pathao has no such box: the shop asks Pathao, Pathao never calls.
  The address is `PUBLIC_URL` + `/hooks/<courier>`; PUBLIC_URL must be the address the courier can reach.
- Default chosen: each connected courier's keys are tested once when Courier settings opens (as the old screen did).
- Simplified (wave 4 rules): Orders: the header buttons "Check courier updates" and "Refresh" are gone (the first is a
  small link in the With courier tab's tip, the second is not needed); print buttons appear only once orders are
  ticked; a confirmed order's row has one button (Book), Cancel is on the order page. Order page: the three print
  buttons are one "Print" menu; "Came back" and "Delivered by hand" are under "More options"; the extra request that
  counted the number's orders is gone (the server sends it with the order).
- Not changed: Delivery charges screen (its words belong to the settings file of another agent).
- Keys (no new ones): STEADFAST_WEBHOOK_TOKEN, CARRYBEE_WEBHOOK_SECRET, SMS_API_KEY (already in `.env.example`).
