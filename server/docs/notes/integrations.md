# integrations: choices and questions (overnight, wave 2)

## What was built
- `POST /store/reviews/uploads`: review photos from the website (spec/01 X6, spec/06 3.8).
- `POST /hooks/steadfast` and `POST /hooks/carrybee`: the couriers' own calls with parcel news (spec/02 E12, E13).
- Meta's Purchase event (Conversions API, spec/05 6.2) for every website order, sent by the outbox worker.
- `POST /store/kc/track`: guest order tracking by order number and phone (spec/02 E14, spec/01 X1). It is described
  in the specs, so it was built.

## Keys (environment only; names, never values; listed in `.env.example`)
- `STEADFAST_WEBHOOK_TOKEN`: the token Steadfast sends in `Authorization`.
- `CARRYBEE_WEBHOOK_SECRET`: the secret CarryBee sends in `x-cb-webhook-integration-header` or `x-carrybee-webhook-signature`.
- `CARRYBEE_WEBHOOK_REPLY`: optional, the value CarryBee wants back when the webhook is registered.
- `META_PIXEL_ID` (digits) and `META_CAPI_TOKEN`: Meta's Purchase event. `META_GRAPH_VERSION` (already there) is used too.
- `STOREFRONT_URL` (already there) becomes the event's `event_source_url`.

## Review photos
- Default chosen: the website sends a form (`multipart/form-data`, field `files`), as spec/01 X6 says. This needed axum's
  `multipart` feature, which brings the `multer` crate (see Build below).
- Default chosen: up to 4 photos, each at most 6 MB. The kind is decided by the file's first bytes (JPG, PNG, WEBP),
  never by its name or by the type the browser claims. Each photo is kept under a new name made by the server, in the
  same folder and with the same `/static/` address as the admin's pictures. So the review form's `images` check
  (only this server's pictures) accepts them as they are.
- Default chosen: if one file is refused, none is kept (all or nothing).
- Default chosen: other form fields and empty file inputs are skipped. No photo: 400 "No photo received".
- Default chosen: 10 uploads per 10 minutes and 20 a day per address, counted before the photos are read. This is the
  old shop's rule (spec/06 B4). The counts are kept in memory, so a restart forgets them (like the other limits).
- Owner to decide: HEIC/HEIF (iPhone photos) is **not** taken, although the old shop took it. Most browsers cannot
  show HEIC, so most visitors would see a broken picture. An iPhone browser usually turns a chosen photo into JPG
  anyway. The refusal says "Only JPG, PNG or WEBP photos" (the old text named HEIC).
- Not built: a photo that is uploaded but never used in a review stays on disk. There is no clean-up yet.

## Courier webhooks
- Default chosen: with no secret set on the server, every call is refused with 401 (the placeholder). The 30-minute
  check still brings the news.
- Default chosen: the secret is compared through SHA-256 of both values, so the time taken says nothing about a
  partly right guess. Steadfast: `Authorization`, with or without `Bearer ` (any case); spaces around it do not matter.
  CarryBee: either of its two headers, as it is or inside one pair of double quotes. The registration call
  (`webhook.integration`) may carry the reply value instead (spec/02 R37). The `x-cb-webhook-integration-header` reply
  goes back with 202.
- Default chosen: the order moves exactly as the 30-minute check moves it: the same status words, through
  `domain::order::transition`. The same report twice (even at the same moment) moves the order once, with one
  History event and one outbox message. A delivered, returned or cancelled order is never reopened.
- Change to shared code: `shipping::apply_report` (used only by the 30-minute check) no longer writes the courier's
  latest word onto an order that is already delivered, returned or cancelled. Before, a late word could overwrite
  "delivered by hand" (the check itself only asks about parcels still on their way, so nothing changes for it).
- Default chosen: only a parcel booked through the shop with that courier, not a test parcel, and still booked or on
  its way, is looked at. It is found by (courier, consignment id), using the unique index that already exists.
- Default chosen (spec/02 open question 13): an unknown parcel, an unknown word or a part delivery is answered as
  received (Steadfast 200, CarryBee 202), so the courier does not keep sending it. A failure in this shop's database
  answers 500, so the courier tries again later.
- Default chosen: Steadfast notices other than `delivery_status` get 200 and are ignored. A report without
  `consignment_id` or a status gets 400 "missing consignment_id/status" (as the old shop). `consignment_id` may come
  as a number.
- Not built: no "webhook connected" line on the Courier settings screen (the screen is the couriers agent's). Owner to
  decide whether to show it.
- Untried: never called by the real couriers. The header names and body shapes come from spec/02 (read from the old
  code), not from the couriers' own documents.

## Meta Purchase event
- Default chosen: the event goes through the existing message queue (`messages` table, new channel `meta`, migration
  0020). It is written in the same transaction as the "order placed" event and sent by the worker outside any
  transaction. It is tried again the same way as an SMS, and it shows in the E-mails page's send log, where it can be
  tried again by hand. The E-mails page's channel line says "Meta purchase event: not connected" with the keys to add.
- Default chosen: once per order: the queue's existing UNIQUE (event, channel, recipient) holds. `event_id` is the
  order id **as the website sees it** (`order_0198…`), the same id the website's pixel sends, so Meta counts the
  purchase once.
- Default chosen: what is sent, as the old shop did (spec/05 6.2): `Purchase`, `event_time` = when the order was
  placed, `action_source: website`, `event_source_url` = `STOREFRONT_URL` (left out when not set), the phone only as
  SHA-256 of `8801XXXXXXXXX`, the country as SHA-256 of `bd`, currency BDT, `value` = the order total (goods, delivery,
  tax) and each line's product id, pieces and price. Amounts are written from paisa as text; no float is used.
- Default chosen: counter sales are never sent. They are not orders here and never make an "order placed" event; a
  test proves it.
- Default chosen (spec/05 open question 9): the token goes in the `Authorization` header, not in the address (the old
  shop put it in the query string, where it ends up in logs). The Graph version is the same as the Ads report's:
  `META_GRAPH_VERSION`, `v25.0` by default (the old shop used v21.0 here).
- Default chosen: Meta busy or no answer (429, 5xx, timeout): tried again later. Any other refusal: kept as failed
  with Meta's own words, not tried again by itself. The old shop never retried.
- Default chosen: the placeholder (keys not set) calls nothing; the event is kept as "not connected" with the exact
  body it would have sent. "Try again" in the send log sends it once the keys are added.
- Default chosen: an order event older than 48 hours makes no messages (the messaging worker's rule), so no Purchase
  event either. Meta does not take events older than 7 days anyway.
- Owner to decide: Meta asks for the shopper's browser (`client_user_agent`) on website events. The shop does not keep
  it, and the old shop did not send it either. Meta may take the event with a lower match quality, or refuse it; a
  refusal would show in the send log with Meta's words. Keeping it would mean a change to checkout (not done tonight).
- Untried: never sent to the real Meta (no keys). The client is tested against a stand-in server.

## Guest tracking
- Default chosen: as spec/02 E14. `phone` in any Bangladeshi form, `order` as a number or text (`#123`, Bangla digits:
  only digits count). A wrong phone and an unknown number get the same 404 "No order found with that phone and order
  number". Missing or invalid input: 400 "Enter your mobile number and order number" (the website matches these
  words). 20 tries per 10 minutes per address, each counted before looking; answered `Cache-Control: private, no-store`.
- Default chosen: the answer carries the first name, the district, the total, the steps, the courier and the items.
  Never the phone, the last name or the street address.
- Default chosen: counter sales cannot be tracked, because they are not orders here (spec/02 defect 6 fixed).
- Default chosen: a test parcel (booked while the courier was not connected) shows the courier's name but no tracking
  code or link.
- Owner to decide: Pathao's tracking link contains the customer's phone (spec/02 defect 6). It is shown as stored,
  because whoever sees it has just typed that phone. Say if it should be hidden.
- Default chosen: steps: "Order placed"; "Confirmed" (when staff confirmed, or booked); "With <courier>" (or "Handed to
  courier") once a parcel is booked or handed over by hand; "Delivered". A returned parcel shows step 3 done, step 4 not
  done and `cancelled: false`, as the old page did. "Paid & confirmed" is not used: cash on delivery is the only way to
  pay.
- Note: `openapi/store-phase1.md` question 9 still says "Track this order" will not work. The tracking part of it is
  now built; the invoice part is not.

## Build
- `Cargo.toml`: axum gets the `multipart` feature (needed for the website's photo form, spec/01 X6). `sha2 = "=0.11.2"`
  becomes a direct dependency, `default-features = false`. It was already in Cargo.lock through sqlx, so no new crate
  comes from it.
- New crates in Cargo.lock (all from `multer`): multer 3.1.0, encoding_rs 0.8.44, core_detect 1.0.0,
  multiversion_no_op 1.0.0. `cargo build --locked` works after the one unlocked build.

## Shared files touched
- `src/domain/messages.rs` (`Channel::Meta`), `src/db/messages.rs`, `src/http/admin/messages.rs` (Meta in the channel
  list), `src/jobs/mod.rs`, `src/jobs/send.rs` (`Messaging.meta`, `meta_connection`; `short` and `network` are now
  crate-visible), `src/meta.rs` (`Conversions`), `src/main.rs` (start-up line).
- `src/http/mod.rs` (routes; `wire` is now `pub`), `src/http/wire.rs` (`ORDER`), `src/http/admin/uploads.rs` (`kind`,
  `LARGEST`, a shared `save`), `src/http/store/reviews.rs` (`Limits` has uploads and tracking), `src/http/store/orders.rs`.
- `src/couriers/mod.rs` (`SETTINGS` is now 20, webhook key accessors), `src/domain/courier.rs`, `src/shipping.rs`.
- `tests/messaging.rs`: its counts now leave Meta's event out (it has its own tests). One count went from 2 to 3 sent,
  and the race test also checks one Meta event per order. `tests/store_shell.rs`: `/store/kc/track` is no longer
  "not available"; another unbuilt address stands in.
- `admin/src/screens/Emails.tsx`: the label "Meta purchase event"; `admin/openapi.json`, `admin/src/api-types.ts`
  regenerated.
- `openapi/store-phase1.yaml` and `.md`: the uploads and tracking entries.
# integrations: choices and questions (overnight, wave 2)

## What was built
- `POST /store/reviews/uploads`: review photos from the website (spec/01 X6, spec/06 3.8).
- `POST /hooks/steadfast` and `POST /hooks/carrybee`: the couriers' own calls with parcel news (spec/02 E12, E13).
- Meta's Purchase event (Conversions API, spec/05 6.2) for every website order, sent by the outbox worker.
- `POST /store/kc/track`: guest order tracking by order number and phone (spec/02 E14, spec/01 X1). It is described
  in the specs, so it was built.

## Keys (environment only; names, never values; listed in `.env.example`)
- `STEADFAST_WEBHOOK_TOKEN`: the token Steadfast sends in `Authorization`.
- `CARRYBEE_WEBHOOK_SECRET`: the secret CarryBee sends in `x-cb-webhook-integration-header` or `x-carrybee-webhook-signature`.
- `CARRYBEE_WEBHOOK_REPLY`: optional, the value CarryBee wants back when the webhook is registered.
- `META_PIXEL_ID` (digits) and `META_CAPI_TOKEN`: Meta's Purchase event. `META_GRAPH_VERSION` (already there) is used too.
- `STOREFRONT_URL` (already there) becomes the event's `event_source_url`.

## Review photos
- Default chosen: the website sends a form (`multipart/form-data`, field `files`), as spec/01 X6 says. This needed axum's
  `multipart` feature, which brings the `multer` crate (see Build below).
- Default chosen: up to 4 photos, each at most 6 MB. The kind is decided by the file's first bytes (JPG, PNG, WEBP),
  never by its name or by the type the browser claims. Each photo is kept under a new name made by the server, in the
  same folder and with the same `/static/` address as the admin's pictures. So the review form's `images` check
  (only this server's pictures) accepts them as they are.
- Default chosen: if one file is refused, none is kept (all or nothing).
- Default chosen: other form fields and empty file inputs are skipped. No photo: 400 "No photo received".
- Default chosen: 10 uploads per 10 minutes and 20 a day per address, counted before the photos are read. This is the
  old shop's rule (spec/06 B4). The counts are kept in memory, so a restart forgets them (like the other limits).
- Owner to decide: HEIC/HEIF (iPhone photos) is **not** taken, although the old shop took it. Most browsers cannot
  show HEIC, so most visitors would see a broken picture. An iPhone browser usually turns a chosen photo into JPG
  anyway. The refusal says "Only JPG, PNG or WEBP photos" (the old text named HEIC).
- Not built: a photo that is uploaded but never used in a review stays on disk. There is no clean-up yet.

## Courier webhooks
- Default chosen: with no secret set on the server, every call is refused with 401 (the placeholder). The 30-minute
  check still brings the news.
- Default chosen: the secret is compared through SHA-256 of both values, so the time taken says nothing about a
  partly right guess. Steadfast: `Authorization`, with or without `Bearer ` (any case); spaces around it do not matter.
  CarryBee: either of its two headers, as it is or inside one pair of double quotes. The registration call
  (`webhook.integration`) may carry the reply value instead (spec/02 R37). The `x-cb-webhook-integration-header` reply
  goes back with 202.
- Default chosen: the order moves exactly as the 30-minute check moves it: the same status words, through
  `domain::order::transition`. The same report twice (even at the same moment) moves the order once, with one
  History event and one outbox message. A delivered, returned or cancelled order is never reopened.
- Change to shared code: `shipping::apply_report` (used only by the 30-minute check) no longer writes the courier's
  latest word onto an order that is already delivered, returned or cancelled. Before, a late word could overwrite
  "delivered by hand" (the check itself only asks about parcels still on their way, so nothing changes for it).
- Default chosen: only a parcel booked through the shop with that courier, not a test parcel, and still booked or on
  its way, is looked at. It is found by (courier, consignment id), using the unique index that already exists.
- Default chosen (spec/02 open question 13): an unknown parcel, an unknown word or a part delivery is answered as
  received (Steadfast 200, CarryBee 202), so the courier does not keep sending it. A failure in this shop's database
  answers 500, so the courier tries again later.
- Default chosen: Steadfast notices other than `delivery_status` get 200 and are ignored. A report without
  `consignment_id` or a status gets 400 "missing consignment_id/status" (as the old shop). `consignment_id` may come
  as a number.
- Not built: no "webhook connected" line on the Courier settings screen (the screen is the couriers agent's). Owner to
  decide whether to show it.
- Untried: never called by the real couriers. The header names and body shapes come from spec/02 (read from the old
  code), not from the couriers' own documents.

## Meta Purchase event
- Default chosen: the event goes through the existing message queue (`messages` table, new channel `meta`, migration
  0020). It is written in the same transaction as the "order placed" event and sent by the worker outside any
  transaction. It is tried again the same way as an SMS, and it shows in the E-mails page's send log, where it can be
  tried again by hand. The E-mails page's channel line says "Meta purchase event: not connected" with the keys to add.
- Default chosen: once per order: the queue's existing UNIQUE (event, channel, recipient) holds. `event_id` is the
  order id **as the website sees it** (`order_0198…`), the same id the website's pixel sends, so Meta counts the
  purchase once.
- Default chosen: what is sent, as the old shop did (spec/05 6.2): `Purchase`, `event_time` = when the order was
  placed, `action_source: website`, `event_source_url` = `STOREFRONT_URL` (left out when not set), the phone only as
  SHA-256 of `8801XXXXXXXXX`, the country as SHA-256 of `bd`, currency BDT, `value` = the order total (goods, delivery,
  tax) and each line's product id, pieces and price. Amounts are written from paisa as text; no float is used.
- Default chosen: counter sales are never sent. They are not orders here and never make an "order placed" event; a
  test proves it.
- Default chosen (spec/05 open question 9): the token goes in the `Authorization` header, not in the address (the old
  shop put it in the query string, where it ends up in logs). The Graph version is the same as the Ads report's:
  `META_GRAPH_VERSION`, `v25.0` by default (the old shop used v21.0 here).
- Default chosen: Meta busy or no answer (429, 5xx, timeout): tried again later. Any other refusal: kept as failed
  with Meta's own words, not tried again by itself. The old shop never retried.
- Default chosen: the placeholder (keys not set) calls nothing; the event is kept as "not connected" with the exact
  body it would have sent. "Try again" in the send log sends it once the keys are added.
- Default chosen: an order event older than 48 hours makes no messages (the messaging worker's rule), so no Purchase
  event either. Meta does not take events older than 7 days anyway.
- Owner to decide: Meta asks for the shopper's browser (`client_user_agent`) on website events. The shop does not keep
  it, and the old shop did not send it either. Meta may take the event with a lower match quality, or refuse it; a
  refusal would show in the send log with Meta's words. Keeping it would mean a change to checkout (not done tonight).
- Untried: never sent to the real Meta (no keys). The client is tested against a stand-in server.

## Guest tracking
- Default chosen: as spec/02 E14. `phone` in any Bangladeshi form, `order` as a number or text (`#123`, Bangla digits:
  only digits count). A wrong phone and an unknown number get the same 404 "No order found with that phone and order
  number". Missing or invalid input: 400 "Enter your mobile number and order number" (the website matches these
  words). 20 tries per 10 minutes per address, each counted before looking; answered `Cache-Control: private, no-store`.
- Default chosen: the answer carries the first name, the district, the total, the steps, the courier and the items.
  Never the phone, the last name or the street address.
- Default chosen: counter sales cannot be tracked, because they are not orders here (spec/02 defect 6 fixed).
- Default chosen: a test parcel (booked while the courier was not connected) shows the courier's name but no tracking
  code or link.
- Owner to decide: Pathao's tracking link contains the customer's phone (spec/02 defect 6). It is shown as stored,
  because whoever sees it has just typed that phone. Say if it should be hidden.
- Default chosen: steps: "Order placed"; "Confirmed" (when staff confirmed, or booked); "With <courier>" (or "Handed to
  courier") once a parcel is booked or handed over by hand; "Delivered". A returned parcel shows step 3 done, step 4 not
  done and `cancelled: false`, as the old page did. "Paid & confirmed" is not used: cash on delivery is the only way to
  pay.
- Note: `openapi/store-phase1.md` question 9 still says "Track this order" will not work. The tracking part of it is
  now built; the invoice part is not.

## Build
- `Cargo.toml`: axum gets the `multipart` feature (needed for the website's photo form, spec/01 X6). `sha2 = "=0.11.2"`
  becomes a direct dependency, `default-features = false`. It was already in Cargo.lock through sqlx, so no new crate
  comes from it.
- New crates in Cargo.lock (all from `multer`): multer 3.1.0, encoding_rs 0.8.44, core_detect 1.0.0,
  multiversion_no_op 1.0.0. `cargo build --locked` works after the one unlocked build.

## Shared files touched
- `src/domain/messages.rs` (`Channel::Meta`), `src/db/messages.rs`, `src/http/admin/messages.rs` (Meta in the channel
  list), `src/jobs/mod.rs`, `src/jobs/send.rs` (`Messaging.meta`, `meta_connection`; `short` and `network` are now
  crate-visible), `src/meta.rs` (`Conversions`), `src/main.rs` (start-up line).
- `src/http/mod.rs` (routes; `wire` is now `pub`), `src/http/wire.rs` (`ORDER`), `src/http/admin/uploads.rs` (`kind`,
  `LARGEST`, a shared `save`), `src/http/store/reviews.rs` (`Limits` has uploads and tracking), `src/http/store/orders.rs`.
- `src/couriers/mod.rs` (`SETTINGS` is now 20, webhook key accessors), `src/domain/courier.rs`, `src/shipping.rs`.
- `tests/messaging.rs`: its counts now leave Meta's event out (it has its own tests). One count went from 2 to 3 sent,
  and the race test also checks one Meta event per order. `tests/store_shell.rs`: `/store/kc/track` is no longer
  "not available"; another unbuilt address stands in.
- `admin/src/screens/Emails.tsx`: the label "Meta purchase event"; `admin/openapi.json`, `admin/src/api-types.ts`
  regenerated.
- `openapi/store-phase1.yaml` and `.md`: the uploads and tracking entries.
