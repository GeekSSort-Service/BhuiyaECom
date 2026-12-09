-- Couriers: one parcel per order, the courier accounts' plain settings, and when an order was delivered.
-- Keys and passwords are never stored here: they come from the server's environment (CLAUDE.md rule 10).

-- The parcel of an order. `order_id` is unique: the idempotency key of booking (CLAUDE.md rule 5), so pressing Book
-- twice, or two people pressing it at once, books one parcel.
CREATE TABLE shipments (
    id             uuid PRIMARY KEY,
    order_id       uuid NOT NULL CONSTRAINT shipments_one_per_order UNIQUE REFERENCES orders (id),
    -- steadfast, pathao, carrybee; or a name typed by hand for a parcel handed over without booking
    courier        text NOT NULL CONSTRAINT shipments_courier_named CHECK (length(courier) BETWEEN 1 AND 40),
    -- `booking`: the courier is being asked now (no network call happens inside a transaction, rule 6);
    -- `booked`: the courier took it; `by_hand`: delivered by hand, never booked through the shop
    state          text NOT NULL CONSTRAINT shipments_state_known CHECK (state IN ('booking', 'booked', 'by_hand')),
    -- recorded without asking anyone: the courier's keys were not set on the server
    placeholder    boolean NOT NULL DEFAULT false,
    consignment_id text,
    tracking_code  text,
    tracking_url   text,
    -- the courier's own last word, as it said it
    courier_status text NOT NULL DEFAULT '',
    rider_note     text NOT NULL DEFAULT '',
    started_at     timestamptz NOT NULL DEFAULT now(),
    booked_at      timestamptz,
    checked_at     timestamptz,
    staff_id       uuid REFERENCES staff_users (id),
    CONSTRAINT shipments_booked_has_consignment CHECK (state <> 'booked' OR consignment_id IS NOT NULL)
);
-- a courier's report finds its parcel by the courier's id
CREATE UNIQUE INDEX shipments_consignment ON shipments (courier, consignment_id) WHERE consignment_id IS NOT NULL;

-- The owner's choices per courier. Keys stay in the environment.
CREATE TABLE courier_accounts (
    courier    text PRIMARY KEY CONSTRAINT courier_accounts_known CHECK (courier IN ('steadfast', 'pathao', 'carrybee')),
    "on"       boolean NOT NULL DEFAULT true,
    -- Pathao and CarryBee: the shop's store number at the courier (empty: the server's setting)
    store_id   text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES staff_users (id)
);

-- cash on delivery: delivered is when the cash was collected
ALTER TABLE orders ADD COLUMN delivered_at timestamptz;
CREATE INDEX orders_delivered ON orders (delivered_at) WHERE delivered_at IS NOT NULL;
