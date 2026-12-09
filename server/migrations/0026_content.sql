-- Discount codes, "More options" (spec/08 §2.7): a code may start and end on a date, be used a number of times in all,
-- and need items worth a minimum. All four are empty by default: a code as before, any time, any number, any order.

ALTER TABLE discount_codes ADD COLUMN starts_at timestamptz;
ALTER TABLE discount_codes ADD COLUMN ends_at timestamptz;
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_ends_after_it_starts CHECK (ends_at > starts_at);
-- the number the owner typed; `uses_left` (0012) counts down from it, one conditional write per order
ALTER TABLE discount_codes ADD COLUMN max_uses integer CONSTRAINT discount_codes_max_uses_positive CHECK (max_uses >= 1);
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_limit_counted CHECK (max_uses IS NULL OR uses_left IS NOT NULL);
-- the items (before delivery and discount) must come to at least this, whole taka
ALTER TABLE discount_codes ADD COLUMN min_order_paisa bigint
    CONSTRAINT discount_codes_min_order_whole_taka CHECK (min_order_paisa >= 100 AND min_order_paisa % 100 = 0);
