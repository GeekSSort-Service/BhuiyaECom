# Medusa-র ওপর আমরা নিজেরা যা বানিয়েছি

`main` শাখার কোড থেকে তৈরি। নতুন ব্যাকএন্ডের কাজের তালিকা হিসেবে ব্যবহার করা যাবে।

## ১. নিজেদের টেবিল

| টেবিল | কী রাখে | কলাম |
|---|---|---|
| `blog_post` | ব্লগের লেখা | id, title, slug, excerpt, content, cover_image, tags, author, lang, status, published_at, seo_title, seo_description |
| `kc_activity` | কে কী বদলাল (History) | id, actor, kind, title, detail |
| `kc_banner` | ব্যানার | id, title, image, image_mobile, link, placement, active, starts_at, ends_at, button_label, rank |
| `kc_bundle` | বান্ডেল অফার | id, title, handle, description, image, items, discount_type, discount_value, badge, theme, active, rank, starts_at, ends_at |
| `kc_cash_closing` | দিনশেষের ক্যাশ হিসাব | id, day, opening, cash_sales, cash_refunds, expected, counted, difference, carried, note, closed_by |
| `kc_contact` | ক্রেতাকে যোগাযোগের রেকর্ড | id, phone, product_id, order_id, how, note, due_on, actor |
| `kc_expense` | খরচ | id, spent_on, category, amount, note, created_by |
| `kc_held_sale` | কাউন্টারে আটকে রাখা বিক্রি | id, data, created_by |
| `kc_loyalty_entry` | loyalty পয়েন্ট | id, phone, customer_id, order_id, kind, points, taka, code, name, note, actor |
| `kc_otp_code` | SMS কোড (এখন বন্ধ) | id, phone, code_hash, expires_at, attempts, used_at |
| `kc_popup` | পপআপ | id, name, active, trigger, delay_seconds, pages, frequency_days, headline, body, image, code, cta_label, cta_url, theme, style, starts_at, ends_at |
| `kc_purchase` | মাল কেনা | id, supplier, bought_on, invoice_no, items, total, paid, tax, note, created_by |
| `kc_review` | রিভিউ | id, product_id, customer_id, order_id, phone, name, rating, title, body, images, helpful, verified, status, reply |
| `kc_stock_alert` | স্টকে এলে জানানোর অনুরোধ | id, product_id, variant_id, phone, notified_at |
| `kc_support_ticket` | সাপোর্ট টিকিট | id, number, name, phone, email, order_number, topic, message, status, due_at, resolved_at, staff_note |
| `kc_writeoff` | নষ্ট বা হারানো মাল | id, variant_id, title, quantity, cost, reason, day, note, created_by |

## ২. নিজেদের API (132টা route ফাইল)

### অর্ডার ও কুরিয়ার (12)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/cod-queue` | GET | Orders waiting for a phone call / confirmation, and confirmed orders waiting for a courier. |
| `/admin/kc/courier-sync` | POST | "Check courier updates now" button. |
| `/admin/kc/orders/:id/confirmation` | POST |  |
| `/admin/kc/orders/:id/courier` | POST | Book the parcel with a courier, mark the order shipped and text the tracking number. |
| `/admin/kc/orders/:id/delivered` | POST | POST /admin/kc/orders/:id/delivered — mark the order delivered by hand, for when the courier's status never arrives or the parcel was booked in the co |
| `/admin/kc/orders/:id/restock` | DELETE, POST | POST /admin/kc/orders/:id/restock — the returned parcel is back in hand: add its pieces to the shelf. |
| `/admin/kc/orders/:id/risk` | GET | Everything the order cockpit needs, in plain words: stage, next step, money, customer, risk, courier. |
| `/hooks/carrybee` | POST | CarryBee webhook. |
| `/hooks/steadfast` | POST | Steadfast "delivery status" webhook. |
| `/store/kc/orders/:id/invoice` | GET | Customer invoice; the shared order-access middleware verifies ownership first. |
| `/store/kc/track` | POST | POST /store/kc/track { phone, order } — order status for guests (needs both the phone and the order number). |
| `/store/order-confirmations/:id` | GET, POST |  |

### কাউন্টার বিক্রি ও প্রিন্ট (19)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/counter/barcode` | POST | POST /admin/kc/counter/barcode { variant_id, barcode } — remember the barcode on a product's pack. |
| `/admin/kc/counter/closing` | GET, POST | GET /admin/kc/counter/closing — what the drawer should hold now, and the last closings. |
| `/admin/kc/counter/closing/:id` | POST | POST /admin/kc/counter/closing/:id — correct the most recent closing. |
| `/admin/kc/counter/cost` | POST | POST /admin/kc/counter/cost { variant_id, cost } — what one unit cost the shop to buy; null clears it. |
| `/admin/kc/counter/customer` | GET | GET /admin/kc/counter/customer?phone= — who this mobile number is: name (if they have an account) and past orders. |
| `/admin/kc/counter/dues` | GET, POST | GET /admin/kc/counter/dues — customers who bought on credit and what each still owes. |
| `/admin/kc/counter/expiry` | POST | POST /admin/kc/counter/expiry { product_id, expiry } — the expiry month printed on the pack. |
| `/admin/kc/counter/held` | GET, POST | GET /admin/kc/counter/held — sales put aside at any till, oldest first. |
| `/admin/kc/counter/held/:id` | DELETE | DELETE /admin/kc/counter/held/:id — taken back, or thrown away. |
| `/admin/kc/counter/items` | GET | GET /admin/kc/counter/items?q=                          a scanned barcode / SKU (exact) or part of a product name GET /admin/kc/counter/items?ids=a,b, |
| `/admin/kc/counter/loyalty` | GET, POST | GET /admin/kc/counter/loyalty?phone= — the number's points, shown on the till's customer card. |
| `/admin/kc/counter/offline` | GET, POST | GET /admin/kc/counter/offline — the catalogue the desktop app keeps on the counter PC for when the internet is down. |
| `/admin/kc/counter/price` | POST | POST /admin/kc/counter/price { variant_id, price / was } — the selling price, or the old crossed-out price. |
| `/admin/kc/counter/returns` | GET, POST | GET /admin/kc/counter/returns?code=KC209 — the order a scanned receipt belongs to, and what can still come back. |
| `/admin/kc/counter/sales` | GET, POST | The most this login may take off a sale, as a percent; null = no limit (the owner, or no rule set). |
| `/admin/kc/counter/sales/:id` | POST | POST /admin/kc/counter/sales/:id — correct how a sale was paid. |
| `/admin/kc/counter/stock` | POST | POST /admin/kc/counter/stock { variant_id, quantity } — the shelf count for one product; turns stock tracking on for it. |
| `/admin/kc/print` | GET | GET /admin/kc/print?doc=invoice/slip/label/receipt&ids=order_1,order_2[&auto=1] — printable pages (A4 or 4×6" label). |
| `/admin/kc/print/barcodes` | GET | GET /admin/kc/print/barcodes?variant_id=&count=&size=38x25/50x30[&auto=1] — barcode labels to stick on a product. |

### পেমেন্ট (4)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/payments/bkash/return` | GET |  |
| `/payments/sslcommerz/return` | GET, POST | Asks the gateway itself whether this bag's payment went through: a return URL alone proves nothing (anyone can open it). |
| `/store/payments/bkash` | POST |  |
| `/store/payments/sslcommerz` | POST |  |

### পণ্য ও স্টক (15)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/import` | GET | GET /admin/kc/import — the import that is running or last finished (null if none since the server started). |
| `/admin/kc/import/preview` | POST | POST /admin/kc/import/preview (multipart, field "file": the Shopify products export CSV) — what would be imported; creates nothing. |
| `/admin/kc/import/start` | POST | POST /admin/kc/import/start — creates the previewed products in the background; progress is on GET /admin/kc/import. |
| `/admin/kc/products` | POST | POST /admin/kc/products — add a product from the one-screen form on the Inventory page. |
| `/admin/kc/products/:id` | GET, POST | GET /admin/kc/products/:id — the fields the short "Edit product" form shows. |
| `/admin/kc/stock` | GET | GET /admin/kc/stock?q=&status=in/low/out/uncounted&category=<id>&missing=cost/barcode/expiry/page&offset=&limit= — products with their shelf counts. |
| `/admin/kc/writeoffs` | GET, POST | GET /admin/kc/writeoffs — stock written off in the last 30 days and what it cost. |
| `/admin/kc/writeoffs/:id` | DELETE | DELETE /admin/kc/writeoffs/:id — entered by mistake: the pieces go back on the shelf. |
| `/store/fast-products` | GET | GET /store/fast-products?region_id=reg_…&limit=12&offset=0&collection=<handle>&category=<handle>&ids=prod_a,prod_b&order=newest/title  * A page of pro |
| `/store/fast-products/:handle` | GET | GET /store/fast-products/:handle?region_id=reg_…: one product, the same fields as the list. |
| `/store/home-highlights` | GET | GET /store/home-highlights — newest 4-5 star reviews and newest product videos, for the home page carousels. |
| `/store/kc/app-home` | GET | GET /store/kc/app-home — everything the phone app's first screen needs in one round trip instead of six: the live banners, the top-level categories (e |
| `/store/kc/popular` | GET | GET /store/kc/popular?days=14&limit=24: product ids by pieces sold in the last N days, best first (cached ten minutes). |
| `/store/kc/products/:id/together` | GET | Products customers bought in the same order as this one (+ units sold). |
| `/store/stock-alerts` | POST | "SMS me when it's back" |

### ক্রয়, খরচ, রিপোর্ট, ট্যাক্স (14)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/dashboard` | GET | GET /admin/kc/dashboard — the numbers behind the admin Dashboard page. |
| `/admin/kc/expenses` | GET, POST | GET /admin/kc/expenses?month=2026-10 — that month's expenses, newest first, with the total per category. |
| `/admin/kc/expenses/:id` | DELETE, POST |  |
| `/admin/kc/purchases` | GET, POST | GET /admin/kc/purchases?month=2026-10 — that month's purchases and what is owed to each supplier. |
| `/admin/kc/purchases/:id` | DELETE, POST | POST /admin/kc/purchases/:id — correct who, when, the invoice number, tax or note. |
| `/admin/kc/purchases/:id/pay` | POST | POST /admin/kc/purchases/:id/pay { amount } — money paid to the supplier against this purchase. |
| `/admin/kc/purchases/facts` | GET | GET /admin/kc/purchases/facts?variant_id= — current shelf count and cost price of one product. |
| `/admin/kc/purchases/pay-supplier` | POST | POST /admin/kc/purchases/pay-supplier { supplier, amount } — money paid to a supplier, taken off their oldest unpaid purchases first. |
| `/admin/kc/purchases/reorder` | GET | GET /admin/kc/purchases/reorder — what is running out, grouped by the supplier it last came from. |
| `/admin/kc/report` | GET | GET /admin/kc/report?month=YYYY-MM[&format=csv] — one month of the shop's books. |
| `/admin/kc/tax` | GET, POST | GET /admin/kc/tax — the shop's tax settings and what is owed for this month and last. |
| `/admin/kc/tax/category` | POST | POST /admin/kc/tax/category { category_id, rate } — one rate for every product in a category (null = back to the shop's rate). |
| `/admin/kc/tax/products` | GET, POST | GET /admin/kc/tax/products — products taxed at their own rate. |
| `/store/kc/tax` | GET | GET /store/kc/tax — what the shop calls its sales tax and whether shelf prices include it (nothing private). |

### ক্রেতা, কর্মী, লগইন, loyalty, reminder (18)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/crm` | GET, POST | GET /admin/kc/crm?tab=now/reminded/later/customers&q=&where=website/counter/repeat&sort=spent/orders&offset=&limit= — one tab of Admin > Reminders. |
| `/admin/kc/crm/customer` | GET | GET /admin/kc/crm/customer?phone=01XXXXXXXXX — one customer: spend, shelf, last orders, notes. |
| `/admin/kc/crm/lasts` | GET, POST | GET /admin/kc/crm/lasts?q= — products with no "lasts about (days)", best sellers first (a search also lists filled ones). |
| `/admin/kc/crm/settings` | POST | POST /admin/kc/crm/settings — automatic reminders on or off, how many days before, and whether counter customers are texted. |
| `/admin/kc/customers` | GET | GET /admin/kc/customers?q= — accounts that can sign in, by name, e-mail or phone. |
| `/admin/kc/customers/:id/password` | POST | POST /admin/kc/customers/:id/password — a new password for a customer who forgot theirs; shown once. |
| `/admin/kc/loyalty` | GET, POST | GET /admin/kc/loyalty — the settings, every phone's balance and the latest ledger rows. |
| `/admin/kc/loyalty/adjust` | POST | POST /admin/kc/loyalty/adjust — adds or takes points off one number by hand, with a note. |
| `/admin/kc/staff` | GET, POST | GET /admin/kc/staff — who can sign in, and which of them is you. |
| `/admin/kc/staff/:id` | DELETE, POST | POST /admin/kc/staff/:id { role } — the owner sets what a staff login may do. |
| `/admin/kc/staff/:id/password` | POST | POST /admin/kc/staff/:id/password — a new password for a staff login, shown once. |
| `/store/kc/loyalty` | GET | GET /store/kc/loyalty — the signed-in customer's points: balance, the rules and the latest rows. |
| `/store/kc/loyalty/redeem` | POST | POST /store/kc/loyalty/redeem — turns the signed-in customer's whole balance into one single-use voucher code. |
| `/store/otp/request` | POST | POST /store/otp/request { phone } — texts a 6-digit login code. |
| `/store/otp/verify` | POST | POST /store/otp/verify { phone, code, name? } -> { token, created } — sign in with an SMS code. |
| `/store/phone-auth/login` | POST | POST /store/phone-auth/login { phone, password } -> { token } |
| `/store/phone-auth/register` | POST | POST /store/phone-auth/register { phone, code, password, name, email? } — phone confirmed by SMS code. |
| `/store/phone-auth/reset` | POST | POST /store/phone-auth/reset { phone, code, password } — forgot password (or set one on an SMS-only account). |

### মার্কেটিং ও কনটেন্ট (26)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/blog-posts` | GET, POST |  |
| `/admin/blog-posts/:id` | DELETE, GET, POST |  |
| `/admin/kc/ads` | GET | GET /admin/kc/ads?days=7/30/90 — which ads brought which orders, and what they returned for the money spent. |
| `/admin/kc/banners` | GET, POST |  |
| `/admin/kc/banners/:id` | DELETE, POST |  |
| `/admin/kc/bundles` | GET, POST |  |
| `/admin/kc/bundles/:id` | DELETE, GET, POST |  |
| `/admin/kc/meta` | GET, POST | GET /admin/kc/meta — whether Meta is connected, the account and the taka rate. |
| `/admin/kc/meta/check` | POST | POST /admin/kc/meta/check — one harmless call with the saved keys: the account's name and currency, or Meta's message. |
| `/admin/kc/popups` | GET, POST |  |
| `/admin/kc/popups/:id` | DELETE, POST |  |
| `/admin/kc/reviews` | GET | GET /admin/kc/reviews?status=pending/published/hidden&rating=1..5&q=&limit=&offset= |
| `/admin/kc/reviews/:id` | POST | Approve / hide a review, or post the shop's public reply. |
| `/admin/kc/sales` | GET, POST |  |
| `/admin/kc/sales/:id` | DELETE, POST |  |
| `/admin/kc/sales/:id/refresh` | POST |  |
| `/store/banners` | GET | GET /store/banners — the banners that are live right now (active and inside their dates), in display order. |
| `/store/blog-posts` | GET |  |
| `/store/blog-posts/:slug` | GET |  |
| `/store/bundles` | GET | GET /store/bundles?region_id=&product_id=&handle= |
| `/store/bundles/:id/add` | POST | POST /store/bundles/:id/add { cart_id } — adds every item at its bundle price, grouped by kc_bundle_group. |
| `/store/popups` | GET | GET /store/popups — the popups that are live right now (active and inside their dates). |
| `/store/reviews` | GET, POST | GET /store/reviews?product_id=&rating=&with_photos=true&sort=recent/helpful/high/low&limit=&offset= |
| `/store/reviews/:id/helpful` | POST |  |
| `/store/reviews/summary` | GET | GET /store/reviews/summary?product_ids=a,b,c — star ratings for product cards |
| `/store/reviews/uploads` | POST | POST /store/reviews/uploads (multipart, field "files", max 4 photos x 6MB) |

### সাপোর্ট (3)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/support-tickets` | GET | GET /admin/kc/support-tickets?status=open/resolved/overdue/all&q=&limit=&offset= |
| `/admin/kc/support-tickets/:id` | POST | POST /admin/kc/support-tickets/:id  { status?, staff_note? } |
| `/store/support-tickets` | POST | Contact form → support ticket. |

### দোকানের সেটিং (12)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/kc/couriers` | GET, POST | GET /admin/kc/couriers — per courier: on/off, and per field whether it is set and where from. |
| `/admin/kc/couriers/check` | POST | POST /admin/kc/couriers/check — one harmless signed-in call with the keys in force; ok or the courier's message. |
| `/admin/kc/delivery` | GET, POST | GET /admin/kc/delivery: the charges and free-delivery amount in use, and the shop's own address. |
| `/admin/kc/display` | GET, POST | GET /admin/kc/display: what the shop window shows (the "% off" sticker, the first slide's picture). |
| `/admin/kc/email-preview` | GET | GET /admin/kc/email-preview?template=placed/shipped/delivered/welcome[&order=order_…] — see an e-mail exactly as sent. |
| `/admin/kc/product-page` | GET, POST | GET /admin/kc/product-page: the reworded blocks of the product page. |
| `/admin/kc/rules` | GET, POST | GET /admin/kc/rules — the shop rules (cashier discount limit, owner's number for the daily SMS). |
| `/admin/kc/shop-details` | GET, POST | GET /admin/kc/shop-details: contact details and footer words the owner typed. |
| `/store/kc/delivery` | GET | GET /store/kc/delivery: the delivery charges the checkout applies and the order amount from which delivery is free (whole taka, 0 = no free delivery). |
| `/store/kc/display` | GET | GET /store/kc/display: what the shop window shows today (nothing private). |
| `/store/kc/product-page` | GET | GET /store/kc/product-page: the owner's wording for the shared blocks of the product page (nothing private). |
| `/store/kc/shop-details` | GET | GET /store/kc/shop-details: the shop's contact details and footer words (all of it is printed on the shop). |

### অন্যান্য (9)

| ঠিকানা | method | কোডের মন্তব্য |
|---|---|---|
| `/admin/custom` | GET |  |
| `/admin/kc/activity` | GET | GET /admin/kc/activity?q=&group=&actor=&from=&to=&offset=&limit= — the shop's history of changes, newest first. |
| `/admin/kc/analytics-stream` | GET | GET /admin/kc/analytics-stream: the live visitor feed for the admin Analytics page and the dashboard map, as server-sent events. |
| `/docs` | GET | GET /docs — Swagger UI for the mobile API (public). |
| `/docs/openapi.json` | GET | GET /docs/openapi.json — the mobile API as an OpenAPI file (public): import it into Postman or Insomnia. |
| `/health/deep` | GET | GET /health/deep — 200 only when Postgres and (when the shop uses it) Redis answer, else 503 with which one did not. |
| `/store/analytics` | POST |  |
| `/store/custom` | GET |  |
| `/store/kc/client-error` | POST | POST /store/kc/client-error: the storefront's error screen tells the shop that a page broke, and the owner hears about it on Telegram (de-duplicated a |

## ৩. সময়মতো চলা কাজ

| কাজ | কী করে | কখন (cron) |
|---|---|---|
| `kc-abandoned-cart` | ফেলে যাওয়া কার্টের reminder | `*/30 * * * *` |
| `kc-back-in-stock` | স্টকে ফিরলে SMS | `*/30 * * * *` |
| `kc-courier-sync` | কুরিয়ারের অবস্থা আনা | `*/30 * * * *` |
| `kc-disk-watch` | সার্ভারের ডিস্ক নজরে রাখা | `*/30 * * * *` |
| `kc-loyalty-backfill` | বাদ পড়া loyalty পয়েন্ট দেওয়া | `*/30 * * * *` |
| `kc-otp-cleanup` | পুরনো SMS কোড মোছা | `30 21 * * *` |
| `kc-owner-morning` | সকালে মালিককে সারাংশ | `0 3 * * *` |
| `kc-paid-unplaced` | টাকা কাটা কিন্তু অর্ডার হয়নি, আবার চেষ্টা | `*/10 * * * *` |
| `kc-redis-memory` | Redis-এর মেমরি নজরে রাখা | `*/30 * * * *` |
| `kc-refill-reminder` | পণ্য ফুরানোর reminder | `0 5 * * *` |

## ৪. কোনো ঘটনা ঘটলে যা চলে

- `catalog-version`: পণ্য বদলালে cache বাতিল
- `customer-welcome`: নতুন ক্রেতাকে e-mail
- `order-capi`: Meta-কে বিক্রির তথ্য
- `order-cost`: অর্ডারে তখনকার কেনা দাম লিখে রাখা
- `order-sms`: অর্ডারের SMS ও e-mail
- `order-telegram`: নতুন অর্ডারে মালিককে Telegram
- অর্ডার শেষ করার আগে সঠিক মোবাইল নম্বর আছে কিনা যাচাই (`workflows/hooks/complete-cart.ts`)

## ৫. অ্যাডমিন স্ক্রিন (নিজেদের)

- `ads`
- `analytics`
- `banners`
- `blog`
- `blog/[id]`
- `bundles`
- `bundles/[id]`
- `cod-queue`
- `counter`
- `couriers`
- `dashboard`
- `discounts`
- `emails`
- `expenses`
- `history`
- `import`
- `loyalty`
- `popups`
- `purchases`
- `reminders`
- `reviews`
- `shop-categories`
- `shop-settings`
- `stock`
- `support`
- `tax`

Medusa-র পেজের ভেতরে বসানো অংশ (widget): `activity-map`, `category-image`, `category-subcategories`, `login-brand`, `order-cockpit`, `product-extras`, `product-simple-view`, `shop-settings-link`, `staff-role`

## ৬. বাইরের সেবার সাথে সংযোগ

bKash, SSLCommerz, SMS (BulkSMSBD), e-mail (SMTP), CarryBee, Steadfast, Pathao, Telegram, Meta Ads ও Conversions API

## ৭. নিরাপত্তার নিয়ম

- cashier শুধু কাউন্টারের কাজ করতে পারে
- একই ঠিকানা থেকে বারবার চেষ্টায় সীমা (rate limit)
- ক্রেতা কার্টে দোকানের নিজস্ব তথ্য লিখতে পারে না
- restricted পণ্য কার্টে যোগ হয় না
- bundle-এর পরিমাণ আলাদা বদলানো যায় না
- অ্যাডমিনের প্রতিটা বদল History-তে লেখা হয়
- বাতিল করা কর্মীর চালু session-ও বন্ধ

## ৮. Medusa থেকে যা পাই, নতুন ব্যাকএন্ডে নিজেদের বানাতে হবে

- পণ্য, ভ্যারিয়েন্ট, ক্যাটাগরি, ব্র্যান্ড, ছবি
- দাম, সেলের price list, discount code
- ট্যাক্স
- স্টক আর অর্ডারের জন্য স্টক আটকে রাখা
- কার্ট আর checkout
- অর্ডার, পাঠানো, রিটার্ন, রিফান্ড
- পেমেন্টের হিসাব
- ক্রেতা ও কর্মীর অ্যাকাউন্ট, লগইন
- ডেলিভারি অপশন, region, দোকানের তথ্য
- ফাইল আপলোড, event, কাজের queue, cache, lock
- অ্যাডমিনের Orders, Products, Customers, Settings পেজ

## ৯. নতুন করে না বানানোর কথা ভাবা যায়

- `/admin/custom`, `/store/custom`: starter-এর খালি নমুনা
- `/store/analytics` আর live map: ওয়েবসাইট এখন কোনো তথ্য পাঠায় না
- মোবাইল নম্বর আর SMS কোডে লগইন: বন্ধ আছে
- Steadfast, Pathao: দোকানে লুকানো
- `/store/fast-products`: Medusa ধীর বলে বানানো, ওয়েবসাইট এখনো ব্যবহার করে না
- `/store/kc/app-home`: phone app এখনো publish হয়নি
