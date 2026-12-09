-- Discount codes (spec/04 4.9, spec/08 §2.7). A code takes a whole percentage or a whole-taka amount off the items of
-- an order. No dates, no limits, no rules: any product, any customer, while it is on.

CREATE TABLE discount_codes (
    id              uuid PRIMARY KEY,
    -- one press of "Add code", however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT discount_codes_once UNIQUE,
    code            text NOT NULL CONSTRAINT discount_codes_code_clean CHECK (code ~ '^[A-Z0-9-]{3,30}$'),
    kind            text NOT NULL CONSTRAINT discount_codes_kind_known CHECK (kind IN ('percent', 'fixed')),
    percent         integer,
    amount_paisa    bigint,
    active          boolean NOT NULL DEFAULT true,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    -- kept so that the orders that used it still say which code it was
    deleted_at      timestamptz,
    CONSTRAINT discount_codes_value_fits CHECK (
        (kind = 'percent' AND percent BETWEEN 1 AND 90 AND amount_paisa IS NULL)
        OR (kind = 'fixed' AND percent IS NULL AND amount_paisa >= 100 AND amount_paisa % 100 = 0))
);
-- a deleted code's word may be used again
CREATE UNIQUE INDEX discount_codes_code_unique ON discount_codes (code) WHERE deleted_at IS NULL;

-- the code the shopper typed; whether it still applies is checked every time the cart is read and when it is ordered
ALTER TABLE carts ADD COLUMN discount_code_id uuid REFERENCES discount_codes (id);

-- which code gave the order's discount, and the code as it was written then
ALTER TABLE orders ADD COLUMN discount_code_id uuid REFERENCES discount_codes (id);
ALTER TABLE orders ADD COLUMN discount_code text;
ALTER TABLE orders ADD CONSTRAINT orders_discount_code_named CHECK ((discount_code_id IS NULL) = (discount_code IS NULL));
CREATE INDEX orders_by_discount_code ON orders (discount_code_id) WHERE discount_code_id IS NOT NULL;
