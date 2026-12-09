-- Inventory: the expiry month printed on a product's packs, and goods written off.

ALTER TABLE products ADD COLUMN expiry text
    CONSTRAINT products_expiry_is_a_month CHECK (expiry ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

CREATE TABLE write_offs (
    id              uuid PRIMARY KEY,
    -- one press of the button, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT write_offs_once UNIQUE,
    variant_id      uuid NOT NULL REFERENCES variants (id),
    -- the name and cost at that moment
    title           text NOT NULL,
    quantity        integer NOT NULL CONSTRAINT write_offs_quantity_positive CHECK (quantity > 0),
    cost_paisa      bigint CONSTRAINT write_offs_cost_not_negative CHECK (cost_paisa >= 0),
    reason          text NOT NULL CONSTRAINT write_offs_reason_known
                    CHECK (reason IN ('damaged', 'expired', 'lost', 'own_use', 'other')),
    note            text,
    -- the Dhaka day
    day             date NOT NULL,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    -- undone, never deleted: the stock movements stay
    undone_at       timestamptz
);
CREATE INDEX write_offs_by_day ON write_offs (day DESC, created_at DESC) WHERE undone_at IS NULL;

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_reason_known;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_reason_known
    CHECK (reason IN ('count', 'order', 'release', 'deliver', 'return', 'writeoff', 'writeoff_undo'));
