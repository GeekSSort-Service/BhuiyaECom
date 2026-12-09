# Design plan

Written 1 December 2026. This is about improving the design, not adding features.

Sizes (small, medium, large) compare the steps with each other. They are not time estimates.

## How every step is done

- Failing test first.
- Small pull requests, one feature each. The owner approves every merge.
- It stays one program. "Modules" means tidier folders inside it.

| Step | What | Seen on screen | Size |
|---|---|---|---|
| 0 | Finish the till layout work | the till layout choice | small |
| 1 | Find out what is already proven | nothing | small |
| 2 | Contracts for money and stock | only approved fixes | large |
| 3 | Write `LLD.md` | nothing | medium |
| 4 | Tidy the code | nothing | large |
| 5 | Be ready for failure | warnings when something stops | medium |

## Step 0: Finish the till work

**Done** on 1 December 2026: pull request #1.

Check, finish and commit the unfinished changes on the `till-layouts` branch. Nothing else from this plan goes on that
branch.

**Check:** switch between the three till layouts and make a test sale on a test copy.

## Step 1: What is already proven

Already there: automatic checks on GitHub (as configured in `.github/workflows/ci.yml`), three order proofs
(`scripts/proofs.sh`) and a website API check (`scripts/contract.sh`).

List every money and stock action against four cases: normal, pressed twice, two at once, refused. Each gets a test name
or "missing".

**Check:** read the table. Every "missing" is visible.

## Step 2: Contracts, one action at a time

Each contract says who may do it, when it is allowed, what changes together, and what happens on a repeat or a clash.

1. Checkout
2. Cancel an order, including discount codes and points
3. Courier booking, courier reports and delivery by hand
4. Returns and putting goods back
5. Till sale, till return, due payment and day close
6. Purchases and supplier payments
7. Stock count and write-off
8. Loyalty points and discount code use

Where the code and the contract disagree: show the case, the owner decides, then it is fixed.

**Check:** a script per group that prints plain lines such as "pressed twice → one order", on a throwaway database.

## Step 3: `LLD.md`

**First version written** ahead of steps 1 and 2: [LLD.md](../design/LLD.md), the system as built. Contracts are added as step 2
produces them.

The module map, layers, who may call what, data tables, order status, background work, and the contracts from step 2.

| Module | Owns |
|---|---|
| Catalogue | products, categories, bundles, prices, discounts |
| Stock | quantities, stock history, purchases, write-offs |
| Orders | cart, checkout, order status |
| Counter | till sales, returns, dues, day close |
| Delivery | couriers, shipments, courier cash |
| Money | expenses, profit, reports |
| People | staff, logins, customers, loyalty |
| Messaging | queued SMS, e-mail, Telegram |
| Website | banners, blog, reviews, support |

Only the owning module changes its tables. Reports may read across modules but never write.

Layers inside every module: handler (who is calling, is the input valid), action (one business action, one
transaction), rules (pure calculations), queries (all the SQL).

**Check:** pick any button in the admin and find its rule in the document.

## Step 4: Tidy the code

- Move database queries out of the HTTP handlers and the order, shipping and cart code, one area at a time.
- Remove the background worker's dependence on the HTTP layer.
- Group files by business area, and add an automatic check so the boundaries stay.

**Check:** all tests pass and the screens behave the same after each pull request.

## Step 5: Ready for failure

- **Backups:** the scripts take copies. Still open: run nightly, keep one off the machine, and try a restore on a
  **separate** copy, because restore replaces the database.
- **Warnings:** the Telegram alerts seen are for new orders and support messages. None was found for stuck messages or
  stopped courier checks. Add them.
- **Tracing:** no request ID was found in the logs. Add one, so a failed order can be followed.

**Check:** stop message sending on a test copy and see the warning arrive.

## Around this plan

- Remaining `PHASE-2.md` work can continue alongside.
- Multiple branches changes how stock is counted. Recommended: finish the stock contracts and tidy the stock code first.
- Going live still depends on the "Before real customers" list in `README.md`.
- Not included: microservices, message brokers, Kubernetes, Redis, or a rewrite.

## Still to decide

1. Should multiple branches wait, as recommended?
2. Where should failure warnings go: Telegram, e-mail or both?
3. Go through `OPEN-QUESTIONS.md` together; some of it looks out of date.

## Limits of what this plan rests on

The till code, courier connections and login details were not read closely, and no tests were run while writing it.
Step 1 may change the sizes.
