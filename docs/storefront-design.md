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

**Footer** (`.site-footer`). Forest green; brand mark + name, tagline, "Staff sign-in" as an outlined pill. The full footer
below adds columns.

## Home page sections (M3, not built yet)

Order on the home page, top to bottom. Every section hides itself when its data is empty, so the page never shows a hole.
Today the API has no banners or collections, so only the product grid shows.

1. **Category list + hero carousel** (data: `banners`, placement `slide`). Desktop: a 16rem white list of top categories on
   the left (same rows as the panel), the carousel beside it, radius `xl`. Phone: the carousel full width, 16:9, below the
   chips. Native scroll-snap, previous/next buttons and dots (the `carousel` guide), autoplay only with a pause button and never
   under reduced motion. First slide `fetchpriority="high"`; the others lazy.
2. **Category tiles** (data: categories with a picture, or `banners` placement `tile`). A sideways row of square photos,
   radius `lg`, each with a saffron pill label overlapping its bottom edge (ink text, 0.875rem/700). 5 visible on desktop,
   about 3.3 on a phone (the cut-off one says "scroll").
3. **Trust strip** (static text, owner to confirm the wording: PLAN.md open questions 1 and 6). Four white cards in a row
   (2x2 on a phone): fast delivery, fresh and genuine products, support hours, flexible payment. Each: a 40 px `brand-tint`
   circle with a line icon in `brand-deep`, a 600 title and a muted line.
4. **Product rails** (data: `collections`, kind manual or deal). Heading row: section title (display, 800, sentence case) on
   the left, "See all" link with an arrow on the right. The cards in a sideways scroller with snap (about 2.2 cards on a phone,
   6 on desktop), arrow buttons on desktop only. A deal rail adds a countdown (client island) in saffron-on-forest boxes and
   category filter chips, on a `accent-soft` panel, with an optional tall promo banner beside it on desktop.
5. **Promo banners** (data: `banners`, placements `strip` and `brands`). Full-width, radius `xl`, fixed aspect ratio so nothing
   jumps; text in the picture must also be in `alt`.
6. **Full footer** (static + settings). Forest background, four columns on desktop (About, Customer service, My account,
   Contact with the help-line number), accordions are not needed: on a phone the columns stack. Below: payment method logos
   on white chips, social links (44 px circles), then a thin row with the copyright and "Staff sign-in".

## Checks for every new component

- Looks right at 390 px and 1568 px; no sideways scroll; text zooms to 200% without loss.
- 44 px touch targets; visible focus on every control (3:1 against what is behind it).
- Contrast from the table above; no meaning by colour alone; `forced-colors` edges.
- Motion only on opacity/transform, and none under reduced motion.
- `pnpm test:e2e` (includes axe) stays green.
