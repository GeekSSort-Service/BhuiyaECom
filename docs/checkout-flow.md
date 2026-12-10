# Bag panel and checkout: how they behave

Decided 2026-12-10, after walking Arogga's checkout. Guest checkout, no account, cash on delivery only.

## The flow

```
Add to bag ──> button turns into a quantity stepper; the bag count and total update
     │
     └─> floating bag tab / header bag ──> BAG PANEL (slides in from the right)
                                              │  lines: picture, name, size, price, stepper, remove
                                              │  delivery area: Port Moresby | Rest of PNG
                                              │  free-delivery line (only when the owner set a threshold)
                                              │  subtotal, you saved, delivery, total
                                              │
                                              └─> ONE button that names the next step
                                                       │
                                                       v
CHECKOUT POPUP over the same page (the bag panel closes; /checkout is the same form as a page)
  Order summary (folded: count and total)
  1. Your details: name, mobile number
  2. Delivery address (the note for the driver folded), "Remember my details on this device"
  3. Delivery: method and fee for that province
  Have a promo code? (folded)
  4. Payment: cash on delivery
  5. Review: items, discount, delivery, total
  [ You save K x / Place order · K total ]   <- fixed at the bottom of the popup
                                                       │
                                                       v
ORDER PLACED: order number, what happens next, "Track this order"
```

## Bag panel rules

- Opens only when the shopper asks for it. Adding an item never opens it (it would interrupt shopping).
- Empty bag: a short message and one button, "Start shopping" (`/deals`).
- The delivery area is asked once and remembered on this browser. Until it is chosen the delivery row reads
  "Choose your area" and the total excludes delivery, and says so.
- The one button reads: "Choose delivery area" (no area yet), then "Checkout · K total".
  When a line is sold out it reads "Remove sold-out items" and does not continue.
- Free delivery: "Add K x more for free delivery" with a progress bar, then "Delivery is free".
  Hidden when the owner has set no threshold. The amount comes from the shop's settings, never from the code.

## Checkout popup rules (decided 2026-12-10, after Arogga's checkout modal)

- "Checkout · K total" in the bag panel and on /cart is a link to /checkout (works without JavaScript, and a ctrl/cmd click
  opens the page in a new tab); a plain click opens the checkout popup instead (`CheckoutDialog`, a native modal `<dialog>`
  through `Sheet` side "tall": full screen on a phone, a tall centred box on a wide screen). One dialog at a time: the bag
  panel closes when the popup opens.
- Same form, rules and Server Actions as the page (`CheckoutClient` with `layout="dialog"`); nothing is duplicated.
- The checkout is read only when the popup opens (`loadCheckoutAction`), every time it opens (the bag may have changed),
  with a loading line; if the first read fails it says so and offers the /checkout page and "Try again"; an empty bag says so.
- Closed by Esc, the back gesture or its close button. A click on the backdrop does NOT close it (`closedby="closerequest"`).
  Closing keeps the form, so what was typed is still there when it opens again in this visit.
- Short for a returning guest: the items summary, the promo code and the note are folded (each opens when it holds something).
- Price safety as on the page: the total the shopper saw is sent with the order; if the server's total moved, the popup says
  so, reads the prices again and places nothing.
- Once placed it closes and the page moves to the order.
- "Remember my details on this device": unticked unless the shopper said yes before. Ticked: name, phone, address and province
  are kept in this browser's localStorage (`bx_checkout_details`), never sent anywhere else; unticked at the next order deletes
  them. RULES.md section 8 allows this: the data serves the shopper's own next order and stays on their device.

## Checkout rules

- The chosen area pre-selects the province (Port Moresby = National Capital District). The shopper can change it;
  the fee follows the province.
- One button, at the end on desktop and fixed to the bottom on a phone (and always in the popup), always showing the total.
- Errors: listed at the top with links to the fields; focus moves there.
- The server's prices are the truth: if the total changed, say so and ask the shopper to look again before placing.
- Terms and privacy links appear beside the button only when those pages are published.

## Left out on purpose

| Idea (seen at Arogga) | Why not yet |
|---|---|
| Phone verification before cash on delivery | needs a PNG SMS provider |
| Express delivery, delivery time estimates | the shop has not set times or an express service |
| Monthly auto-reorder | needs accounts |
| Tick which items to buy | the bag is bought as a whole |
| Online payment | no payment provider yet |
