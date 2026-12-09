# Storefront design system

The look of the BhuiyaECom shop (`src/app/(shop)/globals.css`, `src/shop/**`). Layout and behaviour follow shwapno.com; the
brand, colours, words and pictures are our own (RULES.md section 5). Shoppers are mostly on a phone: design at 390 px first,
then check at 1568 px. Tokens live in `@theme` in `globals.css`; this file says why and how to use them.

## Brand idea

**"The garden market, at your door."** Fresh, generous and trustworthy: deep garden greens for trust and freshness, a warm
saffron for appetite and the moments that matter (search, the bag, deals), white cards so the food is the colour on the page.
Premium through restraint: one strong colour per surface, soft depth and rounded shapes, not decoration.

- **Mark:** a grocery bag with a leaf on a saffron rounded square (`src/shop/layout/BrandMark.tsx`, decorative, `aria-hidden`).
  The wordmark is the shop name in the display face, weight 800. Until the owner supplies a logo (PLAN.md open question 5), this
  is the logo.
- **Voice:** short, warm, plain English ("Add to bag", "Sold out", "See all"). Sentence case everywhere; no all-caps headings.

## Colour

Ratios are WCAG 2.x, measured. Text needs 4.5:1, large text and UI edges 3:1.

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `brand` | `#0B7A45` | header bar, primary buttons, links, focus ring | white on it 5.41; on white 5.41; on surface 5.04 |
| `brand-strong` | `#086637` | hover/pressed of brand | white on it 7.08 |
| `brand-deep` | `#064D2A` | text on tints, "Top seller" badge, bag button | white 9.99; on `brand-tint` 8.98 |
| `brand-forest` | `#05371F` | footer | white 13.35; `#C9E7D4` 10.1; saffron 7.61 |
| `brand-tint` | `#E9F6EE` | category button, hovers, selected rows | muted text on it 5.73 |
| `brand-tint-strong` | `#D3EEDD` | hover edges | `brand` text on it fails (4.39): use `brand-deep` |
| `accent` (saffron) | `#FFB627` | search button, bag count, "Most picked", focus ring on green | ink on it 9.51; vs `brand` 3.08 (UI only) |
| `accent-strong` | `#F29D00` | hover of accent | ink on it > 8 |
| `accent-soft` / `accent-ink` | `#FFF3D6` / `#8A5300` | deal panels / saffron-family text | `accent-ink` on white 6.33, on soft 5.74 |
| `sale` | `#C4161C` | discounted price, discount flag only | on white 6.04; white on it 6.04 |
| `sale-soft` | `#FDECEC` | deal backgrounds | sale on it 5.29 |
| `ink` | `#17201B` | text | 16.68 |
| `muted` | `#56625B` | secondary text, old price, placeholder | 6.38 on white, 5.95 on surface |
| `line` | `#E3EAE5` | card and divider lines (decorative) | - |
| `line-strong` | `#8A968F` | field edges, dashed empty states, "Sold out" pill | 3.07 on white |
| `surface` | `#F4F8F5` | page background, picture frames | - |

Rules: saffron is never text on white (1.75:1). Red means "money off" and nothing else; it always comes with a struck-out old
price or a written flag, never colour alone. On the green bar focus rings are saffron, on white they are brand green, on the
footer saffron. Forced-colours mode: every component edge is a real (possibly transparent) border, so it survives.
No dark mode yet (`color-scheme: light`); when added, map these tokens, do not add new ones.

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
- **Shadow:** `card` (rest) · `raised` (hover) · `overlay` (popover panel, drawers). Shadows are green-tinted black, never grey.
- **Motion:** `--duration-fast` 120ms (press, colour) · `--duration-base` 180ms (hover lift, panel) · `--ease-out-soft`.
  Animate only `opacity`, `translate`, `scale`, `rotate`. Under `prefers-reduced-motion: reduce` nothing moves; fades stay.
- **Targets:** every link and button at least 44 px tall on touch (`min-block-size: 2.75rem`). A chip can look smaller (the
  pill is drawn by `::before`), the hit area cannot.

## Components (built)

**Header** (`.site-header`, sticky). Green bar, then the white category bar.
- Phone: row 1 brand + actions slot (bag), row 2 the search full width. The header sticks at `top: -3.125rem`, so the brand
  row scrolls away and search + categories stay (about 104 px). From 48rem: one row, brand | search (centred, max 46rem) |
  actions, and the whole header sticks (about 112 px). `scroll-padding-block-start: 7.5rem` keeps focused items clear of it.
- Grid areas `brand`, `search`, `actions`: later items (bag, sign-in, delivery-slot chip) go in `actions`, not new rows.

**Search** (`.search-form`, `.search-input`, `.search-submit`). White pill with a soft shadow; the saffron round button sits
inside its end (44x44 phone, 64x44 desktop). The ring is drawn on the pill (`:has(:focus-visible)`), saffron. Suggestions
(later) open as a popover anchored under the pill, same panel style as the category panel.

**Category bar** (`.category-bar`, `.category-button`, `.category-chips`). Phone: the tinted "Shop by category" pill, then the
top-level categories as a sideways-scrolling row of pills (snap, edge fade, no scrollbar). Desktop: the same button with a
chevron, then the categories as plain text links with a tinted hover. Open state: the button turns solid green, chevron flips.
`aria-current="page"` on a chip makes it solid green (the shape changes too, not only the colour).

**Category panel** (`.category-panel`, native `popover="auto"`). Anchored with `anchor()` under the bar, with a fixed-offset
fallback. Phone: full-width sheet from under the bar to at most the screen bottom, one section per category (bold row with a
chevron, children as pills). Desktop: rounded panel under the button, up to 4 balanced CSS columns (narrower when there are
fewer than 4 categories), children as a plain list. Light tinted backdrop; fade + 8 px drop in.

**Product card** (`.card`, the card guide). White, radius `lg`, line border, `card` shadow; hover: lift 2 px, `raised`
shadow, title turns `brand-deep`; press: scale 0.985; keyboard: 3 px green ring on the whole card. Regions in order:
picture (square, white frame, `object-fit: contain`, 6% inset; no picture = tinted frame with the outline bag), then
`.delivery-line` (optional), title (2 lines kept, clamped), then the content `div` (price, sold-out, `.btn-add`). Corner slots:
`.discount-flag` top-left, `.badge` top-right. Sold out: picture greyed, a "Sold out" pill in words.

**Price** (`.price`). Now-price 1.125rem/800 ink; with an old price the now-price turns sale red and the old one is muted
and struck (and read as "Was ..." to screen readers). "From" in muted small type before a range.

**Slots ready in CSS (to be built by later slices):**
- `.btn-add`: full-width green pill, "+ Add to bag", 44 px; hover `brand-strong`; press scale 0.97; `:disabled` = surface with
  muted text. The quantity stepper that replaces it after adding: same pill size, `-` qty `+`, `brand-tint` background.
- `.bag-button` (+ `.bag-count`, `.bag-total`): in the header `actions` area, deep-green pill with a bag icon, saffron count,
  total. Announce changes with an `aria-live` region (RULES.md section 5). On a phone also show a sticky bottom bar
  "View bag - 3 items - K 58.20" (green, 56 px, above the safe area) once the bag is not empty.
- `.badge` with `data-tone`: default `brand` ("New"), `top` deep green ("Top seller"), `picked` saffron with ink ("Most picked").
- `.discount-flag`: red pennant hanging from the picture's top edge, two short lines ("K5" / "OFF").
- `.delivery-line`: small `brand-deep` text with a green dot ("Delivery in 1-2 hours"), only when the server says so.
- `.btn`: the general primary button (also used by the error notice).

**Empty and error states** (`.empty`, `.notice`): white, dashed `line-strong` border, centred muted text, a primary button
when there is an action.

**Footer** (`.site-footer`, `SiteFooter.tsx`). Forest green. Brand mark + name + tagline, then Shop (Home, Search, All
categories), Help (Track an order), About (one line); 4 columns from 48rem, 2 on a phone (About full width). Thin base row:
copyright, a white "Cash on delivery" chip, "Staff sign-in" outlined pill. Links only to `/`, `/search`, `/category`, `/track`,
`/admin` (a test checks it). Slots for the help-line, e-mail, address, social links and other payment marks are listed in a
comment in the component: they appear only once the owner gives the real ones.

## Home page sections (built: `src/shop/home/`, data wired by the page)

Each is a server component with typed props and its own test; each renders nothing when it has no data (the hero shows the
brand panel instead), so the page never has a hole. The only client code is `ScrollControls.tsx` (buttons for a scroll-snap
track); without it every row still scrolls by swipe, trackpad and keyboard. CSS: the "home page sections" block in
`globals.css`. Section heads: title (display 800, sentence case, a short saffron stroke before it) left, "See all" tinted pill
right (its name is "See all <title>").

1. **Hero** (`Hero`; data: `banners` placement `slide`, optional top `categories`). The carousel guide: a region
   `aria-roledescription="carousel"` named "Highlights", slides labelled "n of N", native scroll-snap, previous/next buttons
   that wrap (hidden under a 40rem-wide carousel: swipe and the dots there), one dot button per slide (the current one is
   longer, not only darker), a polite status "Slide n of N" after the shopper moves it. No autoplay. First picture
   `fetchpriority="high"`, the others `lazy` + `low`. A slide with a `link` is one link with a saffron CTA pill
   (`button_label` or "Shop now"). Pictures 3:1 (upload 1500x500); phone 2:1 (upload 800x400) only when `image_mobile` exists,
   a wide picture is never cropped to a phone shape. From 64rem the categories list (7 rows with their drawings) sits left,
   16rem, and the slides take its height. **No banners:** the brand panel: forest-to-green gradient with faint leaves, eyebrow
   pill, headline (`titleAs` h2, or h1 when the page has no other title), one line, saffron "Shop now" to `#products`, and a
   drawn grocery bag (`HeroArt.tsx`). The page must give its product section `id="products"`.
2. **Category tiles** (`CategoryTiles`; data `{id, name, handle, imageUrl|null}`). Round tiles with a saffron name pill over
   their bottom edge; a sideways row (6.25rem tiles on a phone, 8.25rem from 48rem). No picture (today, always): a drawing picked
   from the name (`glyphs.tsx`: fruit, veg, fish, egg, milk, bread, grain, drink, baby, clean, care, snack) or the first letter,
   on one of four soft tints in turn, with a dashed inner ring so it looks like a stamp, not a missing photo. Tile tints:
   `brand-tint`, `accent-soft`, `#FDEBE0`/`#8F3D12`, `#EEF5D9`/`#4A5C0C` (drawing colour 4.5:1 or more on its tint).
3. **Trust strip** (`TrustStrip` + `trustItems()`; static words in `en.ts`, **owner to approve**). Four white cards (2x2 on a
   phone, a row from 48rem), each a `brand-tint` circle with a line icon, a title and a muted line. No times, numbers or
   guarantees until the owner confirms them.
4. **Product rails** (`ProductRail`; data `CardData[]`, e.g. a collection). A sideways snap row of `ProductCard`s: 2.2 in view
   on a phone (the cut-off card says "more"), 3.3 / 4.3 / 5 / 6 as the row gets wider (container queries). Round back/more
   buttons over the row edges only when it overflows and the row is 40rem or wider; a press moves a page of whole cards; at an
   end the button is `aria-disabled` and fades (never `disabled`, which would drop the focus). `variant="deal"`: a saffron
   (`accent-soft`) panel, optional category link chips (`aria-current="page"` = solid green) and, from 64rem, an optional tall
   promo picture beside it (16rem, upload 480x880, words in `alt`). No countdowns: no fake urgency.
5. **Promo banner** (`PromoBanner`; data: one banner, e.g. placement `strip`/`after_*`). A wide picture, radius `xl`, 4:1
   (upload 1600x400), phone 2:1 with `image_mobile`; lazy; a link when the banner has one; nothing without a picture.
6. **Bag tab** (`BagFloat`; `{count, totalText, href?}`). From 64rem only: a tab fixed at the right edge, mid-height: green top
   (bag icon, "3 items"), forest bottom with the total in saffron. Hidden while the bag is empty; not a live region (the header
   bag announces). Wired to the bag in the bag slice; phones get the bottom bar instead.

## Checks for every new component

- Looks right at 390 px and 1568 px; no sideways scroll; text zooms to 200% without loss.
- 44 px touch targets; visible focus on every control (3:1 against what is behind it).
- Contrast from the table above; no meaning by colour alone; `forced-colors` edges.
- Motion only on opacity/transform, and none under reduced motion.
- `pnpm test:e2e` (includes axe) stays green.
