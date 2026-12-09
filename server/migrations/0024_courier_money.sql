-- Cash on delivery that a courier collected and has not paid to the shop yet. When the courier pays, the owner ticks
-- the orders it paid for and presses "Money received": that is one payout, and each of those orders points at it.
-- An order delivered by a courier (a parcel whose courier is not "manual") with no payout is money still with the
-- courier. The shop's own hand-over ("manual") puts the cash straight in the shop's hands.

CREATE TABLE courier_payouts (
    id              uuid PRIMARY KEY,
    -- pressing twice, or again after a lost connection, records one payout (CLAUDE.md rule 5)
    idempotency_key uuid NOT NULL CONSTRAINT courier_payouts_key_unique UNIQUE,
    orders          integer NOT NULL CONSTRAINT courier_payouts_orders_positive CHECK (orders > 0),
    -- the orders' totals: the cash the riders collected for them
    amount_paisa    bigint NOT NULL CONSTRAINT courier_payouts_amount_not_negative CHECK (amount_paisa >= 0),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    received_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE orders ADD COLUMN payout_id uuid REFERENCES courier_payouts (id);
-- the orders still waiting for their money
CREATE INDEX orders_cash_with_courier ON orders (delivered_at) WHERE status = 'delivered' AND payout_id IS NULL;
