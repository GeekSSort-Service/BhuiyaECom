# Bundles: choices and questions

Several products sold together at one price. Admin menu "Bundles"; website `GET /store/bundles` and
`POST /store/bundles/{id}/add`. Database change `migrations/0019_bundles.sql`. No outside service, so no keys.

## How the price works
- Default chosen: a bundle is a rule, not copied prices. Each time the website, the bag or the order reads it, the price
  is worked out from the products' **regular** prices at that moment (`src/domain/bundle.rs`).
- Default chosen: two kinds of price, like the old admin: "% off the normal total" (1 to 90, the total rounded to the
  whole taka like an automatic sale) or "one bundle price" in whole taka.
- Default chosen: the bundle price is shared over its products in proportion to their normal prices (rounding through
  `Money::rounded_share`), and each piece gets a price to the paisa. When the shares do not divide evenly by the
  quantities, a few paisa are moved between lines so that the pieces add up to the bundle price exactly. This always
  works when one product is a single piece; in the rare case where every quantity shares a factor (e.g. 3 and 3) the
  total is then a few paisa **below** the owner's price, never above (৳39.99 for ৳40 over 3 + 3 pieces). Whatever the customer is shown is exactly what is charged (bag, delivery options,
  order and order lines all use the same sum). Owner to decide: is paisa-level piece pricing fine on invoices (e.g.
  `৳7.96 × 3`)? The old shop rounded each piece to whole taka, which made a fixed price miss by several taka.
- Default chosen (**automatic sales**): for its own lines the bundle price wins: a sale does not lower a bundle further,
  and bundle lines carry no sale. A bundle that a live sale makes no cheaper than buying the products one by one is
  taken off the website, cannot be added, and a bag holding it is told at checkout. The owner's list says
  "Cheaper bought separately now (a sale is on)". The old shop instead applied the bundle discount on top of the sale
  price. Owner to decide.
- Default chosen (**discount codes**): a code comes off what is left, bundle lines included, shared in proportion like
  any line (`totals::priced`, unchanged).
- Default chosen (**VAT**): unchanged rule: each line's tax is on what is paid for it after its share of the code
  (`totals::priced`), so bundle lines are taxed on the bundle price.
- Default chosen: a bundle that saves nothing (price not below the normal total) is not offered, as in the old shop.

## The bag
- Default chosen: each "add bundle" makes a new group of lines in the bag (as the old shop did); adding it twice puts it
  in the bag twice. The website's add sends no key, like adding a product; placing the order is the step that is safe to
  repeat (one cart, one order, stock held once).
- Default chosen: a bundle line's quantity cannot be changed alone (400 "Bundle items can't be changed one by one…").
  Quantity 0 or deleting one line takes the **whole** bundle out (spec/04 defect 15 fixed, instead of leaving the other
  lines at bundle prices).
- Default chosen: stock is checked over the whole bag: a product on its own and in bundles counts together.
- Default chosen: a bundle switched off, out of its dates, deleted, changed (its products or quantities), with a product
  removed or marked restricted, or no longer cheaper since it was put in the bag: its lines show as unavailable, and
  placing the order takes that bundle out of the bag and answers once "The bundle X is no longer available and was
  taken out of your bag; please check your bag". Nothing is ordered and no stock is held; the second try orders what is
  left. (The old shop kept the old bundle price on the lines.)
- Default chosen: a bundle with a medicine not sold online (`products.restricted`) is never listed, cannot be added
  (400 not_allowed), and one already in a bag cannot be ordered.
- Default chosen: "add bundle" to a completed cart answers 404 "Cart not found", as the old shop did. 30 adds a minute
  per address.
- The bundle is held (row lock) while an order with it is placed, so the owner's switch waits for that order.

## The owner's screen
- Default chosen: History lines "Bundle X made / changed / switched on|off / deleted" (area Stock, like automatic
  sales). The old shop wrote no History for bundles.
- Default chosen: deleting is a soft delete (kept for orders that had it); the website address (handle) is made from
  the name once, gets `-2`, `-3` when taken, and is kept when the name changes so links do not break.
- Default chosen: all seven colours of the old validator are offered (Green, Lime, Rose, Sky, Sun, Blue, Black), not
  only three.
- Default chosen: no cap of 200 bundles on the lists (spec/04 defect 25).
- Default chosen: order lines keep the bundle's name (`order_items.bundle_title`); the order desk's line now has a
  `bundle` field and the website's order lines carry `metadata.kc_bundle_title`. Invoices, packing slips and SMS do not
  show the bundle chip yet. Owner to decide whether they should (spec/02 R72/R73).
- Owner to decide: the phone app's "home bundle" (spec/07) is not built.
