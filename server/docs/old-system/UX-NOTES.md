# What the old admin does well, what it does badly, and what ours will do

The owner (29 Nov 2026): "old shop has lots of good ux", then "open old shop admin locally. check that. if you find
any ux issues and ui, then note, and make this one even better".

A copy of the old admin was run on this computer with an empty throwaway database, sample products and made-up orders,
then removed. The old project was not changed. Looked at on a computer: dashboard, order desk, one order, inventory,
expenses, purchases, counter sale, history, shop settings, customers, products. At phone width: only dashboard,
inventory and order desk. Not looked at: dark mode, the other screens, a real phone.

## Good: keep

| Where | What it does |
|---|---|
| Every screen | A heading that says what the page is for, with the main button beside it and its keyboard key (F2) |
| Every screen | Coloured count tiles that are also the filters, each with a few words under the number |
| Every screen | One line of advice where it helps ("Type a number and press Enter…", "Call these customers…") |
| Dashboard | Today first, against yesterday. Then what needs a person: orders to confirm, out of stock, expired |
| Dashboard | Nudges with a button ("16 of 22 products have no cost price … Add cost prices") |
| Order desk | Name, address and items in one cell, the phone as a link, "Confirm / Cancel" under "After the call" |
| Order page | Steps (Placed, Confirmed, Courier, Delivered), then one box: what to do now, with call and WhatsApp buttons and a note from the call |
| Order page | Customer card with their earlier orders; money card saying how much cash to collect |
| Inventory | − / + on the count, cost and price boxes, old price, expiry and "Write off" in the row; profit on each piece |
| Inventory | The search box is ready for a barcode when the page opens |
| Expenses, Purchases | Numbered questions (1, 2, 3); number keys pick the kind; Enter saves |
| Purchases | The bottom bar names the first thing still missing |
| Phone | Bottom tabs, big Confirm and Cancel buttons, a "Needs you" block, extra fields behind a fold |

## Bad: fix in ours

| Where | What happens | Ours |
|---|---|---|
| Order desk | Says "The customer got an SMS" on a copy that had no SMS service set up | Never claim a message was sent unless it was |
| Dashboard | Two different "out of stock" numbers on one screen (one list says 7, a tile says 2) | One rule, one number, used everywhere |
| Dashboard | Very long, with many boxes of zeros | Show what has something to say; fold the rest |
| Customers | The list shows made-up e-mail addresses and no name or phone | Name, mobile, district, orders, money |
| Products | No price or stock; columns that mean nothing to a shop | Photo, name, price, stock |
| Menu | "Order desk" and "Orders" are two different screens for the same things | **Done:** one "Orders" screen with tabs (owner's call, 29 Nov) |
| Inventory | "Page 1/9 · fill in" does not say what it means | "3 details missing" |
| History | The time breaks over two lines | One line |

## Order of work

1. Every screen: heading that explains the page, key hints (hidden on phones).
2. Inventory: − / +, old price, expiry and write off in the row, profit on each piece.
3. Order desk: table with the call actions and counts on the tabs.
4. Order page: steps, what to do now, customer and money cards, activity.
5. Dashboard: "Today", "Needs you", "Money".
6. Expenses: number keys and numbered questions. Then Purchases the same way.

The colours stay violet: the green is the old shop's brand.

**Dashboard, redone the same day** (owner: "why dashboard looks so confusing?"). The first try stacked a new block on
top of the chart component: about fifteen boxes before the first chart, two "Sales" with different values, and the
range buttons moved only the lower half. Now: today (sales, profit, orders to confirm); stock; then one range switch
that changes every figure below it (sales, orders, average, profit, expenses, net, chart, best sellers); order outcomes
and the calendar folded under "More". "Cash on delivery still to come" is left out until a delivery can be recorded:
today every open order would count for ever. The "Pieces sold" box is gone (best sellers show pieces).

**To ask:** the old menu starts short, with "More" for the rest. That was the shop's choice. Ours shows every link; do
you want the short menu too?

**Done 29 Nov 2026:** 1 to 6 (Purchases itself is still half-built: its rules and tests exist, its screen and server
addresses do not). Profit follows the old rule (the cost saved on the order line, else today's cost; lines with no cost
are left out and said so). "Cash on delivery still to come" counts every order not yet delivered, of any age; the old
one looked 30 days back.

**Still missing against the old:** barcode scanner and labels, courier steps, invoices and packing slips, bulk
printing, city filter on the order desk, cash drawer, dues, tax.
