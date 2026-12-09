-- A mobile number waiting for a sold-out item. Told once, when there is stock again.
CREATE TABLE stock_waits (
    id         uuid PRIMARY KEY,
    variant_id uuid NOT NULL REFERENCES variants (id),
    phone      text NOT NULL CONSTRAINT stock_waits_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    -- NULL: asked on the website
    staff_id   uuid REFERENCES staff_users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    told_at    timestamptz
);
-- asking again while still waiting is the same wait
CREATE UNIQUE INDEX stock_waits_once ON stock_waits (variant_id, phone) WHERE told_at IS NULL;
