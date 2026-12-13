# Brand brief: Bhuiya online shop

Status: **colour direction chosen by the owner on 2026-12-10: Sage** ("cool, eye-soothing": a very light sage page, white cards,
deep sage-ink words, a deep forest footer, Bhuiya saffron kept for actions, the mark and the footer band). It replaces Fresh Gold
(2026-12-09). The first bronze-and-charcoal trial was rejected ("brown, bold, brutalist") and is kept in `git stash`. Layout follows
Shwapno's structure (side menu, wide slider, tiles under it, deal rail with a poster, banner strips).

Sources: the group's own site (bhuiyaneltd.com, read 2026-12-09; its figures are the group's own claims) and a browser visit to
Shwapno, MetroMart, Zepto, Milkbasket and Instamart. Chaldal would not load, so it is missing. Anything marked **(assumption)** is
my inference and needs the owner's yes.

## 1. Who we are

Bhuiya Enterprises Limited, Port Moresby. Founded 2006 by Mr. Gias Uddin Bhuiyan, who opened one retail store and has lived in the
city for more than 20 years. Today: 10 retail and wholesale stores (Bhuiya 1, 2, 4, 9 Mile, Erima, Vadavada Plaza, Waigani, Taurama
Wholesale, Cash & Carry, Bakery), 800+ staff of whom 750+ are PNG nationals trained on the job. The group also distributes Coca-Cola
(ARB Holding). Next regions named in the 2026 profile: Lae, Madang, Wewak. All stores are in Port Moresby today.

Spelling: the shop and group are **Bhuiya**; the founder is **Bhuiyan**. The repo folder `BhuiyanEcom` is the founder's spelling.
Customer-facing text always says Bhuiya.

## 2. Where the competitors stand (and the gap)

| Brand | Promise | Colour it owns |
|---|---|---|
| Shwapno | Save money, save time; trusted supermarket chain | red `#DF0000` + yellow |
| MetroMart | Delivery in 90 minutes; many stores in one app | green `#009507` |
| Zepto | Delivery in minutes; low prices | hot pink `#F9105E` |
| Milkbasket | Order by midnight, delivered by 7 AM | blue `#0471DB` |
| Instamart | Convenience inside the Swiggy app | white + orange logo, green savings |
| Chaldal | Big range, reliable (press coverage only) | not measured |

Everyone sells **speed, price or range**. Nobody sells **"we have been in your city for 20 years and our staff are your
neighbours."** That is a position only Bhuiya can take, and it needs no invented story.

## 3. Positioning

**For households in Port Moresby who want groceries without the trip, Bhuiya is the supershop you already know, brought to your
door.** We are not the fastest and not a startup. We are the store with 20 years in the same city, the same shelves, the same people.

Three proof points the site can show with real facts:

1. **Since 2006.** One store that grew to ten.
2. **Local people.** 750+ PNG staff, trained in Bhuiya stores.
3. **The same stores.** Orders are packed from Bhuiya supermarkets, not an anonymous warehouse. **(assumption: confirm which stores
   fulfil online orders.)**

Tagline candidates (owner picks; none is final): "Bhuiya, at your door." · "Your Bhuiya shop, delivered." · "Same shop. Your door."

## 4. Voice

Plain, warm, short. Speaks like a good shop assistant, not an app. Neutral English with a small amount of Tok Pisin where it is
natural. **All Tok Pisin must be checked by a Papua New Guinean before use; I only use words I am sure of ("Welkam", "Tenkyu").**

| Moment | Say | Not |
|---|---|---|
| Add button | Add to bag | ADD / Buy now |
| Empty bag | Your bag is empty. Start with rice, oil or bread. | Oops! Nothing here. |
| Delivery promise | Delivered to Port Moresby. Pick a time at checkout. | Lightning-fast delivery! |
| Payment | Pay when it arrives | Cash on delivery (COD) |
| Error | We could not add that. Try again, or call us. | Something went wrong |
| Thanks | Tenkyu. Your order is with us. | Order placed successfully! |
| Sold out | Not in stock today. | Unavailable |

Rules: no exclamation marks, no countdowns unless a real deadline, no "lightning/blazing" speed words, every error says what to do next,
always a phone number nearby (owner to supply).

## 5. Colour (Sage)

Calm and restful: a light sage page, pure white cards with a faint sage line, sage-ink words (never pure black), a deep forest
footer and top bar. Bhuiya saffron stays for primary actions, the mark and the footer band, so the shop stays recognisable. Contrast
is computed (WCAG), not guessed. Token names in `src/app/(shop)/styles/tokens.css` are unchanged: `brand` is the saffron fill,
`brand-tint` the soft sage panels.

| Token | Hex | Use | Checked |
|---|---|---|---|
| `brand` | `#F4B63B` | primary buttons, search button, bag, footer band | ink on it 8.81:1 |
| `brand-strong` | `#E8A623` | hover and pressed | ink on it 7.53 |
| `brand-deep` | `#285B47` | links, focus rings, brand-coloured words | 7.84 on white, 7.24 on surface |
| `brand-tint` / `-strong` | `#E5F3E7` / `#CEE5D2` | soft panels, hover, selected tints | ink 13.9 / 12.0 |
| `ink` | `#1A241F` | text, dark fills | 14.7 on surface, 16.0 on white |
| `muted` | `#57645C` | secondary text | 5.73 on surface, 6.21 on white |
| `line` / `line-strong` | `#DEE5DF` / `#7F8D85` | card edges / field edges | field edge 3.47 on white |
| `surface` | `#F2F7F3` | page background | |
| `card` | `#FFFFFF` | header, cards, fields | |
| `night` / `night-text` | `#1B372B` / `#EBF0E7` | footer, top bar | 11.15; saffron on night 7.13 |
| `fresh` | `#2E7D4F` | in stock, success (unchanged) | white on it 5.05 |
| `sale` | `#C62828` | money off, always with words or a struck price (unchanged) | 5.62 on white |

Rule: saffron is a fill, never words on white. Words in the brand hue use `brand-deep`.

## 6. Type

System sans-serif everywhere (no font download, no layout shift), titles set bold with tight tracking. Prices use tabular numbers.
An earlier idea to load Playfair Display and Geist was dropped with the first palette.

## 7. Logo and imagery

- Use the group's gold tree emblem and the wordmark "BHUIYA". **I only have a screenshot; the owner must supply the real files**
  (SVG, plus the white-on-dark version).
- Photography: real Bhuiya stores, shelves, bakery and staff (the group site already shows Vadavada Plaza, Taurama Wholesale, supervisors
  at work). Real photos beat stock for the trust story. Product photos on white or cream, never busy backgrounds.
- No illustrated cartoon mascots, no stock "smiling family" images.

## 8. Conversion patterns we adopt (from the competitor visit)

| Pattern | Seen on | Our version |
|---|---|---|
| Promise in the header | Milkbasket, Zepto | "Delivering across Port Moresby" plus the help line |
| Unit price and minimum quantity on the card | Shwapno | "K12.50 per kg" on every weighable item |
| Struck-through price plus "K2 off" | Shwapno, Milkbasket | Same, with `sale` colour and words |
| "Most picked" tag | Shwapno, MetroMart | Gold flag; only from real order counts |
| Trust strip with specifics | Shwapno | "Since 2006 · 10 Bhuiya stores · Pay when it arrives" |
| Honest status | Shwapno ("No delivery slot available") | Say when we cannot deliver, and why |
| Rotating search examples | Instamart | "Search rice, tinned fish, bread" |
| Local-name product titles | Instamart | "Sweet potato (kaukau)"; local names to be supplied by staff |
| Countdown timers | Shwapno | Only for a real deadline (order cut-off), never fake |

## 9. Signature components (what makes it ours)

1. **Store line on the card and in checkout:** "Packed at Bhuiya Erima". **(assumption: needs per-store stock; ask the server team.)**
2. **"Pay when it arrives" chip** on the header, cards at checkout and the bag: the trust move, built from the cash-on-delivery path we
   already have.
3. **Suburb picker** instead of a postcode: Erima, Waigani, 9 Mile, Taurama, Vadavada and so on, from the real store map. **Delivery zones
   are the owner's to define.**
4. **Baked today** tag on bakery items (their site says bread and pastries are baked daily).
5. **Trust strip** with the three proof points in section 3, backed by facts the owner confirms.

## 10. How it is applied (when approved)

1. Swap the tokens in `src/app/(shop)/styles/tokens.css`. Done 2026-12-09 (Fresh Gold), again 2026-12-10 (Sage).
2. Re-run `pnpm test:stories` (the axe checks catch any contrast slip) and update the Storybook stories that show colour.
3. Header, footer and hero get the dark treatment; cards and forms keep the light surface.
4. Rewrite microcopy in the components per section 4.
5. Add the signature components in section 9 as new stories, then the screens (tomorrow's work).

Rough size: tokens and fonts half a day; copy pass half a day; signature components one to two days. Not measured, my estimate.

## 11. Open questions for the owner

1. Is the dark and gold header approved, and is "Bhuiya" the shop name (not "Bhuiya Supershop")?
2. Real logo files (SVG, light and dark versions).
3. The help-line number and opening hours.
4. Which stores fulfil online orders, and which Port Moresby suburbs we deliver to at launch?
5. Is "Pay when it arrives" the only payment at launch? Is any "fresh or free" or return promise allowed? I will not write one
   without the owner's policy.
6. Tok Pisin: who checks the wording?
7. May the site quote "750+ PNG staff" and "since 2006" (taken from the group's own profile)?
8. Product photos: do you have real ones, or must we photograph?
