# Decisions taken, and what to ask or test at the end

On 29 Nov 2026 the owner said: follow the proposals for now, finish the steps, then test and ask. So everything under
"Taken for now" can still change.

## Ask first

1. **Question 7 (not answered):** is there any product that must not be ordered online (for example prescription
   medicine)? Nothing blocks such a product today. Until answered, keep one as a draft.
2. **What are the real delivery charges?** 60 inside Dhaka, 120 outside and no free delivery are placeholders. Set them
   on the Delivery screen.
3. **Step 12:** do you own the old website's code? Its shop name, text and contact details are built in and must be
   replaced.
4. **Step 13:** where will the shop be hosted, and will the website reach the server over a private network? (See
   "Must be settled before going live".)
5. **Version history:** may I run `git init` now? And please create the private GitHub repository, so that CI can run.
6. Should a cashier be able to see and confirm orders? Today only the owner can.
7. **Prices with paisa:** the website shows 350.50 as 351 while the order collects 350.50. Price in whole taka only, or
   change the website's display?
8. **Dashboard:** is a returned parcel a lost sale (left out, as built; this is open question 4 in `spec/05`)?
9. **Bangla:** may the old admin's Bangla wording be reused (it depends on question 3)?
10. **Outside accounts** (couriers, e-mail, SMS, online payment, Telegram, Meta): which will you give for pass I?

## Taken for now (the proposals)

| # | Decision |
|---|---|
| 1 | One cart makes at most one order. The cart is the key against a double order. |
| 2 | A delivery option that does not match the district is refused when the order is placed. |
| 3 | An order needs phone, name, address and district. |
| 4 | At most 100 of one item and 50 different items per cart. |
| 5 | A cart is kept 7 days after its last change; a cart that became an order is never removed. |
| 6 | The price charged is the price at order time; the shopper gets no separate warning. |
| 8 | Orders per internet address are limited (number picked at step 8). |
| 9 | "Track this order" and "Invoice" wait for phase 2. |
| 10 | One full answer shape for products. |
| 11 | Selection buttons are built from variant names; two variants of a product cannot share a name. |
| 12 | The owner confirms ownership of the old website's code and replaces the other shop's text before step 12. |
| 13 | Guest-order claiming, analytics and home highlights are left out; the language header is ignored. |
| A-D | Staff cannot set in-transit or returned by hand; confirming a booked order is refused; a courier report without a parcel is refused; a returned parcel cannot be cancelled. |
| E | An empty cart is charged no delivery. |
| F | Extra characters in a phone number are ignored. |
| G | A courier report gets no special check for restocked goods. |

Rule 8 in `CLAUDE.md` was reworded to match what is enforced.

### Taken at step 5 (staff login)

- A session lasts 10 hours from signing in (the old admin cookie did).
- 8 wrong passwords for one e-mail in 15 minutes lock that e-mail; 30 sign-ins from one address in 10 minutes. Someone else can therefore lock your e-mail for 15 minutes by guessing. The counts are forgotten when the server restarts.
- A new password ends that person's sessions. A login is removed by disabling it, never deleted.
- Nobody can change their own role, remove themselves or reset their own password; another owner (or the server command) does it.
- To settle at step 13: behind a proxy that appends to `X-Forwarded-For`, a made-up first value would dodge the per-address sign-in limit. The per-e-mail limit still holds.

## Progress

- Step 4 (tables): done. Step 5 (staff login): done.
- Step 6 (products, categories, pictures, stock count, website reads): done.
- Step 7 (cart, delivery charge, payment steps): done. Step 8 (placing an order): done.
- Step 9 (the three proofs, `sh scripts/proofs.sh`): done. Step 10 (order desk): done.
- Step 11 (admin screens): done. Step 12 (website): walked on a copy, see below. Still open: step 13 (test server, backups).
- 29 Nov 2026: all 31 operations of the step 1 contract were called on a live server; every answer matched it.

### Taken at step 6 (products, categories, pictures)

- Pictures are uploaded (JPG, PNG or WEBP, at most 6 MB), kept as files in `UPLOAD_DIR` and served by this server. Pasted outside links are not accepted.
- The admin screens redraw every photo smaller before sending, which leaves the camera's data (such as the place) behind. The server itself keeps whatever it is sent, so a photo uploaded some other way would keep it.
- A picture no product uses any more stays on disk. The backup must include `UPLOAD_DIR` (step 13).
- The admin sends and receives money as whole paisa.
- A new product is a draft unless published. Its web address (handle) is made from the title plus six random characters; a removed product keeps its address reserved.
- Limits: title 200 characters, description 20,000, 100 variants, 20 pictures.
- With no `PUBLISHABLE_KEY` set, the store addresses refuse everyone.
- Admin product and category screens are the owner's alone.
- For step 12: picture addresses are built from `PUBLIC_URL`. The website resizes pictures only from hosts it is told about, so its settings must name this server.
- Not built: no limit on how fast new carts can be created.

### Taken at steps 7 and 8 (cart and order)

- **Delivery charges are placeholders: 60 taka inside Dhaka, 120 outside, no free delivery.** Ask the owner for the real ones (`POST /admin/delivery`).
- A line whose product was removed or unpublished stays visible in the cart as sold out, so the shopper can take it out; ordering is refused until then.
- Removing a line that is already gone is not an error.
- New orders: at most 20 from one internet address in 10 minutes. Mobile networks share addresses between many people, so watch for real shoppers being refused.
- The order number the customer sees can skip numbers: a refused order uses one up.

### Taken at steps 9 and 10 (proofs, order desk)

- **The order desk is the owner's alone,** as in the old shop: a cashier cannot see or confirm orders. Ask whether other staff should.
- Confirming or cancelling twice changes nothing and writes no second history line or message.
- "Confirmed" and "cancelled" messages are written to the `outbox` table; nothing sends them yet (SMS is phase 2). The table grows until then.
- Nothing removes expired carts yet; the table only grows.
- Proof 2b (kill during many orders) depends on timing; proof 2a is the one that freezes an order half-written every time.

### Taken at step 11 (admin screens)

- The screens are in `admin/`: sign in, order desk, products with photos and stock, categories, delivery charges. There is no screen for staff logins (use `scripts/staff.sh`), and a cashier login sees nothing.
- The sign-in is kept only while the browser tab is open (the computer may be shared). It ends after 10 hours either way.
- Photos are redrawn at most 1600 pixels on the long side, as JPEG.
- The screens' types are generated from the server's description (utoipa). TypeScript is 5.9.3 because the generator needs version 5.
- Added packages: React, Vite, Vitest, TypeScript, openapi-typescript. Added on the server: `tower-http` (browser permission for the admin address).
- Tested by hand in a 386-pixel frame in desktop Chrome, **not on a real phone**. Only the money and picture-size sums have automatic tests; the screens do not.

## Step 12 walk (29 Nov 2026)

The owner said "start step 12". The old website was copied (its `origin/main`) into a temporary folder and run in
development mode against the new server with made-up products. The old project and this folder got none of its code.

- **Seen working in a browser at phone width:** home, a product with two variants, a sold-out product (only "Notify
  me"), add to bag, change quantity, remove, delivery 60 inside / 120 outside Dhaka, an order up to the thank-you page,
  a new bag afterwards. One order was saved: 2 x 199 + 60 = 458, 2 pieces reserved.
- **Double press:** one order, but the website sent only one request; the server's own repeat protection was not
  exercised by this walk (its tests cover it).
- **Calls:** every shopping call from the website's server to the new server answered 200. The shopping code does not
  call the new server straight from the browser (the browser console itself was not read).
- **Track order** says "Not available yet" (expected, phase 2).
- **Website code changes needed for this:** none seen. Settings only: backend address, publishable key, region `bd`,
  site address, API address; on a real server also the picture host (`MEDUSA_IMAGE_HOSTNAME`, `MEDUSA_IMAGE_PROTOCOL`).
- The website forwards the shopper's address (`x-forwarded-for`) with the order.
- **Prices with paisa are shown rounded:** a 350.50 product shows as 351, in the bag total too, while the order stores
  350.50. Either price in whole taka or change the website's display.
- Seen, from the website's own code: a sale price is shown in the bag as "Offers & bundles".
- Local running only: the first start (`-H 127.0.0.1`, site address `127.0.0.1`) redirected to itself forever. With
  `-H localhost` and a `.localhost` site address it works. The cause was not isolated; check again at step 13.
- **Not done:** search and category pages in the browser, invoice, account, promo code, contact; a production build; a
  real phone. Step 12 is not finished until the website's home and brand text are decided (question 3).

## Dashboard (29 Nov 2026)

The owner sent a "Creator Dashboard" component: "use this for admin panel". It became one new owner-only screen, the
first one, fed by a new address `GET /admin/dashboard`.

- **Kept:** its look, the figures with change against the period before, the chart, the calendar, the sortable table.
- **Taken out:** every made-up number (all of its data was random), its author's name and demo names, the live feed
  (now: latest orders), the funnel (now: order outcomes), traffic sources, payout and the pop-up. The shop has no data
  for those.
- **A sale** is an order not cancelled and not returned, on the Dhaka day it was placed, paid or not, delivery
  included (spec/05 4.2, except "returned", which the spec leaves open: question 8). Best sellers show the items
  without delivery.
- **Different from the old dashboard** (spec/05 4.4): no profit, expenses, money owed, stock value, low stock, expiry,
  tax, support or reviews; "orders to confirm" counts all of them, however old.
- Added to the screens: `tailwindcss`, `@tailwindcss/vite` (the component is written in Tailwind classes), `clsx`,
  `tailwind-merge` (the usual shadcn `cn` helper). Tailwind's page-wide reset is left out.
- `src/components/ui` and `src/lib/utils.ts` are laid out the shadcn way, but the shadcn command line is not set up: a
  stock shadcn component would also need its theme colours and Tailwind's reset.
- Seen in a browser on the built screens: an empty shop, one sample order, made-up orders over months; the other four
  screens look as before.
- Not done: a real phone; dark mode was checked by forcing the page's dark rules, not by switching the computer.

## Phase 2, pass A: the new design and menu (29 Nov 2026)

The owner: every feature of the old admin, in the new design. The plan is `PHASE-2.md`.

- Done: side menu (computer), top bar, tab bar and "More" sheet (phone), all screens in the new look, a Staff screen,
  amounts grouped as the old admin did (1,02,640). Added to the screens: `lucide-react` (menu icons).
- Differences from the old shell, still to do (pass J): Counter and Inventory tabs (Products stands in), the short menu,
  "Recent" in More, hiding the tab bar while typing, the phone's Back button and swipe closing the sheet, a floating
  main button, a light/dark switch (it follows the device), Bangla.
- The look is the new component's (violet), not the old shop's green.
- Later the same day (the owner asked for every link of the old sidebar): the menu got all 27 links of the old side menu, in its
  groups and order, checked against the old source. 21 are placeholders. "Orders" opens the same list as the Order desk,
  starting on All. The menu can be searched and folded; the Order desk shows how many orders wait.
- 21st.dev was looked at only. Its terms forbid automated collecting, so no code was taken. A component you want:
  press its "Copy prompt" and paste it.
- No version history yet: a copy of the screens from before this change is only in a temporary folder.

## Inventory, Expenses, History, Customers (29 Nov 2026)

The owner: "now start building every page with beautiful ui". Built with our own components in the style seen on
21st.dev (no code taken from it).

**Inventory** (part of pass B)
- A write-off cannot take pieces held for orders (spec/04 open question 3: the old shop allowed it).
- A write-off is undone, never deleted; pressing "Write off" twice takes the pieces once.
- Prices and cost may have paisa here, as in the product form (see question 7). The old screen took whole taka.
- Expiry is judged against the Dhaka day (the old code used UTC).
- Not built: barcode labels, scanner and camera, the "page details" checklist, expiry batches (need Purchases), the
  category filter.

**Expenses**
- Whole taka, not in the future, month must be real (the old one accepted 2026-13). A double press saves once.
- Deleting marks it deleted. History records adding too (the old shop recorded only corrections and deletions).
- Not yet on the dashboard: profit and "expenses this month" (pass E).

**History**
- Records changes made from now on, by hand in these screens or by the staff command. Nothing before this date.
- Order placement and website activity are not lines, as in the old shop.

**Customers**
- One per mobile number that has ordered; the name and district of their latest order. Unverified against the old
  Medusa page. Accounts, addresses and e-mails come with pass D.

## Small things to settle (29 Nov 2026)

- `CLAUDE.md` still names `PHASE-1.md` as the current work. The current plan is `PHASE-2.md`; may I change that line?
- Screen labels are plain English. When Bangla is added (pass J) every label goes through one helper then.
- Month choosing uses two lists, because desktop Firefox and Safari have no month box.
- The design-guidance lookup was refused by the permission check; the screens were built without it.

## Printing and Settings (30 Nov 2026)

- **Settings:** light / dark / follow the device (kept on that device), your sign-in and when it ends, sign out on every
  device, and the shop's name, phone, address and e-mail (owner only; History records changes).
- **Printing:** invoice and packing slip (A4) and delivery label (100 × 150 mm), from an order or for many ticked
  orders. Made in the browser from the order data, so nothing new on the server but the shop's details.
- The barcode is Code 128 of `ORD` + the order number (the old shop used its own prefix). Typing or scanning it in the
  Orders search finds the order. Chrome's own barcode reader read it back correctly.
- Not printed, unlike the old shop: QR code, expiry and batch on the packing slip, the courier's name and tracking code
  (couriers come later), tax lines, trade licence and BIN. The till receipt and product barcode labels come with the
  counter sale and inventory.
- The invoice is the bill (prices, totals, "due on delivery" or "paid"); the packing slip lists what is in the box and
  carries no money at all, as is usual, so whoever opens the parcel sees no prices. The cash to collect is on the label.
  Both open in a pop-up on the same page: a new tab lost the sign-in.
- "Paid" is printed only for a delivered order; everything else says cash on delivery (spec/02 open question 7).
- Not tried: printing on paper or a label printer. The pages were checked on screen at their printed size.
- **Tests:** at most 6 run at once (`.cargo/config.toml`). With 8 or more, the test tool's shared 20 database
  connections ran out and runs paused 30 seconds or failed. The shop's own server is not affected.

## Settings, one page (30 Nov 2026)

- Settings and Shop settings are now one page with sections: Shop details, Delivery charges, Staff, Appearance, Your
  sign-in, Money/time/payments. "Shop settings" left the menu; its old addresses open the matching section.
- Shop details has the old shop's 18 details in its five groups (contact, address and map, hours, social pages, about),
  each saved on its own. Phones take Bangla digits; links are always saved as https://; one wrong box saves nothing and
  names every wrong box. The website reads them at `/store/kc/shop-details` (was a fixed empty answer).
- **Not built, waiting on the screens that use them:** cashier discount limit and the day-close SMS number (till), tax,
  loyalty, couriers, the home banner picture and the product page words (website pass H).
- **Question:** the old admin could switch its own screens to Bangla. Wanted here? (spec/07 open question 1.)
- Pages are now up to 1200 px wide (Orders, Dashboard and Stock 1560 px); they were 880 px and looked small on a big screen.

## Built overnight 30 Nov – 1 Dec 2026: every remaining page

Built by helper agents, merged and tested together (553 server tests, 66 screen tests at the end of wave 1):
Counter sale (till, receipts, dues, returns, day closing, cashier sign-in, shop rules), Couriers (booking, tracking,
delivered by hand, returns, courier settings), E-mails and SMS (sending worker, templates you edit with a live preview,
send log), Reminders, Automatic sales, Loyalty, Import products, Website words, category pictures and order, product
page details, Reports (month report, Excel and CSV downloads of every list), Ads and live visitors.

**Not connected until you add keys on the server** (each page says which): SMS (`SMS_API_KEY`, `SMS_SENDER_ID`),
e-mail (`EMAIL_API_KEY`, `EMAIL_FROM`), Telegram alerts, couriers (Steadfast, Pathao, CarryBee keys), Meta ads
(`META_ADS_TOKEN`, `META_AD_ACCOUNT_ID`). The full list without values is in `.env.example`.

**Every default chosen and every question for you**, one file per area, in `docs/notes/`:
`till.md`, `couriers.md`, `messaging.md`, `pricing.md`, `catalogue.md`, `reports.md`, `ads.md`.
Wave 2 (also merged, 606 server tests, 72 screen tests): Bundles (`bundles.md`), the dashboard's "Needs you now" and
the website's order status words (`dashboard.md`), errors shown under the wrong box on the main forms (`forms.md`),
review photos from the website, courier webhooks, the Meta purchase event and guest order tracking
(`integrations.md`).
Wave 3 (merged, 611 server tests, 146 screen tests): **Bangla for every admin screen**. Settings → Appearance →
Language switches the whole shop's admin (the owner chooses, every staff screen follows). Amounts and dates show
Bangla digits in Bangla mode; anything typed back, phone and order numbers, printouts and downloads stay in English
digits; Bangla digits typed into number boxes are accepted. Notes: `i18n.md`, `bn-*.md`.

### The decisions that matter most (the rest are in `docs/notes/`)
1. **Keys for the outside services** (SMS, e-mail, couriers, Meta): nothing is sent until they are set; `.env.example`.
2. **Blog posts as HTML** (the new editor) or Markdown (what the old website reads)? `docs/notes/` and above.
3. **Discount, sale and bundle rules:** one code per order; a bundle's price wins over a sale; a fixed code saves
   exactly its amount; loyalty vouchers bigger than the bag lose the rest (`discounts`, `pricing.md`, `bundles.md`).
4. **The till:** cashiers' refund limit; QR on receipts; receipts in Bangla? (`till.md`, `i18n.md`).
5. **Couriers:** Steadfast "partial delivered"; booking a pending order; keys typed on the screen vs server only
   (`couriers.md`).
6. **Reports:** returns counted in the month they came back? (`reports.md`).
7. **Reviews:** one review per phone and product; nothing published without you (`reviews` above).
8. **Bangla wording:** please read it once (Settings → Appearance → বাংলা). Lines marked
"Owner to decide" need your answer; "Default chosen" lines are what is built now.

Found and fixed while checking in the browser: the till showed no products until something was typed (fixed, with a
test); the till's stock on the product cards did not refresh after a sale; a receipt or print pop-up stayed open after
changing screens.

## Built 30 Nov 2026 (second half): Purchases, Tax, Discount codes, Banners, Popups, Blog, Reviews, Support

Defaults chosen; say if any should change.

- **Tax:** off until switched on. While off, nothing is charged, not even a product's own rate (the old shop still
  charged product rates; spec 04 open question). Profit leaves out VAT that was inside the prices.
- **Discount codes:** one code per order; a fixed code saves exactly its amount, also with VAT on top; a percentage cuts
  price and VAT alike; free delivery is judged after the discount; a code switched off after a shopper applied it is
  refused once at checkout and taken off the bag. Automatic sales, usage limits, dates and loyalty vouchers: later.
- **Blog (question):** the post text is stored as cleaned HTML from the new editor. The old website expects Markdown, so
  the website must show `content` as HTML. Keep HTML (and change the website), or store Markdown?
- **Banners:** a picture banner cannot lose its picture; unreadable dates are refused; the two old places that show
  nowhere are refused for new banners; only pictures uploaded to the shop are accepted.
- **Popups:** the code a popup shows is free text (shown, not checked against Discount codes).
- **Reviews:** one review per phone and product (the old shop allowed 2); none is ever "verified" (no customer sign-in);
  every review waits for you; helpful votes once per internet address; review photos from the website not built yet.
- **Support:** ticket numbers start `T-` (the old shop's prefix was its own brand). Replies and receipts are recorded and
  queued, but **nothing is sent** until an SMS or e-mail provider is connected.
- **History** now also records banners, popups, blog, discount codes, reviews and support.

## Different from the old shop, on purpose

- A cancelled order cannot be confirmed.
- Delivering by hand without a parcel takes the goods off the shelf.
- Wrong staff passwords are limited.
- A staff password change signs that person out.
- Simultaneous `/health/deep` calls share one answer.

## Must be settled before going live (steps 12 and 13)

- **The order and sign-in limits count by internet address,** and the address the website forwards is believed only when the website reaches the API from a private network. If it reaches the API over a public address, every shopper counts as one, and **the shop would stop taking orders after 20 in 10 minutes.**

## Not proven

- CI has never run (no GitHub repository). The Linux runs were on ARM, GitHub's are Intel; the port test needs IPv6.
- A float handed straight to a library function that expects one is not caught by the lint rules.
- Nothing is under version control.
- The screens were not tried on a real phone and have no automatic tests of their own (only the money and picture-size
  sums do). The phone steps in the README were tried from the computer through its Wi-Fi address; a firewall may still
  ask when a phone connects.
- The test of the admin API's description compares it with a hand-kept list of addresses, not with the server's routes:
  a new address left out of both would not be noticed.
- The Linux results come from a temporary script on an ARM machine.

## Wave 4: old-admin gaps and a simpler admin (30 Nov 2026)

The owner: "lots of things are still not there from keencares" and "lots of ui look complicated". The users are F-commerce and
local shop owners with little tech knowledge, so fewest clicks. Three read-only audits compared the old admin with this one
(scratchpad `parity-*.md`). Gaps are being built where a shop owner needs them; rare options go under "More"; power-user extras
are skipped. Questions for the owner:

- **Skipped on purpose** (say if you want any back): arrow-key product grid and photo/list switch at the till, chart/table switch
  on the dashboard, raw order view, sparklines on Reminders, live visitor map, undo/redo buttons in the blog, Google result mock.
- Should a website order be returnable at the counter (today only counter sales are)?
- Brands (collections) on products: wanted?
- Import: run in the background with live progress, and fetch the pictures in the file?
- Discount codes: start/end dates, a use limit and a minimum order are being added under "More options". Right rules?
- The offline till (sell while the internet is down) and the desktop app (silent receipt printing): wanted?
- Courier and Meta keys: today they are entered on the server only (rule 10). The old admin let the owner type them in the
  admin. Keep server-only, or allow entering them in Settings (stored encrypted)?
- The side menu has 27 links; the shell helper is folding rarely used pages. Check you can still find everything.
- Accent colour: violet today (`--acc` in `admin/src/style.css`). Your shop's colour?
- Name: the project is **GeekCommerce** (crate, binary, images and titles renamed on 30 Nov; the folder keeps its path).

### Wave 4: the helpers' questions (details in `docs/notes/<area>.md`)

- **Till:** should returned pieces give spent points back? Should counter sales earn points (the old till did)?
- **Couriers' money:** a payout records the orders' full totals, but couriers keep their charge. Ask for the amount actually
  received? Every delivered order from before 30 Nov shows as "still with couriers" until ticked once ("Tick all" does it).
- **Reports:** answered on 1 Dec 2026: counter sales count in the month report and profit by product, on the day sold,
  less what was brought back.
- **Discount codes:** should a cancelled order give its use back? Today it does not.
- **Reminders:** should counter purchases make "Remind now" lines?
- **Barcodes:** there is no database rule that a barcode is used once (only checks in the screens and server). List duplicates
  first, then add the rule? Labels make a shop barcode (`20…`) for a product without one; the old admin printed the SKU instead.
  Should cashiers print labels (owner only today)?
- **Expiry:** with several delivery dates, the oldest pieces count as sold first. Right?
- **Risk hint on orders:** counts this number's earlier cancelled/returned orders. Also ask the courier's delivery record (one
  network call per order view)?
- **Installable app and phone camera:** need the admin on https.
- **Logo:** there is no logo upload yet; the sign-in page shows the shop's letter and name.
- **Bangla:** three new server messages have no Bangla yet ("Choose 1 to 200 products", "unknown category", "unknown expiry");
  the screens never cause them.

## Containers and the VPS (1 Dec 2026)

- **Addresses:** your domain name, and the two names under it (`api.` and `admin.` assumed).
- **Backups:** how often, and where off the VPS should the copies go? `scripts/backup.sh` only saves them on the same machine and nothing runs it by itself yet (README has the nightly line).
- **Website and the sign-in limit:** behind the HTTPS front, a website server that calls the shop on a shopper's behalf must be named as trusted in `deploy/Caddyfile`, or all shoppers count as one visitor (order limit: 20 in 10 minutes). Same if Cloudflare is put in front.
- **Not tried:** a Linux server, real certificates, real visitor addresses, whether kiri runs there.
