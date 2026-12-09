-- The delivery charge taken in advance, by bKash or Nagad, before the parcel goes. Staff type the transaction ID; the
-- shop works out the amount (the order's delivery charge). The rider then collects that much less.

ALTER TABLE orders ADD COLUMN advance_paisa bigint NOT NULL DEFAULT 0
    CONSTRAINT orders_advance_within_total CHECK (advance_paisa >= 0 AND advance_paisa <= total_paisa);
-- what is left to collect in cash: the one place the advance is taken off
ALTER TABLE orders ADD COLUMN due_paisa bigint NOT NULL GENERATED ALWAYS AS (total_paisa - advance_paisa) STORED;

CREATE TABLE order_advances (
    id           uuid PRIMARY KEY,
    order_id     uuid NOT NULL REFERENCES orders (id),
    -- pressing twice, or again after a lost connection, records one advance (CLAUDE.md rule 5)
    request_id   uuid NOT NULL CONSTRAINT order_advances_request_unique UNIQUE,
    amount_paisa bigint NOT NULL CONSTRAINT order_advances_amount_positive CHECK (amount_paisa > 0),
    method       text NOT NULL CONSTRAINT order_advances_method_known CHECK (method IN ('bkash', 'nagad')),
    trx_id       text NOT NULL CONSTRAINT order_advances_trx_shape CHECK (trx_id ~ '^[A-Z0-9]{8,12}$'),
    staff_id     uuid NOT NULL REFERENCES staff_users (id),
    received_at  timestamptz NOT NULL DEFAULT now(),
    -- sent back to the buyer, or typed by mistake: the row stays as the record
    returned_at  timestamptz,
    returned_by  uuid REFERENCES staff_users (id)
);

-- one advance in force per order, and one order per transaction ID
CREATE UNIQUE INDEX order_advances_one_per_order ON order_advances (order_id) WHERE returned_at IS NULL;
CREATE UNIQUE INDEX order_advances_trx_once ON order_advances (method, trx_id) WHERE returned_at IS NULL;
CREATE INDEX order_advances_of_order ON order_advances (order_id);
