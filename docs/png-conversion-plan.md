# Papua New Guinea conversion plan

Written 2026-12-09 by Opus (high effort) from reading the code only: **no build or test was run**, and its line numbers and counts come from
`grep`. Check each PR's facts again before coding. Decisions already made by the owner: convert after a plan, English only, kina (PGK) with 100 toea,
Pacific/Port_Moresby, +675 phones (`RULES.md` section 1b). Everything marked "owner" below is still open.

## PR0 first: our own rules contradict the conversion
`RULES.md` section 3 (item 9: phones `01XXXXXXXXX`, Asia/Dhaka, BDT), section 5 (English + Bangla `/bn`), section 10 ("Asia/Dhaka day") and `PLAN.md`
(`^01[3-9]` phone check, bKash, `_bn` columns, `/bn` routes, Bangla font, JSON-LD "BDT") still say Bangladesh. First PR: `docs(docs)`, fix those lines.
Keep the name `paisa` in code and define it as "minor unit (toea)": renaming about 2,500 lines changes no behaviour.

## PRs in order (each aims under 400 lines, GIT_RULES section 5; the red test is written first)

| # | Change | Where | Red test first | Risk |
|---|---|---|---|---|
| A1 | Locale module: PGK, country `pg`, tax label GST, for the **engine and admin only** (the store handlers are replaced by the lean API below, not converted) | new `server/src/domain/locale.rs`; `http/admin/shop.rs:95-96`; `db/settings.rs`; `jobs/send.rs`; `conversions.rs`; `admin/ads.rs:354` | an admin shop-settings test expects `PGK` and `Pacific/Port_Moresby`; `e2e` currency checks follow the new store API (S2) | Low |
| A2 | Server business day is a Port Moresby day | 55 `'Asia/Dhaka'` literals in 12 `server/src/db/*` files, through one `shop_tz!()` macro; `discounts.rs:213-215`, `blog.rs:367` (6-hour offsets) | an order at 2026-12-09T15:00Z counts on 12-10 in reports (Dhaka says 12-09); about 15 test literals change | Medium |
| A3 | Admin day and kina display | `src/admin/logic/day.ts`, `blog.ts`, `reminders.ts`, `support.ts`; `+06:00` in 5 screens; `money.ts:22-39`; `Ads.tsx`, `shop-dashboard.tsx` (`en-IN`); `Settings.tsx` | `money.test.ts` expects `K1,026,400`; a 14:30Z day test | Low (68 `৳` in 29 files: split logic from screen text) |
| A4 | Server amounts in sentences: `K`, thousands grouping | `domain/money.rs:84-101`; `messages.rs:76,80` | `money/tests.rs` | about 156 `৳` asserts; mechanical, may pass 400 lines: say why |
| A5a | Refactor: one phone fixture helper (no behaviour change) | `server/tests/common`; 148 fixtures in 35 files | none (stays green) | Low |
| A5b | PNG mobile numbers, stored as E.164 (`+675...`) | `domain/phone.rs`; new migration (phone); `send.rs`, `conversions.rs`, `email.rs`, `counter.rs`, `orders.rs`; 3 store error texts; `admin/logic/till.ts` | a PNG number is accepted; `01712345678` refused; the database refuses `01...` | Medium (numbering plan: confirm it) |
| B1 | Remove the Bangla language choice | `Settings.tsx`, `lang/sync.ts`, `src/app/admin/layout.tsx`, `http/admin/language.rs`, `domain/language.rs`, `tests/language.rs`; keep `t()` as a pass-through | no language switch in Settings; `/admin/language` gone | Low |
| B2 | Delete `src/admin/lang/bn` (33 files, about 3,400 lines) and its tests | `src/admin/lang/` | none (deletion) | over 800 lines: state the reason |
| B3 | English default SMS texts | `messages.rs:257-338` | each default fits one 160-character SMS | Low |
| B4 | Move general courier tests onto a fake courier | `tests/couriers.rs:364-863` (booking twice, refusal, return, delivered by hand) | must pass before B5 | Medium |
| B5 | Delete Steadfast, Pathao, CarryBee | `src/couriers/*`, `http/hooks.rs`, `domain/courier.rs`, `Couriers.tsx`, `logic/couriers.ts`; migration drops `courier_accounts` | admin offers only "our courier" | Large: one PR per courier |
| B6 | Delete BulkSMSBD and Alpha, after their sending tests move to a fake gateway | `jobs/send.rs`; `tests/messaging.rs` | the no-provider fallback (sends nothing) still works | Medium |
| C1-C5 | Owner decisions | section "Questions" | | |

## The store API: replace the Medusa shape, in Rust (added 2026-12-09 after the independent review)
Decision direction (Opus review, agreed): the old `/store/*` routes copy Medusa v2 so that an old storefront keeps working (`server/spec/01-storefront-contract.md` line 3).
Our storefront is new, so converting those routes to PNG would be work thrown away. **Convert the engine (A-series), design a lean store API next to the first storefront pages,
then delete the old routes.** All of it is Rust (`server/src/http/store/`), test-first with `cargo test` on a real PostgreSQL; the TypeScript client is generated, not hand-written.

Problems being removed (read from the spec and handlers 2026-12-09, endpoints not run): money sent as decimal whole-unit numbers; a `fields=*a.b,+c.d` query language the Rust side
mostly ignores; Medusa-only concepts (price lists, sales channels, payment collections and sessions); a publishable key, `x-medusa-locale`, `_medusa_*` cookies and token claims;
error handling by matching English message text, with two error shapes; `@phone.invalid` fake emails, `/store/kc/*` routes, Dhaka zones; and a contract that cannot be proven
(its acceptance tests need the old storefront, which is not here).

Design rules for the new API (to be written into `RULES.md` section 3 when S0 is agreed):
1. **Money on the wire is an integer in minor units plus a currency code** (`{"amount": 125050, "currency": "PGK"}` = K1,250.50), never a decimal, never a string. The storefront formats it.
2. **Fixed, documented shapes per page need** (product card, product page, bag, checkout, order), no field-selection language. Each shape exists because a page uses it.
3. **One error shape** everywhere: `{ "code": "out_of_stock", "message": "...", "fields": { "phone": "..." } }`. The storefront switches on `code`, never on message text; `message` is for people.
4. **No Medusa names** (no publishable key, no `x-medusa-*`, no `_medusa_` cookies). Reads are public and limited by address; writes are limited per address and per cart.
5. **Checkout is one atomic call** (`cart -> order`) with an idempotency key, cash on delivery first; no payment collection or session. Online payment arrives later as its own flow.
6. **OpenAPI first:** the description is written (or generated from annotations) before the handler; `pnpm server:openapi` and a conformance test keep it true; the TypeScript client is generated from it (`pnpm api:client`, to add).
7. No `kc/` prefix, no fake emails: a phone-only customer has no email.

| # | Change | Where | Red test first | Risk |
|---|---|---|---|---|
| S0 | Agree the shapes and the rules above; record the owner's answers (drop the publishable key? guest checkout?) | `docs/`, `RULES.md` section 3, `server/openapi/store-v1.yaml` | none (design); the OpenAPI file is reviewed | Low |
| S1 | Catalogue reads: categories, collections, product list, product page, search later | new `server/src/http/store/v1/catalogue.rs` next to the old routes | `tests/store_v1_catalogue.rs`: amounts are integers, hidden products never appear, shapes match the OpenAPI file | Low |
| S2 | Shop info and content: region/currency, delivery info, banners, popups, blog | `store/v1/shop.rs` | currency `PGK`, zone `Pacific/Port_Moresby`, English only | Low |
| S3 | Bag: create, read, add, change, remove, with server-side pricing and stock checks | `store/v1/cart.rs` (uses the existing cart engine in `server/src/carts.rs`) | a tampered price is ignored; stock shortage returns code `out_of_stock`; parallel adds cannot oversell | Medium |
| S4 | Checkout: one atomic `POST`, idempotent, cash on delivery; PNG address and phone (after A5b) | `store/v1/checkout.rs` (uses `server/src/orders.rs`) | same key twice gives one order; two parallel orders cannot oversell; the order limit holds (after the client-IP fix) | Medium |
| S5 | Order read and tracking by an access token | `store/v1/orders.rs` | another customer's order id returns 404 | Low |
| S6 | Generated TypeScript client and a conformance check in CI | `package.json` (`api:client`), `.github/workflows/ci.yml` | the client compiles; a changed handler without a changed OpenAPI file fails CI | Low |
| S7 | Delete the old Medusa-shaped routes and their tests (`/store/carts/*`, `kc/*`, `x-medusa-locale`, `store-phase1.yaml`, `scripts/contract/*`) | `server/src/http/store/*`, `server/tests/*`, `server/openapi/` | none (deletion); over 800 lines: state the reason | Medium |

**Order against the rest of this plan:** PR0 (docs), then A1-A4 (engine and admin, with S0 in parallel), then A5a-A5b (phones) before S4, then S1-S6 alongside the storefront pages that use them
(the product page needs S1, the bag S3, checkout S4), then B-series deletions of Bangladesh providers, then S7 last, once nothing calls the old routes. Because the old store routes are deleted,
**do not convert** `http/store/{shop,products,cart,orders,bundles}.rs` currency or text; their tests (`tests/cart.rs`, `checkout.rs`) are retired with them in S7, not edited.
Bundles, loyalty, reviews and the `kc/*` features move into the new API only if the owner wants them at launch (open question below).

Questions added for the owner (my default in brackets): **S0** drop the publishable key, and rely on rate limits? (yes). **S0** guest checkout with a phone number and no account? (yes, at launch).
**S1** which of bundles, loyalty points, reviews, stock alerts and popups are needed at launch? (reviews and banners only; the rest later). **S3** bag kept by a cookie id plus the server cart (yes, as today).

## Delete, switch or keep
- **Delete:** the three couriers and their webhooks; BulkSMSBD and Alpha; Bangla dictionaries, the language setting and Bangla digit parsing; lakh grouping; `reg_bd`; the Bangladesh phone rule.
- **Switch or rename, pending the owner:** the till's bKash tender and order advances by bKash/Nagad become a generic `mobile_money`. The courier interface stays, with only the placeholder courier, until delivery is decided. Meta ads stay off unless the env keys are set.
- **Keep:** the `_paisa` names; the `t()` wrapper (so Tok Pisin can be added later); the `area`/`district`/`division` columns (relabel, do not rename); `blog_posts.lang`, order statuses, the tax machinery.

## Stored data
- Time zone needs **no migration**: no migration contains `Asia/Dhaka` or `AT TIME ZONE`, and `tests/db/schema.test.ts` checks every timestamp is `timestamptz`. Only stored `day` dates (`counter.rs:783`, `inventory.rs:111`) keep Dhaka days for old rows.
- New migrations (old ones are never edited): drop the 9 `*_phone_is_a_mobile` checks (in 0001, 0010, 0012 x3, 0014, 0015, 0034), rewrite existing `01...` numbers to `+880...`, add the check `^\+[1-9][0-9]{6,14}$` (the PNG rule itself lives in `domain/phone.rs`). Then: zone codes `inside_dhaka` / `outside_dhaka`, counter and advance methods, drop `courier_accounts`. PLAN's reserved numbers 0037-0041 shift: take the next free number when merging.

## Keeping `pnpm check:all` green
Each PR: red test, then code, then `pnpm check:all` and `pnpm test:db`; run `pnpm server:openapi` when handler docs change. Changing a test is not weakening it when one exact
value becomes another exact value the owner ordered (RULES 1b), in its own commit after seeing it fail; tests are deleted only with a deleted feature; general behaviour covered only through Bangladesh providers moves onto fakes first (B4, B6).

## Questions for the owner (Opus's recommended default in brackets)
- **A1:** tax label and rate (GST, off until the owner sets the rate).
- **A3/A4:** money format (`K1,250.50`; decimals only when non-zero).
- **A5:** mobile numbers only, or landlines too? (mobile only)
- **C1 payments:** (cash on delivery only at launch; the till takes cash, card and "mobile money"; an online gateway later)
- **C2 delivery:** (own riders; National Capital District only; two zones; the "Dhaka City" name at `totals.rs:9-10` and `typedOrder.ts:64` becomes a setting)
- **C3 address:** (Province / District / Suburb or LLG / Landmark, free text)
- **C4 SMS:** (no OTP at launch; guest checkout with a confirmation call; SMS stays the no-op placeholder)
- **C5:** logo, colours and fonts (drop the Bangla font Hind Siliguri)

## Riskiest assumptions (from the plan)
1. No production or staging data exists (assumed; PLAN says nothing is live). If some does, the phone, zone and day changes need a data plan.
2. **PNG mobile numbers are 8 digits starting with 7: from general knowledge, not checked.** Confirm with an official source before A5b.
3. Deleting couriers or SMS would lose idempotency and race tests (read, not run): hence B4 and B6 first.
4. The grep found every zone literal, including `21_600`, `+06:00`, `en-IN`; formatting done inside libraries was not traced.
5. No client uses `reg_bd` or `so_inside_dhaka` yet (the storefront is a placeholder; the mobile app was not checked).
6. **The store API is replaced, not converted** (decision direction from the independent review, 2026-12-09; the owner has not confirmed it). If the owner wants the Medusa shape kept, S0-S7 are dropped and A1 also converts the store handlers (the old A1 row).
