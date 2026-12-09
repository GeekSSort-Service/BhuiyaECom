# Counter sale (the till) — choices and questions

Built overnight by the `till` agent. Database change `migrations/0014_counter.sql`.

## Defaults chosen
- Default chosen: a counter sale has its own tables (`counter_sales`, `counter_sale_items`), not the website's `orders`. A website order needs a cart, an address and a delivery charge; the till has none. The dashboard, profit and the Tax page add counter sales to the website's figures.
- Default chosen: receipt numbers are `KC-<n>` from their own sequence. Returns at the till find counter sales only (spec/03 open question 5: website orders are returned from the order desk).
- Default chosen: one sale key, one bKash transaction ID and one return / dues / closing key each have a permanent UNIQUE rule (spec/03 open question 1). The old shop only looked back 6 hours (key) or 90 days (bKash ID). A bKash ID can never pay for two sales.
- Default chosen: pressing Confirm again with the same key returns the first sale and writes no second History line (the old shop wrote History again).
- Default chosen: on a return, whatever is still owed on that sale comes off the debt first; only the rest goes back as money (cash, bKash or card). So money given back is never more than money that came in. The old shop could refund a credit sale in cash while the debt stayed.
- Default chosen: an owner who changes an old sale from card to cash puts it into the next closing's drawer.
- Default chosen: what a returned piece gives back is "what was paid for the line, less what was already given back, shared over the pieces not yet returned" (spec/03 open question 2). Several partial returns add up to exactly what was paid.
- Default chosen: the dashboard counts a counter sale on the day it was made, less what was later given back on it (pieces, sales and profit). VAT on the Tax page also leaves out the tax inside refunds.
- Default chosen: closing the day takes every cash sale, cash collection and cash refund that no closing has counted yet. Nothing is counted twice, and a sale still being saved falls to the next closing. The repeat guard is the press's key, not the old "same figures within 60 seconds" rule.
- Default chosen: "expected in the drawer" is whole taka (half a taka up), like the old shop. Counted and left-in-drawer amounts are whole taka.
- Default chosen: the cashier's limit covers line discounts and the bill discount together, measured against the shelf prices, rounded down to whole taka. The old shop's screen used the price before a voucher and the server the price after it; both now use the same figure.
- Default chosen: a discount is inside the tax. ৳15 off is always ৳15 less to pay, with VAT included in the prices or added on top.
- Default chosen: counter sales take stock off the shelf at once. Pieces held for website orders are never sold. A product that is not counted sells without limit.
- Default chosen: a held sale keeps products, quantities and line discounts, not prices. It is priced again when it is sold; the held list shows what it comes to at today's prices. A line discount that is now more than its line is dropped on take-back. The list shows the oldest 100.
- Default chosen: a cashier can remember a barcode on a product from the till, as in the old shop. "It's a new product" puts the sale on hold and opens `#/products/new?barcode=CODE` (the products screen is to read the barcode from there; a quick drawer comes later).
- Default chosen: only the owner can correct how a sale was paid (one method only, never a split or credit sale) and correct the newest closing.
- Default chosen: the day-closed SMS is a PLACEHOLDER. When the owner's phone is set, closing writes an `sms_day_closed` row in `outbox` with the text it would send. Nothing sends it yet. The till and Settings › Shop rules both say "Not connected". No key is needed today. The brief's general rule asks for a trait, a real client and a placeholder; the task asked only for a placeholder outbox row, so no SMS client or key exists yet. The key name comes with the SMS provider's work.
- Fixed on 1 Dec 2026 (replaces the line above): the outbox worker now sends it like any other SMS. With no provider it is recorded as "not connected" in the send log and can be sent again there. It used to be marked failed and lost. Summaries lost that way are not sent afterwards.
- Owner to decide: the words are English and give counter sales and cash; the old shop sent Bangla with the day's sales, orders, profit and difference (spec/03 3.14), also on Telegram.
- Default chosen: the cashier sees only "Counter sale" in the menu and nothing else. Every other address answers 403 to a cashier, as before.

## Owner to decide
- Owner to decide: should a cashier be able to give refunds without the owner, and up to what amount? Today any return is allowed, as in the old shop.
- Owner to decide: should the receipt also carry a QR code? Today it has the Code 128 barcode of `KC<n>`, which the till's scan box reads to open a return.
- Owner to decide: should the cashier discount limit also apply to the owner's other logins? Today the owner is never limited.
- Owner to decide: the receipt's VAT line shows the tax number from the Tax page. Is that the BIN you want printed?

## Left undone (and why)
- Offline till (the desktop app and its sync, spec/03 R-O*): there is no desktop app in this project.
- Counter sales do not EARN loyalty points yet, and a return does not take points back. Only spending points at the till is built (wave 4).
- Discount codes at the till: not offered. The old till used them only for loyalty vouchers.
- Price, old price, cost, stock and expiry edits from the till (spec/03 3.21–3.24): Inventory and Products already do these.
- The camera scanner (phone app only) and the photo/list switch and arrow keys over the tiles (skipped on purpose).
- Nothing was tried in a browser or with a real printer and scanner overnight (not allowed). The screens pass type-checks, unit tests and a build.

## Wave 4 (30 Nov): sounds, scanning while paying, phone bar, held discounts, F2, points, new product
- Default chosen: till sounds are made by the browser (no files): a short beep on add, a low buzz on a refusal (out of stock, unknown barcode, a refused sale or hold), a rising tone on a completed sale. The bell button mutes them; the choice is kept in this browser (`till-sound`).
- Default chosen: an add that came from the serial scanner does not beep again (the scanner already beeped). The scanner's own beep does not follow the bell yet: see the report for a one-line change in `scanner.ts`.
- Default chosen: while paying, a scan never goes into the cash box: a serial scan, or six or more keys typed within 40 ms each and then Enter (a keyboard-mode scanner), puts the box back as it was, confirms nothing, buzzes and says "Finish this sale first" (old till: the same words). Old till opened a return when a receipt was scanned during payment; here every scan during payment says finish first.
- Default chosen: a scan on the "Sale complete" screen starts the next customer's sale with that product (old till said "finish first"; the sale is already finished).
- Default chosen: F2 on the payment step confirms the payment, like Enter (old till: the same).
- Default chosen: on a phone, a bar at the bottom shows the total and a big "Pay"; tapping the total opens the sale list (and held sales) as a sheet.
- Default chosen: loyalty points at the till: when the programme is on and the number has reached the minimum, one button "Use N points: ৳X off". N is the whole balance, or as many as the sale needs if the balance is worth more than the sale (the rest stays on the number). The old till turned the whole balance into a one-use voucher code even when the sale was smaller, so the rest was lost.
- Default chosen: the server checks the points again inside the sale's transaction (programme on, minimum reached, no more than the balance, not worth more than the sale) and spends them there; the same press twice spends them once; two sales spending the same points: one wins, the other is refused with "This number has N points now".
- Default chosen: points are not a discount the cashier gave: they do not count against the cashier's limit and write a "Points used at the till" History line, not "Discount given". The receipt shows "Points used (N)" on its own line. In the money reports they count inside the sale's discount.
- Owner to decide: when a sale paid partly with points is returned, the points are not given back; the money back is what was paid in money for those pieces. Should returned pieces give the points back?
- Owner to decide: should counter sales earn points (the old till gave points on every counter sale with a phone)?
- Simplified (Wave 4): "Dues" and "Close the day" are folded under one "More" button next to Return, so the bell fits without another header button; F10 still closes the day. Removed the "The server works the total out again" footnotes from Pay and Return.
- Fixed (gap report): while linking an unknown barcode, an out-of-stock product can be tapped to take the barcode.

## 1 Dec 2026: earlier sales, typed quantity
- Default chosen: "Earlier sales" (from the till) is the owner's only; a cashier still finds an old sale by its receipt number (Return).
- Default chosen: it shows the last 30 Dhaka days; a search (receipt number, mobile number or name) looks through every day. Seven digits or more is a mobile number, fewer a receipt number.
- Default chosen: the quantity on a sale line can be typed (1 to 999, never above the stock). Anything else leaves the line as it was. A keyboard-mode scanner's code typed there goes to the scan box.
- Owner to decide: should the earlier sales also download as Excel/CSV like the other lists?

