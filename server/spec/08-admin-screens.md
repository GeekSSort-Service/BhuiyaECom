# 08 — Admin screens (what the new React admin must do)

Scope: every admin screen as a staff member sees it, so a new React admin can replace Medusa 2.22's dashboard (`/app`) plus the shop's own
extensions in `backend/src/admin`. Paths below are relative to `backend/src/admin/` unless they start with `backend/`, `e2e/` or `/`.
`file:N` is a line in that file. "Owner" = any staff login whose `user.metadata.kc_role` is not `cashier`; "cashier" = `kc_role: "cashier"`.

Conventions used in this document

- **Endpoint** = method + path (+ body). All calls are same-origin with the admin session cookie (`lib/sdk.ts:3`, `auth: { type: "session" }`).
  `sdk.client.fetch(path, { method, body, query })` sends JSON; `sdk.admin.*` are Medusa's own admin API calls (named as Medusa calls them).
- **Phone** = width under 768px (`usePhone()`, `components/kc.tsx:7`). **Shell** = width under 1024px (tab bar, top bar, More sheet;
  `theme/keencares.css:242`). Between 768 and 1023px a page keeps its computer layout but gets the shell.
- **Bilingual text**: every visible string is written as `<T en bn>` or `tt(en, bn)`; this document quotes the English only.
- Money is whole taka (paisa kept when present), printed with `taka()` (`lib/kc.ts:83`): `৳1,02,640` (en-IN grouping), `৳544.05`.

---

## 1. Shell, navigation and cross-cutting behaviour

### 1.1 How the shell is injected today
`backend/medusa-config.ts:24-55` (vite plugin `<shop>-admin-theme`, only while the admin is built/served) rewrites the admin's `index.html`:
- favicon replaced by the shop mark (`theme/favicon-64.png`); `<style id="kc-theme">` = `theme/keencares.css`; `<script id="kc-mobile-shell">` =
  `theme/mobile-shell.js`; `<script id="kc-side-menu">` = `theme/side-menu.js`.
- `window.__KC_LOGO__` (logo SVG as data URL) and `window.__KC_SHOP_URL__` (env `STOREFRONT_URL`).
- Tab title: forced to "<shop> Admin"; a MutationObserver rewrites "Welcome to Medusa" to "Sign in" and "Medusa" to the shop name (`:45-46`).
- **Cashier redirect** (`:48-51`): every 700 ms; on `/login`, `/invite`, `/reset-password` it forgets the role and removes `html.kc-cashier`.
  Otherwise it fetches `GET /admin/users/me` once, sets `html.kc-cashier` when `user.metadata.kc_role === "cashier"`, and if a cashier is on
  any path not starting with `/app/counter` it does `location.replace("/app/counter")`. This is tidiness only; the server enforces (§1.6).
- Build option: `ADMIN_SOURCEMAP=1` turns on source maps (`medusa-config.ts:139-140`).

New admin: one React app with its own layout; the same three pieces (side menu, phone shell, cashier redirect) become components/route guards.

### 1.2 Theme (computer and phone)
`theme/keencares.css:3-59`: brand green primary (`#00873F`, hover `#006E33`), lime accent `#BDEB3B`, ink `#10201A`, paper `#F3F6F1`;
dark-mode values under `:root.dark` (`:30-49`). Primary buttons solid green; disabled buttons must look disabled (`:53-54`); checked
checkboxes/switches green (`:57-59`). Sidebar is deep green with lime active item (`:61-90`). A 3px green/lime accent bar across the top of the
page (`:172-176`). Focus ring visible on the dark sidebar (`:170`).
**Dark mode**: `html.dark` is set by Medusa's own theme setting (where Medusa keeps that switch was not checked in a running admin; note that
`keencares.css:253` hides Medusa's top bar, with its preferences, on screens under 1024px); every shop component uses Medusa UI tokens
(`ui-tag-*-bg/border/text/icon`, `ui-bg-*`, `ui-fg-*`) so it follows; the phone shell has explicit dark colours (`:359-375`).
`e2e/tests/admin/look.spec.ts` checks stat cards and banners still have a real background colour (token names still exist).

**Login page** (`:178-232` + widget `login-brand`, §3): green gradient background with lime circles and a huge faint shop name; a white card
(380px, radius 28) with the shop logo, "Sign in" heading, a line of text and a lime chip; Medusa's avatar and "Welcome to Medusa" are hidden.

### 1.3 Computer side menu (≥ 1024px)
Medusa's sidebar, re-ordered by CSS `order` (`keencares.css:91-148`) into five groups whose first item carries the group name as a `::before`:

| Order | Group label | Links (route label → path) |
|---|---|---|
| 8–14 | **Today** | Dashboard `/app/dashboard` · Shop settings `/app/shop-settings` · Order desk `/app/cod-queue` · Counter sale `/app/counter` · Orders (Medusa) `/app/orders` · Support `/app/support` · Reminders `/app/reminders` |
| 20–25 | **Stock and products** | Inventory `/app/stock` · Purchases `/app/purchases` · Products (Medusa) `/app/products` · Categories `/app/shop-categories` · Import products `/app/import` · Bundles `/app/bundles` |
| 30–32 | **Money** | Expenses `/app/expenses` · Tax `/app/tax` · History `/app/history` |
| 40–48 | **Customers and marketing** | Customers (Medusa) `/app/customers` · Ads `/app/ads` · Loyalty `/app/loyalty` · Discount codes `/app/discounts` · Reviews `/app/reviews` · Banners `/app/banners` · Popups `/app/popups` · Blog `/app/blog` · E-mails `/app/emails` |
| 50 | **Setup** | Courier settings `/app/couriers`; Medusa's Settings link stays below |

Hidden Medusa links (still reachable by address): `/app/categories` (`:114`), `/app/inventory` (`:116`), `/app/price-lists` (`:118`),
`/app/promotions` (`:128`), `/app/product-options` (`:484`). Every shop page registers its menu label and icon with `defineRouteConfig`
(e.g. Import products, `routes/import/page.tsx:244`); `blog/[id]`, `bundles/[id]` and `analytics` have none, so they are not in the menu (§2.25).

**Short menu** (`theme/side-menu.js`, `keencares.css:151-166`): on computers the menu starts short: only Dashboard, Shop settings, Order desk,
Counter sale, Support, Inventory, Purchases, Expenses (plus whichever link is the current page, `a.bg-ui-bg-base`), no group names. A button at
the end of the list reads "More ▾" / "Less ▴" (`aria-expanded`), toggles `localStorage["kc-menu"]` between `"all"` and `"short"`, and
`html.kc-short`. Hidden for cashiers. The script re-attaches the button every 500 ms because Medusa rebuilds the list.

`e2e/tests/admin/admin-shell.spec.ts` checks this order (new link Categories right after Products; Medusa `/categories` hidden).

### 1.4 Phone and tablet shell (< 1024px) — `theme/mobile-shell.js`
Built as plain DOM once (`build()`, `:152-217`) and refreshed every 300 ms (`tick()`, `:243-276`). Hidden on auth pages
(`/login|invite|reset-password`) and for cashiers (all CSS rules are `html.kc-shell:not(.kc-cashier)`). Medusa's own top bar (menu button,
preferences, bell) is hidden (`keencares.css:253`); main gets top padding 52px and bottom padding 76px (+ safe areas).

**Top app bar** `#kc-topbar` (`:153-157`, `:139-150`): a back arrow (44×44) and the screen title.
- Title (`titleFor`, `:129-137`): `window.__KC_TITLE__` if a page set one, else the longest matching path among TABS and MORE (English or
  Bangla), else `document.title` minus " - <shop> Admin".
- Back arrow shown when the path is not a tab route (tab routes: the four TABS hrefs and `/app/inventory`) or when `window.__KC_BACK__` is a
  function. Pressing it: `__KC_BACK__()` if set, else `history.back()`, else go to `/app/dashboard` (`:139-142`). Vibrates 6 ms.
- While `__KC_BACK__` is set, `html.kc-flow` is on: the tab bar is hidden and main loses its tab-bar padding (`keencares.css:297-299`).
- Pages hide their own big title on phones (`.kc-page-title { display:none }`, `:255`) because the app bar shows it.

**Tab bar** `#kc-tabbar` (`:15-20`, `:160-169`): four links + More. Label language from `localStorage["kc-lang"]`.

| Tab | Path | Active when |
|---|---|---|
| Today | `/app/dashboard` | path starts with it |
| Orders | `/app/cod-queue` | 〃 |
| Counter | `/app/counter` | 〃 |
| Inventory | `/app/stock` | starts with `/app/stock` or `/app/inventory` |
| More (button) | opens the sheet | no tab is active, or sheet open |

Navigation (`go()`, `:76-85`): `history.pushState` (or `replaceState` when coming from the sheet so the sheet's entry is replaced) then a
synthetic `popstate` so the router follows without reload. Ctrl/Cmd/Shift/middle clicks keep browser behaviour. Taps vibrate 6 ms.
On every route change the sheet closes and `main` gets a `kc-enter` animation class (`:269-273`). The tab bar hides while a text box has focus
(`html.kc-typing`, `:215-216`) and while any drawer/full-screen dialog or alertdialog is open (`keencares.css:561-563`).

**More sheet** `#kc-sheet` (`:21-32`, `:171-210`): a modal bottom sheet (role dialog, aria-modal) above the tab bar.
- Header: grab handle; title "More"; the signed-in e-mail from `GET /admin/users/me` (`:189-191`); close button (44px).
- Search box "Search pages" (type search): filters items by English+Bangla label (`dataset.k`), hides empty groups, shows
  "No page matches that." (`filterSheet`, `:94-103`).
- **Recent** row: chips of the last 4 More pages opened (`localStorage["kc-more-recent"]`, only hrefs that are in MORE, current page left out;
  hidden while searching) (`:63-68`, `:104-115`).
- Groups and items (each with an icon from `PAGE_ICON`, keyed by the last path segment; unknown → plain circle):
  - Today: Shop settings, All orders (`/app/orders`), Support, Reminders
  - Stock and products: Purchases, Products, Categories (`/app/shop-categories`), Import products, Bundles
  - Money: Expenses, Tax, History
  - Customers and marketing: Customers, Ads, Loyalty, Discount codes, Reviews, Banners, Popups, Blog, E-mails
  - Setup: Courier settings, Settings (`/app/settings`)
  - The current page's item is highlighted (`.on`).
- Footer (never scrolls): "Open the shop" (only inside the phone app, detected by its user-agent token, `mobile-shell.js:159`; links to `__KC_SHOP_URL__`, full
  page load) and "Sign out" (`DELETE /auth/session`, then `location.href = "/app/login"`) (`:203-209`).
- Opening pushes a history entry `{kcSheet:1}`; phone Back / `popstate`, Esc, the scrim, the close button, or swiping the top down more than
  90px close it (`:116-125`, `:182-187`, `:212-213`).

**Medusa tables as cards** (`cardTables()`, `:222-241`): every `#medusa main table` with ≥ 3 header cells (not `.kc-rows`, `.kc-orders`, or
inside `[data-kc-nocards]`) gets class `kc-cards`; each cell gets `data-label` = its column header; empty cells get `kc-empty` (hidden). The CSS
(`keencares.css:464-477`) turns each row into a two-column card with the label above the value. Applies to Medusa's Orders, Products,
Customers, Inventory, Settings lists.

### 1.5 Phone page rules (< 768px) every screen follows
From `keencares.css:378-559` and CLAUDE.md "How a phone screen must behave":
- Boxes are ≥ 16px font (no iOS zoom, `:245`), inputs/selects ≥ 44px, buttons ≥ 40px, checkboxes/switches get an invisible 11px hit area.
- `.kc-head` (PageHead): buttons drop under the title. `.kc-filters`: one sideways-scrolling row. A row with a `<select>` may wrap.
- **Tables as cards**: `table.kc-rows` + `td[data-label]` → two-column card, label above each value (`:414-422`).
- **Hero on phones** (`:489-497`): the green banner is reduced to its action row (no icon, title, text, glow). `[data-kc-dup]` actions are hidden.
  A hero with nothing else left collapses to nothing.
- **`[data-kc-fab]`**: the page's main action becomes a floating green pill (52px tall) bottom-right, 74px above the bottom; hidden while
  typing, during a step (`kc-flow`) and while a dialog/drawer is open; main gets 150px bottom padding (`:499-504`).
- **StatCards** become one short row; when they are tabs all fit on the screen, value above label, icon and hint hidden (`:506-513`, `visual.tsx:58`).
  Exactly four non-tab stat cards → 2×2 (`:547`).
- Side drawers start below the app bar (`:454-455`).
- `.kc-sticky-act`: an action bar that sticks 61px above the bottom (above the tab bar) while a long form scrolls (`:380-382`).
- `.kc-form`: full-width fields, choices share the width, 44/48px buttons (`:383-390`).
- No `autoFocus` on touch screens; quick-pick buttons before typing; `Key` hints hidden under 768px (`components/kc.tsx:121`).
- Light vibration (`navigator.vibrate`) on add, tab change and a finished sale.

### 1.6 Cashier restrictions
- **Server (the real rule)**, `backend/src/lib/roles.ts:44-87` `cashierGuard` on every `/admin/*`:
  - allowed: `^/admin/kc/(counter/(items|sales|returns|barcode|customer|closing|dues|held|offline|loyalty)|print)(/|$)` (any method);
  - allowed GET only: `/admin/(users/me|product-categories|stores|notifications|feature-flags)`;
  - GET `/admin/stores*` is answered with `metadata.kc_couriers`, `kc_meta`, `kc_rules` removed;
  - everything else → 403 `{type:"not_allowed", message:"This login can only use the counter. Ask the owner if you need more."}`;
  - a removed user's session → 401 "This login was removed. Ask the owner." Role lookup failure = cashier.
- **UI**: `html.kc-cashier` hides every sidebar group except Counter sale, the group names and the Settings link (`keencares.css:234-238`), hides the More button,
  disables the whole phone shell (cashiers get no tab bar), and the redirect script keeps them on `/app/counter` (§1.1).
- Inside the till, owner-only actions are hidden for cashiers: "It is a new product" on an unknown barcode (its `POST /admin/kc/products` is
  outside the till paths, so the server refuses it anyway), correcting a sale's payment and correcting the last closing (§2.2, §4.5). Those two
  corrections sit under till paths, so the path guard lets them through; their handlers check the role themselves and answer 403 to a cashier
  (`backend/src/api/admin/kc/counter/sales/[id]/route.ts:10`, `…/counter/closing/[id]/route.ts:10`). The cashier discount limit is read on the
  server from the login's role (`…/counter/sales/route.ts:8-12`).

### 1.7 Language (English / Bangla)
`lib/lang.tsx`: one language at a time for all shop screens.
- Stored on the store: `store.metadata.kc_lang` (`"bn"` or English). Read once via `GET /admin/stores?limit=1&fields=id,metadata`; cached in
  `localStorage["kc-lang"]` so the next visit shows the right language at once (`:9-27`).
- Saved by the owner on Shop settings > Language (`saveLang`, `:35-40`): re-reads the store and `POST /admin/stores/:id` with the **whole**
  metadata plus `kc_lang` (store metadata is replaced on update; never send part of it).
- `<T en bn>` renders `<span lang="bn">` for Bangla; `useT()` returns `(en, bn) => string` for placeholders/aria labels.
- The phone shell and side menu read `localStorage["kc-lang"]` directly. Medusa's own screens stay in Medusa's language setting.
- Status: the till is fully translated; other pages have headings and main actions translated, the rest English (CLAUDE.md).

### 1.8 Phone steps (`usePhoneStep`, `lib/phone-step.ts`)
`usePhoneStep(open, title, close)` — on a phone only, while `open`:
- pushes one history entry `{kcStep:true}` (unless the current entry already is one); a `popstate` calls `close()`;
- sets `window.__KC_BACK__ = () => history.back()` and `window.__KC_TITLE__ = title` (restored to the previous values on close), so the app
  bar shows the step's title and a back arrow and the tab bar steps aside (`kc-flow`);
- when the step closes from its own Save/Cancel, the leftover history entry is popped (after a tick, counting nested steps).
Used by: Banners, Popups, New purchase, Inventory's Add/Edit product, Categories' product panel (own implementation), Shop settings screens,
the till (own implementation for review and payment). Not used by the Add-product panel inside the till or a purchase.

### 1.9 Shared formatting and small helpers
- `taka(n)` (`lib/kc.ts:83-86`); `shortDay("YYYY-MM-DD")` → "3 Oct" (`:93`); `digitsOnly(v)` maps Bangla digits to ASCII and drops non-digits
  (`lib/digits.ts`); `handleFor(name, fallback)` makes a URL handle: NFKD, lower-case, `&`→space, non a-z0-9 → `-`, trimmed, ≤ 60 chars,
  fallback when empty (`lib/handle.ts`).
- `courierName(name)`: steadfast/pathao/carrybee → Steadfast/Pathao/CarryBee; a typed name stays; empty or `manual` → "our courier" (`lib/kc.ts:17`).
- `lazyPart` (`lib/lazy-page.ts`): code-split parts (blog editor, preview, live map).
- Unsaved typing on Shop settings screens: `useDraft(key)` / `useUnsaved()` (`lib/drafts.ts`) keep a draft in memory until Save or reload;
  cleared when the sign-in page is reached (checked every 300 ms).

---

## 2. The shop's own screens

Each screen: purpose · layout · controls · endpoints · messages · keys · phone. Toasts are Medusa UI `toast.success/error/warning/info`
(title + optional description; error description = the server's `message`).

### 2.1 Dashboard — `/app/dashboard` (`routes/dashboard/*`, owner)
**Purpose**: the owner's daily figures. **Data**: one call `GET /admin/kc/dashboard` (`page.tsx:21`), refetched every 60 s; type `Data` in
`types.ts:8-28` (today, yesterday, week, month, month_counter, days[14] `{date, online, counter, orders}`, today_split `{online, counter,
refunds}`, money `{drawer, cod_due{total,orders}, supplier_due, customer_due{total,customers}, expenses_month, stock_value, stock_units}`,
kpis.rates `{placed, confirmed, refused, delivered, returned, cancelled, confirmation_rate, delivery_rate, cancellation_rate}`, profit
`{today, week, month: {sales,cost,profit,margin,units,unknown_units,unknown_sales}, expenses, written_off, net, costed, best[], losing[]}`,
attention `{expired, expiring, out, not_selling, *_count, with_expiry}`, waiting `{to_confirm,to_ship,in_transit}`, support `{open,overdue}`,
reviews_pending, top_products, stock `{counted, out, low[]}`, setup `{without_cost}`, tax `{settings{on,name,rate,included}, this_month,
last_month}`).
Loading: skeleton (3 tiles + block). Error: "Could not load the dashboard" + Try again.

**Three layouts, same data** (`page.tsx:19-36`): ≥ 1280px **Bento** (`bento.tsx`), 768–1279px **List** (`list.tsx`), < 768px **Phone**
(`phone.tsx`). Motion (count-up of sales/profit `hooks.ts:20-38`, bars that grow) off under `prefers-reduced-motion`.
"This month" for the report box = Dhaka month (UTC+6) (`page.tsx:33`).

Figures and where each links (all layouts unless noted):
- **Sales today** (count-up) + chip "+৳X vs yesterday" / "−৳X" / "same as yesterday"; line "Website ৳ · counter ৳ · N orders".
- **14-day strip** (`bento-parts.tsx:29-53`): bars (today green, others lime), hover/focus shows "Thu 3 Oct · ৳X", default "Last 14 days".
- **Profit today** (solid green tile): "Profit today"/"Loss today", margin %, "৳sales sales − ৳cost cost" or "No sales of products with a cost
  price"; "Last 30 days" profit; "Net profit"/"Net loss" (30-day gross profit − expenses − write-offs); link Expenses. With no cost prices:
  "–", "Enter cost prices to see profit", link "Add cost prices" → `/stock`.
- **Cash in the shop now** → `/counter` ("Count it with Close the day").
- Money rows: COD money not received yet → `/cod-queue`; You owe suppliers → `/purchases` (alert if > 0); Customers owe you → `/counter`;
  Refunds today; Expenses this month → `/expenses`; Stock value (N pieces at cost) → `/stock`.
- **Sales per day** chart (`chart.tsx`): SVG stacked bars Website (green) + Counter (blue), y axis rounded to 1/2/5×10ⁿ, tooltip per day,
  legend, and a Chart/Table toggle (`Pills`); table columns Day, Website, Counter, Total, Orders (newest first). Note: "Value of orders placed
  each day, cancelled orders left out. Cash-on-delivery orders count on the day they are ordered." Axis labels use `short()` (`format.ts:1`):
  "৳1.2L" from 1 lakh (no decimal from 10 lakh), "৳12k" from 1,000, else "৳N". Dates as "3 Oct" / "Thu, 3 Oct" (`format.ts:2`).
- **Website orders, last 30 days**: Confirmation rate → `/cod-queue`; Delivery success rate → `/cod-queue?tab=in_transit` (alert < 80%);
  Cancellation rate → `/cod-queue?tab=cancelled` (alert > 20%); each with its counts note and a fill bar. Bento also: "Where sales come
  from" website/counter split bar with % (30 days).
- **Waiting for you** (badge grey 0 / orange / red): Orders to confirm, Orders to ship, Parcels with the courier (→ `/cod-queue`), Support
  tickets overdue (red) / open (→ `/support`), Reviews to approve (→ `/reviews`), Products out of stock (red, → `/stock?filter=out`).
- **Look at these first**: Expired, Expiring in 90 days, Out of stock (→ `/stock?filter=out`), Not selling. Bento shows counts; List shows
  `Watch` cards closed until tapped, then the first rows (photo, name, reason: "Oct 2026 · N pcs", "N days · N pcs", "N sold this month" /
  "none sold", "N in stock · ৳value"), "Showing X of N", "See all N" (`widgets.tsx:31-66`). Empty texts e.g. "No expiry dates entered yet.
  Add them on the Inventory page."
- **Tax** (only when tax is on): "<name> to pay, this month so far" (alert > 0; note credit or "collected − paid on purchases"),
  "<name> for last month" → `/tax`.
- "N of M products have no cost price yet, so their sales are left out of profit." + Add cost prices (when `setup.without_cost > 0`;
  `list.tsx:103`, `bento.tsx:186`, `phone.tsx:121`).
- List-layout notes: Customers owe you "N customers bought on credit · collect at the till (Dues)" or "Nobody bought on credit" (`list.tsx:73`);
  Refunds today "Returns at the counter · sales ৳X up/down on yesterday" or "sales same as yesterday" (`list.tsx:75`); Expiring rows "N days ·
  N pcs" (`list.tsx:56`).
- **Best sellers, last 30 days** (photo, name, "N sold", value; phone: first 5). **Running low** (→ `/products/:id`, badge "N left";
  "No product has a stock count yet…" / "Nothing is running low."). **Profit by product, last 30 days** (only when costed; best then losing,
  "Loss ৳X" red badge; note about unknown-cost units).
- Last 30 days (List): Sales (N orders · X% at the counter · last 7 days ৳), Profit, Net profit (note "profit − expenses − written off") or
  Average order.
- **Add expense** button → `/expenses?add=1`.
- **Month report**: `<input type=month>` (default this month, max this month, required) + "Excel"/"Download Excel" → opens
  `GET /admin/kc/report?month=YYYY-MM` in a new tab; "CSV" → `…&format=csv`. Phone: folded in a `<details>` "Month report (Excel or CSV)".
- Phone extra: "Needs you" swipe row of only the counts above zero (To confirm, To ship, Support overdue, Out of stock, Expired, Expiring
  soon, Reviews to approve), or "Nothing is waiting. All clear."; three rate cards (Confirmed/Delivered/Cancelled).
- e2e: `e2e/tests/admin/dashboard.spec.ts` reads tiles as label / figure / note `<p>` order (keep that structure).

### 2.2 Counter sale (the till) — `/app/counter` (`routes/counter/*`, owner + cashier)
**Purpose**: ring up walk-in customers: add products, take payment, done; returns, credit (dues), held sales, close the day.
Three steps shown as a numbered list "Products · Payment · Done" (`page.tsx:398-406`, `types.ts:24`).

**Data**
- `GET /admin/kc/counter/sales` → `Summary` (`types.ts:10`): `{tax{on,name,included}, count, total, by_payment{cash,bkash,card}, refunds{…},
  credit, discount_max (cashier % limit or null), recent[] {id, display_id, created_at, total, payment, parts, transaction_id, phone}}`; every 60 s.
- Categories: `sdk.admin.productCategory.list({limit:100, fields:"id,name,rank,parent_category_id"})` → top-level ones become tabs.
- Product grid: `GET /admin/kc/counter/items` with `{category_id, offset, limit:40}` or `{q}` (search) or `{ids: "v1,v2"}` (Recent) →
  `{items: Item[], count?, more?}`; `Item = {variant_id, product_id, title, variant_title, sku, barcode, thumbnail, price, was, available
  (null = not counted), tax_rate?}`. Search answers at most 8 with `more: true` → "Showing the first 8 products. Type more of the name to
  narrow the list." A lookup by code answers `{exact, items}`.
- Held sales: `GET /admin/kc/counter/held` → `{held: Held[]}` every 30 s; `POST /admin/kc/counter/held` body `{lines, phone, discount,
  promo}`; `DELETE /admin/kc/counter/held/:id`. On first visit, sales held in old `localStorage["kc-held-sales"]` are POSTed and the key removed.

**Toolbar** (`toolbar.tsx`): title "Counter sale" (computers); buttons Return (F4), Dues, sound bell (toggle, `aria-pressed`, plays a beep when
turned on; `localStorage["kc-till-sound"]`), Close the day (F10). Day totals as a `<dl>`: Today "৳total · N sales", Cash, bKash, Card (tinted
green/purple/blue), "Sold on credit" (orange, if any), "Refunds, already taken off" (red, if any). **Phone**: Return/Dues/Close the day and the
totals are behind a "⋯" button (`aria-expanded`).

**Scan box** (form): placeholder "Scan a product or a receipt, or type a name and press Enter". Not auto-focused on touch screens.
- Enter with text: if it matches `^KC-?\d{1,9}$` (receipt) → opens Return for that code; else `GET /admin/kc/counter/items?q=text`:
  exactly one exact match → added to the sale (search shows that product); no result and looks like a barcode (`^\d{8,14}$`) → error sound and
  the "unknown barcode" panel; otherwise a name search ("Results for "x"").
- Enter with empty box and items in the sale → Take payment. Arrow Down → first tile. Typing anywhere goes to the box.
- "Clear" (while searching), "Scan" (camera, only inside the phone app, §4), "Connect scanner"/"Scanner" (Web Serial, only where supported) or
  a "Scanner connected" status.
- **Unknown barcode panel**: "No product has barcode X yet" / "Tap the product it belongs to. The barcode is saved, so the next scan finds
  it." Buttons: "It is a new product" (owner only → opens Add product with the barcode, §4.3), "Forget this barcode". While open, tapping a
  tile calls `POST /admin/kc/counter/barcode {variant_id, barcode}` → toast "Barcode saved — Scanning X now finds <product>." and adds it.
- Category tabs: All, Recent (only if any; last 12 variants sold on this computer, `localStorage["kc-recent-items"]`), then top-level
  categories. Photos / List switch (`localStorage["kc-counter-view"]`; default list under 640px wide). Pager (40 per page) under the grid
  except while searching or on Recent.

**Product tiles** (`product-grid.tsx`): photo in a pale tint well (auto-zoomed to the product's bounding box, `photo.tsx`), name ·
variant, price, stock pill (Not counted / N in stock green / "Only N left" amber at ≤ 5 / Out of stock red), "×N" when already in the sale.
Out-of-stock tiles are disabled. Arrow keys move between tiles (row length measured), Enter adds. Empty: "No product found" (+ spelling hint)
or "No products in this category". Error: LoadError + Try again.
**Adding** (`page.tsx:93-106`): out of stock → error sound + toast "Out of stock"; never above `available` → "Only N in stock"; else vibrate,
beep, +1 (new line or quantity+1), Recent updated.

**Sale lines** (`sale-lines.tsx`): photo, name, "৳X each" (step 1) or "N × ৳X", line total, − (trash at 1) / quantity / + (disabled at
stock). "· all N in stock" warning. Empty: "No items yet — Tap a product or scan a barcode." `+`/`-` keys change the last line.
**Total box** (`sale-total.tsx`): items count, total, "Take payment" (Enter); "Hold this sale" (puts it on the server, clears the till),
"Cancel this sale" (clears lines). Held list: "On hold · 14:05 · N items · ৳X" with "Take back" (the current sale, if any, is held in its
place; then `DELETE …/held/:id`) and a bin (delete).

**Payment step** (`payment-step.tsx`), opened with its own history entry (Back = products):
- "To pay" (with struck total − discount, and "includes VAT ৳X" or "+ VAT ৳X") and the big payable.
- Discount (whole taka, optional): number box + "5%" / "10%" shortcut buttons (only those ≤ the cashier limit) + Remove. Valid: whole, ≥ 0,
  ≤ max (`limit === null ? total : floor(total*limit/100)`). Errors: "This login can give up to X% (৳Y). Ask the owner for more." or "Whole
  taka, and not more than ৳total."
- Loyalty: when the phone is valid and the customer has a redeemable balance: button "Use N points: ৳X off" → `POST
  /admin/kc/counter/loyalty {phone}` → `{code, points, taka}`; toast "N points used: ৳X off — Code KCL-…. The points are spent now." The
  voucher comes off like a discount (`promo_code` sent); line "Points −৳X · CODE · spent, cannot be undone here".
- Payment method radios: Cash (F7), bKash (F8), Card (F9), Credit (no key); each tinted (green/purple/blue/orange).
- **Cash**: phone-only one-tap "Exact ৳X · done" (sells at once; hidden once an amount is typed); "Cash received" box (auto-focus on
  non-touch); quick amounts: exact, next 100/500/1000 (max 4); "Change to give ৳X" or "Still to pay ৳X". When cash is short: "The rest by"
  bKash / Card / Credit (the sale is split, `also: {method, amount: short}`); with bKash a TrxID box.
- **bKash**: "bKash transaction ID" — upper-cased, A–Z0–9 only, max 12, valid `^[A-Z0-9]{8,12}$`; note "Each ID can pay for one sale only."
- **Credit**: "No money now: the whole ৳X goes on credit under the customer's number below. Collect it later from Dues."
- **Card**: "Check the card payment of ৳X has gone through before you confirm."
- Customer's mobile number (optional; required for credit): numeric, Bangla digits converted, max 11, valid `^01[3-9]\d{8}$`. When valid:
  `GET /admin/kc/counter/customer?phone=` → `{name, orders, customer_id, due?, loyalty?{points, value, min_redeem}}`; hint lines: empty →
  "The number is the customer's ID. Leave it empty for a walk-in sale."; invalid → "A mobile number has 11 digits and starts with 01.";
  "Returning customer: Name · N earlier orders" / "Has an account: Name · first order" / "New customer. This sale will be saved under this
  number."; "Already owes ৳X"; "Loyalty points N ≈ ৳X" or "(a voucher starts at N points)".
- Tax shown/added client-side the same way as the server: per line on the discounted price; included → `net*rate/(100+rate)`, else
  `net*rate/100`, rounded to paisa (`page.tsx:163-170`).
- Buttons: Back (Esc), "Confirm payment" (Enter) / "Saving the sale". **Blocked** when: saving, discount invalid, cash short without a
  "rest" choice, bKash used without a valid TrxID, a phone typed but invalid, credit without a valid phone (`page.tsx:279`).
- **Sell**: `POST /admin/kc/counter/sales` body `{items:[{variant_id, quantity}], payment, also|null, phone|null, transaction_id (when bKash
  used), discount|null, promo_code|null, sale_key}` → `{order_id, display_id?, total, parts?, warning?}`. `sale_key` is a UUID kept while the
  body is unchanged, so a repeated Confirm returns the same sale (`page.tsx:197-209`). Error: error sound + toast "Sale not completed".
- **Done step** (`done-step.tsx`): "Sale complete", "Receipt KC-209 · ৳X · Cash (+ split parts) · ৳X discount", "TrxID …", big "Change to
  give ৳X" when > 0, server warning text; buttons "Next customer" (Enter, auto-focused), "Print receipt" (P) → `openPrint("receipt",[order_id])`,
  "Made a mistake? Undo this sale" → opens Return for `KC<display_id>`. Success plays the "sale" sound and vibrates [18,40,18].

**Keyboard** (`page.tsx:281-314`; ignored while a drawer or a correction is open): F2 next step (take payment → confirm → next customer);
Enter as above; Esc back one step / clear search; `+`/`=`/`-` last line ±1; F7/F8/F9 cash/bKash/card (payment step); F4 return; F10 close
the day; P print (done step). Avoid F1, F3, F5, F6, F11, F12.

**Serial scanner** while on the till: a receipt code opens Return; during payment/done → toast "Finish this sale first — Scanned X".

**Today's counter sales** list (`todays-sales.tsx`): #number (→ `/orders/:id`), time, payment badge (orange when credit), "TrxID … · phone",
total, Return (opens Return for `KC<n>`), Receipt (print). **Owner only**: a sale paid one way (not credit, not split) has a ✎ badge to change
the method: radios Cash/bKash/Card, TrxID box for bKash (`^[A-Z0-9]{8,12}$`), Save → `POST /admin/kc/counter/sales/:id {payment,
transaction_id}` → "KC-n is now bKash"; error "Not changed"; Esc cancels.

**Phone (< 768px)** — three screens, each with a history entry so Back goes up one level (`page.tsx:227-261`):
products with a **pay bar** (`pay-bar.tsx`, class `kc-pay-bar`, hidden ≥ 1024px): "৳total / N items · Review" (opens the **Bag** screen; on
768–1023px it scrolls to the sale) and "Pay →"; the **Bag** (the sale section, title "Bag"; closes itself when emptied); **Payment** (title
"Payment"; Back returns to the bag if it was open) and **Done** (title "Sale complete"; Back = next customer). The page sets
`__KC_BACK__/__KC_TITLE__`. The till hides the product section during payment on screens < 1024px (`max-lg:hidden`); on ≥ 1024px it is a
two-column layout (products | 380px sticky sale).

Drawers opened from the till: Add product (§4.3, with barcode), Close the day (§4.5), Dues (§4.6), Return (§4.7).

### 2.3 Inventory — `/app/stock` (`routes/stock/page.tsx`, owner)
**Purpose**: one screen for every product's stock count, cost price, selling price, old price, expiry, write-offs and barcode labels.
Replaces Medusa's Inventory in the menu (Medusa's is linked as "Advanced settings" → `/app/inventory`, hidden on phones).

**Header**: Hero "Inventory — Stock, cost and selling price of every product, on one screen." + **Add product** (`data-kc-fab`) → Add product
drawer with `checklist` (§4.3, §4.4).
**Status tabs** = four StatCards (`role=tab`): All products (green, "products in the shop"), Running low (orange, "5 or fewer left"), Out of
stock (red, "cannot be sold"), No quantity yet (purple, "count them to track"), each showing its count. Initial tab from `?filter=` (the
dashboard links `?filter=out`). Phone: 2-column grid of the cards. Callout (computers only): "Type a number and press Enter: it saves and moves
to the next product…".
**Toolbar**: search "Scan a barcode, or type a name" (auto-focus on non-touch; Enter on something that looks scanned — `^[0-9A-Za-z-]{6,}$`
with ≥ 4 digits — marks it as a scan); camera Scan (app only); "Connect scanner" (Web Serial; computers); "Written off · ৳loss" toggle (only
if there are write-offs) and "Advanced settings" link. Filters row (`kc-filters`): `Pick` Any category (from `GET
/admin/product-categories?limit=200&fields=id,name&order=name`, cached 5 min), `Pick` "Missing something?" (No cost price `cost`, No barcode
`barcode`, No expiry date `expiry`, Page details missing `page`), Clear filters.
**List**: `GET /admin/kc/stock?status=low|out|uncounted&q=&category=&missing=&offset=&limit=50` → `{items: Row[], count, counts{all,in,low,
out,uncounted}}`; `Row = {variant_id, product_id, title, variant_title, sku, barcode, thumbnail, page_done, page_total, status, stocked,
reserved, available, cost, price, was, expiry, batches[{expiry, quantity}]}`. Pager 50/page. Table `kc-rows kc-stock`, columns:
1. **Product**: photo; the name (button with pencil, "Edit the name, photo, category or barcode") opens the Edit product drawer;
   "+ Add expiry" link or a month box labelled Expiry / "Expired" (red) / "Expires in N days" (orange ≤ 90) — change saves at once via
   `POST /admin/kc/counter/expiry {product_id, expiry: "YYYY-MM"|null}` ("Expiry date saved/removed"); "Page N/9 · fill in" link →
   `/app/products/:id` when details are missing; batch line "N pcs until MM/YYYY · N pcs expired MM/YYYY" when several dates are on the shelf.
2. **Quantity in stock**: − / number / + ; saves on Enter, blur or ± : `POST /admin/kc/counter/stock {variant_id, quantity}` (whole ≥ 0, else
   toast "Enter a whole number, 0 or more" and revert); spinner then a tick for 2 s; error "Quantity not saved". Enter moves to the same box
   of the next row (`data-col`).
3. **Cost price (৳)**: any number ≥ 0, empty clears → `POST /admin/kc/counter/cost {variant_id, cost|null}`; error "Cost price not saved";
   under it "Profit ৳X · N%" or red badge "Loss ৳X" from the boxes' current values.
4. **Selling price (৳)**: whole ≥ 1 → `POST /admin/kc/counter/price {variant_id, price}` ("The selling price is whole taka, 1 or more").
   When the product has an old price higher than the price, a second box "Old price" → `POST /admin/kc/counter/price {variant_id, was}`
   (whole, must be > price; "Old price saved").
5. **Status**: badge In stock / Running low / Out of stock / No quantity yet; "N of these already ordered" when reserved; actions:
   - **Write off** (disabled when no stock): inline form How many (1…stocked) + Why (Damaged `damaged`, Expired `expired`, Lost / missing
     `lost`, Used in the shop `own_use`, Other `other`); live "Loss ৳X" or "Comes off stock and off profit"; → `POST /admin/kc/writeoffs
     {variant_id, quantity, reason}` → `{writeoff:{loss}}` → "N written off — <title> · loss ৳X". Esc cancels.
   - **Labels**: How many (1–500, default the stock count), size 38×25 mm / 50×30 mm (remembered `localStorage["kc-label-size"]`), note
     "Barcode X" or "Gets its own shop barcode"; Print opens `GET /admin/kc/print/barcodes?variant_id=&count=&size=&auto=1` in a new tab and
     refreshes 1.5 s later (a barcode may have been assigned).
**Written-off panel**: `GET /admin/kc/writeoffs` → `{items[{id, title, quantity, cost, reason, day}], loss}` (last 30 days): day, "N ×
title", reason, value, **Undo** → `DELETE /admin/kc/writeoffs/:id` → "Undone. The pieces are back on the shelf."
**Scan flow**: a serial scan or scanned Enter searches; when nothing has that barcode a confirmation prompt "New product detected — No product in
your inventory has the barcode X. Add it as a new product now?" (Add new product / Not now) opens Add product with the barcode. Empty state for
a scanned search: "No product has the barcode X" + "Add this product".
Other empty states: "No product matches that search", "Every product has a quantity", "Nothing is out of stock", "Nothing is running low",
"No products yet". A row selling below cost opens its extra cells by itself; filter "No cost price" opens every row.
**Phone**: each row is a card showing name, the quantity stepper and the selling price; a "Cost, labels ▾" / "Less ▴" button
(`kc-row-more`) opens cost price, old price, write-off and labels (`keencares.css:529-544`). Add product is a floating pill.
After any save: invalidates stock, till items and dashboard.

### 2.4 Purchases — `/app/purchases` (`routes/purchases/page.tsx`, owner)
**Purpose**: stock bought from suppliers; who the shop owes; what to buy next.
**Header**: Hero "Purchases" + **New purchase** (F2, `data-kc-fab`). StatCards: Bought this month (in the chosen month), You owe suppliers
(orange when > 0), What to buy (red when > 0; "products out or running low").
**Data**: `GET /admin/kc/purchases?month=YYYY-MM` → `{month, purchases[]{id, supplier, bought_on, invoice_no, items[{title, quantity, cost}],
total, paid, note, tax}, total, suppliers[], dues[{supplier, due}]}`; `GET /admin/kc/purchases/reorder` → `{count, groups[{supplier,
items[{variant_id, title, available, sold_30, suggest, last_cost}]}]}`.
**You owe suppliers** card: one row per supplier (avatar, name, due) with **Pay** → amount box (whole 1…due) + Save / "Pay all ৳X" / Cancel →
`POST /admin/kc/purchases/pay-supplier {supplier, amount}` (taken off the oldest unpaid purchases first) → "৳X paid to <supplier> — You still owe
৳Y. / Nothing more is owed."
**What to buy** (folded; "Show/Hide"): per last supplier ("Never bought through Purchases" when none): rows title, "none left"/"N left", "N
sold in 30 days", "last ৳cost", "buy N"; **Copy list** copies "Supplier\nN × title…" to the clipboard ("List copied — Paste it into a message to
the supplier.").
**List of purchases**: month box "Bought in" (max this month), `Pick` Any supplier, `Pick` "Paid or not" (Still owed only), Clear filters
(client-side). Row: avatar, supplier + date badge + "· invoice X", "N × title, …", note, total, badge Paid / "Owe ৳X", pencil (edit details),
bin (delete). Empty "Nothing bought in this month — When a delivery arrives, press New purchase." + button.
- **Edit details** inline: Supplier (max 120), Day it arrived (date ≤ today), Their invoice number (60), Note (200), VAT/GST on their invoice
  (৳ ≥ 0) → `POST /admin/kc/purchases/:id {supplier, bought_on, invoice_no|null, note|null, tax|null}` ("Purchase corrected"). Note: products and
  amounts of a saved purchase cannot be changed; delete and re-enter.
- **Delete**: confirm "Delete this purchase? — <supplier> · ৳X on <day>. Its quantities come back off your stock. Use this only for a purchase
  entered by mistake." (Delete / Keep) → `DELETE /admin/kc/purchases/:id` → `{pieces}` → "Purchase deleted — N pieces were taken back off your
  stock. Check the cost prices on Inventory."
**New purchase** = full-screen modal (`FocusModal`), a phone step titled "New purchase"; three numbered questions:
1. **Who did you buy from?** chips of known suppliers + box "Or type a new supplier's name" (max 120; Enter jumps to the product search).
2. **What did you buy?** search "Scan the barcode, or type the product's name" (≥ 2 chars → `GET /admin/kc/counter/items?q=`; a serial scan
   fills it; one exact match is added at once; Enter adds the first result; up to 12 results; none → "No product found" + **Add as a new
   product** (opens Add product with the text as barcode when it looks like one; the new product is put on the purchase)). Adding a product
   already on the list jumps to its quantity. On add, `GET /admin/kc/purchases/facts?variant_id=` → `{stocked, cost}` fills "N in stock now" /
   "Not counted yet" and pre-fills the cost. Line columns: Product (with "৳X profit each" or "costs ৳X more than it sells for"), How many
   (whole ≥ 1), Cost each (৳ ≥ 0), Sell at (৳ whole ≥ 1, pre-filled with the current price), Expiry on pack (month), Total, remove. Enter walks
   the boxes and returns to the search at the end. Total under the lines.
3. **How much have you paid?** radios All of it ("৳X paid, nothing owed") / Nothing yet ("You will owe ৳X") / Part of it (amount box, whole 0…total,
   "You will owe ৳Y", "That is more than the total.").
- "Dated today." + link "Another day, an invoice number, the VAT on their invoice, or a note" → Day it arrived, Their invoice number, VAT/GST (৳),
  Note.
- Footer: the first missing thing ("Say who you bought from", "Add what you bought", "Fill in the quantity, cost and selling price of every
  product", "Check the amount you paid") or "N products · N pieces · ৳X"; Cancel; **Save purchase** (F2) → `POST /admin/kc/purchases {supplier,
  bought_on, invoice_no|null, paid, note|null, tax|null, items[{variant_id, quantity, cost, price (only if changed, else null),
  expiry|null}]}` → "Purchase saved — N pieces added to stock. You owe <supplier> ৳X." and the list jumps to that month.
Saving adds the quantities to stock and averages the cost price (server). Keyboard: F2 opens / saves.

### 2.5 Order desk — `/app/cod-queue` (`routes/cod-queue/page.tsx`, owner)
**Purpose**: work website orders through confirm → ship → courier → returned/cancelled. Phone tab "Orders".
**Data**: `GET /admin/kc/cod-queue` (every 60 s) → `{couriers{steadfast?,pathao?,carrybee?: bool (offered & ready)}, to_confirm[], to_ship[],
in_transit[], returned[], cancelled[]}` of `QueueRow {id, display_id, created_at, name, phone, city, total, items[] (titles), address,
confirmation, payment ("cod"|…), source ("web"|"app"|null), courier{name, consignment_id, tracking_code, tracking_url, status, courier_status,
booked_at}|null, restocked?}` (`lib/kc.ts:49-75`). The lists are decided by the server's `DESK_LISTS`.
**Header**: Hero "Order desk — Confirm Cash-on-Delivery orders and hand them to the courier." + "Check courier updates" (`data-kc-dup`; phone has
a refresh icon button) → `POST /admin/kc/courier-sync` → `{changed}` → "N order(s) updated" / "No courier changes" / error "Could not reach the
courier".
**Five stage tabs** (StatCards with counts; initial from `?tab=`; phone scrolls them in one row): To confirm (orange, "waiting for a call"), To
ship (blue, "ready to pack"), With courier (purple, "on the way"), Returned (red, "came back"), Cancelled (red, "last 30 days"). A Callout gives
the tab's help (computers only), e.g. To confirm "Call these customers, or wait for them to tap the SMS link."; With courier "Status is checked
every 30 minutes."; Returned explains Goods are back / Delivered by hand.
**Print bar**: "Select orders to print" / "N selected" + Labels, Packing slips, Invoices → `openPrint("label"|"slip"|"invoice", ids)`
(§6). On a phone the bar and the select-all header appear only once something is ticked (`.kc-picking`).
**Search** "Order number, name, phone or city": `581`, `#581`, `KC-581` is an exact order number and switches to the tab that holds it;
otherwise matches `#n`, name, phone, city, item titles. **Filters** (folded behind an icon on phones): Anywhere / Inside Dhaka (`city ===
"Dhaka City"`) / Outside Dhaka; Any payment / Cash on delivery / Already paid; Clear filters. All client-side; 25 per page (Pager).
**Table** `kc-orders`: select, Order (`#n` → `/app/orders/:id`), Customer (avatar, name · address, city, the items line), Phone (`tel:`),
Total, Payment badge (COD orange / Paid green; on phones a red "Cancelled" badge in the Cancelled tab), Source (Website blue / App purple /
"–"), Placed (date + waiting badge: grey < 6 h, orange ≥ 6 h, red ≥ 24 h; hidden on phones) or Courier ("<courier> · <status>") on
With courier/Returned, then a tab-specific action column:
- **To confirm — "After the call"**: Confirm → `POST /admin/kc/orders/:id/confirmation {decision:"confirmed"}` → "#n confirmed. The customer got
  an SMS."; Cancel → prompt "Cancel order #n? — <name> · ৳X. The customer is told by SMS. This cannot be undone." (Cancel the order / Keep
  it) → same endpoint with `"cancelled"`. The row shows "Confirmed ✓"/"Cancelled" for 1.5 s, then the list refreshes.
- **To ship — "Hand to courier"**: one button per ready courier (first primary) → `POST /admin/kc/orders/:id/courier {courier}` → "#n booked
  with <Courier> — Tracking X. The customer got an SMS."; error "Courier not booked". None ready → link "No courier is connected yet: set one
  up" → `/app/couriers` (a full-width block on phones).
- **Returned — "The goods"**: "Goods are back" → prompt "#n: is the parcel back? — Its pieces are added to stock. Press No if you already
  counted them in on Inventory." → `POST /admin/kc/orders/:id/restock` → `{display_id, pieces, uncounted?, failed?, short?}` → "#n: N pieces
  back in stock" (+ not counted / could not add notes); when restocked: badge "Back in stock" + Undo → `DELETE /admin/kc/orders/:id/restock`.
Empty: "All caught up" + the tab's empty sentence, or "No order matches that search".
**Phone**: each order is a compact card (number + total, customer one line, phone, payment, time, buttons 44px) (`keencares.css:424-526`).
e2e: `e2e/tests/admin/order-desk.spec.ts`, page object `e2e/pages/admin-order.page.ts`.

### 2.6 Courier settings — `/app/couriers` (`routes/couriers/page.tsx`, owner)
**Purpose**: per offered courier (server decides the list; default CarryBee only): is it working, its keys, instant delivery updates (webhook).
**Data**: `GET /admin/kc/couriers` → `{couriers: {<courier>: {on, ready, saved, fields: {<key>: {secret, source: "saved"|"env"|"none", value?
(plain fields only), env_value?}}}}}`. Hero "Courier settings — Is your courier working? Its keys and delivery updates are here."
Per courier, three blocks inside one form (Enter walks the boxes, last Enter submits):
1. **How it stands** (big icon + title + sentence, `role=status`): from `POST /admin/kc/couriers/check {courier}` → `{ok, message?, balance?,
   no_store_id?, store_problem?, stores?[{id,name}]}` (on open when ready, after every save; cached 5 min). States (`standOf`, `:158-176`):
   not set up (orange, "Enter the keys below and press “Save and test”."), Checking…, switched off (grey), has a problem (red: "Could not reach
   X…" when the message looks like a network error, else "X did not accept the keys: <msg>…"), Almost ready (keys work but Store ID empty or
   wrong; lists "Your stores: name = id"), working (green, "Send parcels from the Order desk. Balance ৳X."), "Keys are saved — Press Test
   again". Buttons (when ready): **Test again** (when on), **Switch off** (prompt "Switch X off? — No parcel can be booked…") / **Switch on**;
   disabled while boxes are dirty. On/off sends `POST /admin/kc/couriers {courier, on, values: <saved plain values>}`.
2. **Keys** fold (opens itself when attention is needed; "Change"/"Close"; summary "Sandbox (testing)/Real parcels · Store N"): where to find the
   keys; CarryBee "Which CarryBee" toggle Real parcels / Sandbox (testing) (field `sandbox` "true"/"false"); boxes:
   Steadfast `api_key`*, `secret_key`*; Pathao `client_id`*, `client_secret`*, `username`* (login e-mail), `password`*, `store_id`*;
   CarryBee `client_id`*, `client_secret`*, `client_context`*, `store_id`* (* needed). Each box shows a tag Saved here / From the server's .env
   file / Needed / Not set. A saved secret shows as dots + **Change** (never sent back; Cancel restores); plain fields show the env value as
   placeholder. "Advanced" (open when a base_url is saved): **API address** `base_url` ("Leave empty for the usual one") and **Remove saved
   keys** (prompt) → `POST /admin/kc/couriers {courier, on, clear: true}` → "X is back on the server's settings". **Save and test** (Enter;
   sticky bar on phones `kc-sticky-act`) → `POST /admin/kc/couriers {courier, on: (ready ? on : true), values}` → returns the new Data; toast
   "X saved". An empty secret box keeps what is saved.
3. **Instant delivery updates** fold (Steadfast and CarryBee only, once keys exist; "Set up"/"Change"/"Close"; opens itself on a computer when
   CarryBee has none): Steps — (1) copy the webhook address `<API origin>/hooks/<courier>` (read-only box + Copy; orange warning on
   localhost "This is a test computer…"); (2) password box (`webhook_token` for Steadfast, `webhook_secret` for CarryBee) with **Make and copy**
   (32 hex chars from `crypto.getRandomValues`, copied to the clipboard) and "Copy again"; (3) CarryBee only: `webhook_reply` "Value CarryBee asks
   you to send back". Save → same POST.
Each panel remounts after a save so secret boxes start empty again.

### 2.7 Discount codes — `/app/discounts` (`routes/discounts/page.tsx`, owner)
**Purpose**: a short front for codes (Medusa promotions) plus Automatic sales (price lists). Medusa's Promotions screens stay reachable as
"More options" → `/app/promotions`.
**Codes**: list `GET /admin/promotions?limit=100&order=-created_at&fields=id,code,status,is_automatic,*application_method`.
- Add form (`kc-form`): **Code** (max 30; cleaned to upper case `A–Z 0–9 -`; ≥ 3 chars; must not exist), **Takes off** number (whole ≥ 1;
  % ≤ 90) + radio "% off" / "৳ off"; **Add code** → `POST /admin/promotions {code, type:"standard", status:"active", is_automatic:false,
  is_tax_inclusive:true, application_method:{type:"percentage"|"fixed", target_type:"items", allocation:"across", value, currency_code:"bdt"}}` →
  "Code X is live — N% off the products in the bag."; errors in plain words ("The code needs at least 3 letters or numbers", "This code
  already exists", "Type how much it takes off", "A discount of more than 90% is not allowed here").
- Row: code, badge "10% off"/"৳100 off" (+ "applied without a code" for automatic ones), pencil (inline edit amount + kind → `POST
  /admin/promotions/:id {is_tax_inclusive:true, application_method:{type, value, currency_code:"bdt"}}` → "Code changed — New orders use the new
  amount…"; Esc cancels), On/Off badge + switch (`POST /admin/promotions/:id {status:"active"|"inactive"}`), bin (prompt "Delete the code X? —
  Customers can no longer use it…" → `DELETE /admin/promotions/:id`). Empty "No discount codes yet".
**Automatic sales** (`AutoSales`, `:158-303`): `GET /admin/kc/sales` → `{sales[{id, name, kind, amount, scope (all|category|products), ids[],
starts_at, ends_at, on, status (off|scheduled|live|ended), products (count), product_titles[]}]}`.
- Form: **Name** (max 80, required), **Takes off** (whole ≥ 1, % ≤ 90, % / ৳), **Which products** radios Whole shop / One category (Pick from
  `GET /admin/product-categories?limit=200&fields=id,name&order=name`) / Chosen products (search `GET
  /admin/products?q=&limit=8&fields=id,title`, Enter adds the first, chips with ×), **Starts (empty: now)** and **Ends (empty: never)**
  (`datetime-local`, local → ISO UTC; ends must be after starts). **Start sale** / **Save changes** → `POST /admin/kc/sales` or `/admin/kc/sales/:id`
  `{name, kind, amount, scope, ids, starts_at, ends_at}` → "X saved — N products get the sale price."; Cancel/Esc while editing.
- Row: name, "10% off" badge + where (whole shop / category name / product titles), "N products · from … · until …", status badge (Live green,
  Starts later orange, Ended red, Off grey), **Refresh prices** → `POST /admin/kc/sales/:id/refresh` ("Prices refreshed — N products, from
  today's prices."), pencil (loads the form), switch (`POST /admin/kc/sales/:id {on}`), bin (prompt "Delete X? — Prices go back to normal at
  once…" → `DELETE /admin/kc/sales/:id`).
**Phone**: two tabs (`Pills`) Codes / Automatic sales; each add form hidden behind "New code" / "New sale"; a row is two lines (name + switch,
then amount with change/delete at 44px).

### 2.8 Tax — `/app/tax` (`routes/tax/page.tsx`, owner)
**Data**: `GET /admin/kc/tax` → `{settings{on, country, name, rate, included, number}, report{this_month, last_month: {month, orders, sales,
collected, paid, to_pay, credit}}}`; `GET /admin/kc/tax/products` → `{products[{product_id, title, thumbnail, rate}]}`.
Hero "Tax — VAT, GST or sales tax. Answer two questions once; receipts, the till, the website and the dashboard follow."
- **Off**: "Does your shop charge VAT or tax?" two cards: "No" (current, inert) and **Yes, set it up** (fills country bd/VAT/15).
- **On, not editing**: one line "VAT 15%" + "Already inside your prices…" or "Added on top…" + "· No. <number>", **Change**.
- **Editing form** (Esc cancels): Step 1 "How much is it?" rate box (0 < rate ≤ 50, decimals) + "Usual rate in" country select that fills name/
  rate/included (Bangladesh VAT 15 incl. "BIN"; Saudi Arabia VAT 15 "VAT number"; UAE VAT 5 "TRN"; India GST 18 "GSTIN"; Pakistan Sales tax
  18 "STRN"; Malaysia SST 10; Singapore GST 9; Another country VAT 0 "Tax number"); Step 2 "Is it already inside your prices?" radios "Yes, it is
  inside the price" / "No, add it on top", each with a worked ৳115 example; folded "Name on receipts (max 20) and your registration number
  (max 40, label from the country)". Errors: "Type the rate", "A rate above 50% is not allowed here", "Give the tax a name". **Save** →
  `POST /admin/kc/tax {on:true, country, name (default "VAT"), rate, included, number}` → "VAT 15% is on — Prices stay the same…/The tax is now
  added on top…"; **Switch tax off** (danger prompt "Stop charging tax?…") → same POST with `on:false, rate:0` → "The shop charges no tax".
- **When on**: StatCards "<name> to pay for <Month> so far" (or credit), Collected from customers, Paid on purchases; folded "Show the working,
  and last month" (per month: Sales (N orders), collected, − paid on purchases, to pay / credit to carry forward) + note for the accountant.
- **Products with a different rate** (folded; count or "none: everything is 15%"): search (`GET /admin/kc/counter/items?q=`, ≥ 2 chars, up to
  12) — clicking a product sets it to 0% → `POST /admin/kc/tax/products {product_id, rate: 0}`; each listed product has a rate box (0–50, saves on
  Enter/blur, "% · no VAT" at 0) and a bin (`rate: null` = back to the shop's rate). **Whole category**: chips of top-level categories
  (`productCategory.list({limit:100, fields:"id,name,parent_category_id"})`) → rate box + "Apply to every product in it" (confirm) / "Back to the
  shop's rate" → `POST /admin/kc/tax/category {category_id, rate|null}` → `{products}` → "N products now at X%" ("Working through the
  products. This can take a minute.").

### 2.9 Reminders (CRM) — `/app/reminders` (`routes/reminders/page.tsx`, owner)
**Purpose**: who is about to run out of a product, reminding them, follow-ups, all customers.
**Header**: Hero "Reminders" with a search box (auto-focus; "Mobile number, name or product", or "Search a product" on the lasts tab). A strip:
badge "AUTO SMS · N DAYS BEFORE" / "AUTO SMS OFF", **Settings**, **How long products last · N** (N = products missing the value).
**Tabs** = four StatCards: Remind now (red when > 0, "about to run out"), Reminded ("waiting to buy again"), Later ("still have plenty"),
All customers ("everyone who bought"), plus the "How long products last" view. Callout "N of M reminded customers bought again (last 90 days)."
**List**: `GET /admin/kc/crm?tab=now|reminded|later|customers&q=&where=&sort=&offset=&limit=50` → `{rows, count, counts{now, reminded,
later, customers, due, missing}, settings{auto, days_before, counter_sms}, came_back{reminded, returned}}`. Filters: `Pick` "Website and
counter" (Bought on the website `website` / at the counter `counter`; on All customers also Bought more than once `repeat`, Follow-up due (N)
`due`, Not contacted in 30 days `quiet`), `Pick` sort on All customers ("Newest buyer first" default, Spent the most first `spent`, Most orders
first `orders`), Clear filters, "N shown". Pager 50.
- **Line rows** (now / reminded / later; `Line {phone, name, product_id, order_id, display_id, bought_at, quantity, days_left, times, title,
  thumbnail, contacted{how, at, actor}, stopped, can_sms, message}`): columns Customer (opens the card), Product, Runs out ("N days left" orange
  ≤ 5, "Runs out today", "Ran out N days ago" red), Bought (date, "N pcs · N times"), Reached (badge SMS/WHATSAPP/CALLED + date "· auto", or
  "NOT YET"), Get in touch (not on Later): **Send SMS** (only when `can_sms`), **WhatsApp** (opens `wa.me/88<phone>?text=<message>` and records),
  **I called**. Each → `POST /admin/kc/crm {phone, how: "sms"|"whatsapp"|"call", product_id, order_id}` → "SMS sent"/"Marked as reminded"/
  "Marked as called". Phones: cards.
- **All customers** table (`Customer {phone, name, orders, spent, first_at, last_at, counter, website, pieces, trend[6], status, stopped,
  last_contact, follow_up}`): select box (select all, indeterminate), Customer, Bought at (COUNTER / WEBSITE by majority), Status (CALL TODAY red
  `due`, FOLLOW-UP blue `planned`, QUIET orange, ACTIVE green, STOPPED grey), Spent (+ pcs), Buying (sparkline of orders over 6 periods, green
  up/red down/grey flat), Loyalty (ONCE / REPEAT ≥ 2 / LOYAL ≥ 4 bars), Last contact ("Call <date>" / "Called <date>" / "Never") with a Call
  link on hover. Selecting shows a bar "N selected · Download as .CSV · Clear" — CSV made in the browser: Name, Phone, Orders, Pieces, Spent,
  Last bought, Last contact, Follow-up → `customers.csv`. Phones: two-line rows.
- **Customer card** drawer: `GET /admin/kc/crm/customer?phone=` → `{customer: Customer + shelf[], recent[{id, display_id, created_at, total,
  canceled, counter, pieces}], log[{id, how, note, actor, created_at, product}]}`. Shows Spent / Orders / Pieces, "Last bought … · <last contact>
  / never contacted", Call `tel:`, WhatsApp link, **Stop reminders** / **Remind again** (`how: "stop"|"resume"`), "This customer asked not to be
  reminded."; **Follow up**: Tomorrow / In 3 days / In a week (Dhaka date) → `{how:"followup", due_on}`; Clear → `due_on:null`; **On their
  shelf** (product + days left); **Notes and what was said**: note box (max 500, Enter) → `{how:"note", note}` + the log ("automatic" for auto
  rows); **Last orders** (KC-n link → `/app/orders/:id`, date · counter/website · pcs · cancelled, total).
- **How long products last**: `GET /admin/kc/crm/lasts?q=` → `{items[{id, title, thumbnail, sold, days}], missing, filled}` (best sellers
  first). One box per product "Days one pack lasts" (1–730, empty clears); saves on blur → `POST /admin/kc/crm/lasts {product_id, days|null}`
  ("Saved"); Enter walks down (`enterNext`). Empty "Every product has it".
- **Settings** panel: "Send the SMS automatically" switch (daily 11 am to consenting customers), "Remind how many days before it runs out"
  (whole 0–30), "Also text customers from the counter" switch → `POST /admin/kc/crm/settings {auto, days_before, counter_sms}`.
- Empty states per tab, plus a button "N products have no "lasts about" yet" that opens that view.

### 2.10 Expenses — `/app/expenses` (`routes/expenses/page.tsx`, owner)
**Purpose**: running costs (not stock purchases). Data `GET /admin/kc/expenses?month=YYYY-MM` → `{month, expenses[{id, spent_on, category,
amount, note}], total, by_category{key: sum}, last{key: last amount}}`.
Hero "Expenses — Money the shop spends to run. Not what you pay for products: that is a purchase." + "Add expense" (`data-kc-dup`; scrolls to
the choices and focuses the first). `?add=1` (dashboard shortcut) does the same on load.
**1. What did you pay for?** radio tiles (tinted per kind) with key hints 1–9: Rent `rent`, Salaries `salaries`, Ads `ads`, Courier `courier`,
Packaging `packaging`, Bills `utilities`, bKash / card fees `payment_fees`, Transport, customs `stock_purchase_other`, Other `other`
(must match the server's `EXPENSE_CATEGORIES`). Keys 1–9 pick (when not typing); Esc clears.
**2. How much was the <kind>?** ৳ box (whole > 0; "Type the amount in whole taka."), **Save** (Enter), **Same as last time · ৳X** (when the kind
has a last amount; saves at once). "Saved for today." + "Another day, or add a note" → Day it was paid (date ≤ today), Note (max 200).
→ `POST /admin/kc/expenses {spent_on, category, amount, note|null}` → "<Kind> · ৳X added"; the month jumps to the entry's month.
**This month**: month box "Spent in" (≤ this month); StatCards Spent, Entries, Biggest (kind + amount); bars per kind, longest first (tap =
show only that kind; "Showing only X. Show everything"); list rows: date, kind badge, note, amount, pencil (inline: date, kind select, amount,
note → `POST /admin/kc/expenses/:id {spent_on, category, amount, note}` "Expense corrected"; Enter saves, Esc cancels), bin (prompt "Delete this
expense? — <kind> · ৳X on <day>. This cannot be undone." → `DELETE /admin/kc/expenses/:id`). Empty: Callout "Nothing entered for this month yet."

### 2.11 History — `/app/history` (`routes/history/page.tsx`, owner)
Read-only log. Hero with search (auto-focus, "Search a product or a person"). Filters (folded behind "Filter" on phones): `Pick` Any kind of
change (Sales and cash `sales`, Products, stock and prices `stock`, Purchases and expenses `buying`, Customers `customers`, Settings and staff
`settings`), `Pick` Anyone (from `actors`, "auto" shown as Automatic), From / to dates, Clear filters, "N lines".
`GET /admin/kc/activity?q=&group=&actor=&from=&to=&offset=&limit=50` → `{items[{id, actor, kind, title, detail, created_at}], count, actors[]}`.
Row: avatar, title, detail, actor, time (Dhaka, "3 Oct, 4:05 pm"). Pager 50. Empty "No changes yet".

### 2.12 E-mails — `/app/emails` (`routes/emails/page.tsx`, owner; English only)
Hero "Customer e-mails — These go out by themselves…"; orange Callout "If e-mails are not arriving, ask your developer to connect the shop
e-mail account." Tabs (tinted tiles): Order received `placed`, Shipped (tracking) `shipped`, Delivered and review request `delivered`, Welcome
`welcome`; width Pills Desktop / Phone. An `<iframe>` shows `GET /admin/kc/email-preview?template=<key>` (rendered with the latest order),
narrow when Phone.

### 2.13 Import products — `/app/import` (`routes/import/page.tsx`, owner; label "Import products")
**Purpose**: import a Shopify products CSV with preview and live progress. Hero "Import products — Choose the Shopify products export… nothing is
added until you press Import." Stage bar: Choose file · Check · Adding · Done (✓ for finished).
- File picker card (hidden while running): "Choose the products .csv file" ("Shopify > Products > Export > the CSV for Excel"), accept `.csv`.
  → `POST /admin/kc/import/preview` multipart field `file` (no content-type header so the browser sets the boundary) → `Preview {id, file, total,
  to_create, existing, categories[{name, count}], checks[{key, level warn|info, title, items[]}], rows[{handle, title, category, price, image,
  skip, notes[]}]}`; error toast = server message.
- Preview: StatCards To be added / In the file / Skipped (already in the shop); **Import N products** (disabled at 0) → `POST
  /admin/kc/import/start {id}`; category bars with counts; Callout "Worth a look" with expandable checks (count badge, up to 30 items + "+ N
  more"); table Product (photo, title, "already in shop" badge) / Category / Price; first 20 rows, "Show all N" / "Show fewer".
- Progress: `GET /admin/kc/import` → `{job: {id, file, status running|done, total, done, started_at, finished_at, failed[{title, error}],
  recent[{title, image, category}]}|null}` polled every 700 ms while running. Shows "Adding products to the shop…" / "Finished, with some
  problems" / "All products are in the shop", "done / total", %, a striped bar (red part when failures), StatCards Time, Speed (products per
  second), Left (while running), Failed; "Just added"/"Last added" list (slide-in); red Callout "Did not import" with each title: error;
  "See the products" → `/app/products`. Preview and job live in server memory (a restart forgets them).

### 2.14 Loyalty — `/app/loyalty` (`routes/loyalty/page.tsx`, owner)
`GET /admin/kc/loyalty` → `{settings{on, earn_per_taka, point_taka, min_redeem, since}, summary{customers, points, taka}, customers[{phone, name,
points, value (null = under the milestone), last_at}], recent[{id, kind earn|redeem|adjust, phone, points, taka, code, name, note, actor,
created_at}]}`.
- Hero (computers) "Loyalty points…"; StatCards Customers (hold points), Points held (not yet redeemed), Worth (৳, as vouchers at today's rules).
- **Rules** (computers: a section first; phones: folded `<details>` at the end with "On · ৳100 = 1 point"): switch "Give points for delivered
  orders", Spend per point (৳, ≥ 1), Point worth (৳, ≥ 1), Minimum to redeem (≥ 0), Points start from (date) → `POST /admin/kc/loyalty <settings>`
  → "Loyalty settings saved".
- **Balances**: search phone or name (client-side, first 200 shown); computers a table Customer / Phone / Points (green badge when
  redeemable) / Worth ("under the milestone") / Adjust; phones a card per customer with big points and full-width "Adjust points".
  **Adjust** form (`kc-form`): Points (+ to give, − to take; non-zero integer), Why (note) → `POST /admin/kc/loyalty/adjust {phone, points,
  note}` → "Points adjusted".
- **Latest movements**: ±points, kind badge (Earned green, Redeemed purple, Adjusted orange), phone, name, code, note, time.
- Empty "No balances yet — Points appear here when the first delivered order earns them."

### 2.15 Popups — `/app/popups` (`routes/popups/page.tsx`, owner; mostly English, the step titles are bilingual)
`GET /admin/kc/popups` → `{popups[{id, name, active, trigger delay|exit_intent|after_order, delay_seconds, pages[], frequency_days, headline,
body, image, code, cta_label, cta_url, theme, style{picture, align, button}, starts_at, ends_at}]}`. State (client): Off (inactive) / Scheduled
(starts later) / Ended / Live.
- Hero "Popups — A small offer that pops up for shoppers. They see one per visit at most, and never while paying." + **Add popup** (`data-kc-fab`,
  hidden while the form is open). StatCards Live / Scheduled / Off or ended.
- **Form** (a phone step "New popup"/"Edit popup"; with a live **preview** "This is what shoppers see", sticky beside it from 1280px): Steps
  1 "What does it say?" Headline (required), body (optional); 2 "Give a discount code?" chips "No code" + every active code (from
  `GET /admin/promotions?…`), link "Make a new code" → `/discounts`; 3 "When should it appear?" After a short wait `delay` / When they are
  leaving `exit_intent` / After they order `after_order`; 4 "Choose a colour" Green / Lime / Black (`ink`) / White. Callout "The button says
  "Shop now" and opens the shop." + "Change the button, add a picture, set dates or pages" reveals: Words on the button (default "Shop now"),
  The button opens (All products `/store`, The home page `/`, Bundles `/bundles`, Something else → a path box), Wait this many seconds (delay
  only; warning under 20 s), Show it on (Every page `all`, Home page, Product pages, Category and shop pages, Blog; not for after_order), After
  closing, stay away (days), Start/Stop showing on (`datetime-local`; stop must be after start), Picture (upload via `sdk.admin.upload.create`,
  remove), Picture goes (Above the text / Beside the text), Text (Left / Centred), Button (Filled / Outline).
- Footer: **Save popup** (disabled with a badge "Type what the popup says" / "Check the dates") → `POST /admin/kc/popups` or `/admin/kc/popups/:id`
  `{name (defaults to the first 60 chars of the headline), active, trigger, pages:[page], delay_seconds, frequency_days, headline, body, image,
  code, cta_label, cta_url, theme, style{picture, align, button}, starts_at, ends_at}` → "Popup saved"; Cancel; switch "Showing in the shop" /
  "Hidden for now" (new popups start off).
- List rows: icon tinted by state, name + state badge, "headline · code X", "After a wait on the page (30s) · Every page · again after 7 days",
  switch (`POST /admin/kc/popups/:id {active}`), Edit, delete (prompt → `DELETE /admin/kc/popups/:id`). Empty "No popups yet" + "Add a popup".

### 2.16 Banners — `/app/banners` (`routes/banners/page.tsx` + `components/banner-spot-picker.tsx` + `lib/banner-places.ts`; owner; mostly English, the step titles and the spot picker are bilingual)
`GET /admin/kc/banners` → `{banners[{id, title, image, image_mobile, link, button_label, placement, active, starts_at, ends_at, rank}]}`.
Hero "Banners — Pictures for the shop's home page and the phone app, and coloured words in the menu. Changes show within a minute." + **Add
banner** (`data-kc-fab`). StatCards Live / Scheduled / Off or ended (same state rule as popups).
**Form** (phone step "New banner"/"Edit banner"), Steps:
1. **Where does it show?** — `BannerSpotPicker`: a drawing of the home page top to bottom (`PAGE_MAP`): grey section blocks (Menu, Shop by
   category, Top products, All products, Category shelves, Why the shop, Quick answers, Blog, Footer) and green dashed **spots** drawn in their
   shape (`role=radio`): `slide` (Slide in the big slider, up to 6, 1040×1008), `after_hero` (big poster under the slider, up to 5, 1600×400,
   phone picture), `strip` (thin strip, 1, 1600×160), `deals` (4 squares, 800×800), `after_categories`, `after_best_sellers` (also shown for
   `after_trending`/`after_new_arrivals`), `brands` (3 or 6, 1200×520, phone picture), `offers` (4 squares 800×800), `after_shelves`,
   `concerns` (6–8 tiles 600×600), `after_why`, `after_faq`, `after_blog` (wide 1600×400, phone picture). A side panel says "You chose …", what it
   looks like, Pictures count, "Make it about W wide and H tall", "On a phone" note, and a shape preview. Below: "Not on the home page" — `app`
   (Phone app slider, up to 5, 800×400) and `pill` (Menu pill, words only, up to 3). A banner at `after_reviews`/`after_order_story` gets the
   warning "This banner sits at a place that is no longer on the home page, so it shows nowhere." The full key list must equal the API's
   `BANNER_SLOTS` (`lib/__tests__/banner-places.unit.spec.ts`).
2. **Choose the picture** (not for pill): picker (upload via `sdk.admin.upload.create`; preview in the place's aspect ratio; hint "A wide/square
   picture works best: make it about W wide and H tall."; remove) + "What does it say?" (title; for `slide`: **Headline** and **Button words
   (optional)**, max 40, default "Shop now", shown only with a link). Pill: "What does the pill say?" one or two words.
3. **Where does a tap take the shopper?** (slide: "…the button…"): Nowhere `""` / All products `/store` / A category (chips of top-level
   categories from `productCategory.list({fields:"id,name,handle,parent_category_id"})` → `/categories/<handle>`) / Something else (path box
   "/products/…", a full `https://` address also works).
- "Shows from now until you switch it off." + "Set dates (or add a phone picture)" → Start / Stop showing on (`datetime-local`, stop > start),
  Position among banners here (`rank`, "1 shows first"), "A different picture for phones (optional)" (~800×400; only where the place offers it).
- Missing-thing badge: "Choose the picture first", "Say what the picture shows" / "Type the pill's word", "Choose where the pill goes", "Type
  where a tap goes", "Check the dates". **Save banner** → `POST /admin/kc/banners` or `/admin/kc/banners/:id` `{title, image ("" for pill),
  image_mobile|null, link|null, button_label (slide only)|null, placement, active, starts_at, ends_at, rank}` → "Banner saved". Switch "Showing in
  the shop" / "Hidden for now" (new banners start on).
- List rows: thumbnail (or the pill word), title + state, "<place name> · from … · until … / no end date", "→ link", switch (`POST …/:id
  {active}`), Edit (opens the extra section when dates or a phone picture exist), delete (prompt → `DELETE /admin/kc/banners/:id`).

### 2.17 Blog list — `/app/blog` (`routes/blog/page.tsx`, owner; English only)
`GET /admin/blog-posts?q=&status=published|draft&limit=20&offset=` → `{posts: Post[], count}`; `Post {id, title, slug, excerpt, content
(Markdown), cover_image, tags[], author, lang en|bn, status draft|published, published_at, seo_title, seo_description, created_at,
updated_at}` (`lib/blog.ts`). Hero "Blog — Write articles for the shop. Published posts appear at /blog." + **New post** (`data-kc-fab`) →
`/app/blog/new`. Three StatCard filters All posts / Published / Drafts (the active one shows the count, others "View"). Search "Search titles".
Table `kc-blog`: Post (cover thumbnail, title, `/blog/<slug>`; the whole row opens it), Status (Published green / Draft), Language (Bangla
purple / English blue), Published date, Updated date; Medusa `Table.Pagination` (20/page). Empty "No posts yet" + "Write a post".
Phone: a small cover beside the title, status and date without headings, language and updated hidden (`keencares.css:549-558`).

### 2.18 Blog post editor — `/app/blog/:id` and `/app/blog/new` (`routes/blog/[id]/page.tsx` + `components/blog/*`)
Built for writing (max 900px column). State and saving in `use-post-form.ts`:
- Load `GET /admin/blog-posts/:id`. Form fields per `lib/blog-form.ts` (`EMPTY`: author default = the shop name, lang en, status draft).
- **Autosave**: a draft (saved status draft and form status draft) with a title or text saves 1.5 s after the last change, quietly; the first
  save creates the post (`POST /admin/blog-posts`) and replaces the URL with `/app/blog/:id`; later saves `POST /admin/blog-posts/:id` with
  `toBody()` (title or "Untitled post", slug or omitted, excerpt|null, content, cover_image|null, tags, author|null, lang, status, published_at
  ISO|null, seo_title|null, seo_description|null). A live post is never auto-saved (Save changes button). Only one save at a time; a change
  during a save triggers one more. Ctrl/Cmd+S saves now. Leaving the tab with unsaved text asks the browser's "leave page?" question.
  Toasts "Draft saved"/"Saved"/"Could not save".
- **Top bar** (`post-topbar.tsx`): back arrow to `/app/blog`; badge Draft / Scheduled (blue, published_at in the future) / Published; save state
  text ("Saving…", "Saving soon…", "Unsaved changes", "Not saved yet", "Saved 2 min ago"); buttons Preview, Details, and either **Publish N/11**
  (the checklist score; green when all pass) or, for a live post, **Publishing** + **Save changes** (disabled until dirty).
- **Body**: auto-growing title textarea ("Post title", Enter blocked); short description textarea with "N characters · 80 to 200 reads best on the
  blog list"; **Cover picker** (`cover-picker.tsx`: add row "Add a cover picture" — click or drop; then the picture with Change and remove;
  upload via `sdk.admin.upload.create`); a wrong-language banner when ≥ 20 words and the text is > 30% Bangla under English (or < 5% under
  Bangla) with "Switch to Bangla/English"; the **article editor**; "N words · about N min read…".
- **Article editor** (`article-editor.tsx`, Tiptap 3, loaded lazily): modes **Document** / **Markdown**. Document toolbar: text style select
  (Normal text / Heading = H2 / Sub-heading = H3), Bold (Ctrl+B), Italic (Ctrl+I), Link (browser prompt; empty removes), • List, 1. List,
  Quote, Divider, Image (upload and insert), Undo, Redo, **Tidy** (runs `cleanMarkdown` on the whole article; toast with Undo; "Nothing to
  tidy"). Stored as Markdown (`editor.getMarkdown()`); H2–H4 kept. Paste: HTML from Docs/Word goes through `tidyPastedHtml` (`lib/blog-paste.ts`:
  ranks headings to H2/H3, a short all-bold line becomes a heading — toast "N bold lines made into headings", gives header rows to tables,
  drops pictures — toast "Pictures were not copied"); plain text ≥ 300 chars is cleaned with `cleanMarkdown` (`lib/blog-clean.ts`: short plain
  lines → `##`, `•` → `-`, empty table columns/headings and stray `**` removed; idempotent); a pasted or dropped image file is uploaded and
  inserted. Markdown mode (`markdown-editor.tsx`): textarea with H2, H3, B, I, Link, • List, 1. List, Quote, —, Image, Tidy, and write / split /
  preview views (preview rendered with `marked`); Ctrl+B/I; long plain pastes are tidied with an Undo toast.
- **Details drawer** (`details-drawer.tsx`, "Post details"): Topics (chips removable; type and Enter or comma adds, lower-cased; up to 8
  suggestions from tags used on other posts — read via `GET /admin/blog-posts?limit=100`); Language select English / Bangla (+ "The text looks
  like Bangla: switch to Bangla"), Written by; Web address `/blog/<slug>` ("made from the title"; warning that changing breaks shared links);
  How it looks on Google: Title on Google ("N of 60 characters", red over 60), Description on Google ("N of 160"), a Google-style preview;
  Delete post (danger; prompt "Delete this post? … This can't be undone." → `DELETE /admin/blog-posts/:id` → back to the list); Done.
- **Publish drawer** (`publish-drawer.tsx`): "Ready to publish?" / "Publishing"; the checklist (`publish-checklist.tsx` + `lib/blog-check.ts`:
  11 checks — Long enough (≥ 300 words), Split into sections (≥ 2 H2 when long), Short paragraphs (none > 110 words), Uses a list, Links to a
  product (`/products/…` link), Summary 80–200 chars, Cover image, 2 to 6 tags, Search title 20–60, Search description 110–160, Language
  matches; "N words · about N min read"; "Contents readers will see" = the H2 list); "These are suggestions…". Draft: When should it go out?
  **Now** / **On a date** (`datetime-local`) → **Publish now** / **Schedule post** (`persist({status:"published", published_at})` → "Post
  published"/"Post scheduled"). Live: date box, **Unpublish** (`status:"draft"` → "Post taken off the blog"), **Save date**; "Not yet" closes.
- **Preview** (`preview-modal.tsx`, lazy, full screen): up to 3 tags, title, excerpt, author, cover, the Markdown rendered with the article styles.

### 2.19 Bundles — `/app/bundles` and `/app/bundles/:id|new` (`routes/bundles/*`, `lib/bundles.ts`; owner; English only)
**List**: `GET /admin/kc/bundles` → `{bundles: Bundle[]}`; `Bundle {id, title, handle, description, image, badge, theme, items[{product_id,
variant_id, quantity}], discount_type percent|fixed_price, discount_value, active, rank, starts_at, ends_at, priced{original_total, bundle_total,
saving_percent, available, lines[{title, thumbnail, quantity}]}|null}`. Hero "Bundles — Sell products together at a lower price…" + **New
bundle** (`data-kc-fab`). StatCards Bundles / Active / Off / Out of stock (a product ran out). Table: Bundle (title, `/bundles/<handle>`),
Products (thumbnails), Normal (original total), Bundle price (+ "−N%" badge, or "A product is missing"), Status (Active/Off + "Out of stock");
row click opens the editor. Empty "No bundles yet" + "Create a bundle".
**Editor**: heading "New bundle" / name; **Delete** (danger, prompt → `DELETE /admin/kc/bundles/:id` → list) and **Save**. Fields: Name,
Short description, Discount select ("% off the normal total" `percent` / "Fixed bundle price (৳)" `fixed_price`), "% off" or "Bundle price
(৳)" number (≥ 1), Badge (optional), Colour (Green / Lime / Black; an older saved colour shows as "<name> (old colour)"), Starts / Ends
(optional `datetime-local` → ISO), switch "Active (visible in the shop)". **Products in this bundle**: rows (photo, title, "variant · ৳price
each", quantity 1–20, remove); search "Search products to add" (`sdk.admin.product.list({q, limit:8, fields:"id,title,thumbnail,variants.id,
variants.title,variants.prices.amount,variants.prices.currency_code"})`, one button per variant, disabled when already in); live price box
"৳original → ৳total, save ৳X" (each line rounded: percent capped at 90; fixed price spread proportionally); note "The shop always uses today's
price (including sales) and applies the bundle discount on top." Existing items are loaded with `sdk.admin.product.list({id:[…]})`; a missing
product shows "(deleted product)". **Save bundle** needs a name and ≥ 2 products → `POST /admin/kc/bundles` (new) or `/admin/kc/bundles/:id`
`{title, description|null, badge|null, theme, image|null, discount_type, discount_value, active, rank, starts_at|null, ends_at|null, items}`
→ "Bundle saved" (a new one replaces the URL with its id).

### 2.20 Reviews — `/app/reviews` (`routes/reviews/page.tsx`, owner; English only)
`GET /admin/kc/reviews?status=pending|published|hidden|all&q=&rating=1..5&limit=20&offset=` → `{reviews[{id, name, phone, rating, title,
body, images[], verified, status, reply, helpful, created_at, product{id, title, thumbnail}}], count, pending_count}`.
Hero "Reviews — Verified buyers are published automatically. Others wait here for approval. Review text can't be edited, only approved, hidden or
replied to." StatCard tabs Pending (always its count) / Published / Hidden / All (the open one shows its count, others "View"). Filters:
`Pick` Any rating (5…1 stars), search "Search name or text". Row: product photo, stars (gold), avatar + name, Verified buyer / Not verified,
status badge, "date · phone · 👍 helpful", product link (→ `/app/products/:id`), title, body, customer photos (open in a new tab), the reply
("<shop> replied:" callout). Actions: **Approve** (unless published), **Hide** (unless hidden), **Reply/Edit reply** (textarea "Public reply
shown under the review" + Post reply / Cancel) → all `POST /admin/kc/reviews/:id {status?, reply?}` → "Saved". Pager 20. Empty "No reviews
are waiting — New reviews from people we can't match to an order show up here for approval."

### 2.21 Categories — `/app/shop-categories` (`routes/shop-categories/page.tsx`, owner)
**Purpose**: the short way to manage categories (one level of sub categories). Medusa's Categories screens: link "More options" →
`/app/categories`.
- Data `sdk.admin.productCategory.list({limit:200, fields:"id,name,handle,description,rank,is_active,parent_category_id,metadata"})`; product
  counts from `useShopProducts()` (§4.9). Tops and children sorted by `rank`.
- **New category** form (`kc-form`; on phones behind a floating "+ New category" `data-kc-fab`): name (max 60, whitespace collapsed; refused when
  a sibling has the same name, case-insensitive: "There is a category with this name already.") → `sdk.admin.productCategory.create({name,
  handle: handleFor(name, "cat-<base36 time>"), is_active:true, is_internal:false})` → '"X" added — The shop shows it within a minute.' Server
  handle clash → "There is already a category with this name. Use another name."
- Row (category or sub category, subs indented): name (+ "N sub categories"); **Products (N)** → the category products drawer (§4.9);
  **Pictures** (top level only) → `CategoryPictures` inline (§4.8); **Add sub category** (top level) → inline form "Sub category inside X" (max 60,
  sibling-unique) → create with `parent_category_id` and handle `sub-<time>` fallback; badge On the shop / Hidden + switch →
  `productCategory.update(id, {is_active})`; pencil → inline edit Name + **Description** (max 500, "shown on the shop: this category's page and
  the menu") → `productCategory.update(id, {name, description})` (the handle is kept, so links do not break); bin (disabled with "Delete its sub
  categories first" while it has children) → prompt "Delete X? — The products in it are not deleted…" → `productCategory.delete(id)`.
- Phone: a category is one line (name, Hidden badge, "N products", ▾); a tap opens its buttons (44px).
- Empty "No categories yet". e2e: `admin-shell.spec.ts` expects this link right after Products.

### 2.22 Shop settings — `/app/shop-settings` (`routes/shop-settings/page.tsx` + `components/settings/*`, owner)
**List screen**: Hero "Shop settings — Everything about the shop you may want to change. Tap one, change it, press Save." Rows (icon, title,
"what it says now"; or "Typed but not saved yet" when a draft exists, or "A new password is still open: tap to see it") in four groups:
- main: Delivery charge (`delivery`; now "Dhaka ৳X · outside ৳Y · free from ৳Z / no free delivery"), Phone, WhatsApp, e-mail (`contact`),
  Social media (`social`; names of the filled ones), Opening hours (`hours`), Address and map (`location`), Words at the bottom of the shop
  (`words`). For unset values: "The shop's own is showing".
- Customers and staff: Staff and cashiers (`staff`; "N can sign in, M cashier"), A customer forgot their password (`customer`).
- Shop window and rules: Banner picture and % sticker (`window`), Words on every product page (`product`), Cashier discount and daily SMS
  (`rules`; "Cashier up to N% / No discount limit · <phone> / no SMS number"), Language of these screens (`language`).
- Settings on their own pages: links Courier settings, Tax, Categories, Banners, Popups, Discount codes.
A tap sets `?s=<key>` (with router state `fromList`, so Back returns to the list); the open screen shows "All settings" (computers), its
title, "See it on the shop" (opens `<shop_url><path>` where relevant: `/delivery`, `/contact`, `/`, `/store`), then the component. On a phone
the open screen is a step (`__KC_BACK__` = back to the list, `__KC_TITLE__` = its title). Reads: `GET /admin/kc/delivery`, `GET
/admin/kc/shop-details`, `GET /admin/kc/staff`, `GET /admin/kc/display`, `GET /admin/kc/rules`.
**Unsaved typing is kept** (`useDraft`) for delivery and the five shop-details groups and for shown passwords.

Components:
- **Delivery charge** (`settings/delivery.tsx`): `GET /admin/kc/delivery` → `{delivery{inside_fee, outside_fee, free_over, from_admin},
  shop_url}`. Boxes Inside Dhaka (৳) and Outside Dhaka (৳) (text + numeric keyboard, Bangla digits converted, whole 0–10000, selected on
  focus, red when invalid); switch "Free delivery on big orders" + "Free from this amount (৳)" (whole 1–1,000,000). Live line "What the customer
  pays: …" or "Type whole taka in every box." Save sends only changed fields `POST /admin/kc/delivery {inside_fee?, outside_fee?, free_over?}`
  (free off = `free_over: 0`); an unusual amount (fee > ৳500, or free-from under ৳500) asks "Is this amount right?" first. Toast "Delivery
  charge saved — Checkout charges it now…".
- **Shop details** (`settings/shop-details.tsx`), one group per screen; only changed boxes are sent `POST /admin/kc/shop-details {key: value}`;
  an empty box keeps what the shop shows. Groups/keys: contact `phone`, `alt_phone`, `whatsapp`, `email`; hours `hours_en`, `hours_bn`;
  location `address` (textarea), `area_en`, `area_bn`, `map_url`; social `facebook`, `instagram`, `youtube`, `tiktok` (empty YouTube/TikTok =
  no button); words `tagline_en`, `tagline_bn`, `about_en`, `about_bn` (textareas). A server error "Please check: a, b." is shown with the box
  names. Toast "Saved — The shop picks it up within a few minutes."
- **Banner picture and % sticker** (`settings/display.tsx`): switch 'Show the "% off" sticker over products' (saves at once: `POST
  /admin/kc/display {discount_pill}`; off by default); "First slide of the home banner" PicturePicker (~1040×1008) → `POST /admin/kc/display
  {hero_image}` ("" removes).
- **Words on every product page** (`settings/product-page.tsx`): `GET/POST /admin/kc/product-page` with `{strip{on, lines[3]{en,bn}},
  compare{on, title{en,bn}, rows[≤6]{q, us, them: {en,bn}}}, help{on, title, text}, packs{on, options[]}}`. Four blocks with a switch each
  (children only while on): Promise line at the top (3 lines; grey placeholders = the standard wording; `{dhaka}` placeholder), the comparison
  table (heading; rows with Question / the shop / Other online sellers, remove, "Add a row" up to 6, "Edit the standard rows", "Go back to the
  standard rows"; warning that the third column is a claim about other sellers; `{request_days}`, `{return_days}`), "Need help choosing?"
  block (heading, text with `{hours}`), Choose a pack (text "1, 2, 3": integers 1–10, up to 5). Every text is an English box and a Bangla box
  (max 200); empty = built-in wording. **Save product page** (sticky on phones) → "Product page saved".
- **Cashier discount and daily SMS** (`settings/shop-rules.tsx`): `GET/POST /admin/kc/rules {cashier_discount_max (0–100 integer or null =
  no limit), owner_phone (`^01[3-9]\d{8}$` or null)}` → "Shop rules saved" (also refreshes the till's limit).
- **Language** (`settings/shop-language.tsx`): two buttons English / Bangla (radio; the chosen one solid with a tick) → `saveLang()` (§1.7).
- **Staff and cashiers** (`settings/staff.tsx`): `GET /admin/kc/staff` → `{staff[{id, email, name, role owner|cashier}], me}`. Each person: name,
  e-mail, "You" badge; for others a role select ("Owner: everything" / "Cashier: counter only") → `POST /admin/kc/staff/:id {role}` ("It takes
  effect within a minute."), **New password** (confirm) → `POST /admin/kc/staff/:id/password` → `{email, password}`, **Remove** (confirm "They can
  no longer sign in, here or at the counter. Their past sales stay.") → `DELETE /admin/kc/staff/:id`. Your own row shows the role only.
  **Add a person**: Name, E-mail (must contain @), What they may do (default cashier) → `POST /admin/kc/staff {name, email, role}` →
  `{staff, password}` ("The password is made for you and shown once. No e-mail is sent."). Error "…already signs in…" shown in plain words.
- **New password panel** (`settings/new-password.tsx`): the password big, "Signs in with: X. Shown only now…", "Where they sign in:
  <origin>/app" (staff), Copy, "Copy and open WhatsApp" (customer with a phone; the password is never put in the link, only a greeting), Done.
  It stays until Done, even across Back (draft key `password:<screen>`).
- **A customer forgot their password** (`settings/customer-password.tsx`): search box "Customer's phone number, e-mail or name" (≥ 3 chars) →
  `GET /admin/kc/customers?q=` (never cached) → `{customers[{id, name, email, phone, last_order{display_id, created_at}}]}`; rows with "Last order
  KC-n, date" / "No orders on this account" and **New password** → prompt "Is this really the customer? — … Call them back on the number of the
  account or of their last order before you give a new password. Their old password and logins stop working." → `POST
  /admin/kc/customers/:id/password` → `{password, sign_in, phone, name}` → New password panel. Empty: "No account found. Somebody who ordered
  without an account has no password…"; staff logins are refused by the server (message shown).

### 2.23 Support — `/app/support` (`routes/support/page.tsx`, owner; English only)
`GET /admin/kc/support-tickets?status=open|overdue|resolved|all&q=&limit=20&offset=` (every 60 s) → `{tickets[{id, number, name, phone, email,
order_number, topic order|delivery|product|refund|other, message, status open|resolved, due_at, resolved_at, staff_note, created_at}], count,
open_count, overdue_count}`. Hero "Support — Messages from the Contact page… promised a reply within 72 hours…" with search "Ticket, name,
phone, order". StatCard tabs Open ("waiting for a reply"), Overdue ("past the promised time"), Resolved, All.
Ticket card: number, topic badge (Order / Delivery / Product / Return / refund / Other), "Reply due in Nh" (orange < 12 h) / "Nh overdue" (red) /
"Resolved <date>", created time; avatar + name, `tel:` phone, `mailto:` e-mail (subject "Re: <number>"), "Order #n" → `/app/orders?q=<n>`;
message; Staff note callout. Actions: **Resolve…** (open; opens a note box "What was done (only staff see this)" with **Save and resolve**
`{staff_note, status:"resolved"}` / **Save note** `{staff_note}` / Cancel), **Reopen** (`{status:"open"}`), **Note** → all `POST
/admin/kc/support-tickets/:id` → "Saved". Pager 20. Empty "No tickets need a reply".

### 2.24 Ads — `/app/ads` (`routes/ads/page.tsx`, owner)
`GET /admin/kc/ads?days=7|30|90` → `Report {meta, days, channels[{channel, paid, label, orders, kept, cancelled, sales, cancel_rate, average}],
campaigns[{channel, campaign, …}], tagged, total, ads{orders, kept, cancelled, sales, spend, roas, cost_per_order}}`. Hero "Ads — Which ads
bring orders that stay…" with period Pills 7 / 30 / 90 days (default 30).
- StatCards: Ad spend ("from Expenses › Ads"), Sales from ads ("N orders stayed, M cancelled"), ROAS ("N×"; green ≥ 3, red < 1), Cost per order.
  Callout "N of M orders have no source yet, so they show as Direct…" when untagged.
- **Where orders came from** (channels: facebook blue, facebook_free purple, google_ads orange, search green, other/direct grey): Channel (+
  "paid"), Orders, Sales (+ bar), Cancelled ("N · X%": green < 20, orange ≥ 20, red ≥ 40), Average. **Campaigns** table: Campaign, Channel, Orders,
  Sales, Cancelled. Phones: two-line rows. Empty "No website orders in this period".
- **Facebook / Instagram, from Meta** (`MetaSection`): "Connect Meta"/"Change keys" → `ConnectForm`: 5 numbered instructions (links to
  business.facebook.com/settings and developers.facebook.com/apps), fields Ad account id (`act_…`), Access token (password; blank keeps the
  saved one; placeholder from `GET /admin/kc/meta` → `{account, rate, token_source}`), Taka per 1 USD; **Save and test** → `POST /admin/kc/meta
  {account, token, rate|null}` then `POST /admin/kc/meta/check` → `{ok, name, currency, message}` ("Connected: <name> (<cur>)" / "Meta did not
  accept it"); **Disconnect** → `POST /admin/kc/meta {clear:true}`. States: not connected (callout), Meta error (red callout "Meta said"),
  connected: needs-rate warning, StatCards Meta spend, Clicks (N times shown), Cost per click, Real ROAS; per-campaign table Campaign / Spent /
  Clicks / Meta says (N bought) / Real orders (+ cancelled badge) / Real sales / ROAS; note when a campaign has no matching orders.
- Tip callout with the UTM strings to add to Facebook and Google ad URLs; reminder to record ad spend on Expenses as "Ads".

### 2.25 Live activity (not in any menu) — `/app/analytics` (`routes/analytics/page.tsx`)
No route config, so it is not in any menu; reachable only by typing `/app/analytics`. Opens an `EventSource` on `/admin/kc/analytics-stream`
(with credentials); shows "● Live"/"○ Disconnected", StatCards Live visitors / Active carts / Orders (24h) / Revenue (24h) counted from the
stream, a colour legend (Page view, Product view, Add to cart, Checkout started, Order placed), a Leaflet map (`components/live-map.tsx`, lazy)
and the last 30 events (time, type, city/country, product, value). The storefront no longer sends these events (CLAUDE.md), but
`POST /store/analytics` still records them and `e2e/tests/admin/phone-layout.spec.ts:49-59` opens `/app/analytics` and expects an event it
posted to arrive on the stream. The widget `widgets/activity-map.tsx` has no zone. **Clone decision**: keep the stream and screen only if the
owner wants it (it is tested today, so dropping it means dropping that test).


---

## 3. Widgets on Medusa's pages

### 3.1 Order cockpit — zone `order.details.before` (`widgets/order-cockpit.tsx`) — on `/app/orders/:id`
One panel at the top of every order; Medusa's own sections below it are hidden unless "Show advanced details (payments, fulfilment, edits,
JSON)" is pressed (choice in `localStorage["kc-order-advanced"]`; it also hides Medusa's side "Customer" card) (`:40-63`).
Data `GET /admin/kc/orders/:id/risk` → `OrderKc` (`lib/kc.ts:27-48`): `{id, display_id, created_at, stage (placed|confirmed|shipped|delivered|
returned|cancelled), paid, payment_label, restocked (number|null), rider_note, customer{name, phone, email, address, city}, money{items,
delivery, discount, total}, items[{title, variant, thumbnail, quantity, unit_price, bundle}], cod, staff_note, courier, couriers{c: bool},
risk{level low|medium|high|new, score 0-100, orders, delivered, cancelled, courier, reasons[]}}`. Loading skeleton; error "Could not load this
order's panel." + Try again.
- Title "Order #n" + date; buttons Invoice (always), Packing slip and Label (unless cancelled/returned/delivered) → `openPrint`.
- Progress steps Placed · Confirmed · With courier · Delivered (not for cancelled/returned).
- **Next-step box** (tinted by stage):
  - placed: "Step 1 · Call <first name> to confirm" — Call `tel:`, WhatsApp (`wa.me/88…`), risk badge "Low risk/Medium risk/High risk/New
    customer · score/100" + reasons; "The customer also got an SMS link…"; Note from the call (optional); **Customer confirmed** / **Cancel order**
    (prompt "Cancel this order? — The customer gets an SMS saying it was cancelled.") → `POST /admin/kc/orders/:id/confirmation {decision, note}`;
    Delivered by hand.
  - confirmed: "Step 2 · Pack it and book the courier" — Print packing slip; "Book <Courier>" per offered courier (disabled when not ready) →
    `POST /admin/kc/orders/:id/courier {courier, note}` → "Booked with X · <tracking>"; Delivered by hand; hint when none ready.
  - shipped: "Step 3 · On the way with <courier>" — tracking code + status badge; Print label; Courier tracking link (if any); **Check status now**
    → `POST /admin/kc/courier-sync` ("Status updated"/"No change from the courier yet"); Delivered by hand.
  - returned: "<courier> cancelled or returned this parcel" — tracking + status, restock text, "The customer already paid: refund them
    separately." when prepaid; Call; **Goods are back: add to stock** (prompt) → `POST …/restock` or "Undo: not back after all" → `DELETE …/restock`;
    Delivered by hand.
  - delivered: "Delivered. All done." ("Cash ৳X collected by the courier." / "Paid online."). cancelled: "This order is cancelled" (+ staff note).
- **Delivered by hand** form (`data-testid="hand-delivery-form"`): Which courier? (offered couriers + the parcel's own courier if hidden +
  Other; default the parcel's courier), Courier name (when Other, e.g. a typed name), Tracking ID (optional) → `POST
  /admin/kc/orders/:id/delivered {courier, tracking}` → "Marked delivered. The customer got the thank-you SMS."
- Cards: **Customer** (name or "No name given", phone link, address, city badge, e-mail, Note for the rider, "N earlier order(s) from this
  number"); **Money** ("Collect ৳X in cash" / "Cash ৳X collected" / "Paid ৳X by <method>" / "Nothing to collect"; Items, Discount, Delivery or
  "Free", Total); **Items (N)** (photo, title, variant · "Bundle: X", "qty × ৳price").

### 3.2 Product simple view — zone `product.details.before` (`widgets/product-simple-view.tsx`) — on `/app/products/:id`
Hides Medusa's cards headed "Options", "Metadata", "JSON", "Sales Channels", "Shipping configuration", "Attributes" (marks them
`data-kc-adv`; `html.kc-pd-simple [data-kc-adv] {display:none}`), and orders "Product page details" first (order 1) and "Variants" after it
(order 2), re-applied on every DOM change. A bar: "Showing what this shop uses. Channels, shipping, options and the technical cards are hidden."
+ **Show everything** / **Simple view** (`localStorage["kc-product-all"]`). Clone: the new product screen simply does not have those cards
(or has them behind "Show everything").

### 3.3 Product page details — zone `product.details.after` (`widgets/product-extras.tsx`) — on `/app/products/:id` (English only)
Card "Product page details — Facts, benefits, questions and videos shown on the shop's product page." with a progress line
`data-testid="page-progress"`: "N of 9 page details filled in. Missing: …" (same checklist as §4.4) and **Save** → `sdk.admin.product.update(id,
{metadata: {...existing, ...changes}})` (each text trimmed, empty → null) → "Product page details saved". Four fold-outs:
- **What the page says** (open): textareas `kc_highlights` "Key benefits (one per line)" (hint: "Title | one sentence" shape), `kc_who`,
  `kc_how_to_use`, `kc_ingredients` (hint: "Name: what it does" shape), `kc_warnings`.
- **Facts and numbers**: `kc_origin`, `kc_importer`, `kc_net_qty`, `kc_mrp` (MRP ৳), `kc_batch`, `kc_expiry` (YYYY-MM), `kc_refill_days`
  ("Lasts about (days)", used for refill reminders).
- **Questions and answers** ("N written"): up to 10 `kc_faq` rows {q, a} (blank pairs dropped) + "Add a question"; explanation that the
  standard questions are answered automatically.
- **Videos** ("N added"): `kc_videos` [{url, title}] (YouTube/Shorts/Facebook/.mp4) + "Add video".
- Switch **Prescription / restricted medicine** `kc_restricted` (blocks online ordering).

### 3.4 Category pictures — zone `product_category.details.after` (`widgets/category-image.tsx`) — on `/app/categories/:id`
Renders `CategoryPictures` (§4.8) for that category.

### 3.5 Subcategories — zone `product_category.details.side.after` (`widgets/category-subcategories.tsx`) — on `/app/categories/:id`
For a top category: card "Subcategories" with the list (`productCategory.list({parent_category_id, limit:100, fields:"id,name,handle,rank,
is_active"})`, by rank; each links to `/app/categories/:childId`, showing `/handle` or "Hidden") and a box "Add a subcategory" (name, whitespace
collapsed, unique among siblings: "There is a subcategory with this name already.") → `productCategory.create({name, handle: handleFor(name,
"sub-<time>"), parent_category_id, is_active:true, is_internal:false})` → '"X" added under Y'. For a subcategory: a note that the shop shows
one level only.

### 3.6 Login brand — zone `login.before` (`widgets/login-brand.tsx`) — on `/app/login`
Logo (`__KC_LOGO__`, else the name), "Store admin", "Sign in to manage orders, products and the blog.", lime chip "<shop> staff only". The
CSS hides Medusa's own avatar/heading and styles the card (§1.2).

### 3.7 Shop settings link — zone `store.details.after` (`widgets/shop-settings-link.tsx`) — on `/app/settings/store`
"Shop settings — Delivery charge, phone, social media, shop rules and the language have their own page." + **Open** → `/app/shop-settings`.

### 3.8 Staff role — zone `user.details.after` (`widgets/staff-role.tsx`) — on `/app/settings/users/:id`
Card "What this login can do" with the current role's explanation (Owner: "Sees and changes everything…"; Cashier: "Only the Counter sale
screen: sell, take returns, print receipts, close the day. No profit, costs, orders or settings.") and a Role select Owner / Cashier (current =
`metadata.kc_role`, absent = owner); changing it → `POST /admin/kc/staff/:id {role}` → "<email> is now a
cashier/an owner — It takes effect within a minute." (same endpoint as Shop settings > Staff).

### 3.9 Activity map — no zone (`widgets/activity-map.tsx`)
Not mounted anywhere (no `defineWidgetConfig`); dead code like §2.25.


---

## 4. Shared components

### 4.1 `components/kc.tsx` (list-page building blocks)
- `usePhone()` — true under 768px, follows resize (`:7-17`).
- `PageHead({title, hint, children})` — `.kc-head`: h1 (`kc-page-title`, hidden on phones), one-line hint (≤ 65ch), actions on the right.
- `Pills({tabs:[{key,label,count?,alert?}], value, onChange, label, scroll?})` — segmented tabs (`role=tablist/tab`), count after the label
  (red when `alert`); `scroll` keeps one line.
- `Pick({label, value, onChange, options})` — a `<select>` whose first option is the label meaning "everything" (value ""); green border when
  a value is chosen. `ClearFilters({on, onClear})` — "Clear filters" button only while a filter is on.
- `Pager({page, pageSize, count, onPage})` — "1–40 of 230", Previous/Next; hidden when one page.
- `Empty({title, hint, children})`, `RowsSkeleton({rows=4})`, `LoadError({what, onRetry})` ("Could not load X — Check your connection, then
  try again." + Try again).
- `Key({children})` — keyboard hint chip on a button, hidden under 768px.
- `enterNext(e, onLast)` — on the wrapper's keydown: Enter in a text/number input moves focus to the next visible enabled input (and selects
  it); on the last one calls `onLast` (save). Ignores file/search/checkbox inputs and Shift+Enter.

### 4.2 `components/visual.tsx` (colourful pieces)
Tones `green | blue | orange | red | purple | grey` map to Medusa tag tokens (follow dark mode) (`:10-18`).
- `Hero({title, hint, icon, children})` — green gradient banner with lime glow, lime icon tile (hidden on phones), title (`kc-page-title`),
  paragraph, actions (`.kc-hero-actions`). On phones only the actions remain (§1.5); mark the main action `data-kc-fab`, duplicates `data-kc-dup`.
- `StatCard({tone, icon, label, value, hint, active, onClick})` — tinted card, uppercase label, icon chip, big number, hint (hidden on
  phones). With `onClick` it is a tab (`role=tab`, `aria-selected`, ring when active).
- `Callout({tone, icon, title, children})`, `Steps({items:[{title, body}]})` (numbered circles joined by a line), `SectionTitle({tone, icon,
  title, hint, children})`, `IconChip`, `Avatar({name})` (first letter, colour by name hash), `HeadStrip({cols})` (grey table header for grid
  rows, computers only).

### 4.3 Add product / Edit product drawer — `components/add-product.tsx`
Props: `open, onClose, onAdded(p), barcode="", editId=null, checklist=false`. Used by Inventory (`checklist`), the till (unknown barcode,
owner), Purchases ("Add as a new product"). On a phone with `checklist` it is a phone step (`usePhoneStep`, title "Add a product"/"Edit product").
Fields (Enter walks the boxes, last Enter saves — `enterNext`):
1. **Barcode: scan the pack** (max 64, "Scan now, or leave empty"; auto-focused unless opened with a barcode or on touch) + camera Scan
   button. A serial scan while the panel is open lands here (`kc-scan` event) and focus moves to Name. When ≥ 4 chars it is checked live with
   `GET /admin/kc/counter/items?q=<code>` (never cached): if another product owns it → "Already in the shop: <name>. Find it on the
   Inventory page instead." and Save is blocked.
2. **Name** (max 200, ≥ 2 chars).
3. **Photos** (`PhotoStrip`, up to 6; each file is fitted to 1200×1200 JPEG 0.88 by `fitSquare` then uploaded with
   `sdk.admin.upload.create({files})`; error "Photo not uploaded").
4. **Category** (top-level categories from `productCategory.list`), **Brand (optional)** (`sdk.admin.productCollection.list({limit:100})`).
5. Add only: **Selling price (৳)** whole ≥ 1 (required), **Cost price (৳)** ≥ 0 any decimals, **Quantity** whole ≥ 0 (empty = sells
   without limit until counted). Line "৳X profit on each (N%)" or "Costs ৳X more than it sells for".
6. **Old price (৳, crossed out)** whole ≥ 1, optional; kept only when higher than the price ("The old price must be higher than the selling
   price, or it is left out."). Add only: **Expiry month (optional)** (`type=month`).
7. Edit only: **About this product (optional)** textarea (max 20000).
Validation message order (`:75-82`): name → (edit: barcode) → price whole ≥ 1 → cost ≥ 0 → quantity whole ≥ 0 → barcode ≥ 4 → barcode taken.
Shown in the footer once something is typed.
- Add: `POST /admin/kc/products` body `{title, price, cost, quantity, barcode|null, category_id|null, expiry|null, images|null,
  collection_id|null, mrp|null, description: null}` → `{product_id, variant_id, title, organised?[]}`; toast "Product added — <name> is now on
  the website and at the till." (+ "Organised from the description: …").
- Edit: load `GET /admin/kc/products/:id` → `{title, images, category_id, collection_id, barcode, description, mrp}`; save `POST
  /admin/kc/products/:id` body `{title, barcode|null, category_id|null, images|null, collection_id|null, mrp|null, description|null}`;
  toast "Product changed".
- Buttons: "Save and add another" (add only: keeps the drawer, the category and the brand), "Add product"/"Save changes" (Enter). Error toast
  "Product not added". With `checklist` a plain add turns the drawer into **Make the page complete** (§4.4).

### 4.4 Make the page complete — `components/page-checklist-panel.tsx` (+ `lib/page-checklist.ts`)
Reads `sdk.admin.product.retrieve(id, {fields:"id,description,metadata"})`. Nine details (`CHECKLIST`): About this product (the product
description), Why people buy it (`kc_highlights`, done at ≥ 2 lines), How to use it (`kc_how_to_use`), What is inside (`kc_ingredients`), Who it
is for (`kc_who`), Warnings (`kc_warnings`) — textareas max 4000; Made in (`kc_origin`), How much is in the pack (`kc_net_qty`), Batch
number (`kc_batch`) — inputs max 120. Each has a plain hint and a grey example placeholder. Shows "Added: <name>", a progress bar "Page
complete N / 9" (moves while typing, `data-testid="checklist-progress"`), "Already filled in: …", only the missing boxes, or "Every detail is
filled in. Nothing more to do." Buttons "Skip for now", "Save details" → `sdk.admin.product.update(id, {metadata: <only typed keys>,
description?})` (Medusa merges product metadata) → "Page details saved — N of 9 filled in for <name>".

### 4.5 Close the day — `components/cash-closing.tsx` (drawer, till; owner + cashier)
`GET /admin/kc/counter/closing` → `{since, opening, cash_sales, sales, cash_collected?, cash_refunds, expected, last_closed_at,
history[]{id, created_at, counted, carried, expected, difference, note}}`.
Shows "Since the last closing, <date time>" (or "Since this morning…"), rows: Left in the drawer last time, Cash sales (N) +, Cash from
customers who owed + (if any), Cash refunds given −, **Should be in the drawer**. Inputs: **Cash you counted (৳)** (whole ≥ 0, auto-focus),
live "The drawer matches" / "Short by ৳X" / "Over by ৳X"; **Leave in the drawer for tomorrow (৳)** (whole ≥ 0, default 0, must not exceed
counted; "৳X is taken out of the drawer."); **Note (optional)** (max 200). "Close the day" → `POST /admin/kc/counter/closing {counted,
carried, note|null}` → toast "Day closed — The drawer matches. / The drawer is ৳X short/over."; error "Closing not saved".
**Earlier closings** list ("3 Oct, 18:02 · counted ৳X · matched/৳X short/over"); the most recent one has **Correct** (owner only): Cash counted,
Left in the drawer, Note → `POST /admin/kc/counter/closing/:id {counted, carried, note}` → "Closing corrected".

### 4.6 Dues (credit) — `components/counter-dues.tsx` (drawer, till)
`GET /admin/kc/counter/dues` → `{customers[]{phone, name, owed, sales[]{order_id, display_id, created_at, due, left}}, total}`. Title
"Customers who owe · ৳total". Search box (number or name, client-side filter). Each customer: "Name · phone", "KC-12 ৳X · KC-15 ৳Y", owed,
"Take payment" → amount box (default the whole owed, 1…owed, decimals allowed) + Cash/bKash/Card radios + Save/Cancel (Esc) → `POST
/admin/kc/counter/dues {phone, amount, by}` → `{collected, still_owed}` → toast "৳X received — Still owes ৳Y / Nothing more is owed."
Error text "Between ৳1 and ৳owed". Empty: "Nobody owes the shop anything." / "Nobody with that number or name owes anything."

### 4.7 Return at the counter — `components/counter-return.tsx` (drawer, till)
Opened by a receipt scan/typed `KC-209`, the Return button/F4 (code "?" = empty, type or scan), "Undo this sale", or a row's Return.
`GET /admin/kc/counter/returns?code=KC209` → `{id, display_id, created_at, canceled, counter, payment, name, phone, total, paid, refunded,
due_left, items[]{id, title, variant_title, thumbnail, quantity, returned, returnable, unit_refund, line_total, remaining}}` (no retry; error
"No order found for X" + server message). Header: "Counter sale"/"Website order" · date; name/phone or "Walk-in customer"; "Paid ৳X" or "Sold
for ৳X · still owes ৳Y", "· already refunded ৳Z". States: cancelled ("…nothing can be returned"), nothing left ("Everything … has already
been returned." / "Nothing … has been handed over yet…"). Per item a − / N / + stepper up to `returnable`. Refund by: Cash / bKash / Card,
plus "Off what they owe" when `due_left > 0` (default: due when owed, else the way it was paid). Refund preview = Σ `lineRefund(line_total,
remaining, qty) = round(line_total*min(qty,remaining)/remaining, 2)`, capped at paid − refunded (server recomputes). "Confirm return · ৳X" →
`POST /admin/kc/counter/returns {order_id, items:[{id, quantity}], refund_by}` → `{refunded, warning?}` → "Give back ৳X" or "৳X taken off
what they owe — Return saved on KC-n. The items are back in stock."; warning → toast.warning "Return saved".

### 4.8 Photos and pictures
- `PhotoStrip({photos, busy, onAdd, onChange, max=6})` — thumbnails; first is "Main"; others "Make main"; bin removes; an add tile (click
  or drop images) "Add photos"/"Add more"/"Uploading"; hidden multi-file input. Hint about the 1200×1200 square.
- `PicturePicker({url, onSave, wide})` — preview or "No picture"; "Choose a picture"/"Change picture" (uploads via
  `sdk.admin.upload.create`, then `onSave(url)`); "Remove" (`onSave("")`); errors "Upload failed"/"Not saved".
- `CategoryPictures({category, onSaved})` (`components/category-pictures.tsx`) — two cards: **Picture on the home page** (`kc_image`, ~380×340
  transparent PNG) and **Picture in the big banner** (`kc_hero_image`, ~1040×1008, wide preview). Save re-reads
  `sdk.admin.productCategory.retrieve(id, {fields:"id,metadata"})` and sends the whole metadata with the one key set/removed via
  `productCategory.update(id, {metadata})` (category metadata is replaced, not merged). Toast "Picture saved/removed — The shop shows it within a minute."
- `ScanButton({onCode})` — "Scan" via the phone app's camera (Capacitor ML Kit); renders nothing in a browser (§6).
- Documented with their screens: banner spot picker (§2.16), blog editor parts `components/blog/*` (§2.18), `components/settings/*` (§2.22),
  `components/live-map.tsx` (§2.25).

### 4.9 Category products panel — `components/category-products.tsx`
`useShopProducts()`: all products, 200 at a time, `sdk.admin.product.list({limit:200, offset, fields:"id,title,thumbnail,categories.id,
categories.name"})`, sorted by title. Drawer "Products in <category>": description (+ "Products in its sub categories show here too, so tick
them in the sub category."), search box, checkbox "Show only the N in <category>", list of products (checkbox, thumbnail, title, "Also in: …").
Footer "3 to add, 1 to take out" / "No changes yet", Cancel, Save → `sdk.admin.productCategory.updateProducts(catId, {add:[ids], remove:[ids]})`
→ "<cat> saved — N added, M taken out. The shop shows it within a minute." On a phone it is a step (own history entry, `__KC_BACK__`,
title "Products in <cat>").


---

## 5. Medusa's own admin pages the staff still use (must exist in the new admin)

Evidence only from this repository (CSS rules, widget zones, links, e2e). The exact Medusa forms were not opened in a running admin; see §8.

| Medusa page | How the shop reaches it | What staff do there (evidence) | Must exist in the clone |
|---|---|---|---|
| **Orders list** `/app/orders` (+ `?q=`) | sidebar "Orders" (Today group, `keencares.css:103`), phone More "All orders", Support's "Order #n" link `/orders?q=<n>` | look up any order (website and counter); phones render it as cards (`phone-layout.spec.ts:12-18`) | a searchable order list (number, customer, date, payment/fulfilment status, total) |
| **Order details** `/app/orders/:id` | Order desk `#n`, till "Today's counter sales", Reminders "Last orders" | the **Order cockpit** widget (§3.1) is the main work; Medusa's own sections are behind "Show advanced details (payments, fulfilment, edits, JSON)" (the button's own words, `order-cockpit.tsx:357`) | the cockpit, plus an "advanced" view with payments, fulfilments, edits and the raw record (the cockpit's own hand-delivery note says a tracking ID also marks the parcel shipped "so the order's history stays true", `order-cockpit.tsx:305`) |
| **Products list** `/app/products` | sidebar "Products", Import's "See the products", phone More | browse products; Medusa's create form is replaced by Inventory's Add product for daily work | product list with search and a link to details |
| **Product details** `/app/products/:id` | Inventory "Page N/9 · fill in", dashboard Running low, Reviews product link | **Product simple view** (§3.2) and **Product page details** (§3.3) widgets; the **Media** and **Variants** cards stay visible (CLAUDE.md "Admin product page"); the other Medusa cards are hidden by default | product editor with at least media, the description, variants and the shop's details card; barcodes match a variant's `barcode`, `ean`, `upc` or `sku` (CLAUDE.md), so those variant fields are needed. The full Medusa field list is not verified (§8) |
| **Customers** `/app/customers` (+ details) | sidebar "Customers", phone More | look up customers (phone layout tested: `phone-layout.spec.ts:12`) | customer list and detail (name, e-mail, phone, orders) |
| **Categories** `/app/categories` and `/:id` | hidden in the sidebar (`:114`); "More options" on the Categories page; links from the Subcategories widget | ranking (drag) and Medusa's full category form; widgets §3.4 and §3.5 sit here | the shop's Categories page covers the daily work; the clone also needs **category ordering** (rank) — Medusa's ranking screen is the only way today (CLAUDE.md) |
| **Promotions** `/app/promotions` | hidden (`:128`); Discount codes' "More options" | rules, campaigns, usage limits for the rare case; loyalty vouchers are promotions too (`limit: 1`) | either a full promotion editor or a decision that the short page plus server-made vouchers is enough |
| **Price lists** `/app/price-lists` | hidden (`:118`), reachable by address | automatic sales are price lists of type `sale` marked `kc_sale`; prices are set on Inventory | not needed for staff if Automatic sales and Inventory exist; keep read access for support |
| **Inventory** `/app/inventory` | hidden (`:116`); Inventory's "Advanced settings" link | locations, reservations, levels for the rare case | a read view of stock levels/reservations is enough |
| **Product options** | hidden (`:484`) | not used (every product has one "Pack" option) | no |
| **Settings > Store** `/app/settings/store` | Settings | widget "Shop settings link" (§3.7); the store record holds all `metadata.kc_*` settings | store name/currency/region basics; shop settings live on Shop settings |
| **Settings > Users** `/app/settings/users` and `/:id` | Settings | widget **Staff role** (§3.8); invite/delete users (Shop settings > Staff now adds and removes without e-mail) | user list; role select; covered by Shop settings > Staff |
| **Settings > others** (not verified: which Medusa settings pages staff open is not visible in this repo) | Settings link (hidden for cashiers, `keencares.css:237`) | delivery fees and region payment providers are written by `sync-settings` from `.env`, not by hand | at least a theme (light/dark) choice and sign-out; the rest is developer setup (§8) |
| **Login / invite / reset password** `/app/login` etc. | — | e-mail + password sign-in (`e2e/pages/admin-order.page.ts:75-90`: "Email" box, password, "Continue with Email"); the **Login brand** widget (§3.6) | sign-in screen with the shop's look; session cookie auth (`POST /auth/user/emailpass`, `DELETE /auth/session`); signed-out visitors are sent to login (`order-desk.spec.ts:135`) |

Medusa API calls the shop's screens make directly (the Rust backend must answer these or the new admin must call new endpoints):
`GET /admin/stores` + `POST /admin/stores/:id` (language, whole metadata), `GET /admin/users/me` (role, sheet e-mail), `GET /admin/promotions`,
`POST /admin/promotions`, `POST/DELETE /admin/promotions/:id`, `GET /admin/products?q=&limit&fields`, `GET /admin/product-categories`,
`sdk.admin.product.list/retrieve/update`, `sdk.admin.productCategory.list/retrieve/create/update/delete/updateProducts`,
`sdk.admin.productCollection.list`, `sdk.admin.upload.create` (files → `{files[{url}]}`), `GET/POST/DELETE /admin/blog-posts[/:id]`,
`DELETE /auth/session`.

---

## 6. Print, scanner, camera and sounds in the browser

**Printing** (`lib/kc.ts:88-90`): `openPrint(doc, ids)` opens `GET /admin/kc/print?doc=invoice|slip|label|receipt&ids=a,b&auto=1` in a new tab
(`noopener`); the session cookie authorises it; `auto=1` makes the page print itself. Used by: Order desk bulk Labels / Packing slips / Invoices;
Order cockpit Invoice / Packing slip / Label; till Print receipt (P) and Receipt per sale. Barcode labels: `GET /admin/kc/print/barcodes?
variant_id=&count=&size=38x25|50x30&auto=1` (Inventory > Labels; a product with no barcode gets a shop barcode). The month report opens
`GET /admin/kc/report?month=YYYY-MM[&format=csv]` the same way. Receipts carry `KC<display_id>` as Code 128 and QR, which the till reads
back as a return (`RECEIPT = /^KC-?\d{1,9}$/i`, `routes/counter/types.ts:26`). In the Android app the print page calls a `KcPrint` bridge
(server-side print HTML; CLAUDE.md); the desktop app catches these `window.open` calls to print silently.

**Keyboard-mode scanner**: types into the focused box and presses Enter (the till's scan box, Inventory search, purchase search, Add product's
barcode box). A string of 8–14 digits is treated as a barcode at the till (`looksLikeBarcode`).

**Serial scanner** (`lib/scanner.ts`, Web Serial, Chrome/Edge): `useScanner(onCode)` → `{supported, on, connect}`. "Connect scanner" calls
`navigator.serial.requestPort()`; afterwards the remembered port auto-opens on load and on plug-in (`connect` event). Port opened at 9600 baud,
DTR and RTS raised; text split on CR/LF, or ended by 150 ms of silence. **`kc-scan` event**: while an element `#ap-barcode` exists (the Add
product panel is open), a scan is dispatched as `window` `CustomEvent("kc-scan", {detail: code})` instead of the page's handler, and Add product
fills its barcode box and focuses the name. Used by the till, Inventory and Purchases.

**Camera scanner** (`lib/scanner.ts:64-91`, `components/scan-button.tsx`): only inside the phone app (Capacitor + ML Kit
`BarcodeScanner`); "Scan" buttons are not rendered in a browser. First use may install Google's scanner module ("Getting the scanner ready for
the first time. Try again in a minute."); cancelling returns nothing.

**Sounds** (`lib/sound.ts`, Web Audio, no files): `play("add")` short square beep 1850 Hz; `play("error")` two low sawtooth buzzes; `play("sale")`
a two-note "ka-ching". Unlocked on the first pointer/key event. Off switch = the till's bell (`localStorage["kc-till-sound"] = "off"`).
Vibration: 6 ms on shell taps, 8 ms on add, [18,40,18] on a sale.

**Other browser storage the admin uses** (per device): `kc-lang`, `kc-menu`, `kc-more-recent`, `kc-till-sound`, `kc-recent-items`,
`kc-counter-view`, `kc-held-sales` (legacy, migrated), `kc-label-size`, `kc-order-advanced`, `kc-product-all`.

---

## 7. Checklist: screen → endpoints → who → phone

Owner = any non-cashier login. A cashier is limited by the server to the till paths (§1.6); every row marked "owner" is refused to cashiers.

| Screen | Main endpoints | Who | Phone (< 768px) |
|---|---|---|---|
| Shell / menu / sheet | `GET /admin/users/me`, `DELETE /auth/session`, `GET/POST /admin/stores[/:id]` (language) | all (cashier: no shell, till only) | tab bar, top bar, More sheet (< 1024px) |
| Dashboard `/dashboard` | `GET /admin/kc/dashboard`, `GET /admin/kc/report` | owner | own `PhoneDashboard`; Needs you swipe row; report folded |
| Counter sale `/counter` | `GET/POST /admin/kc/counter/sales`, `POST …/sales/:id`, `GET …/items`, `POST …/barcode`, `GET …/customer`, `POST …/loyalty`, `GET/POST/DELETE …/held[/:id]`, `GET/POST …/closing[/:id]`, `GET/POST …/dues`, `GET/POST …/returns`, `GET /admin/kc/print`, `productCategory.list` | owner + cashier (owner-only: new product, payment fix, closing correction) | three screens with history (products + pay bar → Bag → Payment → Done); "⋯" menu; one-tap Exact cash |
| Inventory `/stock` | `GET /admin/kc/stock`, `POST /admin/kc/counter/{stock,cost,price,expiry}`, `GET/POST/DELETE /admin/kc/writeoffs[/:id]`, `GET /admin/kc/print/barcodes`, `GET/POST /admin/kc/products[/:id]`, `GET /admin/product-categories` | owner | row cards; "Cost, labels ▾" fold; Add product FAB; Add/Edit is a phone step |
| Purchases `/purchases` | `GET/POST /admin/kc/purchases`, `POST/DELETE …/:id`, `POST …/pay-supplier`, `GET …/reorder`, `GET …/facts`, `GET /admin/kc/counter/items` | owner | New purchase FAB; New purchase is a phone step |
| Order desk `/cod-queue` | `GET /admin/kc/cod-queue`, `POST /admin/kc/courier-sync`, `POST /admin/kc/orders/:id/{confirmation,courier}`, `POST/DELETE …/restock`, print | owner | order cards; filters folded; print bar only when ticked; refresh icon |
| Order cockpit (widget) | `GET /admin/kc/orders/:id/risk`, `POST …/{confirmation,courier,delivered}`, `POST/DELETE …/restock`, `POST /admin/kc/courier-sync`, print | owner | stacked cards |
| Courier settings `/couriers` | `GET/POST /admin/kc/couriers`, `POST /admin/kc/couriers/check` | owner | folds start closed; sticky Save bar |
| Discount codes `/discounts` | `GET/POST /admin/promotions`, `POST/DELETE /admin/promotions/:id`, `GET/POST /admin/kc/sales`, `POST/DELETE …/:id`, `POST …/:id/refresh`, `GET /admin/products`, `GET /admin/product-categories` | owner | two tabs; forms behind New buttons |
| Tax `/tax` | `GET/POST /admin/kc/tax`, `GET/POST /admin/kc/tax/products`, `POST /admin/kc/tax/category`, `GET /admin/kc/counter/items` | owner | stacked |
| Reminders `/reminders` | `GET/POST /admin/kc/crm`, `GET …/crm/customer`, `GET/POST …/crm/lasts`, `POST …/crm/settings` | owner | line and customer cards |
| Expenses `/expenses` | `GET/POST /admin/kc/expenses`, `POST/DELETE …/:id` | owner | 3-column kind grid; Add expense hidden (`data-kc-dup`) |
| History `/history` | `GET /admin/kc/activity` | owner | filters folded behind "Filter" |
| E-mails `/emails` | `GET /admin/kc/email-preview?template=` (iframe) | owner | 2×2 template tiles |
| Import `/import` | `POST /admin/kc/import/preview` (multipart), `POST …/import/start`, `GET /admin/kc/import` | owner | stacked; full-width Import button |
| Loyalty `/loyalty` | `GET/POST /admin/kc/loyalty`, `POST …/loyalty/adjust` | owner | balances first as cards; rules folded at the end |
| Popups `/popups` | `GET/POST /admin/kc/popups`, `POST/DELETE …/:id`, `GET /admin/promotions`, upload | owner | Add popup FAB; form is a phone step |
| Banners `/banners` | `GET/POST /admin/kc/banners`, `POST/DELETE …/:id`, `productCategory.list`, upload | owner | Add banner FAB; form is a phone step |
| Blog `/blog` | `GET /admin/blog-posts` | owner | small cover rows |
| Blog post `/blog/:id` | `GET/POST/DELETE /admin/blog-posts[/:id]`, upload | owner | single column |
| Bundles `/bundles`, `/bundles/:id` | `GET/POST/DELETE /admin/kc/bundles[/:id]`, `product.list` | owner | New bundle FAB |
| Reviews `/reviews` | `GET /admin/kc/reviews`, `POST …/:id` | owner | 2×2 tabs; full-width actions |
| Categories `/shop-categories` | `productCategory.list/create/update/delete/updateProducts`, `product.list`, upload | owner | one-line rows open on tap; New category FAB; products panel is a step |
| Shop settings `/shop-settings` | `GET/POST /admin/kc/{delivery,shop-details,display,product-page,rules}`, `GET/POST/DELETE /admin/kc/staff[/:id[/password]]`, `GET /admin/kc/customers`, `POST …/customers/:id/password`, `POST /admin/stores/:id` | owner | each setting is a step (app bar title + back) |
| Support `/support` | `GET /admin/kc/support-tickets`, `POST …/:id` | owner | 2×2 tabs |
| Ads `/ads` | `GET /admin/kc/ads`, `GET/POST /admin/kc/meta`, `POST /admin/kc/meta/check` | owner | two-line rows |
| Live activity `/analytics` (unlisted) | SSE `GET /admin/kc/analytics-stream` | owner | map 320px tall |
| Widgets on Medusa pages | product: `product.update`; category: `productCategory.*`, upload; user: `POST /admin/kc/staff/:id` | owner | — |

Counts: **26 screens** (24 route folders incl. the unlisted `analytics`, plus `blog/[id]` and `bundles/[id]`), **9 widgets** (8 mounted on Medusa
pages + the unmounted `activity-map`), plus the shell (side menu, phone tab bar/top bar/More sheet, cashier redirect, login look).

---

## 8. Not covered / to check in a running admin

- Medusa 2.22's own pages (orders, products, customers, categories ranking, promotions, price lists, inventory, settings, users) were not
  opened; §5 lists only what the repository shows staff rely on. Their exact fields need a look at the running admin before the clone copies them.
- Bangla wording: every string has a Bangla twin in the code (`<T bn>` / `tt(en, bn)`); this document quotes English only. The clone must take
  the Bangla text from the source files, not invent it. English-only screens today: Popups, Banners, Blog, Bundles, Reviews, Support, E-mails,
  Order cockpit, Product page details, Live activity.
- Server-side rules behind each endpoint (validation, money, stock, idempotency) belong to the API specs; this file states only what the
  screens send and show. The print pages, the e-mail preview HTML and the CSV/Excel report are server-rendered and not described here.
- `components/live-map.tsx` (Leaflet map), `widgets/activity-map.tsx` (unmounted), `lib/blog-paste.ts` / `lib/blog-clean.ts` were summarised from
  their comments and CLAUDE.md, not traced line by line.
- Outside `backend/src/admin` and not covered: the desktop app's offline till (`desktop/till.html`, silent printing) and the phone-app wrapper
  (`mobile/`, the Android `KcPrint` bridge and camera plugin); they load this admin and add device features.
- CLAUDE.md calls the live-activity screen unreachable; it is not in a menu, but `/app/analytics` works by address and an e2e test opens it.
- Per-screen `path:line` citations are sparse in §2.3–§2.25; Appendix A gives the source line of every API call instead.

---

## Appendix A. Every API call in `backend/src/admin`, by source line

From a grep of `sdk.client.fetch`, `sdk.admin.*`, `fetch(`, `window.open(` and `openPrint(`; the method is read from the call itself
(GET when none is given). `:id` = a value. Helpers in `lib/kc.ts`, `lib/blog.ts`, `lib/bundles.ts` and `lib/lang.tsx` are listed where they are
defined; the screens call them by name.

- `components/add-product.tsx`: 48 GET /admin/kc/products/:id; 63 GET /admin/kc/counter/items; 71 sdk.admin.productCategory.list; 91 POST /admin/kc/products/:id; 92 POST /admin/kc/products; 117 sdk.admin.productCollection.list
- `components/cash-closing.tsx`: 25 GET /admin/kc/counter/closing; 31 POST /admin/kc/counter/closing/:id; 40 POST /admin/kc/counter/closing
- `components/category-pictures.tsx`: 24 sdk.admin.productCategory.retrieve; 28 sdk.admin.productCategory.update
- `components/category-products.tsx`: 18 sdk.admin.product.list; 61 sdk.admin.productCategory.updateProducts
- `components/counter-dues.tsx`: 23 GET /admin/kc/counter/dues; 25 POST /admin/kc/counter/dues
- `components/counter-return.tsx`: 35 GET /admin/kc/counter/returns; 49 POST /admin/kc/counter/returns
- `components/page-checklist-panel.tsx`: 18 sdk.admin.product.retrieve; 41 sdk.admin.product.update
- `components/settings/customer-password.tsx`: 24 GET /admin/kc/customers; 31 POST /admin/kc/customers/:id/password
- `components/settings/delivery.tsx`: 10 GET /admin/kc/delivery; 41 POST /admin/kc/delivery
- `components/settings/display.tsx`: 13 GET /admin/kc/display; 15 POST /admin/kc/display; 23 POST /admin/kc/display
- `components/settings/product-page.tsx`: 60 GET /admin/kc/product-page; 71 POST /admin/kc/product-page
- `components/settings/shop-details.tsx`: 44 GET /admin/kc/shop-details; 59 POST /admin/kc/shop-details
- `components/settings/shop-rules.tsx`: 14 GET /admin/kc/rules; 22 POST /admin/kc/rules
- `components/settings/staff.tsx`: 11 GET /admin/kc/staff; 29 POST /admin/kc/staff; 34 POST /admin/kc/staff/:id; 39 POST /admin/kc/staff/:id/password; 44 DELETE /admin/kc/staff/:id
- `lib/blog.ts`: 22 GET /admin/blog-posts; 24 GET /admin/blog-posts/:id; 27 POST /admin/blog-posts; 30 POST /admin/blog-posts/:id; 33 DELETE /admin/blog-posts/:id; 36 sdk.admin.upload.create
- `lib/bundles.ts`: 21 GET /admin/kc/bundles; 22 GET /admin/kc/bundles/:id; 24 POST /admin/kc/bundles/:id; 25 DELETE /admin/kc/bundles/:id
- `lib/kc.ts`: 68 POST or DELETE /admin/kc/orders/:id/restock; 69 GET /admin/kc/orders/:id/risk; 71 POST /admin/kc/orders/:id/confirmation; 73 POST /admin/kc/orders/:id/courier; 75 GET /admin/kc/cod-queue; 76 POST /admin/kc/courier-sync; 78 POST /admin/kc/orders/:id/delivered; 90 window.open /admin/kc/print
- `lib/lang.tsx`: 24 GET /admin/stores; 36 GET /admin/stores; 38 POST /admin/stores/:id
- `routes/ads/page.tsx`: 41 GET /admin/kc/meta; 46 POST /admin/kc/meta; 47 POST /admin/kc/meta/check; 55 POST /admin/kc/meta; 130 GET /admin/kc/ads
- `routes/banners/page.tsx`: 50 GET /admin/kc/banners; 54 POST /admin/kc/banners/:id; 63 POST /admin/kc/banners/:id; 68 DELETE /admin/kc/banners/:id; 103 sdk.admin.productCategory.list
- `routes/bundles/[id]/page.tsx`: 50 sdk.admin.product.list
- `routes/cod-queue/page.tsx`: 119 openPrint → GET /admin/kc/print; 120 openPrint → GET /admin/kc/print; 121 openPrint → GET /admin/kc/print
- `routes/counter/done-step.tsx`: 31 openPrint → GET /admin/kc/print
- `routes/counter/page.tsx`: 64 GET /admin/kc/counter/held; 66 POST /admin/kc/counter/held; 73 GET /admin/kc/counter/sales; 76 sdk.admin.productCategory.list; 80 GET /admin/kc/counter/items; 111 GET /admin/kc/counter/items; 121 POST /admin/kc/counter/barcode; 144 POST /admin/kc/counter/sales/:id; 182 GET /admin/kc/counter/customer; 187 POST /admin/kc/counter/loyalty; 205 POST /admin/kc/counter/sales; 271 DELETE /admin/kc/counter/held/:id; 275 DELETE /admin/kc/counter/held/:id; 307 openPrint → GET /admin/kc/print
- `routes/counter/todays-sales.tsx`: 39 openPrint → GET /admin/kc/print
- `routes/couriers/page.tsx`: 216 POST /admin/kc/couriers/check; 220 POST /admin/kc/couriers; 321 GET /admin/kc/couriers
- `routes/dashboard/bento.tsx`: 53 window.open /admin/kc/report; 57 window.open /admin/kc/report
- `routes/dashboard/list.tsx`: 21 window.open /admin/kc/report; 26 window.open /admin/kc/report
- `routes/dashboard/page.tsx`: 21 GET /admin/kc/dashboard
- `routes/dashboard/phone.tsx`: 163 window.open /admin/kc/report; 167 window.open /admin/kc/report
- `routes/discounts/page.tsx`: 34 GET /admin/promotions; 46 POST /admin/promotions; 55 POST /admin/promotions/:id; 60 DELETE /admin/promotions/:id; 69 POST /admin/promotions/:id; 167 GET /admin/kc/sales; 168 GET /admin/product-categories; 171 GET /admin/products; 184 POST /admin/kc/sales/:id; 196 POST /admin/kc/sales/:id; 201 POST /admin/kc/sales/:id/refresh; 206 DELETE /admin/kc/sales/:id
- `routes/expenses/page.tsx`: 55 GET /admin/kc/expenses; 61 POST /admin/kc/expenses; 70 DELETE /admin/kc/expenses/:id; 80 POST /admin/kc/expenses/:id
- `routes/history/page.tsx`: 29 GET /admin/kc/activity
- `routes/import/page.tsx`: 135 GET /admin/kc/import; 142 POST /admin/kc/import/preview; 147 POST /admin/kc/import/start
- `routes/loyalty/page.tsx`: 35 POST /admin/kc/loyalty; 84 POST /admin/kc/loyalty/adjust; 115 GET /admin/kc/loyalty
- `routes/popups/page.tsx`: 109 GET /admin/kc/popups; 114 POST /admin/kc/popups/:id; 126 POST /admin/kc/popups/:id; 131 DELETE /admin/kc/popups/:id; 148 GET /admin/promotions
- `routes/purchases/page.tsx`: 40 POST /admin/kc/purchases/pay-supplier; 86 GET /admin/kc/purchases; 89 GET /admin/kc/purchases/reorder; 92 GET /admin/kc/counter/items; 108 POST /admin/kc/purchases; 127 GET /admin/kc/purchases/facts; 139 POST /admin/kc/purchases/:id; 144 DELETE /admin/kc/purchases/:id
- `routes/reminders/page.tsx`: 41 POST /admin/kc/crm; 67 window.open wa.me (WhatsApp); 138 GET /admin/kc/crm/customer; 318 GET /admin/kc/crm/lasts; 320 POST /admin/kc/crm/lasts; 355 POST /admin/kc/crm/settings; 385 GET /admin/kc/crm
- `routes/reviews/page.tsx`: 42 GET /admin/kc/reviews; 49 POST /admin/kc/reviews/:id
- `routes/shop-categories/page.tsx`: 41 sdk.admin.productCategory.list; 54 sdk.admin.productCategory.create; 64 sdk.admin.productCategory.update; 69 sdk.admin.productCategory.delete
- `routes/shop-settings/page.tsx`: 38 GET /admin/kc/display; 39 GET /admin/kc/rules
- `routes/stock/page.tsx`: 70 POST /admin/kc/counter/stock; 87 POST /admin/kc/counter/cost; 102 POST /admin/kc/counter/price; 116 POST /admin/kc/counter/price; 131 POST /admin/kc/counter/expiry; 144 POST /admin/kc/writeoffs; 153 window.open /admin/kc/print/barcodes; 312 GET /admin/product-categories; 317 GET /admin/kc/stock; 334 GET /admin/kc/writeoffs; 336 DELETE /admin/kc/writeoffs/:id
- `routes/support/page.tsx`: 45 GET /admin/kc/support-tickets; 53 POST /admin/kc/support-tickets/:id
- `routes/tax/page.tsx`: 69 GET /admin/kc/tax; 70 GET /admin/kc/tax/products; 76 GET /admin/kc/counter/items; 83 POST /admin/kc/tax; 92 sdk.admin.productCategory.list; 96 POST /admin/kc/tax/category; 107 POST /admin/kc/tax/products
- `theme/mobile-shell.js`: 189 GET /admin/users/me; 208 DELETE /auth/session
- `widgets/category-subcategories.tsx`: 27 sdk.admin.productCategory.list; 35 sdk.admin.productCategory.create
- `widgets/order-cockpit.tsx`: 205 openPrint → GET /admin/kc/print; 227 openPrint → GET /admin/kc/print; 250 openPrint → GET /admin/kc/print; 253 openPrint → GET /admin/kc/print; 254 openPrint → GET /admin/kc/print
- `widgets/product-extras.tsx`: 62 sdk.admin.product.update
- `widgets/staff-role.tsx`: 19 POST /admin/kc/staff/:id
