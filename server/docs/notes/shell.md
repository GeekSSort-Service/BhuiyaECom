# Shell agent notes (wave 4, 30 Nov)

## The side menu: what changed (please object if you disagree)
Before: 26 links in five open groups (Today, Stock and products, Money, Customers and marketing, Setup).
Now: four groups, the two rarely used ones folded until you open them:
- **Every day** (open): Dashboard, Orders, Counter sale, Products, Inventory, Customers
- **Running the shop** (open): Purchases, Expenses, Reports, Support, Reminders, Settings
- **Website and marketing** (folded): Discount codes, Reviews, Loyalty, Ads, Banners, Popups, Blog, E-mails
- **More pages** (folded): Categories, Import products, Bundles, Tax, History, Courier settings
- A folded group opens with one tap on its name; this browser remembers it. It opens by itself when the page shown is in
  it, and the menu search (and Ctrl+K) still finds every page. The phone's More sheet uses the same groups.
- No page was removed; every old link is still there (a test checks the list).
- Owner to decide: Categories sits in "More pages" (it is set up once, then rarely). Move it up if you use it daily.
- Owner to decide: hide pages for switched-off features (Tax when tax is off, Loyalty when off). Not done: it needs each
  feature's on/off read at start; folding already keeps them out of the way.
- Owner to decide: the phone's four tabs stay Today, Orders, Inventory, Products (+ More). Counter sale could replace
  Inventory if the phone is used at the counter.

## Settings
- Default chosen: sections in order of use: Shop details, Delivery, Staff, Appearance, Shop rules, Website words, Your
  sign-in, Money and time (before: Website words was third, Staff fourth).
- Default chosen: Shop details shows Name and contact, and Address, open; Opening hours, Social pages and About the shop
  (only the website shows them) are under one fold "More shop details for the website", with how many boxes are filled.
- Fixed a stale sentence on Staff: "a cashier has no screens until the till is built" → "a cashier sees only the counter sale".

## Phone app (installable)
- `admin/public/manifest.webmanifest`, `sw.js`, `offline.html`, `icons/*`. `index.html` links them; `main.tsx` registers the
  worker only where the browser allows it (https, or localhost).
- The icons are a white "G" on the accent colour, drawn by `admin/scripts/make-icons.mjs` (Node only, no download, same
  output every time). **The PNGs do not travel in the patch** (diff cannot carry pictures): after applying the patch run
  `cd admin && node scripts/make-icons.mjs` once.
- Default chosen: the installed app is called "GeekCommerce". A fixed file cannot know the shop's name. The browser tab
  and the iPhone icon title use the shop's name once this browser has seen it.
- Owner to decide: name the installed app after the shop (needs the manifest served by the server, or written at build).
- The worker keeps only the app's own files (`/assets/…`, icons, the offline page). It never keeps a server answer.
  A page that cannot load shows "You're offline — the shop needs the internet" (in Bangla when the shop is in Bangla),
  and reloads itself when the connection returns.
- Caddyfile: `sw.js` and the manifest are sent with "no-cache" (so updates reach phones) and the manifest with its type.
- **Needs https**: installing, the offline page and the camera all need the admin on https (or localhost). The Caddyfile
  has `auto_https off`, so on a plain http address in the shop none of these appear. Owner to decide: put the admin
  behind https when it goes live (it should be anyway for passwords).

## Camera scan on phones
- Where the phone's browser can read barcodes (Android Chrome) and the page has a scan box, a **Scan** button appears:
  in the phone's top bar for the page's scan box, and in a side panel's header beside Close for a panel's scan box
  (e.g. Inventory's barcode box). Hidden on computers and where the browser cannot (iPhone Safari today).
- The first code read goes into the box as if typed and Enter pressed, with a beep: the same path as the USB scanner.
- Default chosen: the button sits in the top bar, not inside each box, because the scan boxes of Counter, Inventory and
  Purchases belong to other screens; it finds the box by its `data-scan` mark, so nothing in those screens changed.

## Phone More sheet
- The phone's Back button closes the More sheet (it is a step in the browser history); a swipe down closes it too (from
  the top, or anywhere when the list is at its top). Picking a page from the sheet replaces that step, so Back then goes
  to the page before.

## Sign-in screen
- Shows the shop's letter and name, the two boxes and one button; "GeekCommerce" in small print under the card.
- Default chosen: the name is the one this browser saw last (kept when signed in). A new phone shows "GeekCommerce"
  until the first sign-in.
- Owner to decide: a real logo picture. There is no logo setting anywhere today; adding one needs an upload in Shop
  details and a public address the sign-in page can read (`/admin/brand`). Not built.
- Owner to decide: `App.tsx` (not mine) still writes "Shop admin" as the browser tab's fallback; it should become the
  shop's name or "GeekCommerce".

## Not run
- No browser was run (overnight rule): installing, the offline page, the camera, Back and swipe were not tried on a
  phone. The rules behind them (which group shows, what swipe closes the sheet, where a scan goes, when the camera
  button shows) have unit tests.
