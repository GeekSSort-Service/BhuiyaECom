# 06 — People, sign-in, guards

Spec for the clone of everything about who signs in and what people do: customer and staff authentication, roles, request guards and rate limits, History (audit), password resets, staff management, loyalty points, the reminders CRM, support tickets, reviews and the abandoned-cart text. Written from the code (Medusa 2.22 backend, `backend/src`); where `CLAUDE.md` and the code disagree the code is quoted and the difference is listed in section 10.

Paths are relative to the repository root. `B/` = `backend/src/`, `S/` = `storefront/src/`. "Taka" = whole BDT units as stored today (the clone stores paisa, rust-shop-plan/CLAUDE.md rule 1). "The shop" replaces the brand name everywhere, including SMS texts (`{SHOP}`).

---

## 1. Scope

Covers:
- Customer sign-in by e-mail + password (Medusa `emailpass`), the dormant phone + SMS-code sign-in (`/store/otp/*`, `/store/phone-auth/*`), tokens, sessions and revocation.
- Staff (admin users) sign-in, the owner / cashier roles, removed logins, staff management, staff and customer password resets.
- Every middleware in `B/api/middlewares.ts`, the rate limiter, the client IP rule, per-phone sign-in lock, per-number budgets, upload caps, cart / profile / sign-up body scrubbing, order access.
- History (`kc_activity`) and the native-screen audit.
- Loyalty (ledger, earn, redeem, vouchers, reversal on return, settings, backfill job).
- Reminders CRM (refill countdown, contact log, follow-ups, statuses, auto-remind job).
- Support tickets, reviews (posting, verified buyer, moderation, helpful votes, photo upload, summaries).
- Abandoned-cart SMS job, OTP cleanup job, welcome e-mail subscriber, 5xx alerts.

Files read: `B/api/middlewares.ts`; `B/lib/{roles,session-guard,login-guard,signin-case,customer-guard,cart-guard,rate-limit,passwords,otp,tokens,phone,activity,customer-password,staff,loyalty,crm,refills,support,reviews,sms-texts,sms,order-access,key-lock,store-meta,error-alerts,urls}.ts`, parts of `B/lib/{finance,emails,telegram,counter-sale,counter-returns,orders,order-meta,read-all,courier-sync}.ts`; all route files listed in the brief plus `admin/kc/counter/{loyalty,customer}`; validators of staff, loyalty, crm, support-tickets, reviews; `B/modules/kc/models/{activity,contact,loyalty-entry,otp-code,review,support-ticket,stock-alert}.ts` and their migrations; `B/jobs/{abandoned-cart,loyalty-backfill,otp-cleanup,refill-reminder}.ts`; `B/subscribers/customer-welcome.ts`; `backend/medusa-config.ts`; Medusa internals (`node_modules/@medusajs/framework/dist/http/{router,express-loader}.js`, `framework/dist/config/config.js`, `auth-emailpass/dist/services/emailpass.js`, `medusa/dist/api/auth/**`); `S/lib/data/{customer,cookies}.ts`, `S/lib/config.ts`; unit specs listed in section 9; e2e `e2e/tests/{api/otp,api/phone-auth,auth/phone-auth,account/orders,api/order-rules,storefront/contact}.spec.ts`.

Not covered here (other domains): order rules (`order-rules.ts`), checkout, till sales and returns beyond the loyalty hook, courier, settings pages other than loyalty / CRM, stock alerts (`POST /store/stock-alerts` and the back-in-stock job; only its rate limit is listed).

---

## 2. Data

All `kc_*` tables are Medusa DML models: every table also has `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()`, `deleted_at timestamptz null` (soft delete; every index is `WHERE deleted_at IS NULL`). `model.number()` is `integer`. Ids are text with a prefix and a ULID-like suffix.

### 2.1 `kc_activity` — History (B/modules/kc/models/activity.ts)
| field | type | notes |
|---|---|---|
| id | text pk | prefix `act` |
| actor | text not null, indexed | login e-mail (or user id when the e-mail could not be read, or `"someone"` when no actor) — B/lib/activity.ts:10-17 |
| kind | text not null, indexed | machine name, e.g. `staff.role`, `medusa.products` |
| title | text not null | truncated to 200 chars on write (activity.ts:27) |
| detail | text null | truncated to 300 chars on write |
Append-only; nothing edits or deletes rows. Writer: `record()` (activity.ts:24-31) from routes and `auditNative`.

### 2.2 `kc_contact` — CRM contact log (models/contact.ts)
| field | type | notes |
|---|---|---|
| id | text pk | prefix `ct` |
| phone | text not null, indexed | `01XXXXXXXXX` |
| product_id | text null | set only for sms/whatsapp/call about a refill line |
| order_id | text null | the order the product was last bought in |
| how | text not null | one of `sms, whatsapp, call, note, stop, resume, followup` (B/lib/refills.ts:11) |
| note | text null | trimmed, max 500 (validator) |
| due_on | text null | only for `followup`: Dhaka day `YYYY-MM-DD`; null = follow-up cleared (migration 20261030202726) |
| actor | text not null | login e-mail, user id, `"staff"`, or `"auto"` (daily job) |
Append-only. Writers: `contact()` (crm.ts:158-173), `autoRemind()` (crm.ts:213).

### 2.3 `kc_loyalty_entry` — loyalty ledger (models/loyalty-entry.ts)
| field | type | notes |
|---|---|---|
| id | text pk | prefix `loy` |
| phone | text not null, indexed | the customer = mobile number |
| customer_id | text null | Medusa customer when known |
| order_id | text null | earn / return reversal: the order; redeem / manual adjust: null |
| kind | text not null | `earn` \| `redeem` \| `adjust` |
| points | integer not null | signed: + earned, − spent / taken back |
| taka | integer null | earn: products' sale value (`item_total`); redeem: voucher worth |
| code | text null | redeem: the voucher code |
| name | text null | customer name when known |
| note | text null | adjust note, or `Return on KC-<display_id>` |
| actor | text null | staff e-mail (adjust, till redeem), user id (return reversal, see 8.10), null (automatic award, website redeem) |
Append-only; balance of a phone = sum of `points` of its rows (loyalty.ts:80-82). No unique constraint (dedupe is an in-memory lock + check, section 4.L).

### 2.4 `kc_otp_code` — SMS codes (models/otp-code.ts)
| field | type | notes |
|---|---|---|
| id | text pk | prefix `otp` |
| phone | text not null, indexed | normalised |
| code_hash | text not null | `sha256_hex("<phone>:<code>:<COOKIE_SECRET>")` (otp.ts:9; tokens.ts:15) |
| expires_at | timestamptz not null | created + 5 min |
| attempts | integer not null default 0 | wrong tries |
| used_at | timestamptz null | set on success |
Rows older than 7 days are hard-deleted daily (jobs/otp-cleanup.ts).

### 2.5 `kc_review` (models/review.ts)
| field | type | notes |
|---|---|---|
| id | text pk | prefix `rev` |
| product_id | text not null, indexed | |
| customer_id, order_id | text null | set only when verified |
| phone | text null | normalised phone of the reviewer |
| name | text not null | 2–60 |
| rating | integer not null | 1–5 |
| title | text null | ≤120 |
| body | text null | 10–2000 |
| images | jsonb null | string[] of URLs (max 4) |
| helpful | integer not null default 0 | |
| verified | boolean not null default false | |
| status | text check in (`pending`,`published`,`hidden`) default `pending` | |
| reply | text null | the shop's public reply, ≤1000 |
Review text is never edited by staff (validators.ts:3).

### 2.6 `kc_support_ticket` (models/support-ticket.ts)
| field | type | notes |
|---|---|---|
| id | text pk | prefix `tkt` |
| number | text not null, unique (partial) | `KC-T<yymmdd>-<4 HEX>` |
| name | text not null | 2–80 |
| phone | text not null | normalised |
| email | text null | |
| order_number | text null | leading `#` removed, trimmed, ≤30 |
| topic | text check in (`order`,`delivery`,`product`,`refund`,`other`) default `other` | |
| message | text not null | 10–3000 |
| status | text check in (`open`,`resolved`) default `open` | |
| due_at | timestamptz not null | created + 72 h |
| resolved_at | timestamptz null | set when status → resolved, cleared when → open |
| staff_note | text null | ≤3000 |

### 2.7 Metadata keys in this domain
| key | stored on | type | written by |
|---|---|---|---|
| `kc_role` | `user.metadata` | `"cashier"` or absent / `"owner"` (anything not `"cashier"` = owner) | staff add (staff.ts:40), `POST /admin/kc/staff/:id` |
| `kc_pw_changed_at` | `customer.metadata` | integer, Unix **seconds** | `setPassword` (otp.ts:81), `resetCustomerPassword` (customer-password.ts:83) |
| `kc_phone_unverified` | `customer.metadata` | string ≤32 chars (raw, trimmed, not normalised) | sign-up scrub (customer-guard.ts:27-29) |
| `kc_loyalty` | `store.metadata` | `{on, earn_per_taka, point_taka, min_redeem, since}` | `saveLoyalty` via `saveStoreMeta` |
| `kc_crm` | `store.metadata` | `{auto, days_before, counter_sms}` | `saveCrm` via `saveStoreMeta` |
| `kc_sms_ok`, `kc_phone`, `kc_abandoned_sms` | cart (→ order) metadata | bool / string / ISO time | shopper (first two), abandoned-cart job (third) |
| `kc_refill_sms` | order metadata | ISO time | legacy marker read only (refills.ts:50); nothing in the code writes it now |
| `kc_refill_days` | `product.metadata` | int days or null | `POST /admin/kc/crm/lasts`, product screens |
| `kc_channel` (`"counter"`), `kc_confirmation`, `kc_courier.status` | order metadata | read here for `countsAsSale` | other domains |

Store metadata is replaced wholesale by Medusa, so settings are saved through `saveStoreMeta(container, patch)`: re-read the store under the key lock `store-meta`, then write `{...current, ...patch}` (B/lib/store-meta.ts:11-19).

### 2.8 Medusa-owned entities this domain relies on
- `user` (admin staff): id, email, first_name, last_name, metadata.
- `customer`: id, email, phone, first_name, last_name, has_account, metadata.
- `auth_identity`: id, `app_metadata` `{customer_id?, user_id?}`.
- `provider_identity`: id, provider (`emailpass` or `phone-otp`), entity_id (the e-mail, or the phone), auth_identity_id, `provider_metadata` (emailpass: `{password: <base64 scrypt-kdf>}`; phone-otp: `{password_hash: "scrypt$<salt hex>$<hash hex>"}`).
- `promotion` + application method (loyalty vouchers).
- `cart.metadata`, `order` + `shipping_address`, `order.item_total`.

---

## 3. Endpoints

Auth columns: **public** = anyone with the publishable key (all `/store/*`); **customer** = valid customer JWT or session; **owner** = an admin user whose role is owner (default); **cashier+** = any admin user, including cashiers (route matches the TILL list). All `/admin/*` require an admin user (Medusa namespace auth: bearer, session or API key). Errors from `MedusaError` map to: INVALID_DATA 400, NOT_ALLOWED 400, NOT_FOUND 404, DUPLICATE_ERROR 422, UNAUTHORIZED 401, UNEXPECTED_STATE 500 (Medusa's error handler; see 10.Q1). Plain errors are `{message}` JSON.

### 3.1 Medusa auth endpoints (used as-is today; the clone must reproduce them)

**POST /auth/customer/emailpass** — customer sign-in. Body `{email, password}`. Middlewares: rateLimit(10 / 10 min, per IP+path), then `forgiveEmailCase`. Medusa authenticates against the `emailpass` provider identity with `entity_id = email`; success → `200 {token}` (JWT, see 7.3); the identity must carry `app_metadata.customer_id` (actor association required) else 401 `"Authentication failed"` (no distinction between unknown e-mail and wrong password). 429 `{"message":"Too many attempts. Please wait a few minutes."}` past the limit.

**POST /auth/customer/emailpass/register** — body `{email, password}`. rateLimit 10 / 10 min. Creates auth identity + emailpass provider identity (scrypt-kdf hash), returns `{token}` whose actor_id is empty (a "registration token"); fails if the e-mail already has an emailpass identity. No case forgiving. No backend minimum password length (the storefront form enforces ≥6, S/modules/account/templates/login-template.tsx:339,424,503).

**POST /auth/user/emailpass** — staff sign-in. Body `{email, password}`. Middleware: `forgiveEmailCase` only (**no rate limit**, see 10.Q4). Returns `{token}` for an identity with `app_metadata.user_id`.

**POST /auth/session** — the admin dashboard exchanges its bearer token for a cookie session: stores `req.auth_context` in the session, `200 {user: auth_context}`. **DELETE /auth/session** destroys it and clears the cookie. Cookie `connect.sid`, signed with `COOKIE_SECRET`, `maxAge` 10 h, not rolling, sessions in Redis (`sess:` prefix) when `REDIS_URL` set; `sameSite: lax, secure: true` in production/staging, but `secure: false` when `MEDUSA_BACKEND_URL` starts with `http://` (backend/medusa-config.ts:131-133; framework express-loader.js:30-62).

**POST /auth/token/refresh** — exists in Medusa; not called by this system's code (storefront re-signs in). The clone may omit it (10.Q2).

**POST /store/customers** — create the customer for a registration token. Middlewares: rateLimit 10 / 10 min, `unverifiedSignupPhone` (moves `phone` → `metadata.kc_phone_unverified`, section 4.C). Body (storefront `signup()`, S/lib/data/customer.ts:73-96): `{email (lower-cased, trimmed), first_name, last_name, phone?}`. Response `{customer}`. The storefront then signs in again to get a token with the actor id (customer.ts:98-103) and transfers the guest cart (`POST /store/carts/:id/customer`).

**GET /store/customers/me** — customer only (Medusa auth + our `authenticate("customer",["session","bearer"])` + `freshSession`; the no-method matcher is a prefix match so `/store/customers/me/addresses/*` get both too). Storefront asks `fields=*orders`. 401 when the token is older than the last password change.
**POST /store/customers/me** — same guards plus `blockIdentityEdits`: a body containing the key `phone` or `email` (any value) → 400 `{"message":"Your mobile number is changed by signing in with an SMS code, not here."}` (customer-guard.ts:10-16).

**GET /admin/users/me** — any admin user (shell route, readable by cashiers). Returns `{user}` incl. `metadata.kc_role`; the admin UI derives "cashier" iff `metadata.kc_role === "cashier"` (backend/medusa-config.ts:50).

Storefront token storage: cookie `_medusa_jwt`, httpOnly, `sameSite=lax`, secure per env, `maxAge` 7 days (S/lib/data/cookies.ts:57-61), sent as `Authorization: Bearer`. Sign-out calls `sdk.auth.logout()` (DELETE /auth/session) and deletes the cookie and the cart cookie.

### 3.2 Phone sign-in (dormant: storefront hides it unless `PHONE_LOGIN=1`; the backend routes are always live)

**POST /store/otp/request** — public. rateLimit 8 / 10 min. Body `{phone}`.
- invalid phone → 400 `"Enter a valid mobile number (01XXXXXXXXX)"`.
- newest code for this phone created < 55 s ago → 429 `{message:"Please wait a minute before asking for a new code", retry_in: 60}`.
- ≥5 codes for this phone in the last 60 min → 429 `"Too many codes requested. Try again in an hour."`.
- creates `kc_otp_code` (hash, expires now+5 min), sends `SMS.otp(code)` (template `otp`); send failed → 502 `"We couldn't send the SMS. Please try again."` (the row stays).
- outside production logs `[otp:dev] <phone> -> <code>`.
- 200 `{ok:true, expires_in:300, retry_in:60}`. (B/api/store/otp/request/route.ts:10-26)

**POST /store/otp/verify** — public. rateLimit 20 / 10 min. Body `{phone, code, name?}`. Invalid phone → 400 `"Enter a valid mobile number"`; `checkOtp` error → 400 with its message (4.O); then `customerForPhone(phone, name)` and a phone-otp JWT. 200 `{token, created: bool, needs_name: !customer.first_name}`. (verify/route.ts:6-15)

**POST /store/phone-auth/login** — public. rateLimit 15 / 10 min (matcher `/store/phone-auth/*`). Body `{phone, password}`.
- no valid phone or empty password → 401 `"Wrong mobile number or password"`.
- phone locked → 429 `{message:"Too many wrong tries. Please wait a few minutes, or sign in with an SMS code.", retry_in: <seconds, ceil>}`.
- no phone identity → 401 `{message:"No account with this number. Choose Create account to make one.", code:"no_account"}`; identity without `password_hash` → 401 `{message:"This account has no password yet. Sign in with an SMS code, then set one.", code:"no_password"}`.
- wrong password → count a failure, 401 generic. Identity without `app_metadata.customer_id` → 401 generic.
- success → clear failures, 200 `{token}`. (login/route.ts:8-31)

**POST /store/phone-auth/register** — public. rateLimit 15 / 10 min. Body `{phone, code, password, name, email?}`. Checks in order: phone (400 `"Enter a valid mobile number"`), `name.trim().length >= 2` (400 `"Enter your name"`), `password.length >= 6` untrimmed (400 `"Password must be at least 6 characters"`), e-mail (lower-cased, trimmed) matches `^[^\s@]+@[^\s@]+\.[^\s@]+$` if given (400 `"That email doesn't look right"`), phone identity already has a password → 409 `"An account with this number already exists. Please sign in."`, then `checkOtp` (400). Then `customerForPhone(phone, name)`; update `first_name` = first word, `last_name` = rest, `phone`; set `email` only if no other `has_account` customer has it; issue token (creates the phone identity); `setPassword`; welcome e-mail if an e-mail was set. 200 `{token}`. (register/route.ts:8-35)

**POST /store/phone-auth/reset** — public. rateLimit 15 / 10 min. Body `{phone, code, password}`. Phone 400, password ≥6 400, `checkOtp` 400; `customerForPhone(phone)` (creates an account if none); token; `setPassword` (stamps `kc_pw_changed_at`, signing out older tokens beyond the 30 s grace). 200 `{token}`. (reset/route.ts:6-17)

### 3.3 Staff and customer passwords (admin)

**GET /admin/kc/customers?q=** — owner. `q.trim().length < 3` → `{customers: []}`. Else `{customers: FoundCustomer[]}` max 8: `{id, name, email (null when placeholder / not real), phone (verified else unverified, normalised), last_order: {display_id, created_at ISO} | null}`. Matching in 4.P. (customers/route.ts:5-7)

**POST /admin/kc/customers/:id/password** — owner. No body. `200 {password, sign_in, name, phone}` with `Cache-Control: no-store`. Errors: no account → 400 (NOT_ALLOWED) `"This customer has no account to sign in to"`; e-mail identity also a staff login → 400 `"This e-mail is also a staff login. Change it on the Staff page."`; nothing to change → 404 `"This account has no password to change"`; provider update failed → 500. History `customer.password` "Customer password changed", detail `"<name or (no name)> · <sign_in>"` (never the password). (customers/[id]/password/route.ts:6-12)

**GET /admin/kc/staff** — owner. `200 {staff: [{id, email, name, role}], me: <actor id | null>}`, up to 200 users, oldest first (staff.ts:17-20).

**POST /admin/kc/staff** — owner. Body `StaffAddBody`: `name` string trimmed 1–60, `email` trimmed valid e-mail ≤120, `role` `owner|cashier` default `cashier`. 200 `{staff, password}` (password 10 chars), `no-store`. Errors: e-mail already a user, or already has an emailpass identity (customer or staff) → 422 `"This e-mail already signs in here (staff or a customer). Use another e-mail."`. History `staff.add` "Login <email>" / "Added as <role>". (staff/route.ts:12-17; staff.ts:25-47)

**POST /admin/kc/staff/:id** — owner. Body `{role: owner|cashier}`. Own id with role ≠ owner → 400 `"You cannot take the owner role away from your own login"`. Merges `metadata.kc_role`, clears the role cache for that user. 200 `{id, role}`. History `staff.role` "Login <email>" / "Role <old> → <new>". (staff/[id]/route.ts:9-19)

**DELETE /admin/kc/staff/:id** — owner. Own id → 400 `"You cannot remove your own login"`. Runs Medusa `removeUserAccountWorkflow` (deletes the user and its auth identity link), clears role cache. 200 `{id, deleted:true}`. History `staff.remove` "Login <email>" / "Removed". Live sessions of that login are then refused everywhere with 401 (4.R3).

**POST /admin/kc/staff/:id/password** — owner. Own id → 400 `"You cannot set your own password here. Another owner can give you a new one."`; no emailpass identity linked to this user id → 404 `"This login has no e-mail password to change"`. 200 `{email, password}` (10 chars), `no-store`. Does NOT end the person's open sessions. History `staff.password` / "Password changed". (staff.ts:50-62)

### 3.4 History

**GET /admin/kc/activity?q=&group=&actor=&from=&to=&offset=&limit=** — owner. `limit` default 50, max 200; `q` = case-insensitive substring of title, actor or detail; `group` one of `sales, stock, buying, customers, settings` (prefix lists in 4.H); `actor` exact; `from` / `to` `YYYY-MM-DD` Dhaka days (`>= from 00:00 +06:00`, `<= to 23:59:59.999 +06:00`; bad format ignored). Newest first. 200 `{items: Activity[], count, actors: string[] (distinct, non-deleted, sorted), offset, limit}`. (activity.ts:59-75)

### 3.5 Loyalty

**GET /admin/kc/loyalty** — owner. 200 `{settings, summary: {customers, points, taka}, customers: [{phone, name, points, last_at, value}] (points > 0 only, sorted by points desc), recent: <newest 60 ledger rows>}`. Reads every ledger row. (loyalty/route.ts:11-27)

**POST /admin/kc/loyalty** — owner. Body `LoyaltyBody` (all required): `on` bool; `earn_per_taka` int 1–100000; `point_taka` int 1–1000; `min_redeem` int 0–1000000; `since` `^\d{4}-\d{2}-\d{2}$`. Saves `{...current, ...body}`. 200 `{settings}`. History `loyalty.settings` "Loyalty settings changed", detail `"<on|off> · 1 pt / ৳<e> · 1 pt = ৳<p> · from <m> pts · since <d> → …"`.

**POST /admin/kc/loyalty/adjust** — owner. Body: `phone` trimmed 10–20; `points` int −1,000,000..1,000,000, not 0 (`"Say how many points to add or take off"`); `note` trimmed ≤300 (required key, may be empty). Phone invalid → 400 `"Enter a valid mobile number (01XXXXXXXXX)"`; `balance + points < 0` → 400 `"This number has <had> points, so at most <had> can be taken off"`. Inserts `adjust` row (note or null, actor = e-mail). 200 `{phone, balance}`. History `loyalty.adjust` "Loyalty points adjusted for <phone>" / `"<before> → <after> pts (<note>)"`. Not locked (8.9).

**GET /admin/kc/counter/loyalty?phone=** — cashier+. 200 `{loyalty: {points, value, min_redeem, point_taka} | null}` (null for an invalid phone or programme off).

**POST /admin/kc/counter/loyalty** — cashier+. Body `{phone}` trimmed 10–20. Invalid → 400. Redeems the whole balance (4.L6) with customer id / name from `counterCustomer` and actor e-mail. 200 `{code, points, taka}`; any error → 400 `{message}`. History `loyalty.redeem` "Points redeemed at the till for <phone>" / `"<points> pts → <code>"`.

**GET /store/kc/loyalty** — customer (authenticate + freshSession, prefix matcher). Handler re-checks actor: none → 401 `"Sign in to see your points"`. Customer has no valid `customer.phone` (only the verified field counts) → 200 `{on:false, reason:"no_phone", balance:0, entries:[]}`. Else 200 `{on, balance, value_taka (null under min), can_redeem: on && value_taka !== null, settings:{earn_per_taka, point_taka, min_redeem}, entries: <newest 30 of newest 200 rows>}`.

**POST /store/kc/loyalty/redeem** — customer; order of middleware: authenticate, freshSession, rateLimit(3 / 10 min). No body. No actor → 401 `"Sign in to redeem your points"`; no verified phone → 400 `"Add your mobile number in Profile first — your points are kept against it"`; redeem errors → 400 `{message}`. 200 `{code, points, taka}`. No History line.

### 3.6 Reminders CRM (all owner)

**GET /admin/kc/crm?tab=now|reminded|later|customers&q=&where=&sort=&offset=&limit=** — unknown tab → `now`. `limit` default 50, max 200. `where`: lines tabs `counter|website`; customers tab `counter|website|repeat|due|quiet`. `sort` (customers tab only) `spent|orders`, else newest buyer first. 200 `{tab, rows, count, offset, limit, counts:{now, reminded, later, customers, due, missing}, settings, came_back:{reminded, returned}}`. Line row: `{phone, name, product_id, order_id, display_id, bought_at, quantity, days_left, times, sms_ok, counter, auto_sent, title, thumbnail, contacted:{how, at, actor}|null, stopped, can_sms, message}`. Customer row: `{phone, name, orders, pieces, spent, first_at, last_at, counter, website, trend[6], stopped, last_contact:{how,at}|null, follow_up:{due_on,note,at}|null, status}`. Rules in 4.M.

**POST /admin/kc/crm** — body `ContactBody`: `phone` trimmed 10–20; `how` enum of 7; `product_id`, `order_id` string nullish; `note` trimmed ≤500 nullish; `due_on` `YYYY-MM-DD` nullish (`"Pick a date"`). Errors: invalid phone 400 `"That mobile number is not valid (01XXXXXXXXX)"`; sms/whatsapp/call with no matching line 404 `"This customer has bought again or the list has changed. Refresh the page."`; sms not allowed 400 `"This customer asked not to be reminded"` or `"This customer did not agree to SMS. Call or use WhatsApp instead."`; SMS send failed 500 `"The SMS could not be sent. Try again, or call."`; note without text 400 `"Write the note first"`. 200 `{contact: row}`. Actor = login e-mail (else user id, else `"staff"`). History kind `crm.<how>`, title `"<said>: <phone>"` with said = sms "Reminder SMS sent", whatsapp "Reminded on WhatsApp", call "Called about a refill", note "Customer note", stop "Reminders stopped", resume "Reminders resumed", followup "Follow-up set for <due_on>" / "Follow-up cleared"; detail = product title or the note. (crm/route.ts:13-20)

**GET /admin/kc/crm/customer?phone=** — invalid phone 400; no order with that number 404 `"No order has the number <phone>"`. 200 `{customer: {...customer row, stopped, last_contact, follow_up, shelf: <line rows of this phone>, recent: <10 newest orders {id, display_id, created_at, total, canceled, counter, pieces}>, log: <50 newest contacts {id, how, note, actor, created_at, product: title|null}>}}`.

**POST /admin/kc/crm/settings** — body (all required): `auto` bool, `days_before` int 0–30, `counter_sms` bool. 200 `{settings}`. History `crm.settings` "Reminder settings changed", detail `"<automatic|by hand>, <n> days before, counter customers <texted|not texted> → …"`.

**GET /admin/kc/crm/lasts?q=** — 200 `{items: [{id, title, thumbnail, sold, days}] (≤100, best sellers first), missing, filled}`; published products only; without `q` only products lacking `kc_refill_days`, with `q` (title substring) all matching.

**POST /admin/kc/crm/lasts** — body `{product_id: string, days: int 1–730 | null}`. Unknown product 404 `"Product not found"`. Writes `product.metadata.kc_refill_days` (whole metadata sent back with the key). 200 `{title, before, days}`. History `product.lasts` title = product title, detail `"Lasts about <n days|not set> → <…>"`.

### 3.7 Support tickets

**POST /store/support-tickets** — public. rateLimit 5 / 30 min, then body `TicketBody`: `name` trimmed 2–80; `phone` trimmed 10–20; `email` trimmed e-mail ≤120, or `""`, or null; `order_number` trimmed ≤30 nullable; `topic` enum default `other`; `message` trimmed 10–3000 (`"Please tell us a little more"`); `website` ≤200 nullable (honeypot). Honeypot non-empty → 200 `{number:"KC-T000000-0000", reply_hours:72}`, nothing stored or sent. Invalid phone → 400 `"Please enter a valid Bangladeshi mobile number"`. Creates the ticket (4.T). Side effects: SMS `SMS.ticket(number)` (template `support-ticket`) only while this phone's budget allows (2 per 24 h); staff e-mail to `SUPPORT_EMAIL` else `STORE_EMAIL`; customer e-mail if given and real; Telegram `TG.ticket`. 200 `{number, reply_hours:72}`.

**GET /admin/kc/support-tickets?status=open|resolved|overdue|all&q=&limit=&offset=** — owner. `overdue` = open and `due_at < now`; `q` ILIKE on number, name, phone, order_number, message; `limit` default 20, max 100; order `status ASC, due_at ASC` (open before resolved alphabetically). 200 `{tickets, count, open_count, overdue_count}`.

**POST /admin/kc/support-tickets/:id** — owner. Body `{status?: open|resolved, staff_note?: string ≤3000 | null}`. `staff_note` present → set (empty → null); `status` → set, `resolved_at` = now if resolved else null. 200 `{ticket}`. No History line.

### 3.8 Reviews

**GET /store/reviews?product_id=&rating=&with_photos=true&sort=recent|helpful|high|low&limit=&offset=** — public. Missing `product_id` → 400 `"product_id is required"`. Published only. `limit` default 10, max 50. Sort: helpful = helpful desc, created desc; high = rating desc, created desc; low = rating asc, created desc; else created desc. `with_photos=true`: reads first 500 matches, keeps those with ≥1 image, count = that number, then slices offset/limit. `rating` exact. 200 `{reviews: PublicReview[], count, summary:{average, count, histogram{1..5}, photos}, photos: [{url, review_id, rating, name}] (≤24, from newest 200 published reviews of the product, ignoring rating filter)}`. `PublicReview` = `{id, name, rating, title, body, images, helpful, verified, reply, created_at}` (phone, customer and order ids never public) (reviews.ts:78-89).

**POST /store/reviews** — public, customer optional. Middleware order: rateLimit 5 / 10 min, authenticate customer (allowUnauthenticated), validate `ReviewBody`: `product_id` ≥1 char; `name` trimmed 2–60; `phone` trimmed 10–20 (required even when signed in); `rating` coerced int 1–5; `title` trimmed ≤120 nullable; `body` trimmed 10–2000 (`"Please write at least a sentence"`); `images` array ≤4 of URL strings ≤500. Phone = signed-in customer's `customer.phone` if set, else typed; invalid → 400 `"Please enter a valid Bangladeshi mobile number"`. ≥2 existing reviews (any status) for this product + phone → 400 `"You've already reviewed this product"`. Images kept only if they start with `<MEDUSA_BACKEND_URL>/static/`. Verified rule 4.V. 200 `{review: PublicReview, published: bool}`.

**POST /store/reviews/:id/helpful** — public. rateLimit 30 / 10 min. Only a published review (else 404 `"Not found"`); helpful += 1 (read then write). 200 `{helpful}`. Repeat-vote prevention is client-side only (`localStorage["kc_helpful"]`, last 200 ids, S/modules/products/components/pdp/reviews.tsx:166-172).

**GET /store/reviews/summary?product_ids=a,b,c** — public. Up to 100 ids. 200 `{summaries: {<id>: {average, count}}}` (only ids with published reviews appear).

**POST /store/reviews/uploads** — public, multipart, field `files`. Middleware: rateLimit 10 / 10 min, windowCap 20 / 24 h per IP (429 `"Too many uploads from this address today. Try again tomorrow."`), multer memory storage, ≤4 files, ≤6 MB each (multer error otherwise, see 10.Q1). No files → 400 `"No photo received"`; any MIME not in `image/jpeg, image/png, image/webp, image/heic, image/heif` → 400 `"Only JPG, PNG, WEBP or HEIC photos"`. Stored public via Medusa file module as `review-<epoch ms>-<i>.<ext from MIME>` (never the client name). 200 `{files:[{id, url}]}`.

**GET /admin/kc/reviews?status=pending|published|hidden|all&product_id=&rating=1..5&q=&limit=&offset=** — owner. `q` ILIKE name or body. `limit` default 20 max 100, newest first. 200 `{reviews: [...row, product:{id,title,handle,thumbnail}|null], count, pending_count}` (full rows incl. phone).

**POST /admin/kc/reviews/:id** — owner. Body `{status?: pending|published|hidden, reply?: string ≤1000 | null}`; reply `""`/null clears. 200 `{review}`. No History line.

### 3.9 Other guarded routes in this domain
- **GET /store/orders/:id**, **GET /store/kc/orders/:id/invoice** — authenticate customer optional, freshSession, `requireOrderAccess` (4.A).
- **GET /store/orders** — customer + freshSession.
- **GET /admin/kc/counter/customer?phone=** — cashier+; invalid → 400; `{customer:{phone, customer_id, name, orders (≤200 counted), due, loyalty}}` (counter-sale.ts:51-66).

---

## 4. Business rules

### A. Middleware table (`B/api/middlewares.ts`)
Registration semantics (Medusa framework router.js:107-116, 195-231): a matcher **without** `method` is `app.use(matcher)` = prefix match, all methods; **with** `method` it is `app.<method>(matcher)` = exact path (Express: case-insensitive, trailing slash tolerated). Medusa runs its own namespace middleware first (CORS; `/admin` auth user via bearer/session/api-key; `/store` publishable key, locale, optional customer auth), then the custom entries sorted by matcher type (global, wildcard, regex, static, params), and within one entry in array order. Behaviour the clone must keep: alerting wraps everything; auth before freshSession before route guards before validation before the handler.

| # | line | path | methods | middlewares (in order) | effect |
|---|---|---|---|---|---|
| 1 | 54 | `/store*`, `/admin*`, `/auth*` | all | reportServerErrors | 5xx → Telegram (4.E) |
| 2 | 55 | `/store/kc/client-error` | POST | rateLimit(10, 10 min), validate ClientErrorBody | browser error reports |
| 3 | 56-60 | `/store/orders/:id`, `/store/kc/orders/:id/invoice` | GET | authenticate customer (session, bearer, allowUnauthenticated), freshSession, requireOrderAccess | order owner or the original cart holder |
| 4 | 63 | `/store/customers/me` (prefix) | all | authenticate customer (session, bearer), freshSession | |
| 5 | 64 | `/store/customers/me` | POST | blockIdentityEdits | no phone / e-mail edits |
| 6 | 66 | `/store/orders` | GET | authenticate customer, freshSession | |
| 7 | 68-69 | `/store/carts/:id`, `/store/carts/:id/line-items/:line_id` | POST | guardCartMetadata | scrub kc_ keys |
| 8 | 71 | `/admin/*` | all | cashierGuard | roles (4.R) |
| 9 | 73 | `/admin/*` | all | auditNative | History of native screens (4.H3) |
| 10 | 74-107 | many `/admin/kc/*` and `/admin/blog-posts*` | POST | validateAndTransformBody(...) | in this domain: staff (74,75), crm (85-87), loyalty (165-167), reviews (127), support (162) |
| 11 | 109 | `/store/products`, `/store/product-categories`, `/store/banners`, `/store/kc/app-home`, `/store/product-tags`, `/store/regions` | GET | publicCache | (catalogue domain) |
| 12 | 113 | `/store/reviews/uploads` | POST | rateLimit(10, 10 min), windowCap(20, 24 h), multer.array("files", 4) | |
| 13 | 115 | `/store/reviews` | POST | rateLimit(5, 10 min), authenticate customer optional, validate ReviewBody | |
| 14 | 116 | `/store/reviews/:id/helpful` | POST | rateLimit(30, 10 min) | |
| 15 | 117 | `/store/stock-alerts` | POST | rateLimit(10, 10 min), validate StockAlertBody | |
| 16 | 119 | `/store/analytics` | POST | rateLimit(120, 1 min) | |
| 17 | 120-121 | `/store/carts/:id/line-items`, `/store/carts` | POST | blockRestricted, guardCartMetadata | |
| 18 | 122-123 | `/store/carts/:id/line-items/:line_id` | POST / DELETE | lockBundleQuantity / removeWholeBundle | (cart domain) |
| 19 | 124 | `/store/bundles/:id/add` | POST | rateLimit(30, 1 min) | |
| 20 | 148 | `/auth/customer/emailpass` | POST | rateLimit(10, 10 min), forgiveEmailCase | |
| 21 | 150 | `/auth/user/emailpass` | POST | forgiveEmailCase | no rate limit |
| 22 | 151 | `/auth/customer/emailpass/register` | POST | rateLimit(10, 10 min) | |
| 23 | 153 | `/store/customers` | POST | rateLimit(10, 10 min), unverifiedSignupPhone | |
| 24 | 154 | `/store/otp/request` | POST | rateLimit(8, 10 min) | |
| 25 | 155 | `/store/otp/verify` | POST | rateLimit(20, 10 min) | |
| 26 | 156 | `/store/phone-auth/*` | POST | rateLimit(15, 10 min) | one limiter object, but keys include the path, so login / register / reset each have 15 |
| 27 | 157 | `/store/kc/track` | POST | rateLimit(20, 10 min) | (orders domain) |
| 28 | 158 | `/store/order-confirmations/:id` | POST | rateLimit(10, 10 min) | (orders domain) |
| 29 | 161 | `/store/support-tickets` | POST | rateLimit(5, 30 min), validate TicketBody | |
| 30 | 162 | `/admin/kc/support-tickets/:id` | POST | validate TicketUpdateBody | |
| 31 | 165-167 | `/admin/kc/loyalty`, `/admin/kc/loyalty/adjust`, `/admin/kc/counter/loyalty` | POST | validate LoyaltyBody / LoyaltyAdjustBody / CounterLoyaltyBody | |
| 32 | 169 | `/store/kc/loyalty` (prefix, also covers `/redeem`) | all | authenticate customer, freshSession | |
| 33 | 170 | `/store/kc/loyalty/redeem` | POST | authenticate customer, freshSession, rateLimit(3, 10 min) | |
Validation failure (zod) → 400 with Medusa's `invalid_data` message listing the fields.

**A1. Order access** (B/lib/order-access.ts:5-19): sets `Cache-Control: private, no-store`; loads order `{id, customer_id, cart.id}`; passes when `auth actor_id === order.customer_id`, or header `x-kc-order-cart` (string, non-empty) equals `order.cart.id`; otherwise (including order not found) 404 `"Order not found"`.

### B. Rate limits and client IP (B/lib/rate-limit.ts)
- B1. **Client IP** (rate-limit.ts:24-33): peer = socket address without `::ffff:`. If the peer is not a valid IP or not in 127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, ::1, fc00::/7 → use the peer. Else first comma-item of `CF-Connecting-IP` if a valid IP, else first item of `X-Forwarded-For` if a valid IP, else the peer. The storefront forwards the shopper IP as `x-forwarded-for` (from `cf-connecting-ip` or its own `x-forwarded-for`) on non-GET backend calls (S/lib/config.ts:37-39).
- B2. **rateLimit(max, windowMs)** (rate-limit.ts:36-52): one in-memory map per call site; key `"<clientIp>:<path lower-cased, trailing slashes removed>"` (`req.path` is relative to the mount, see 10.Q5); sliding window of timestamps; when `count >= max` → 429 `{"message":"Too many attempts. Please wait a few minutes."}` and the refused hit is **not** recorded; when the map passes 5000 keys, keys with no hit in the window are dropped.
- B3. **budget(max, windowMs)(key) → bool** (rate-limit.ts:58-72): per-key sliding window; true counts a use; false records nothing new. Used: support receipt SMS 2 per phone per 24 h (store/support-tickets/route.ts:14).
- B4. **windowCap(max, windowMs)** (rate-limit.ts:79-85): budget keyed on client IP; 429 `"Too many uploads from this address today. Try again tomorrow."`. Used: review uploads 20 / 24 h.
- B5. **Per-phone password lock** (B/lib/login-guard.ts): 8 wrong passwords within a 15-min sliding window → locked 15 min (fail list cleared when it trips); `loginLockedFor` returns remaining ms; correct password deletes the entry; map pruned past 10,000 entries. Used only by `/store/phone-auth/login`; **e-mail sign-in has no per-account lock**, only the IP limit.
- B6. **Global SMS cap** (B/lib/sms.ts:9-28): `SMS_DAILY_CAP` env (default 1000) per Dhaka day per process; past it every SMS returns false and the owner is told once per day on Telegram (`TG.smsCapHit`).
- B7. All limits are in memory, per process, reset on restart.

| limit | key | window | max |
|---|---|---|---|
| email sign-in (customer) | IP + path | 10 min | 10 |
| email register | IP + path | 10 min | 10 |
| POST /store/customers | IP + path | 10 min | 10 |
| OTP request | IP + path | 10 min | 8 |
| OTP request per phone | phone (DB rows) | 55 s gap; 60 min | 1; 5 |
| OTP verify | IP + path | 10 min | 20 |
| OTP attempts per code | code row | code life 5 min | 5 wrong |
| phone-auth login/register/reset | IP + path | 10 min | 15 each |
| phone password lock | phone | 15 min window, 15 min lock | 8 wrong |
| loyalty redeem (web) | IP + path | 10 min | 3 |
| support ticket | IP + path | 30 min | 5 |
| support receipt SMS | phone | 24 h | 2 |
| review post | IP + path | 10 min | 5 |
| review per product+phone | DB rows | forever | 2 reviews |
| helpful vote | IP + path | 10 min | 30 |
| review upload | IP + path / IP | 10 min / 24 h | 10 / 20 |
| client error report | IP + path | 10 min | 10 |
| SMS total | process | Dhaka day | 1000 (env) |
| Telegram error alerts | per problem / per kind | 15 min / 60 min | 1 / 6 |

### C. Body scrubbing
- C1. **Cart metadata** (B/lib/cart-guard.ts:10-31): on POST `/store/carts`, `/store/carts/:id`, `/store/carts/:id/line-items`, `/store/carts/:id/line-items/:line_id`, if the body has `metadata` (plain object), drop every key starting `kc_` except `kc_note, kc_sms_ok, kc_phone, kc_source, kc_attr`; drop `kc_source` unless it is exactly `"web"` or `"app"`; keep non-`kc_` keys; non-objects and arrays pass unchanged. Applies to the raw and already-validated body; always continues.
- C2. **Profile edits** (customer-guard.ts:10-16): POST `/store/customers/me` with key `phone` or `email` present → 400 (message in 3.1).
- C3. **Sign-up phone** (customer-guard.ts:24-38): POST `/store/customers`: remove `phone`; if it was a string, `trim().slice(0, 32)`; if non-empty, set `metadata.kc_phone_unverified` (existing metadata kept); a non-string phone is dropped with nothing stored. `customer.phone` is set only by the SMS-code flows.

### D. Sessions, tokens and revocation
- D1. **Token revocation** (B/lib/session-guard.ts:11-17): revoked iff both `iat` and `kc_pw_changed_at` are present and `iat < kc_pw_changed_at − 30`. Missing either → not revoked (fail open).
- D2. `iat` comes from `auth_context.iat` if numeric, else from decoding the Bearer token payload (base64url JSON, no verification — the token was already verified by authenticate). (session-guard.ts:20-32)
- D3. `freshSession` (session-guard.ts:35-48) acts only on actor_type `customer`; reads the customer; revoked → 401 `{"message":"Your password was changed. Please sign in again."}`; any lookup error → continue.
- D4. It is applied only to: `/store/customers/me*`, `/store/orders` GET, `/store/orders/:id` GET, invoice GET, `/store/kc/loyalty*`. Carts, checkout, reviews and other store routes accept an old token.
- D5. Staff tokens / sessions are not stamped: a staff password change leaves open sessions working (staff.ts:49); removing the user ends them (4.R3).
- D6. Phone-otp JWT (otp.ts:103-132): find or create auth identity with provider identity `{provider:"phone-otp", entity_id: phone}` and `app_metadata.customer_id`; if it points at another customer, rewrite `customer_id`. Payload `{actor_id: customerId, actor_type:"customer", auth_identity_id, auth_provider:"phone-otp", app_metadata:{customer_id}, user_metadata:{}}`, signed with `JWT_SECRET`, `expiresIn = http.jwtExpiresIn || "7d"` — Medusa fills `jwtExpiresIn` with `"1d"` by default (framework config.js:64), and medusa-config does not set it, so **both e-mail and phone tokens live 1 day** (10.Q3).
- D7. Production refuses to start if `JWT_SECRET` or `COOKIE_SECRET` is missing, shorter than 16, or `supersecret|change-me|changeme|secret` (backend/medusa-config.ts:9-14). `COOKIE_SECRET` is also the OTP hash pepper and HMAC key for SMS link tokens.
- D8. **SMS link tokens** (B/lib/tokens.ts:5-13): `base64url(HMAC-SHA256(COOKIE_SECRET, value))[0..16]`; verify with equal length + constant-time compare.

### E. Error alerts (B/lib/error-alerts.ts)
- E1. Gate: per key quiet 15 min after a send; ≤6 sends per 60 min per gate; count of occurrences since last send is reported (`×N` when >1); separate gates for `server` and `page`; prune `lastSent` past 500 keys. (13-29, 42)
- E2. `routeKey`: path without query; segments that are all digits, `<letters>_<10+ alnum>` or `[0-9a-f-]{16,}` → `:id`; max 120 chars. (32-38)
- E3. Middleware: path from `originalUrl`; skip `/health` and `/store/kc/client-error*`; on response finish with status ≥500 report `"<METHOD> <routeKey>"`, detail `HTTP <status>`. Never alters the response. (60-68)

### H. History
- H1. `record(req, kind, title, detail)`: actor = e-mail of `auth_context.actor_id` (cached per process forever), `"someone"` with no actor; never throws, logs `[history] <kind> <title>: <error>`. (activity.ts:10-31)
- H2. Groups (`group` filter, by kind prefix): sales `sale. due. closing.`; stock `stock. cost. price. expiry. product. autosale.`; buying `purchase. supplier. expense.`; customers `crm. loyalty. customer.`; settings `rules. staff. tax. medusa. display. delivery.` (activity.ts:50-56). Kinds in the code today: autosale.{add,edit,delete,refresh}, closing.{add,edit}, cost.change, couriers.edit, crm.{settings,sms,whatsapp,call,note,stop,resume,followup}, customer.password, delivery.change, display.change, due.collect, expense.{edit,delete}, expiry.change, loyalty.{settings,redeem,adjust}, medusa.<resource>, meta.edit, price.change, product.{add,edit,import,lasts}, purchase.{add,edit,delete}, rules.change, sale.{return,payment,offline,discount,delivered,credit}, staff.{add,role,remove,password}, stock.{change,restock,writeoff,writeoff.undo}, supplier.pay, tax.{change,product,category}. (`couriers.` and `meta.` fall in no group.)
- H3. **auditNative** (activity.ts:109-125): on every `/admin/*` request with method POST/DELETE/PUT/PATCH whose path is not under `/admin/kc` and not `^/admin/(auth|uploads|notifications|views|workflows-executions)(/|$)`: split path into `thing/id/part`; name = for products the title, orders `KC-<display_id>`, promotions the code, users the e-mail, else the id (looked up **before** the change); with no id (or id `batch`) the name is the first string among body `title, name, code, email` (≤80 chars). After the response finishes with status <400 write kind `medusa.<thing>`, title `"<Thing label or thing with spaces><space name>: <did>"`, did = `deleted` (DELETE), `added` (no id), `<part with spaces> changed` (sub-path), else `changed`; detail `"Fields: <first 12 body keys>"`. Values are never stored. Labels map: activity.ts:80-87.

### L. Loyalty (B/lib/loyalty.ts)
- L1. Settings default `{on:true, earn_per_taka:100, point_taka:1, min_redeem:500, since:"2026-10-07"}`, stored value merged over defaults (46-51).
- L2. Spend base = `max(0, order.item_total)` (discounts off, VAT in, delivery out); never `subtotal` (67-69).
- L3. Points = `floor(max(0, spend) / earn_per_taka)`, 0 if `earn_per_taka <= 0` (72-75).
- L4. Voucher value = `balance * point_taka` when `balance >= min_redeem`, else none (85-88).
- L5. **Award** `awardForOrder(order)` (103-129) returns nothing when: programme off; order does not count as a sale (`status != canceled`, `kc_confirmation != cancelled`, `kc_courier.status != cancelled`, B/lib/finance.ts:30-33); no valid phone from `shipping_address.phone`; `item_total` null; `created_at < since 00:00 +06:00` (order creation date, not delivery date); points ≤0. Then under lock `loyalty-award:<order id>`: if an `earn` row with this phone + order exists → nothing; else insert `{phone, customer_id, order_id, kind:"earn", points, taka: spend, name: shipping first+last or "Customer"}`. Called from `markDelivered` after fulfilments are delivered and payments captured, failures only logged (B/lib/orders.ts:103-108); counter sales are delivered at once so they earn at the till.
- L6. **Redeem** `redeemBalance({phone, customer_id?, name?, actor?})` (186-226): off → 400 `"Loyalty points are not being given right now"`; invalid phone → 400 `"That is not a valid mobile number"`; under lock `loyalty:<phone>`: balance = sum of rows; under `min_redeem` → 400 `"A balance reaches the voucher at <min> points; this number has <balance>"`; code = `"KCL-"` + 6 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (Math.random, no uniqueness check); create promotion `{code, type:"standard", status:"active", is_automatic:false, is_tax_inclusive:true, limit:1, application_method:{type:"fixed", target_type:"items", allocation:"across", value: taka, currency_code:"bdt"}}`; then insert `{kind:"redeem", points: −balance, taka, code, phone, customer_id, name, actor}`. Promotion first, ledger second: a failure after the promotion leaves an orphan code but takes no points. Returns `{code, points: balance, taka}`. The whole balance is always redeemed.
- L7. **Reverse on a till return** `reversePointsForReturn({phone, order_id, display_id, refundTaka, actor})` (142-155): off, invalid phone or `refundTaka <= 0` → 0. Under lock `loyalty:<phone>`: earned = sum of `earn` rows of the order; reversed = −sum of negative `adjust` rows of the order; points = `max(0, min(floor(refund/earn_per_taka), earned − reversed))`; insert `adjust` row `points: −points, note: "Return on KC-<display_id or order id>"`. Called by `returnAtCounter` with phone = `order.metadata.kc_phone || shipping_address.phone` and errors swallowed (B/lib/counter-returns.ts:146). The return answer includes `points_taken_back`. Website returns (delivered parcel returned) do not reverse points.
- L8. Admin list `byPhone`: per phone sum points; name = name of the newest row that has one (fallback any name); `last_at` newest row; sorted by points desc (229-244).
- L9. **Backfill** every 30 min: all orders with Medusa `status = completed` (every page), `awardForOrder` each, per-order errors ignored (162-179).
- L10. A customer's website balance requires verified `customer.phone`; e-mail customers see `reason: "no_phone"` (the phone typed at sign-up is not trusted).
- L11. Manual adjust can never take a balance below 0 (adjust/route.ts:18-19); an `adjust` does not need an order.

### M. Reminders CRM (B/lib/refills.ts, B/lib/crm.ts)
- M1. Customer key `phoneOf(order)` = `order.metadata.kc_phone` (as stored, **not normalised**) else normalised `shipping_address.phone` else `""` (refills.ts:33). Name = shipping first + last, ignoring parts `Walk-in`, `customer`, `Customer` (34).
- M2. Orders used: those counting as a sale (L5) and having a phone, newest first (35).
- M3. **Refill line** per (phone, product) from the newest such order containing the product, for products with `kc_refill_days > 0`: `quantity = item.quantity || 1`; `days_left = ceil(days * quantity − (now − order.created_at) / 86,400,000)`; `times` = number of orders with that product; `sms_ok` = `order.metadata.kc_sms_ok`; `counter` = `kc_channel == "counter"`; `auto_sent` = `kc_refill_sms`. Lines with `days_left < −45` are dropped; sorted soonest first (refills.ts:38-54). Only the newest order's quantity counts (older packs are not added).
- M4. `stopped` = the number's newest `stop`/`resume` row is `stop` (79-83).
- M5. `contacted` = newest contact row of this phone + product + order with how in `sms|whatsapp|call`, else `{how:"sms", at:auto_sent, actor:"auto"}` when `auto_sent`, else null (crm.ts:87-88). A new order resets the line by itself (different order id).
- M6. `can_sms = !stopped && (sms_ok || (counter && settings.counter_sms))` (crm.ts:92).
- M7. Message = `SMS.refill(product title, <STOREFRONT_URL>/<STORE_COUNTRY default bd>/products/<handle>)` (crm.ts:79, 93).
- M8. Tabs (crm.ts:99-103): now = not stopped, not contacted, `days_left <= days_before`; reminded = not stopped, contacted (sorted newest contact first); later = not stopped, not contacted, `days_left > days_before`. Search q matches phone, name, title (lines) or phone, name (customers), lower-case substring.
- M9. **Customer rows** (refills.ts:60-76): per phone: orders, pieces (sum quantities), spent (sum `total`, rounded 2 dp), first_at / last_at, counter / website counts, trend = orders in each of the last six 30-day periods, oldest first.
- M10. `last_contact` = newest sms/whatsapp/call row of the number (86-93). **Open follow-ups** (99-107): walk rows oldest first: `followup` with due_on sets it, without clears it; any sms/whatsapp/call after it clears it.
- M11. **Status** (crm.ts:29-33): `stopped` if stopped; else follow-up present → `due` if `due_on <= today (Dhaka)` else `planned`; else `quiet` if no contact or last contact > 30 days ago; else `active`.
- M12. Counts: `due` = open follow-ups due today or earlier; `missing` = sold products that exist but lack `kc_refill_days`.
- M13. `came_back` (refills.ts:113-127): reminders (sms/whatsapp/call with product) in the last 90 days, first one per phone+product+order; returned = those followed by another sale-order (different id) of that phone with that product within 30 days.
- M14. `contact()` (crm.ts:158-173): for sms/whatsapp/call the line must exist (phone + product + order); sms requires `can_sms` and actually sends (template `refill`) before writing the row; note requires text; the row stores product/order only for reminder kinds, `due_on` only for followup; `stop`, `resume`, `followup` need no line.
- M15. **autoRemind** (crm.ts:204-217): off when `auto` false; candidates = `now`-tab lines with `can_sms` and `days_left >= −10`; grouped per phone; one SMS per phone: the line's own message if one line, else `SMS.refill(first title, <storefront>/<country>/account/shelf)`; contact rows (`how:"sms"`, actor `"auto"`) are written for every line **before** sending, so a failed text is not retried. Returns sent count.
- M16. Defaults `{auto:true, days_before:5, counter_sms:false}` (crm.ts:25).
- M17. Every read loads all products (5000 cap), all orders and all contact rows (paged 1000, throws past 500,000) into memory (crm.ts:57-77).

### O. OTP and phone accounts (B/lib/otp.ts)
- O1. Code: `crypto.randomInt(0, 1_000_000)` zero-padded to 6 digits (10). TTL 5 min (8).
- O2. `checkOtp(phone, raw)` (87-100): strip non-digits; length ≠6 → `"Enter the 6-digit code"`; take the newest code of the phone created in the last 15 min; none, used, or expired → `"This code has expired. Ask for a new one."`; attempts ≥5 → `"Too many wrong tries. Ask for a new code."`; hash mismatch → attempts+1, `"Wrong code. <4 − old attempts> tries left."`; match → `used_at = now`, null. Only the newest code counts.
- O3. Phone password hash `scrypt$<16-byte salt hex>$<64-byte scrypt(password, salt) hex>` (Node defaults N=16384, r=8, p=1); verify by recomputing with constant-time compare; malformed stored value = wrong password (48-60). Stored in the phone-otp provider identity `provider_metadata.password_hash`.
- O4. `customerForPhone(phone, name?)` (19-45), in order: an account (`has_account`) whose `phone` is any of `p, +88p, 88p`; an account with e-mail `<p>@phone.invalid`; a guest (no account) with that placeholder e-mail → upgraded (`has_account:true, phone`, names from `name` if given), `created:true`; else create `{email: placeholder, phone, first_name, last_name, has_account:true}`. Guest orders placed with a real e-mail are not linked.
- O5. `setPassword(phone, password)` (68-84): phone identity required (else error "No account for this number"); stamp `customer.metadata.kc_pw_changed_at = now seconds` FIRST (failures propagate), then write the hash.
- O6. Placeholder e-mail `<phone>@phone.invalid`; `hasRealEmail(e)` = contains `@` and not ending `@phone.invalid` (B/lib/emails.ts:19).

### P. Passwords given out by the owner
- P1. Alphabet `abcdefghjkmnpqrstuvwxyz23456789` (31 chars), `crypto.randomInt` per char; customer reset 8 chars, staff 10 chars (B/lib/passwords.ts:4-7).
- P2. Customer search (customer-password.ts:23-62): `asPhone(q)` = normalised phone only if q is only `0-9 ০-৯ + ( ) space -`; phone query matches the account's verified phone, else its `kc_phone_unverified`; text query matches name or e-mail substring, case-insensitive; a phone query also adds accounts whose orders of the last 365 days have that shipping phone; only `has_account` customers, newest first, first 8, each with its newest order.
- P3. Customer reset (68-97): e-mail identity whose `app_metadata.customer_id` equals the customer → refuse if it also has `user_id`; stamp `kc_pw_changed_at`, then `updateProvider("emailpass", {entity_id, password})`; else a phone identity for normalised `customer.phone` → `setPassword`; else 404. The password is returned once and never logged.
- P4. Staff add (staff.ts:25-47): e-mail lower-cased; refuse if a user has it; `auth.register("emailpass", {email, password})` must succeed and the identity must not already carry `customer_id` or `user_id`; create the user with `metadata.kc_role` in the same call; on failure delete the new auth identity.
- P5. Nobody can demote, remove or set a password on their own login (staff/[id]/route.ts:11; staff.ts:52, 65).

### R. Roles and access (B/lib/roles.ts)
- R1. `accessOf(userId)`: cache 30 s per process; user not found (`type === "not_found"`) → `removed` (cached); lookup failed otherwise → `cashier`, not cached; `metadata.kc_role === "cashier"` → cashier, else owner (cached). `forgetRole` on role change and removal (18-42).
- R2. `cashierGuard` (70-87) on every `/admin/*`: callers that are not actor_type `user` pass (API keys, unauthenticated requests handled by Medusa's auth). `removed` → 401 `{type:"unauthorized", message:"This login was removed. Ask the owner."}`. Owner → pass. Cashier: path = `baseUrl + path`; GET `^/admin/stores(/|$)` → pass with response metadata keys `kc_couriers, kc_meta, kc_rules` deleted from `store` or each of `stores`; else pass when path matches TILL `^/admin/kc/(counter/(items|sales|returns|barcode|customer|closing|dues|held|offline|loyalty)|print)(/|$)` (any method) or (GET and SHELL `^/admin/(users/me|product-categories|stores|notifications|feature-flags)(/|$)`); else 403 `{type:"not_allowed", message:"This login can only use the counter. Ask the owner if you need more."}`.
- R3. Removed staff: session cookies and bearer tokens still verify cryptographically; R2 turns them away with 401 on every admin route.
- R4. Owner-only routes in this domain: everything in 3.3–3.8 under `/admin/kc` except `/admin/kc/counter/loyalty` and `/admin/kc/counter/customer` (cashier+). New admin routes are owner-only by default.
- R5. A newly invited user via Medusa's own invite flow (no `kc_role`) is an owner; the shop's own staff add defaults to cashier.
- R6. The admin UI redirects cashiers to `/app/counter` every 700 ms (cosmetic; backend/medusa-config.ts:48-51).

### S. Sign-in e-mail case (B/lib/signin-case.ts)
- S1. On POST `/auth/customer/emailpass` and `/auth/user/emailpass` (path ends `/emailpass`, not `/register`): if `body.email` is a string that differs from `trim().toLowerCase()`, look up an emailpass provider identity with `entity_id` exactly as typed; found → keep as typed; not found → replace with `trim().toLowerCase()`; lookup error → keep as typed (10-25).

### T. Support tickets (B/lib/support.ts)
- T1. Number `KC-T` + `yymmdd` of the **UTC** date (`toISOString`) + `-` + 2 random bytes as 4 upper-case hex; up to 4 tries to avoid a clash with an existing number, then error "Could not allocate a ticket number" (500) (12-26).
- T2. `due_at = now + 72 h` (REPLY_HOURS). Topic labels: order "My order", delivery "Delivery", product "A product", refund "Return / refund", other "Something else" (7-9).
- T3. Staff inbox = env `SUPPORT_EMAIL`, else `STORE_EMAIL`, else none (28).

### V. Reviews (B/api/store/reviews/route.ts, B/lib/reviews.ts)
- V1. Phone used = the signed-in customer's verified `customer.phone` when present, else the typed phone; normalised (49).
- V2. **Verified buyer** only when signed in: an order (not cancelled, not deleted) whose shipping phone is one of `p, +88p, 88p, +880<p without leading 0>` and which contains the product (reviews.ts:33-48); then `verified:true`, `order_id`, `customer_id` from that order, `status:"published"`. Otherwise `verified:false`, `status:"pending"` (no purchase oracle for guests) (route.ts:59-72).
- V3. Summary over published, non-deleted reviews: count, average rounded to 1 dp, histogram by rounded rating clamped 1–5, photos = number of reviews with ≥1 image (reviews.ts:9-30).
- V4. Staff may change status and reply only; text, rating and images are never edited.

### X. Abandoned cart (B/jobs/abandoned-cart.ts)
- X1. Every 30 min: all carts with `completed_at` null and `updated_at` between now−24 h and now−1 h (paged). Skip unless `metadata.kc_sms_ok`, no `kc_abandoned_sms`, a valid phone (`metadata.kc_phone` else shipping phone), and ≥1 item. Check for an order with shipping phone in `p, +88p, 88p` created since the cart's `updated_at`. Mark the cart `kc_abandoned_sms = now ISO` either way (this updates `updated_at`), then if no such order send `SMS.abandoned(<storefront>/<country>/cart)` (template `abandoned-cart`). Once per cart.

### Z. Phone normalisation (B/lib/phone.ts)
- Z1. Map Bangla digits `০-৯` to ASCII first, drop every non-digit; strip a leading `880` → keep from index 2 (`880171…` → `0171…`) or a leading `88` → drop 2; a 10-digit string starting `1` gets a `0` prefix; valid iff `^01[3-9]\d{8}$`, else null. `toIntlBd(p) = "88" + p`.

### SMS texts used in this domain (B/lib/sms-texts.ts; `{SHOP}` = the shop's name, Bangla kept)
- otp: `{SHOP} লগইন কোড: {code}। ৫ মিনিট মেয়াদ। কাউকে জানাবেন না।`
- refill: `{SHOP}: "{title[0..40]}" শেষের দিকে? আবার অর্ডার করুন: {url}`
- abandoned: `{SHOP}: আপনার কার্টে পণ্য রয়ে গেছে। অর্ডার শেষ করুন: {url}`
- ticket: `{SHOP}: অভিযোগ/প্রশ্ন #{number} পেয়েছি। ৭২ ঘণ্টার মধ্যে জানাবো।`
Telegram (English, HTML-escaped): ticket = "💬 Support ticket <number>" / "<topic> · <name> · <phone>" / quote of message[0..300]; error = "🚨 Server error|A page broke ×N" / where / quote of detail[0..200] (B/lib/telegram.ts:133-145).

---

## 5. Background jobs and event handlers

Cron is in server time (UTC).

| name | file | schedule | does |
|---|---|---|---|
| kc-abandoned-cart | jobs/abandoned-cart.ts | `*/30 * * * *` | X1 |
| kc-loyalty-backfill | jobs/loyalty-backfill.ts | `*/30 * * * *` | L9; logs `[loyalty] points awarded for N order(s)` |
| kc-otp-cleanup | jobs/otp-cleanup.ts | `30 21 * * *` (03:30 Dhaka) | `delete from kc_otp_code where created_at < now() - interval '7 days'` (hard delete, soft-deleted rows included); never throws |
| kc-refill-reminder | jobs/refill-reminder.ts | `0 5 * * *` (11:00 Dhaka) | M15 |

Subscribers:
- `customer.created` → `customer-welcome.ts`: if `has_account` and real e-mail, send `welcomeEmail` (template `welcome`). Phone sign-ups have the placeholder e-mail so they are welcomed by the register route instead (register/route.ts:33).
- Order delivered (not an event: a direct call in `markDelivered`) → `awardForOrder`.
- Till return (direct call) → `reversePointsForReturn`.

---

## 6. Outside services

- **SMS** via Medusa notification module, channel `sms` (`BulkSMSBD` provider in production; logged `[sms:dev]` without keys). Templates used here: `otp`, `refill`, `abandoned-cart`, `support-ticket`. Never throws; returns bool. Global daily cap B6. 20 s timeout lives in the provider.
- **E-mail** via notification channel `email` (SMTP): `welcome`, `support-ticket-staff`, `support-ticket`. Skipped for non-real addresses.
- **Telegram** `tellOwner()` for tickets, 5xx alerts, SMS-cap hit. Logged `[telegram:dev]` without `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`.
- **File storage** (Medusa file module, local `/static`) for review photos.
- Env read here: `JWT_SECRET`, `COOKIE_SECRET`, `STOREFRONT_URL` (default `http://localhost:8000`), `MEDUSA_BACKEND_URL` (default `http://localhost:9000`), `STORE_COUNTRY` (default `bd`), `SUPPORT_EMAIL`, `STORE_EMAIL`, `SMS_DAILY_CAP`, `NODE_ENV`, `REDIS_URL`, CORS lists.

---

## 7. Medusa behaviour the clone must reimplement

1. **Auth module** (`Modules.AUTH`): auth identities with `app_metadata` linking to `customer_id` and/or `user_id`; provider identities `(provider, entity_id)` unique per provider; `register`, `authenticate`, `updateProvider("emailpass", {entity_id, password})`, `listProviderIdentities`, `updateProviderIdentities`, `deleteAuthIdentities`. One identity may be both a customer and a user (same e-mail) — the reset rules check for it (P3, P4).
2. **emailpass hashing**: `scrypt-kdf` with `{logN:15, r:8, p:1}`, stored base64 in `provider_metadata.password` (auth-emailpass/dist/services/emailpass.js:18-19, 152). Existing hashes must keep verifying after migration (the clone either verifies scrypt-kdf format or rehashes to argon2 on next sign-in). Phone hashes use the different `scrypt$salt$hash` format (O3).
3. **JWT** (jsonwebtoken HS256 with `JWT_SECRET`, default lifetime `1d`): payload `actor_id, actor_type, auth_identity_id, app_metadata, user_metadata, iat, exp` (+ `auth_provider` in our phone tokens). Registration tokens carry an empty `actor_id`, accepted only by `POST /store/customers` (customer creation links the identity: `app_metadata.customer_id`). Sign-in requires the actor link, else 401 "Authentication failed".
4. **authenticate(actor, ["session","bearer"], {allowUnauthenticated})**: bearer JWT verified; session = `connect.sid` cookie whose session holds `auth_context` (set by POST /auth/session). `/admin` also accepts secret API keys. `/store` requires the publishable API key header on every request.
5. **Customer module**: `has_account` flag, `phone`, `email`, metadata merge semantics on update (our code always sends the whole metadata back).
6. **User module + workflows**: `createUserAccountWorkflow` (user + link to auth identity), `removeUserAccountWorkflow` (delete user and unlink/delete identity).
7. **Promotion module** for loyalty vouchers: fixed amount, items target, `allocation:"across"`, tax-inclusive, `limit:1` usage, active, manual code; applied by code in cart / checkout / till like any discount code; `limit` enforced on order completion.
8. **Order module** fields used: `item_total`, `total`, `status`, `shipping_address.phone/first_name/last_name`, `customer_id`, `cart.id`, `display_id`, `metadata`.
9. **File module** upload with `access:"public"` returning `{id, url}`.
10. **Notification module** routing by channel.
11. **Event `customer.created`** emitted on customer creation.
12. Error handler mapping of `MedusaError` types to HTTP codes and JSON `{type, message}`; zod body validation 400.

---

## 8. Edge cases and past bugs not to reintroduce

1. A failed role lookup once counted as **owner** for 30 s (a DB blip gave a cashier the whole admin); it must be cashier and not cached (roles.ts:31-33).
2. A removed staff login kept the till (a missing user counted as cashier); it must get 401 everywhere (roles.ts:74-75).
3. Cashiers could read courier / ad keys and the owner's phone in `store.metadata`; GET store responses must drop `kc_couriers, kc_meta, kc_rules` for cashiers.
4. `POST /store/customers` once wrote the typed phone into `customer.phone`: anyone could register with a stranger's number and spend its points. Keep it unverified (C3).
5. Profile edits of phone / e-mail must stay blocked (identity keys for loyalty and `customerForPhone`).
6. Shoppers could forge `kc_channel`, `kc_counter_parts`, `kc_confirmation`, `kc_cost` in cart metadata (C1).
7. A password reset must stamp `kc_pw_changed_at` first and fail the reset if stamping fails; it used to swallow errors so stolen sessions kept working (otp.ts:72-75).
8. Rate-limit keys must normalise the path (`/x/`, `/X`) and must not trust `X-Forwarded-For` / `CF-Connecting-IP` from a public peer.
9. Capitalised e-mails typed on phones were refused; forgive case only on sign-in, and still find an old account spelt with capitals (S1).
10. Loyalty redeem raced: two presses made two vouchers and a negative balance; lock per phone (L6). Award raced between delivery, hand marking and backfill; lock per order (L5).
11. Points stayed after a till refund; reverse the refunded share, never more than earned, never twice (L7).
12. Spend base was `subtotal` (delivery in, VAT out): a 5,100 order earned 44 instead of 51 (L2).
13. Vouchers without `is_tax_inclusive` took VAT on top (৳544 voucher took ৳625.60).
14. CRM read only the newest 10,000 contact rows, so old "stop" rows fell out and opted-out customers were texted again; read every row (crm.ts:52-61).
15. Backfill once stopped at 10,000 orders; read every completed order.
16. Abandoned-cart job once read only 500 carts, which non-qualifying carts filled; read every cart in the window.
17. `normalizeBdPhone` once mapped Bangla digits only when no ASCII digit was present; mixed input must work.
18. Review uploads: the extension must come from the checked MIME type (a `.html` name would be stored XSS on `/static`); images in a review must be URLs under this backend's `/static/`; the daily per-IP cap (20) exists because 10/10 min still allowed ~20 GB a day.
19. Guests must never get an auto-published "verified" review (a purchase oracle for any phone).
20. Error alerts once shared one hourly budget, so a flood of fake browser errors silenced a real payment 5xx; keep separate budgets.
21. Support receipt SMS can be aimed at any number: 2 per number per day, ticket still created.
22. Not fixed today (decide in the clone): loyalty **adjust** is not under the `loyalty:<phone>` lock, so an adjust racing a redeem can over-spend; the helpful counter is read-then-write (lost votes under a race); `reversePointsForReturn` stores the staff **user id** as actor while other rows store an e-mail; award uses `shipping_address.phone` but reversal and CRM prefer `metadata.kc_phone`; CRM `phoneOf` does not normalise `metadata.kc_phone`.
23. `kc_loyalty_entry.taka` is integer while `item_total` can carry paisa (percentage discounts): the clone stores paisa (i64) and must define what the old rows hold.

---

## 9. Tests to port

Unit (`B/lib/__tests__/`):
- roles: owner reaches everything; cashier reaches till and print; cashier reads only shell GETs; cashier refused elsewhere with 403 (new pages too); look-alike path does not match TILL; customers / anonymous pass to their own guards; failed lookup = cashier, not cached; removed login refused, till included.
- otp: password hash round-trip and wrong password; salted (two hashes differ); malformed stored value = wrong, no error; codes 6 digits with leading zeros; hash binds phone + code; placeholder e-mail cannot receive mail; checkOtp wants 6 digits ignoring spaces/dashes; right code once and marked used; wrong code counts and says tries left; locked after 5 wrong even for right code; used / expired / never sent refused; only newest code counts.
- rate-limit: each shopper behind the storefront has its own bucket; direct caller cannot pick bucket via XFF; CF-Connecting-IP preferred only from internal peer; junk forwarded value falls back to socket; `/x`, `/x/`, `/X` one bucket; budget allows N then refuses, keys apart.
- session-guard: revokes a token well before the change; keeps a token within the 30 s grace; keeps tokens after; fails open on missing values.
- login-guard: lock after 8 wrong whatever the IP; correct password clears; old tries fall out; lock expires.
- signin-case: lower-case when nothing spelt as typed; keep an old capitalised account; register and non-text untouched.
- customer-guard: refuse phone change; refuse e-mail change; allow normal profile change; sign-up phone → `kc_phone_unverified`; other metadata kept, no-phone body untouched; empty / non-text phone dropped; middleware scrubs body and validated body.
- cart-guard: allowed keys kept; forged kc_ keys dropped; kc_source limited to web/app; other keys and non-objects pass; middleware scrubs both bodies; body without metadata untouched.
- customer-password: newPassword 8 unambiguous chars, varies; customerMatches by name / e-mail part any case; e-mail with digits searched as e-mail; phone typed any way incl. sign-up phone.
- loyalty: spendBase = item_total (not subtotal), ≥0; pointsFor 1 per 100 rounded down; balanceOf sums all kinds; voucherTaka null under milestone and scales with point worth; voucher code format; byPhone merges channels, keeps newest name; award 1/100 named after customer; never twice per order+phone; skips cancelled, no phone, before start day.
- loyalty-reverse: refunded share; never more than earned or already reversed; one negative adjust row with note, second return capped; nothing when off / no phone / no refund; saveStoreMeta keeps both of two concurrent saves; errors when no store.
- refills: 30-day pack bought 25 days ago = 5 left; two packs double; negative then dropped after 45; newest order whatever phone format, times counted; cancelled / no phone / no lasts left out; soonest first and sms_ok; customerRows across channels; stoppedPhones follows newest; cameBack counts same product within 30 days, not other product / earlier order / note; last contact excludes notes; follow-up open until cleared, replaced or contacted; pieces summed; trend per 30 days oldest first.
- crm-contacts: reads >10,000 rows (oldest stop still counts); empty table empty list.
- order-access: owner allowed; original cart holder allowed.
- key-lock: same key sequential in order; other keys not held; failure isolated; two stock changes add up; key forgotten after work.
- error-alerts: once then quiet 15 min with count; different problems separate; ≤6 per hour; routeKey ids → `:id`; TG.error has no person and escapes input.

E2E:
- api/otp: invalid phones 400 without SMS; +880 / 880 / Bangla digits accepted and normalised; second code within a minute 429; right code signs in a new customer with `needs_name`; code not reusable; wrong codes count down then lock; malformed codes 400; never-requested number 400; code for one number fails for another.
- api/phone-auth: register field validation; wrong SMS code creates no account; 6-char password and 2-char name boundaries; same number cannot register twice (409); name and optional real e-mail stored; placeholder e-mail for phone-only; login right password gives working token; +880 / 880 forms; wrong password generic 401; case-sensitive; unknown number 401; empty password / bad phone 401; SMS-only account has no password; fake bearer 401; reset sets new password and old stops working.
- auth/phone-auth (UI): register → sign out → sign in; client validation before SMS; wrong code clears boxes with resend timer; wrong password error; forgot password flow; SMS sign-in asks name; signed-out account sections show sign-in.
- account/orders: guest order appears after registering with the same phone; new account has no orders; one customer cannot open another's order.
- api/order-rules: cart without valid phone cannot complete; forged kc_ keys dropped; sign-up phone unverified and gives no access to that number's points.
- storefront/contact: ticket number shown and SMS receipt sent; empty required fields blocked.

Missing today, add in the clone: staff add / role / remove / password (incl. self-protection and duplicate e-mail), customer reset (staff-login refusal, session revocation), reviews (verified rule, 2-per-phone cap, image prefix, upload MIME / size / caps, helpful), support ticket number format / honeypot / SMS budget, auditNative, CRM contact / autoRemind, abandoned cart selection, store loyalty `no_phone`, loyalty adjust floor at 0.

---

## 10. Open questions

- Q1. Exact HTTP codes the clone returns for `MedusaError` NOT_ALLOWED (Medusa: 400) and DUPLICATE_ERROR (422), and for multer errors (too many / too large files currently reach the generic error handler, likely 500 or 400): keep or normalise?
- Q2. `/auth/token/refresh` is unused by our clients; omit in the clone?
- Q3. Token lifetime: code comments and CLAUDE.md say 7 days and the storefront cookie lives 7 days, but Medusa's default makes every JWT expire after 1 day. Which does the owner want?
- Q4. Staff e-mail sign-in has no rate limit and no per-account lock; customer e-mail sign-in has only the per-IP limit. Add per-account locks in the clone?
- Q5. `rateLimit` keys use `req.path`, which for a method-specific Express route is the full path but could be mount-relative elsewhere; the clone should key on the full normalised path.
- Q6. `kc_loyalty_entry.taka` is an integer column but the code writes `item_total` which may have paisa: check production rows before migrating.
- Q7. Loyalty `since` is compared with the order's creation date, while the settings text says "delivered before". Keep creation date?
- Q8. Ticket numbers use the UTC date (a ticket at 03:00 Dhaka carries the previous day). CLAUDE.md writes the format as `KC-Tyymmdd-XXXX`; confirm.
- Q9. Ticket updates and review moderation write no History line, unlike other admin changes; add them?
- Q10. Phone sign-in is switched off in the storefront but its routes are live in the backend; ship them in the clone, or behind the same flag?
- Q11. Website returns (a returned parcel) do not reverse loyalty points (only till returns do); intended?
- Q12. A cookie session stores the verified JWT payload of the token it was created from (`POST /auth/session` copies `req.auth_context`; framework `middlewares/authenticate-middleware.js:33,141-143`), so it carries that token's `iat` and `freshSession` can revoke it; a session lives at most 10 h anyway. The clone should keep an explicit issued-at on its own sessions. Confirm no client relies on sessions outliving a password reset.
- Q13. Abandoned-cart and refill links are built as `<storefront>/bd/...`, which the storefront 308-redirects to the plain address; build plain addresses in the clone?
