# Phase 2: every feature of the old admin, in the new design

The owner asked (29 Nov 2026): "i need exact feature that this project medusa admin board has with this admin design".
"This design" is the dashboard component they sent. The behaviour to match is in `spec/02` to `spec/08`; the screens are
listed in `spec/08`. Old shop names, logos and texts are not copied (CLAUDE.md rule 11).

This file sets the order of work from here. It replaces the "part 2 / part 3" split at the end of `DATABASE.md` as an
order (the table names there still apply), and "phase 2" promises elsewhere (Track order, Invoice) are in pass D.

## Size

The old admin has 26 screens of its own, 9 additions to Medusa's pages, and Medusa's own pages (orders, products,
customers, settings and more). Phase 1 built a small part of 6 of these screens. Most of what is left needs new tables,
new server rules and tests before a screen can show anything. It is several times the work of phase 1.

## Order of work (one pass at a time)

| Pass | What you get | Needs from you |
|---|---|---|
| A | **Done 29 Nov 2026.** The new design on every screen, the grouped side menu, the phone tab bar, a Staff screen | nothing |
| B | Inventory: stock list, count, cost and price, expiry, write-offs, barcode labels; fuller product form | nothing |
| C | Purchases and suppliers, reorder list | nothing |
| D | Order desk and order page: filters, delivered by hand, returns to shelf, print slips, risk; Customers | question on cashiers |
| E | Expenses, month report (Excel/CSV), profit on the dashboard, Tax, History | tax rate and whether prices include it |
| F | Counter sale (the till) for owner and cashier: sales, held sales, day closing, dues, returns, receipts | printer and scanner to try |
| G | Discount codes, automatic sales, Bundles, Loyalty | nothing |
| H | Shop settings, Banners, Popups, Blog, Reviews, Support, product page details, category pictures and order, Import | website changes to show them |
| I | Couriers, e-mails, SMS, online payment, Telegram alerts, Ads, live activity | **your accounts and keys** |
| J | Bangla for every screen, the cashier's screen rules, the short menu, phone polish | whether the old Bangla wording may be reused |

Stock and cost come first because the till, purchases and profit read them.

## Screen by screen

"Part" means phase 1 built some of it. Nothing marked "Part" matches the old screen yet.

| Screen | Server today | Spec | Outside service | Who | Pass |
|---|---|---|---|---|---|
| Shell, side menu, phone tabs | — | 08 §1 | — | all | A (language and cashier: J) |
| Dashboard | Part (profit and what needs you done; no drawer cash, dues or tax) | 05, 08 §2.1 | — | owner | E completes it |
| Counter sale (till) | Missing | 03 | printer, scanner | owner, cashier | F |
| Inventory | Part (no labels, scanner, page checklist, expiry batches) | 04 | — | owner | B |
| Purchases | Missing | 04 | — | owner | C |
| Order desk | Part (table, calls, order page; no courier, print or returns) | 02 | print | owner | D, courier in I |
| Courier settings | Missing | 02 | courier accounts | owner | I |
| Discount codes | Missing | 04 | — | owner | G |
| Tax | Missing | 04, 05 | — | owner | E |
| Reminders | Missing | 06 | SMS to send | owner | I |
| Expenses | Done | 05 | — | owner | E |
| History | Part (changes made from now on; no customer changes yet) | 06 | — | owner | E |
| E-mails | Missing | 02, 07 | e-mail provider | owner | I |
| Import products | Missing | 04 | — | owner | H |
| Loyalty | Missing | 06 | — | owner | G |
| Popups | Missing | 07 | — | owner | H |
| Banners | Missing | 07 | — | owner | H |
| Blog and post editor | Missing | 07 | — | owner | H |
| Bundles | Missing | 04 | — | owner | G |
| Reviews | Missing | 06 | — | owner | H |
| Categories | Part (add, hide) | 04 | — | owner | H |
| Shop settings | Part (delivery charges, staff) | 07 (staff: 06) | — | owner | A (staff), H |
| Settings (store basics, light or dark) | Missing | 08 §5 | — | owner | J |
| Support | Missing | 06 | — | owner | H |
| Ads | Missing | 05 | Meta account | owner | I |
| Live activity | Missing | 07 | — | owner | I |

### Medusa's own pages

These were never opened in a running admin (`spec/08` §5 and §8), so they are built from what the old shop's code shows
staff using, and are **unverified** against the old screens.

| Page | Server today | Pass |
|---|---|---|
| Orders list and order page | Part (no editing, payments or invoices) | D |
| Products list and product page | Part | B |
| Customers | Part (from orders; no accounts yet) | D |
| Category ordering | Missing | H |
| Discounts (full editor), stock reservations | Missing | G, B |
| Users and roles | Done (the Staff screen) | A |
| Sign in | Done | A (look) |

## What the website gets

Today these answer empty or "Not available yet" (`openapi/store-phase1.md`, section 6). Each one filled needs the
contract file updated and `sh scripts/contract.sh` run.

| Pass | Website calls |
|---|---|
| B | `POST /store/stock-alerts` is saved (the message itself is sent in I) |
| D | Track order, invoice, customer accounts (sign up, sign in, profile, addresses, own orders, claiming an order) |
| G | Bundles (list and add to bag), loyalty balance and redeem |
| H | Shop details, display settings, product page texts, banners, popups, blog list and post, reviews (read, summary, write, photos, helpful), contact form, popular and bought-together, collections and tags |
| I | bKash, card payment, SMS confirm link, phone sign-in codes, page-error reports, visitor events, app home |

## How each pass is done

1. Read the spec's open questions first (there are about 90 across the files). Take a default and write it in
   `OPEN-QUESTIONS.md`, or leave the feature out if no default is safe.
2. New tables go in new migration files. A test first, then the code.
3. Money and stock flows get repeat and race tests.
4. Outside services can be built against a stand-in, but are **not proven** until tried with your accounts.
