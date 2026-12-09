# ডেটাবেস ডিজাইন (PostgreSQL)

নাম GeekCommerce। এটা ডিজাইন, কোনো migration ফাইল নয়।

## ধরে নেওয়া হয়েছে
- একটা দোকান, এক দেশ, টাকা (BDT)।
- আগে শুধু ক্যাশ অন ডেলিভারি।
- নতুন ডেটা দিয়ে শুরু, পুরনো কোনো ক্রেতা বা অর্ডার আনা হবে না।
- দোকানের ওয়েবসাইট Next.js-এ থাকবে। অন্য কোনো প্রজেক্টের কোড কপি করলে আগে তার মালিকানা নিশ্চিত করুন।

## আটটা নিয়ম (সবকিছুর আগে)
1. **টাকা পয়সায়, পূর্ণ সংখ্যা** (`BIGINT`, নামের শেষে `_paisa`)। কোথাও float নয়। শতকরা হার `_bps` (১৫% = 1500)। ভাঙতি হলে নিকটতম পয়সা, আর সেই হিসাব একটা মাত্র function-এ।
2. **স্টক কখনো ঋণাত্মক নয়।** ডেটাবেসেই `CHECK` থাকবে।
3. **স্টক "পড়ে, তারপর লিখে" বদলানো নিষেধ।** একটা শর্তযুক্ত `UPDATE`-এ বদলাতে হবে।
4. **একই কাজ দুবার হবে না।** অর্ডার, বিক্রি আর পেমেন্টের জন্য `UNIQUE` key।
5. **অর্ডারের অবস্থা আলাদা কলামে**, আর প্রতিটা বদল `order_events`-এ। ইতিহাস শুধু যোগ হয়।
6. **বিক্রির সময়ের তথ্য অর্ডারে কপি থাকবে:** নাম, দাম, ছাড়, ট্যাক্স, কেনা দাম। পরে পণ্য বদলালেও পুরনো অর্ডার বদলাবে না।
7. **সেটিং প্রতিটার আলাদা সারি।** একটা সেভ করলে অন্যটা মুছবে না।
8. **সময় `timestamptz` (UTC)।** "আজকের বিক্রি" হিসাব হবে `Asia/Dhaka` দিনে।

টেবিলগুলোর আসল সংজ্ঞা `migrations/` ফোল্ডারে।

id হবে UUIDv7, Rust-এ বানানো। তবে বাইরে (API-তে) পুরনো ওয়েবসাইট যে আকার আশা করে সেটাই যাবে, যেমন অর্ডারে `order_<hex>` (`^order_\w+$`)। পেমেন্ট provider-এর id-ও হুবহু থাকতে হবে (`pp_system_default`, `pp_bkash_bkash`, `pp_sslcommerz_sslcommerz`)।

API-তে টাকা যাবে **টাকায়, JSON সংখ্যা হিসেবে** (পয়সা থাকলে দশমিকে)। ভেতরে পয়সা, বের হওয়ার মুখে রূপান্তর। বিস্তারিত: `spec/01-storefront-contract.md`।

নিচের টেবিলগুলো ভাগ ১-এর ছোট সংস্করণ। হুবহু কপির জন্য কোনো টেবিল বানানোর আগে সংশ্লিষ্ট `spec/` ফাইলের "Data" অংশ মিলিয়ে ঘর যোগ করতে হবে।

## ভাগ ১-এর টেবিল

### কর্মী আর লগইন
**`staff_users`**
| কলাম | ধরন | নিয়ম |
|---|---|---|
| id | uuid | PK |
| email | text | ছোট হাতের অক্ষরে রাখা, `UNIQUE` |
| name | text | |
| password_hash | text | Argon2id |
| role | text | `CHECK IN ('owner','cashier')` |
| disabled_at | timestamptz | খালি = চালু |
| created_at | timestamptz | |

**`sessions`**: id, user_id (FK), token_hash (`UNIQUE`, token নিজে রাখা হবে না), expires_at, revoked_at, created_at

### পণ্য
**`categories`**: id, parent_id (FK, খালি হতে পারে, এক স্তর), name, handle (`UNIQUE`), position, active, description, created_at, updated_at

ক্যাটাগরি এক স্তরের: যার parent আছে সে নিজে কারও parent হতে পারবে না (ডেটাবেসেই আটকানো)।

**`products`**: id, handle (`UNIQUE`), title, subtitle, description, status (`draft` | `published`), created_at, updated_at, deleted_at

**`product_categories`**: product_id, category_id (দুটো মিলে PK)

**`product_images`**: id, product_id, url, position

**`variants`**
| কলাম | ধরন | নিয়ম |
|---|---|---|
| id | uuid | PK |
| product_id | uuid | FK |
| title | text | একই পণ্যে দুই ধরনের নাম এক হবে না: `UNIQUE (product_id, title)` |
| sku | text | `UNIQUE`, খালি হতে পারে |
| barcode | text | index |
| price_paisa | bigint | `>= 0` |
| compare_at_paisa | bigint | কাটা দাম, খালি হতে পারে |
| cost_paisa | bigint | কেনা দাম, খালি হতে পারে |
| stock_tracked | bool | গোনা হয় কিনা |
| on_hand | int | তাকে কয়টা, `CHECK (on_hand >= 0)` |
| reserved | int | অর্ডারে আটকে, `CHECK (reserved >= 0)` |
| | | `CHECK (NOT stock_tracked OR reserved <= on_hand)` |

ধরনের (variant) সাজানোর `position` আর `deleted_at`ও থাকে: পুরনো অর্ডার ধরনটাকে দেখায়, তাই সত্যিই মোছা হয় না। নাম এক না হওয়ার নিয়ম শুধু না-মোছা ধরনের জন্য।

**`stock_movements`** (শুধু যোগ হয়): id, variant_id, on_hand_delta, reserved_delta, reason (`count`, `order`, `release`, `deliver`, `return`), order_id, staff_id, created_at

### কার্ট
**`carts`**: id, token_hash (`UNIQUE`), first_name, last_name, phone, address, area, district, division, email, note, sms_ok, source (`web` | `app`), attribution (jsonb), delivery_zone (`inside_dhaka` | `outside_dhaka`), completed_order_id (`UNIQUE`), expires_at, created_at, updated_at

অর্ডারের আগে ওয়েবসাইট ঠিকানা কার্টে সেভ করে, তাই এই ঘরগুলো লাগে। শেষ বদলের পর ৭ দিন থাকে; যে কার্ট থেকে অর্ডার হয়েছে সেটা মোছা হয় না (ক্রেতা ওই কার্টের id দিয়ে অর্ডার দেখে)।

**`cart_items`**: id, cart_id, variant_id, quantity (`> 0`), created_at, `UNIQUE (cart_id, variant_id)`

বান্ডেল (`migrations/0019_bundles.sql`): `cart_items`-এ bundle_id আর bundle_group যোগ হয়েছে। একা লাইনে প্রতি variant একটাই লাইন; বান্ডেলের লাইন প্রতি দলে (bundle_group) একটাই। নতুন টেবিল `bundles` আর `bundle_items`; `order_items`-এ bundle_id, bundle_title, bundle_group।

### অর্ডার
**`orders`**
| কলাম | ধরন | নিয়ম |
|---|---|---|
| id | uuid | PK |
| number | bigint | identity, `UNIQUE`, ক্রেতা যেটা দেখে |
| idempotency_key | uuid | `NOT NULL UNIQUE`; কার্টের ভেতরের id বসে |
| cart_id | uuid | `NOT NULL UNIQUE`: এক কার্টে একটাই অর্ডার |
| first_name, last_name | text | |
| phone | text | `CHECK (phone ~ '^01[3-9][0-9]{8}$')` |
| address, area, district, division, email, note | text | |
| sms_ok, source, attribution | bool, text, jsonb | চেকআউটে যা আসে |
| payment_method | text | ভাগ ১-এ শুধু `cod` |
| status | text | নিচের তালিকা, `CHECK` দিয়ে |
| restocked_at | timestamptz | ফেরত মাল তাকে ওঠানো হলে বসে, একবারই |
| subtotal_paisa | bigint | |
| discount_paisa | bigint | |
| delivery_paisa | bigint | |
| tax_paisa | bigint | ভাগ ১-এ শূন্য |
| total_paisa | bigint | `CHECK (total_paisa = subtotal_paisa - discount_paisa + delivery_paisa)` |
| created_at, updated_at | timestamptz | |

ট্যাক্স যোগ করার সময় দাম ট্যাক্সসহ নাকি ট্যাক্সছাড়া, সেটা ঠিক করে শেষ `CHECK`-টা বদলাতে হবে।

**`order_items`**: id, order_id, variant_id, product_id, product_handle, thumbnail, title, variant_title, sku, quantity (`> 0`), reserved_quantity (সত্যিই যতটা স্টক আটকানো হয়েছিল; না-গোনা পণ্যে শূন্য), unit_price_paisa, compare_at_paisa, discount_paisa, tax_paisa, unit_cost_paisa

**`order_events`** (শুধু যোগ হয়): id, order_id, from_status, to_status, actor, note, created_at

### সেটিং আর বার্তা
**`settings`**: key (PK), value (jsonb), updated_at, updated_by। যেমন `delivery.inside_fee_paisa`।

**`outbox`**: id, kind, payload (jsonb), run_at, attempts, locked_until, done_at, last_error
SMS বা e-mail অর্ডারের **একই transaction-এ** এখানে লেখা হবে, পরে আলাদা কাজ পাঠাবে। তাতে অর্ডার হলো অথচ বার্তা হারাল, এমন হবে না।

## অর্ডারের অবস্থা

```
pending ──► confirmed ──► booked ──► in_transit ──► delivered
   │            │            │            │
   └─ cancelled ┘            └────────────┴──► returned
```

- `pending` থেকে সরাসরি `booked` করা যায় (বুক করলেই confirm ধরা হয়)।
- বাতিল করা যায় শুধু কুরিয়ারে পার্সেল তৈরি হওয়ার আগে।
- `delivered` আর `cancelled` চূড়ান্ত।
- কুরিয়ারের খবরে `delivered` বা `returned` আর বদলাবে না। শুধু কর্মী `returned`-কে হাতে `delivered` করতে পারে।
- কর্মী বাতিল না হওয়া অর্ডার হাতে `delivered` করতে পারে।

**অবস্থা বদলানোর একটাই function থাকবে।** অন্য কোথাও `status` লেখা যাবে না।

| ঘটনা | স্টকে কী হয় |
|---|---|
| অর্ডার | `reserved` বাড়ে |
| বাতিল | `reserved` কমে |
| পার্সেল বুক, বা পার্সেল ছাড়া হাতে ডেলিভারি (যেটা আগে, একবারই) | `on_hand` আর `reserved` দুটোই কমে |
| ফেরত পার্সেল | কর্মী মাল হাতে পেয়ে "ফেরত এসেছে" চাপলে `on_hand` বাড়ে আর `restocked_at` বসে |

কতটা কমবে বা বাড়বে, তা ঠিক হয় `order_items.reserved_quantity` দিয়ে, পণ্যের এখনকার সেটিং দিয়ে নয়। `restocked_at` বসানো থাকলে হাতে `delivered` করা যাবে না।

## অর্ডার তৈরি: এক transaction-এ
ওয়েবসাইট কোনো key পাঠায় না। তাই কার্টই key (২৯ নভেম্বর ২০২৬-এর সিদ্ধান্ত): এক কার্টে একটাই অর্ডার।

1. দাম আর চার্জ হিসাব করে অর্ডার বসান। এই কার্টে আগে অর্ডার হয়ে থাকলে সেই অর্ডারই ফেরত দিন।
2. variant-গুলো **id-র ক্রমে** একে একে স্টক আটকান (ক্রম ঠিক রাখলে deadlock কমে):

   ```sql
   UPDATE variants SET reserved = reserved + CASE WHEN stock_tracked THEN $qty ELSE 0 END
   WHERE id = $id AND (NOT stock_tracked OR on_hand - reserved >= $qty)
   RETURNING stock_tracked;
   ```
   কোনো সারি না ফিরলে পুরো transaction বাতিল, ক্রেতাকে বলুন স্টক নেই।
3. `order_items`, `stock_movements`, `order_events`, `outbox` লিখুন।
4. কার্টে `completed_order_id` বসান, তারপর commit।

দাম আর ডেলিভারি চার্জ সার্ভার নিজে হিসাব করবে। ব্রাউজার থেকে আসা কোনো টাকার অঙ্ক বিশ্বাস করা যাবে না।

## পরের ভাগের টেবিল (শুধু নাম, পরে ডিজাইন)
- **ভাগ ২:** customers, customer_addresses, shipments, payments (গেটওয়ের transaction ID `UNIQUE`), refunds, returns, return_items, audit_log
- **ভাগ ৩:** counter_sales (`sale_key UNIQUE`), cash_closings, held_sales, purchases, purchase_items, suppliers, write_offs, expenses, tax_rates, price_lists, discount_codes, banners, popups, blog_posts, reviews, support_tickets, loyalty_entries, contacts
