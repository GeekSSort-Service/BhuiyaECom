-- Automatic sales (spec/04 4.8) and loyalty points (spec/06 2.3, L1-L11).
--
-- A sale is kept as a rule, never as copied prices: the price a shopper pays is worked out from the variant's price
-- and the live sales each time it is read (`domain::sale`). So a price change, a product added to a category or a sale
-- switched off shows at once, and there is nothing to refresh.

CREATE TABLE automatic_sales (
    id              uuid PRIMARY KEY,
    -- one press of "Start sale", however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT automatic_sales_once UNIQUE,
    name            text NOT NULL CONSTRAINT automatic_sales_name_given CHECK (char_length(name) BETWEEN 1 AND 80),
    kind            text NOT NULL CONSTRAINT automatic_sales_kind_known CHECK (kind IN ('percent', 'fixed')),
    percent         integer,
    amount_paisa    bigint,
    -- the whole shop, products in chosen categories, or chosen products
    scope           text NOT NULL CONSTRAINT automatic_sales_scope_known CHECK (scope IN ('all', 'category', 'products')),
    active          boolean NOT NULL DEFAULT true,
    -- empty: from now on / never ends
    starts_at       timestamptz,
    ends_at         timestamptz,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    -- kept so that the orders that had the sale price still name the sale
    deleted_at      timestamptz,
    CONSTRAINT automatic_sales_value_fits CHECK (
        (kind = 'percent' AND percent BETWEEN 1 AND 90 AND amount_paisa IS NULL)
        OR (kind = 'fixed' AND percent IS NULL AND amount_paisa >= 100 AND amount_paisa % 100 = 0)),
    CONSTRAINT automatic_sales_ends_after_start CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX automatic_sales_current ON automatic_sales (active) WHERE deleted_at IS NULL;

-- a category sale covers the products in these categories (the category itself, not the ones under it)
CREATE TABLE automatic_sale_categories (
    sale_id     uuid NOT NULL REFERENCES automatic_sales (id),
    category_id uuid NOT NULL REFERENCES categories (id),
    PRIMARY KEY (sale_id, category_id)
);

CREATE TABLE automatic_sale_products (
    sale_id    uuid NOT NULL REFERENCES automatic_sales (id),
    product_id uuid NOT NULL REFERENCES products (id),
    PRIMARY KEY (sale_id, product_id)
);

-- which sale gave a line its price; `compare_at_paisa` then holds the regular price
ALTER TABLE order_items ADD COLUMN sale_id uuid REFERENCES automatic_sales (id);

-- ---- loyalty ----

-- A voucher made from points is a discount code that can be used once, for the phone whose points paid for it.
ALTER TABLE discount_codes ADD COLUMN uses_left integer CONSTRAINT discount_codes_uses_left_not_negative CHECK (uses_left >= 0);
ALTER TABLE discount_codes ADD COLUMN loyalty_phone text
    CONSTRAINT discount_codes_loyalty_phone_is_a_mobile CHECK (loyalty_phone ~ '^01[3-9][0-9]{8}$');
-- a voucher the customer makes on the website one day has no member of staff
ALTER TABLE discount_codes ALTER COLUMN staff_id DROP NOT NULL;
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_made_by_someone CHECK (staff_id IS NOT NULL OR loyalty_phone IS NOT NULL);
ALTER TABLE discount_codes ADD CONSTRAINT discount_codes_voucher_used_once CHECK (loyalty_phone IS NULL OR uses_left IS NOT NULL);

-- A phone's points now. Changed only together with a `loyalty_entries` row, in the same transaction; it can never go
-- below zero, so points cannot be spent twice.
CREATE TABLE loyalty_balances (
    phone      text PRIMARY KEY CONSTRAINT loyalty_balances_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    points     bigint NOT NULL DEFAULT 0 CONSTRAINT loyalty_balances_never_negative CHECK (points >= 0),
    -- the newest name seen for this number
    name       text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Every change of points, never changed or deleted. The balance is the sum of a phone's rows.
CREATE TABLE loyalty_entries (
    id              uuid PRIMARY KEY,
    phone           text NOT NULL CONSTRAINT loyalty_entries_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    -- earn: a delivered order; redeem: points turned into a voucher; adjust: the owner's change by hand
    kind            text NOT NULL CONSTRAINT loyalty_entries_kind_known CHECK (kind IN ('earn', 'redeem', 'adjust')),
    points          bigint NOT NULL CONSTRAINT loyalty_entries_points_not_zero CHECK (points <> 0),
    -- earn: what the order's products cost after its discount, VAT in, delivery out
    spend_paisa     bigint,
    -- redeem: what the voucher takes off
    value_paisa     bigint,
    order_id        uuid REFERENCES orders (id),
    code_id         uuid REFERENCES discount_codes (id),
    note            text,
    name            text,
    staff_id        uuid REFERENCES staff_users (id),
    -- one press of "Redeem" or "Adjust", however many times it is sent
    idempotency_key uuid CONSTRAINT loyalty_entries_once UNIQUE,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT loyalty_entries_earn_has_order CHECK (kind <> 'earn' OR (order_id IS NOT NULL AND points > 0 AND spend_paisa >= 0)),
    CONSTRAINT loyalty_entries_redeem_has_code CHECK (kind <> 'redeem' OR (code_id IS NOT NULL AND points < 0 AND value_paisa > 0))
);
-- an order earns once, however often delivery is marked or the catch-up runs
CREATE UNIQUE INDEX loyalty_entries_earn_once ON loyalty_entries (order_id) WHERE kind = 'earn';
CREATE INDEX loyalty_entries_by_phone ON loyalty_entries (phone, created_at DESC, id DESC);
CREATE INDEX loyalty_entries_newest ON loyalty_entries (created_at DESC, id DESC);
