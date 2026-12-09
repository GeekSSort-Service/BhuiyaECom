# Storefront design system

The look of the BhuiyaECom shop (`src/app/(shop)/globals.css`, `src/shop/**`). Layout and behaviour follow shwapno.com; the
brand, colours, words and pictures are our own (RULES.md section 5). Shoppers are mostly on a phone: design at 390 px first,
then check at 1568 px. Tokens live in `@theme` in `src/app/(shop)/styles/tokens.css`; this file says why and how to use them.

## Where the CSS lives

`src/app/(shop)/globals.css` only imports Tailwind and one plain CSS file per component group from `src/app/(shop)/styles/`
(`tokens.css`, `header.css`, `page-card.css`, `home-hero.css`, `home-sections.css`, `bag-float.css`, `product-page.css`,
`listing-pages.css`, `footer.css`, `responsive.css`, `forced-colors.css`), in that order: the order is the cascade, and each file
wraps its rules in `@layer components`. These files style the older components (header, card, home sections, product page, footer).

**Styling rule (owner, 2026-12-09):** new components are styled with **Tailwind utility classes in the markup** (the UI basics in
`src/shop/ui` are the model), using the `@theme` tokens as Tailwind names (`bg-brand`, `text-ink`, `border-line`, `rounded-pill`,
`shadow-card`, `ease-out-soft`, `animate-shimmer`). No hex in class strings: a missing colour, shadow or keyframe becomes a token in
`@theme` (tokens.css), documented here. Variants live in a const map inside the component; every component takes `className` and
merges it with `cn()` (`src/shop/ui/cn.ts`: clsx + tailwind-merge, taught our theme names), so a caller can override one property.
Use Tailwind variants for states (`hover:`, `focus-visible:`, `disabled:`, `aria-busy:`, `aria-[current=page]:`, `motion-safe:`,
`motion-reduce:`, `forced-colors:`). The named classes in `styles/` stay for the older components until they are touched; delete a
rule there only when nothing uses it. Utilities are in a later cascade layer than `components`, so they win over those files.

## Brand idea

**"The market stall, at your door."** Fresh, generous and trustworthy: a juicy **tangerine** for energy and appetite (the bar,
the buttons, the moments that matter), a warm **espresso** for weight and trust (words, the search button, the bag, the
footer), and a **leaf green** used sparingly for freshness and good news. White cards on a warm cream page, so the food is the
colour. The orange is ours: shwapno is red `#DF0000` and lemon `#FFD814`; we use neither, and no red-and-yellow pairing.
Premium through restraint: one strong colour per surface, soft depth and rounded shapes, not decoration.

- **Mark:** a tangerine grocery bag with a green leaf and a cut-out smile on an espresso rounded square; on the dark footer the
  tile turns tangerine and the bag espresso (`src/shop/layout/BrandMark.tsx`, decorative, `aria-hidden`). The wordmark is the
  shop name in the display face, weight 800, espresso on the bar. Until the owner supplies a logo (PLAN.md open question 5),
  this is the logo.
- **Voice:** short, warm, plain English ("Add to bag", "Sold out", "See all"). Sentence case everywhere; no all-caps headings.

## Colour

**Decision:** the brand tangerine is a **fill with dark words on it**, not a background for white words. White on an orange
bright enough to look appetising fails (white on `#F7791F` is 2.72:1); a "burnt" orange that passes with white (about
`#C2520B`, 4.66:1) looked rusty and dull next to food. So the bar, buttons and selected chips are tangerine with espresso words
(6.35:1), and orange as words, links and focus rings on light backgrounds is `brand-deep` (7.37:1 on white). Ratios are
WCAG 2.x, measured with a script (sRGB relative luminance), not estimated. Text needs 4.5:1, large text and UI edges 3:1.

| Token | Hex | Use | Contrast (measured) |
|---|---|---|---|
| `brand` | `#F7791F` | header bar, primary buttons (Button, `.btn`, Shop now), selected chips, tile names, bag count, section stroke | ink on it 6.35; on `night` 6.14; never text on white (2.72) |
| `brand-strong` | `#EB6A12` | hover/press of `brand`, edge of selected chips | ink on it 5.44 |
| `brand-deep` | `#923B06` | orange words and links, text on tints, focus ring on light, stepper signs | on white 7.37; on `surface` 6.91; on `brand-tint` 6.66; on `brand-tint-strong` 5.87; white on it 7.37 |
| `brand-edge` | `#D9600D` | 1 px rim of the white search pill on the bar | 3.73 against the white field |
| `brand-tint` | `#FFF1E6` | category button, hovers, See all, deal panel, quantity stepper, empty-state disc | ink 15.63, muted 5.95 on it |
| `brand-tint-strong` | `#FFE0C6` | hover of tints, tint edges | `brand-deep` on it 5.87 |
| `accent` (honey) | `#FFBE3D` | sparingly: "Most picked" badge, hero sun and art | ink on it 10.45; never text |
| `accent-soft` / `accent-ink` | `#FFF5DB` / `#7A4E00` | category-tile tint 2 | 6.63 |
| `fresh` (leaf) | `#2E7D32` | sparingly: "New" badge, delivery dot, success | white on it 5.13; on white 5.13 |
| `fresh-deep` / `fresh-tint` | `#1E5C24` / `#E8F4E4` | "In stock" pill, "Top seller" badge, delivery words, tile tint 3 | 7.08 on the tint; white on deep 8.04 |
| `leaf` | `#6CC04A` | the mark's leaf, drawings only | never text |
| `plum` / `plum-tint` | `#86325E` / `#F9EAF1` | category-tile tint 4 | 6.87 |
| `sale` | `#C40F3A` | discounted now-price, discount flag; errors (Alert, field errors) always with an icon and words | on white 6.04; white on it 6.04; on `surface` 5.66 |
| `sale-soft` | `#FDECEF` | deal backgrounds | sale on it 5.30 |
| `ink` (espresso) | `#241811` | text; dark fills on the bar (search button, bag button), wordmark | on white 17.30; on `surface` 16.22 |
| `muted` | `#6A5A4F` | secondary text, old price, placeholder | on white 6.59; on `surface` 6.18 |
| `line` | `#EFE4DA` | card and divider lines (decorative) | - |
| `line-strong` | `#9C8576` | field and pagination edges, option boxes, "Sold out" pill | on white 3.48; on `surface` 3.26 |
| `surface` | `#FBF7F2` | page background (warm cream), picture frames | - |
| `night` | `#2A1A12` | footer, bag-tab total, hero panel start | white 16.73; `night-text` 12.89; `brand` 6.14 |
| `night-text` | `#F1DFCD` | footer text | 12.89 on `night` |

**Sale red vs the orange** (OKLab distance x100, about 10 or more reads as clearly different; colour-blind views simulated with
Machado 2009): sale vs `brand` 21.5 (protan 24.5, deutan 19.8, tritan 14.1); sale vs `brand-deep` 12.0 (protan 5.7, deutan 6.6,
tritan 10.9). The red leans crimson and `brand-deep` was darkened so the two also differ in lightness. Still, colour is never
the only cue: a discount always has a struck-out old price ("Was ..." for screen readers) or a written flag ("K5 OFF").

**Focus rings** (3 px, each 3:1 or more against what is behind it): `brand-deep` on white, cream and tints (6.66 to 7.37);
espresso on the tangerine bar and around the search pill (6.35); white inside the espresso search button (17.30); white on the
hero panel (4.66 at its lightest stop); `brand` on the footer (6.14).

Rules: tangerine and honey are never text on white. Red means "money off", or an error spelled out in words next to it. Green means fresh, in stock or
done, sparingly, always with a word. Forced-colours mode: every component edge is a real (possibly transparent) border, so it
survives; rings become `Highlight`. No dark mode yet (`color-scheme: light`); when added, map these tokens, do not add new
ones. Shadows are warm (`rgb(52 28 12 / x)`).

## Type

- **Faces (no download):** `--font-sans` = `system-ui` stack (SF, Segoe, Roboto); `--font-display` = `ui-rounded` (SF Pro Rounded
  on Apple) then the system face. No web font is installed in `node_modules`, and system faces cost no bytes and no layout shift
  on PNG mobile networks.
- **Scale (rem):** 0.6875 badge · 0.75 meta · 0.8125 small · 0.875 chip/button-sm · 0.9375 body-sm/card title/button ·
  1 body · 1.125 price (1.25 in a card wider than 13 rem) · 1.3125-1.5 wordmark · page title `clamp(1.375rem, 1.1rem + 1.2vw,
  1.875rem)` (max/min 1.36, inside the 2.5 limit) · section heading 1.25-1.5 (display, 800).
- Weights: 600 titles and links, 700 buttons, 800 prices, headings and the wordmark. Prices use `tabular-nums`.
- Form fields are at least 16 px (`max(1rem, 1em)`) so iOS does not zoom.

## Space, shape, depth, motion

- **Layout:** page column `--page-max` 80rem; `--gutter` 1rem on a phone, 1.5rem from 48rem. Full-width bars keep content in the
  column with `--bleed` padding (no wrapper elements). One breakpoint (48rem) for page chrome; components use container queries.
- **Spacing:** 4 px steps (0.25rem); common: 0.5, 0.75, 1, 1.5, 2, 3rem.
- **Radius:** `sm` 0.5 (rows) · `md` 0.75 (picture frames) · `lg` 1 (cards, empty states) · `xl` 1.25 (panels, sheets) ·
  `pill` (buttons, chips, search, badges).
- **Shadow:** `card` (rest) · `raised` (hover) · `overlay` (popover panel, drawers). Shadows are warm brown-black, never grey.
- **Motion:** `--duration-fast` 120ms (press, colour) · `--duration-base` 180ms (hover lift, panel) · `--ease-out-soft`.
  Animate only `opacity`, `translate`, `scale`, `rotate`. Under `prefers-reduced-motion: reduce` nothing moves; fades stay.
- **Targets:** every link and button at least 44 px tall on touch (`min-block-size: 2.75rem`). A chip can look smaller (the
  pill is drawn by `::before`), the hit area cannot.

## Components (built)

**Header** (`.site-header`, sticky). Tangerine bar, then the white category bar.
- Phone: row 1 brand + actions slot (bag), row 2 the search full width. The header sticks at `top: -3.125rem`, so the brand
  row scrolls away and search + categories stay (about 104 px). From 48rem: one row, brand | search (centred, max 46rem) |
  actions, and the whole header sticks (about 112 px). `scroll-padding-block-start: 7.5rem` keeps focused items clear of it.
- Grid areas `brand`, `search`, `actions`: later items (bag, sign-in, delivery-slot chip) go in `actions`, not new rows.

**Search** (`.search-form`, `.search-input`, `.search-submit`). White pill with a `brand-edge` rim and a soft shadow; the espresso
round button with a white icon sits inside its end (44x44 phone, 64x44 desktop). The ring is drawn on the pill
(`:has(:focus-visible)`), espresso. Suggestions
(later) open as a popover anchored under the pill, same panel style as the category panel.

**Category bar** (`.category-bar`, `.category-button`, `.category-chips`). Phone: the tinted "Shop by category" pill, then the
top-level categories as a sideways-scrolling row of pills (snap, edge fade, no scrollbar). Desktop: the same button with a
chevron, then the categories as plain text links with a tinted hover. Open state: the button turns solid tangerine with ink
words, chevron flips. `aria-current="page"` on a chip makes it solid tangerine and bold (the shape changes too, not only the
colour).

**Category panel** (`.category-panel`, native `popover="auto"`). Anchored with `anchor()` under the bar, with a fixed-offset
fallback. Phone: full-width sheet from under the bar to at most the screen bottom, one section per category (bold row with a
chevron, children as pills). Desktop: rounded panel under the button, up to 4 balanced CSS columns (narrower when there are
fewer than 4 categories), children as a plain list. Light tinted backdrop; fade + 8 px drop in.

**Product card** (`.card`, the card guide). White, radius `lg`, line border, `card` shadow; hover: lift 2 px, `raised`
shadow, title turns `brand-deep`; press: scale 0.985; keyboard: 3 px `brand-deep` ring on the whole card. Regions in order:
picture (square, white frame, `object-fit: contain`, 6% inset; no picture = tinted frame with the outline bag), then
`.delivery-line` (optional), title (2 lines kept, clamped), then the content `div` (price, sold-out, a full `Button`). Corner slots:
`DiscountFlag` top-left (`absolute top-2 start-4`), `Badge` top-right (`absolute top-4 end-4`). The picture is `ProductImage`
(`framed={false}`: its look stays in page-card.css). Sold out: picture greyed, a "Sold out" pill in words.

**Price** (`.price`). Now-price 1.125rem/800 ink; with an old price the now-price turns sale red and the old one is muted
and struck (and read as "Was ..." to screen readers). "From" in muted small type before a range.

**Slots ready in CSS (to be built by later slices):**
- Add to bag: a full primary `Button` (`full icon="plus"`); after adding, the `QuantityStepper` takes its place.
- `.bag-button` (+ `.bag-count`, `.bag-total`): in the header `actions` area, espresso pill with a bag icon, tangerine count,
  total. Announce changes with an `aria-live` region (RULES.md section 5). On a phone also show a sticky bottom bar
  "View bag - 3 items - K 58.20" (espresso, 56 px, above the safe area) once the bag is not empty.
- `.delivery-line`: small `fresh-deep` text with a green dot ("Delivery in 1-2 hours"), only when the server says so.
- `.btn`: the older pages' primary button (not-found link, error retry); new code uses `Button`.

**Empty and error states** (`.empty`, `.notice`): white, dashed `line-strong` border, the outline bag on a `brand-tint`
disc, centred muted text (the error's sentence in ink), a primary button
when there is an action.

**Footer** (`.site-footer`, `SiteFooter.tsx`). Espresso `night`, cream `night-text`, tangerine rings. Brand mark + name + tagline, then Shop (Home, Search, All
categories), Help (Track an order), About (one line); 4 columns from 48rem, 2 on a phone (About full width). Thin base row:
copyright, a white "Cash on delivery" chip, "Staff sign-in" outlined pill. Links only to `/`, `/search`, `/category`, `/track`,
`/admin` (a test checks it). Slots for the help-line, e-mail, address, social links and other payment marks are listed in a
comment in the component: they appear only once the owner gives the real ones.

## Home page sections (built: `src/shop/home/`, data wired by the page)

Each is a server component with typed props and its own test; each renders nothing when it has no data (the hero shows the
brand panel instead), so the page never has a hole. The only client code is `ScrollControls.tsx` (buttons for a scroll-snap
track); without it every row still scrolls by swipe, trackpad and keyboard. CSS: the "home page sections" block in
`globals.css`. Section heads: title (display 800, sentence case, a short tangerine stroke before it) left, "See all" tinted pill
right (its name is "See all <title>").

1. **Hero** (`Hero`; data: `banners` placement `slide`, optional top `categories`). The carousel guide: a region
   `aria-roledescription="carousel"` named "Highlights", slides labelled "n of N", native scroll-snap, previous/next buttons
   that wrap (hidden under a 40rem-wide carousel: swipe and the dots there), one dot button per slide (the current one is
   longer, not only darker), a polite status "Slide n of N" after the shopper moves it. No autoplay. First picture
   `fetchpriority="high"`, the others `lazy` + `low`. A slide with a `link` is one link with a tangerine CTA pill
   (`button_label` or "Shop now"). Pictures 3:1 (upload 1500x500); phone 2:1 (upload 800x400) only when `image_mobile` exists,
   a wide picture is never cropped to a phone shape. From 64rem the categories list (7 rows with their drawings) sits left,
   16rem, and the slides take its height. **No banners:** the brand panel: espresso to burnt-orange gradient (white words
   4.66:1 or more everywhere) with a tangerine glow and faint leaves, eyebrow
   pill, headline (`titleAs` h2, or h1 when the page has no other title), one line, tangerine "Shop now" to `#products`, and a
   drawn grocery bag under a honey sun (`HeroArt.tsx`). The page must give its product section `id="products"`.
2. **Category tiles** (`CategoryTiles`; data `{id, name, handle, imageUrl|null}`). Round tiles with a tangerine name pill over
   their bottom edge; a sideways row (6.25rem tiles on a phone, 8.25rem from 48rem). No picture (today, always): a drawing picked
   from the name (`glyphs.tsx`: fruit, veg, fish, egg, milk, bread, grain, drink, baby, clean, care, snack) or the first letter,
   on one of four soft tints in turn, with a dashed inner ring so it looks like a stamp, not a missing photo. Tile tints:
   apricot `brand-tint`/`brand-deep` 6.66, butter `accent-soft`/`accent-ink` 6.63, leaf `fresh-tint`/`fresh-deep` 7.08,
   plum `plum-tint`/`plum` 6.87 (drawing colour 4.5:1 or more on its tint).
3. **Trust strip** (`TrustStrip` + `trustItems()`; static words in `en.ts`, **owner to approve**). Four white cards (2x2 on a
   phone, a row from 48rem), each a `brand-tint` circle with a line icon, a title and a muted line. No times, numbers or
   guarantees until the owner confirms them.
4. **Product rails** (`ProductRail`; data `CardData[]`, e.g. a collection). A sideways snap row of `ProductCard`s: 2.2 in view
   on a phone (the cut-off card says "more"), 3.3 / 4.3 / 5 / 6 as the row gets wider (container queries). Round back/more
   buttons over the row edges only when it overflows and the row is 40rem or wider; a press moves a page of whole cards; at an
   end the button is `aria-disabled` and fades (never `disabled`, which would drop the focus). `variant="deal"`: an apricot
   (`brand-tint`) panel with a tangerine glow, optional category link chips (`aria-current="page"` = solid tangerine) and, from 64rem, an optional tall
   promo picture beside it (16rem, upload 480x880, words in `alt`). No countdowns: no fake urgency.
5. **Promo banner** (`PromoBanner`; data: one banner, e.g. placement `strip`/`after_*`). A wide picture, radius `xl`, 4:1
   (upload 1600x400), phone 2:1 with `image_mobile`; lazy; a link when the banner has one; nothing without a picture.
6. **Bag tab** (`BagFloat`; `{count, totalText, href?}`). From 64rem only: a tab fixed at the right edge, mid-height: tangerine top
   with ink words (bag icon, "3 items"), `night` bottom with the total in tangerine (6.14). Hidden while the bag is empty; not a live region (the header
   bag announces). Wired to the bag in the bag slice; phones get the bottom bar instead.

## Catalogue pages (built: `ProductView.tsx`, `Pagination.tsx`, the category, search, not-found and error pages)

**Trail** (`Breadcrumb`, the breadcrumbs guide). Plain `brand-deep` links with a drawn chevron between them, the product itself (current page)
in ink and bold, underlined on hover, 44 px hit areas.

**Product page** (`.product`). Phone: trail, gallery, then the facts. Gallery (`.product-gallery`): one picture fills the width
(square, white frame, radius `xl`, `contain`); several make a sideways scroll-snap row with the next one peeking in (84%), and
the row is then a named group ("Pictures of ...") the keyboard can focus and scroll. From 48rem two columns (1.1fr / 1fr):
every picture in view, the first big and the rest two to a row; the facts (`.product-info`) are a white panel that sticks under
the header (`top: 8.5rem`) while the pictures scroll. Facts in order: title (h1, the skip target), subtitle (muted), the price
row (`.product-price`: now-price 2rem/800, red only beside a struck-out old price, then "In stock" as a green pill with a drawn
tick, or the grey "Sold out" pill), the options (`.options`: boxes with the size bold and its price; a sold-out one dashed and
muted with its pill; the bag slice turns them into radio buttons in the same boxes), then the description (`pre-line`, 65ch).
No picture: the outline bag on cream. Sold out: pictures greyed.
**Slot `.product-buy`** (bag slice): one row after the price row, `QuantityStepper` then a `Button` (`className="flex-1 min-h-13 text-base"`).

**Category page.** Title, then `.subcategories`: white pills with a soft shadow (a sideways row on a phone, wrapping from
48rem), tinted on hover. Then the grid and the pagination.

**Search page.** Title, `.result-count` (muted, after a tangerine dot), the grid; no query or no result = the empty state.

**Pagination** (`.pagination`). Above a thin rule: "Page 2 of 5" (muted, tabular) centred over the two links on a phone, between
them from 36rem. "Previous page" is a white outlined pill with a back chevron, "Next page" a tangerine pill with ink words and a
forward chevron (the way on is the stronger one). Each keeps its column when the other is missing.

**Not found** (`.lost`). Centred: a drawn tangerine bag with a question mark and a green leaf on an apricot disc, the title, and
"Back to the shop" as the primary button.

## UI basics (built: `src/shop/ui/`, Tailwind utilities, all states in the gallery at `/design/components`)

Small, typed, server-safe unless marked "client". Each takes `className` (merged with `cn`). Text comes from `t()` (`en.ts`).
- **Button** `variant: primary | secondary | quiet`, `size: md | sm`, `full`, `icon`/`iconEnd`, `pending`, `disabled`; with
  `href` it is a link that looks like a button (it goes somewhere), without it a `<button type="button">` (or `type="submit"`).
  `pending` = `aria-busy` + spinner over the words, keeps focus and name, ignores presses, never submits twice. `sm` looks 36 px but
  keeps a 44 px target. Primary = the one main action per area; secondary = the other choices; quiet = low-key actions in text.
  On the tangerine bar pass `focus-visible:outline-ink` (brand-deep on brand is only 2.7:1).
- **IconButton** `label` (required, the name), `icon`, `variant`, `pressed` (only for a toggle). 44x44. **Icon** `name, size`:
  our own line icons (`IconName`), always decorative. **Spinner** `size`, `label` (only when it stands alone: a named
  `<progress>`); turns, or fades under reduced motion.
- **Alert** `tone: info | success | warning | error`, `title?`, `action?`: inside the page; info/success are `role="status"`,
  warning/error `role="alert"`; colour + icon + words. Field errors stay next to the field (Field).
- **EmptyState** `title, text?, action?, icon?` (default: the drawn bag): empty bag, no results, no orders.
- **Skeleton** `shape: card | line | block (3:1), count`: hidden from screen readers; say "Loading" once elsewhere.
- **Announcer** (client): `<AnnouncerProvider>` + one `<Announcer />` near the root; `useAnnounce()("Added Rice to your bag")`
  for bag changes (RULES 5). One polite region; repeats are spoken again. Use it for things that change out of sight; an Alert
  for messages that stay on the page.
- **QuantityStepper** (client) `value, min (1; 0 = remove mode), max, onChange, label, pending, disabled`: the caller holds the
  number and debounces the bag. Typed digits commit on leave/Enter; arrows step; at `max` "Only N left" (polite).
- **Badge** `tone: new | top-seller | most-picked | neutral` (+ words); **DiscountFlag** `text` ("K5 OFF", formatted by the
  caller); **StockNotice** `state: in | low (left) | out`. Each is a word plus a drawn mark. The caller positions badge and flag.
- **Chip** (toggle button, `pressed`) / **ChipLink** (`href, current`): the chosen one gets a tick, bold words and the
  tangerine fill. Filters use Chip; category rows use ChipLink. (The rail, category-bar and sub-category pills still have their own
  CSS; move them to ChipLink when those components are next touched.)
- **Breadcrumb** `items: {label, href?}[]`, `label?`: the last item is the current page. **ProductImage** `src | null, alt, size,
  priority, framed`: the one place for the `<img>` vs `next/image` choice (why `<img>`: the file's header).

**Forms** (all native controls with our look; gallery sections "Form fields", "Checkboxes and radio cards", "Rating").
- **Field** `label, hint?, error?, required?, optional?, id?, children: (field) => control`. The render prop gets
  `{id, aria-describedby, invalid, required}`: spread it onto the control (`{(f) => <TextInput {...f} name="phone" />}`), so the
  label's `for`, the description (hint, then error) and `aria-invalid` are always wired. Order: label, hint, error, control (an
  open phone keyboard or autofill list cannot cover the words). The error box is always in the page and `aria-live="polite"`
  (hidden while empty), shown as an alert icon + words in `sale` red with a hidden "Error:" first; the control gets a doubled red
  edge. Mark whichever is rarer in a form: `required` draws a "Required" tag (hidden from screen readers: the attribute already
  says it), `optional` adds "(optional)" to the label (read out). Use a Field for every text input, textarea and select.
- **TextInput / Textarea / Select** native props + `invalid`. 16 px text (no iOS zoom), 44 px tall, `line-strong` edge (3.48:1),
  focus = the 3 px `brand-deep` ring + a `brand-deep` edge, read-only = dashed edge on cream, disabled = faint edge, muted words.
  Pass `type`, `inputMode`, `autoComplete`, `enterKeyHint` for the right phone keyboard and autofill. Textarea grows with its
  words where `field-sizing` exists. Select keeps the system's picker (no `base-select`: phones keep their native wheel); only
  the box is ours, with a drawn chevron; its `className` sizes the outer box.
- **Checkbox** `label, hint?, error?, invalid?` + native props: one yes/no (SMS updates, a filter). 24 px box in a 44 px row; the
  label covers the row. Ticked = tangerine fill, `brand-deep` edge, espresso tick. Forced colours: the system checkbox returns.
- **RadioGroup** `legend, name, options: {value, label, hint?, disabled?}[], hint?, error?, required?, defaultValue | value +
  onChange`: pick one of a few (delivery, payment, a variant). A `<fieldset>`; each option a **RadioCard** (a real radio whose
  label covers the card; arrows move as usual). Picked = filled ring + doubled `brand-deep` edge + apricot tint. Disabled =
  dashed. Two columns once the group is 36rem wide. Its hint and error describe the fieldset. Over about 6 options use a Select.
- **RatingStars** `value (0-5, halves), count?, size: sm | md`: a screen reader hears "4.5 out of 5 from 12 reviews" once; the
  stars and "4.5 (12)" are hidden from it. `count={0}` says "No reviews yet". **RatingInput** `legend, name, defaultValue | value
  + onChange, error?, required?`: five visually hidden radios "1 star" ... "5 stars"; each 44 px star is a label; picked = it and
  the stars before it fill honey; the focus ring circles the star.

**Sheet** (client) `open, onClose, side: end | bottom | center, title, children, footer?`. A modal `<dialog>` opened with
`showModal()`: the browser makes the page inert, keeps and returns focus, closes on Esc and the back gesture; `closedby="any"`
(plus a small pointer fallback for Safari) closes on a backdrop tap. The caller holds `open`; every way of closing ends in the
`close` event, which calls `onClose`. The title is the dialog's `h1` (first heading in its scope, the dialog guide) and its name;
a 44 px Close button; the content scrolls in its own focusable box (keyboard scrolling), the footer stays in view. The page does
not scroll behind it through `overscroll-behavior` on the dialog and its backdrop, never `overflow: hidden` on `<html>` (no
scrollbar jump). Fade in and out (shortened under reduced motion); the slide only under `motion-safe` (`@starting-style`,
`transition-behavior: allow-discrete`; the exit plays where `display`/`overlay` transition, elsewhere it is instant). Safe-area
padding top (end) and bottom (footer). **end**: the bag; full width on a phone, 26rem with a rounded start edge from 48rem.
**bottom**: filters and choices on a phone; grab-bar (decorative), at most 85dvh, 40rem wide centred on a desktop. **center**: a
short question or a small form (delivery area); at most 32rem wide. Backdrop: `ink` at 55%. Tests: `src/shop/testing/dialog.ts`
stands in for `showModal()` in jsdom; the real behaviour (Esc, backdrop, focus return, scroll lock, axe with it open) is checked
in a browser.

**Disclosure** `summary, children, defaultOpen?, name?`: native `<details>` (no script; find-in-page opens it). A white card; the
chevron disc sits before the words and points to the end when closed, down when open (turns only under motion-safe). No heading in
the summary. Stack with a gap for an FAQ or product details; avoid `name` (one-open-at-a-time) unless really needed.

Field errors use `sale` red like the error Alert, always with an icon and words (red is never the only cue).

## Checks for every new component

- Looks right at 390 px and 1568 px; no sideways scroll; text zooms to 200% without loss.
- 44 px touch targets; visible focus on every control (3:1 against what is behind it).
- Contrast from the table above; no meaning by colour alone; `forced-colors` edges.
- Motion only on opacity/transform, and none under reduced motion.
- `pnpm test:e2e` (includes axe) stays green.
