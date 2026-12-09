# Ads and live activity: choices and questions (agent `ads`, overnight)

## Keys on the server (names only, never values)
- `META_ADS_TOKEN`: Meta Marketing API token (ads_read). Secret.
- `META_AD_ACCOUNT_ID`: the ad account (`act_123` or `123`).
- `META_GRAPH_VERSION`: optional, `v25.0` by default.
- Without the first two the Ads page shows "Not connected: add META_ADS_TOKEN and META_AD_ACCOUNT_ID on the server" and the spend comes from Expenses › Ads. Listed in `.env.example`.

## Ads
- Default chosen: keys only from the environment (overnight rule 10). The old shop let the owner type the token on the screen and stored it sealed with `COOKIE_SECRET`; that form is not built. Owner to decide: keep keys server-only, or build the "Connect Meta" form (needs an encryption crate).
- Default chosen: the exchange rate is the only Meta setting saved from the screen: `settings` key `ads.rate_paisa`, whole paisa for one unit of the ad account's currency (৳122.50 a dollar is `12250`), 1 to 1,000,000. Meta's spend text (`"15.50"`) is read as whole hundredths (1550 cents) without floats; taka = cents × rate ÷ 100, rounded in `Money::rounded_share` (the one rounding function). Saving writes History `ads.rate` (area settings); the same rate again writes nothing.
- Default chosen: one spend figure, never added together: Meta's when connected and its figures are in taka (BDT account, or a rate is saved), otherwise Expenses › Ads. The card says which. Owner to decide: if you also run Google ads while Meta is connected, Google's spend is then left out of the top "Ad spend" (it is still in Expenses).
- Default chosen: the date range is any Dhaka days (both included, at most 366), with 7 / 30 / 90-day buttons; the old screen had only 7/30/90.
- Default chosen: campaigns are matched without regard to case or spaces both in the list and against Meta (the old shop was case-sensitive in one place and not in the other, spec/05 §8.17). The name shown is the first one seen.
- Default chosen: the channel rules are the old shop's (spec/05 4.10 rule 24), including its quirk that a medium containing "ad" anywhere (`paid_social`, `shadow`) counts as paid. No regex crate; written with plain text checks; a search engine is a whole label of the host (`google.com`, not `notgoogle.com`).
- Default chosen: "cancelled" in the Ads figures means cancelled or returned (the shop's `counts_as_sale` rule).
- Default chosen: ratios are sent as whole tenths (`return_tenths: 27` is 2.7×) and percents as whole numbers, so no float leaves the server.
- Default chosen: Meta's answer is kept in memory 15 minutes per date range (successes only), as before. A restart forgets it.
- Default chosen: at most 5 pages (1000 campaigns) are read, as before; the screen now says when more were cut off (spec/05 open question 10). `paging.next` is only followed when it points to Meta's own address, so the token never goes elsewhere.
- Default chosen: one Graph version for Insights (`v25.0`, env `META_GRAPH_VERSION`). The token goes in the `Authorization` header only.
- Not built: the Meta Conversions API purchase event (spec/05 6.2). It needs a hook when an order is placed (the `order_placed` outbox row exists, but there is no outbox worker yet). Owner to decide when the outbox worker comes; it should skip counter orders and send `event_id = order id`.
- Not built: the "Save and test" account check button (`POST /admin/kc/meta/check`); the report itself shows Meta's error in Meta's words ("Meta said: …") or "Could not reach Meta".
- Untried: never run against real Meta (no token). The client is tested against a stand-in server in `tests/ads.rs`.

## Live activity
- Default chosen: kept on the Ads page as a second tab ("Live activity"), not on the Dashboard.
- Default chosen: a plain list that refreshes every 15 seconds (`GET /admin/visits`), not the old server-sent stream: the admin signs in with a bearer token, which `EventSource` cannot send. No map.
- Default chosen: `POST /store/analytics` (spec/07 3.11) is real again. Publishable key; 120 reports a minute per address; at most 64 KB and 50 events per report; unknown types or bad session ids are skipped, not refused. Answer `{success: true, count}`; with no events 400 with the usual `{type, message: "events array required"}` (the old one used `error` instead of `message`).
- Default chosen: nothing personal is stored (spec/07 open question 8 and defect 26): no IP, no city, no latitude/longitude, no amount, no order id. The page is kept without its query or `#` part (where phone numbers or tokens end up), the referrer as its host name only. Country: the event's own two letters, else Cloudflare's `cf-ipcountry` (not `XX`/`T1`).
- Default chosen: orders and money on the live view come from the `orders` table, never from what the website reports (CLAUDE.md rule 2): anyone holding the public key can post events.
- Default chosen: visits are counted as different `session_id`s, so a report sent twice does not add visitors (events have no idempotency key: they are not money).
- Default chosen: events are kept 90 days; older ones are deleted each time the owner opens the live view. Owner to decide the period.
- Owner to decide: the website does not send these events today (spec/01 X13, spec/07 open question 8). The storefront must call `POST /store/analytics` with a random per-visit `session_id` for the live view to fill; the contract is in `openapi/store-phase1.yaml`.

## Build
- `reqwest` moved from dev-dependencies to dependencies, same version `=0.13.5`, features `json`, `query`, `rustls` (rustls with its default aws-lc-rs crypto, so every client, including the tests', works without setup). `rustls-no-provider` was tried first: it made every existing test's HTTP client panic until a crypto provider is installed, so it was dropped.
- New crates in Cargo.lock (all from reqwest's HTTPS): aws-lc-rs, aws-lc-sys, cmake, fs_extra, jobserver, dunce, hyper-rustls, tokio-rustls, rustls-platform-verifier (+ -android), rustls-native-certs, openssl-probe, security-framework (+ -sys), core-foundation, webpki-root-certs, quinn, quinn-proto, quinn-udp, lru-slab, rand_pcg, rustc-hash, web-time, cfg_aliases, jni (+ -sys, -macros, -sys-macros), combine, simd_cesu8, simdutf8, rustc_version, semver, same-file, walkdir, schannel, winapi-util. `aws-lc-sys` is built from C: the build machine needs a C compiler (it built here on macOS without cmake).
- Default chosen: the Meta "interface" is one type, `meta::Meta`, with two kinds inside (real client, placeholder), not a Rust trait: the Ads code calls `meta.report(from, to)` and never knows which. The placeholder calls nothing and writes a log line saying no spend was asked for.
- Default chosen: a Meta spend Meta sends in a shape this shop cannot read is an error on the screen ("Meta sent a spend this shop could not read"), never ৳0.

## A check the owner can run
- `cargo test --test ads --test visits -- --test-threads=2`: 15 tests, all "ok". Each test name says what it proves, e.g. `orders_are_counted_by_the_advert_that_brought_them`, `the_token_is_never_sent_to_another_host`, `the_website_reports_visits_and_nothing_personal_is_kept`.
- In the admin: Ads in the menu. Without Meta keys the Adverts tab shows Ad spend "from Expenses › Ads", the channel and campaign tables for the last 30 days, and a yellow "Not connected" line naming META_ADS_TOKEN and META_AD_ACCOUNT_ID. Add an expense "Ads" and the cost per order appears. The Live activity tab shows "No visits reported today" until the website sends events.
