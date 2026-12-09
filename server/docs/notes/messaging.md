# messaging: choices and questions (overnight)

## Outbox worker
- Default chosen: an outbox row is an *event* ("order placed"). The worker turns it into one row per message in a new `messages` table (UNIQUE on event + channel + recipient), in one transaction with the event marked done. Then it takes due messages with `FOR UPDATE SKIP LOCKED` in one short statement (held 3 minutes), sends them outside any transaction, and marks them. So an e-mail that fails never makes the SMS of the same order go twice.
- Default chosen: 5 tries; waits of 1 min, 5 min, 30 min, 2 h between them; then "failed" with the reason, shown in the send log with a "Try again" button.
- Default chosen: a refusal the service says is final (e-mail 4xx other than 429) is given up at once. SMS gateways' refusals are tried again (their codes do not say which are final).
- Default chosen: if the server dies between sending and marking, the message is sent again after 3 minutes (at-least-once). The e-mail carries the message id as Resend's `Idempotency-Key`, so e-mail is not doubled; SMS could be. Owner to decide: acceptable?
- Default chosen: event kinds handled: `order_placed`, `order_confirmed`, `order_cancelled`, `order_booked` (shipped: reads `courier` and `tracking` from the payload if the courier work puts them there), `order_delivered`, `support_received`, `support_reply`, `crm_reminder`, `test_message`. Other `order_*` steps send nothing. Any other kind is closed with "No message is written for `<kind>`" (kept in `outbox.last_error`, `failed_at` set), so a new kind added by another feature needs a line in `src/jobs/mod.rs`.
- Default chosen: the worker starts only with the server (`src/main.rs`), every 5 seconds when idle; a database that is down is waited for.
- Default chosen: SMS daily cap is counted from the database (SMS sent since Dhaka midnight), not in memory (spec defect: a restart reset it). Past the cap, SMS wait for the next Dhaka day. Owner to decide: should the owner get a Telegram line when the cap is hit (the old shop did)? Not built.

## Providers
- Default chosen: `reqwest` moved from dev-dependencies to dependencies (same `=0.13.5`, features `json`, `form`, `rustls`). New crates in Cargo.lock (all brought by reqwest's TLS): aws-lc-rs, aws-lc-sys, cmake, hyper-rustls, tokio-rustls, rustls-platform-verifier(-android), rustls-native-certs, webpki-root-certs, security-framework(-sys), core-foundation, openssl-probe, schannel, jni*, quinn* (listed, http3 is off), and small helpers.
- Default chosen: e-mail through **Resend's HTTP API** instead of SMTP (spec/07 §6.4): no new crate (no `lettre`), the same reqwest timeouts, and many hosts block SMTP ports. Owner to decide: keep Resend, or another provider (Brevo, Mailgun, Amazon SES) or SMTP.
- Default chosen: SMS gateways as in spec/07 §6.3 (BulkSMSBD default, Alpha with SMS_PROVIDER=alpha), number sent as 8801XXXXXXXXX, 20 s timeout (10 s to connect); Telegram 8 s, to every chat in TELEGRAM_CHAT_ID.
- Keys (environment only, never logged; the server's start-up line names the missing ones): SMS_PROVIDER, SMS_API_KEY, SMS_SENDER_ID, SMS_BASE_URL, SMS_DAILY_CAP, EMAIL_API_KEY, EMAIL_FROM, EMAIL_REPLY_TO, EMAIL_API_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_BASE_URL, STOREFRONT_URL, STORE_COUNTRY. Listed in `.env.example`.
- Placeholder: when a channel's key is missing nothing is called; the message is kept with state "not connected" (what it would have said is visible in the log) and can be sent later with "Try again" once the key is added.

## Wording (E-mails page)
- Default chosen: 14 messages: e-mail for order received / confirmed / shipped / delivered / cancelled and support answer; SMS for the same order steps, support receipt, support answer and the refill reminder. Telegram alerts to the owner (new order, new support message) are fixed wording, not editable.
- Default chosen: the owner writes plain text with `{placeholders}`; the server puts it in a fixed e-mail layout (shop name on a coloured header, 600 px, readable on phones) and escapes everything. `{items}` becomes a table. The plain-text version is made from the same text. A placeholder the message cannot fill, or a `{` left open, is refused on save, naming the allowed ones.
- Default chosen: a saved wording that no longer fits (e.g. changed by hand in the database) falls back to the standard wording when sending.
- Default chosen: "Send a test to me" sends the saved wording with made-up values: e-mails to the signed-in login's address, SMS to the shop's phone in Shop settings. Through the queue like everything else.
- Default chosen: the header colour is one setting for all e-mails (`messages.colour`, `#rrggbb` only).
- Default chosen: the SMS texts keep the old shop's Bangla sentences (spec/02 R58), which are plain shop phrases; the e-mails are new plain-English wording. The confirm link in the "order received" SMS (spec R16) is not there: the website has no confirm page yet. Owner to decide: add it when that page exists.
- Owner to decide: a "welcome" e-mail (spec E20) is not made: there are no customer accounts yet.
- Spec E20 previews with the latest real order; here the preview uses made-up values (owner's request). Owner to decide: also offer "preview with my latest order"?

## Reminders (CRM)
- Default chosen: only **delivered** orders count (the task said so; spec/06 M2 used any order counting as a sale), and the days are counted from the day it was delivered (the order's day when the delivery time is not recorded). Note: no address can mark an order delivered yet; that comes with the couriers.
- Default chosen: a newer order of the same product that is not cancelled or returned (even if not delivered yet) takes the line off: they bought again.
- Default chosen: "how long one piece lasts" is a separate table `product_lasts` (1 to 730 days), not a column on products (another agent's area).
- Default chosen: "Send SMS" only when SMS is connected (otherwise refused with the key to add), so nobody is marked as reminded by a message that never went; the automatic daily SMS also waits until SMS is connected.
- Default chosen: two presses of "Send SMS" (same key or not, even at the same moment) make one reminder: a per-customer lock and a "already had a reminder SMS" check, plus a UNIQUE key.
- Default chosen: the daily automatic SMS runs once a Dhaka day after 11:00, from the worker; a settings row is locked so two workers do not both run it, and a partial UNIQUE index stops a line being auto-reminded twice. Contact rows are written before sending (as the old shop did, spec M15), so a failed SMS shows as reminded. Owner to decide: keep that?
- Default chosen: "Also text customers from the counter" is stored but has no effect: there are no counter sales yet.
- Default chosen: the lists are built in SQL per request (all customers of a small shop); paging is done after. Fine for thousands of orders, not for hundreds of thousands (the old shop loaded everything into memory, spec M17).
- Not built: the 6-period sparkline and loyalty bars on All customers, the CSV download, and the website/counter filter.

## Added after review
- Default chosen: an event older than 48 hours is closed with "Too old to send" instead of being sent. Without this, the worker's first start would text every order since phase 1 at once. Owner to decide: is 48 hours right?
- Default chosen: the worker takes one message at a time (held 3 minutes), so a slow service never makes a second server send the same message.
- Default chosen: an event whose writing fails because of the database is tried again a minute later, so it does not hold up the others.
- Default chosen: the messages staff send on purpose (reminder SMS, support answers by SMS or e-mail) cannot be switched off; "Send a test to me" is refused for a switched-off message.
- Hook for other features: a new outbox kind needs a few lines in `src/jobs/mod.rs` `messages_for`, or the worker closes it as "No message is written for `<kind>`". For "shipped", the courier work should queue `order_booked` with `{ "order_id", "courier", "tracking" }` in the payload (`'order_' || status` already gives `order_booked` and `order_delivered`).
- Resend: the docs read confirmed the address, the bearer key, the fields (`from`, `to`, `subject`, `html`, `text`, `reply_to`), the `Idempotency-Key` header and `{ "id" }` on success. They did not state the success status (any 2xx is accepted) or the shape of an error (`message` is read if present, else "E-mail refused").
- Process: the tests were written straight after the code, not before it. The screens passed `npm run check` but were not opened in a browser (no servers or browser allowed tonight).
- Shared files touched: `tests/common/mod.rs` (the `Settings` literal gets `messaging`), `src/config.rs`, `src/http/mod.rs` (`Settings.messaging`, routes), `src/main.rs`, `src/domain/activity.rs` (`Kind::ALL` is now 55), `tests/admin_api_doc.rs` (`ADDRESSES` is now 91), `admin/src/screens/Support.tsx` (two sentences now point to the send log).

## E-mail design (1 Dec 2026)
- Owner asked for "a complete easy solution". Read as: one design for every e-mail (style, logo, colour, footer lines from Shop settings) and an optional heading and button on each; no block builder. To confirm.
- The design is two settings rows (`messages.design`, `messages.colour`); heading and button are columns of `message_templates` (migration 0027). "Back to the standard wording" removes them too.
- The logo is an uploaded JPG or PNG, fetched by mail apps from `PUBLIC_URL`: until the server has a public address they show the shop's name instead.
- A button goes to the shop's Facebook, WhatsApp or phone (Shop settings) or to a typed `http(s)` address. If the detail is removed later, the e-mail goes without the button.
- Not tried in a real mail app; e-mail is not connected to a real account yet.
- Next: promotion e-mails (owner asked). Needs a decision on who may receive them.
