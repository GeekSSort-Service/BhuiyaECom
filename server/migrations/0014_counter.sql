-- The till (spec/03): sales over the counter, returns, credit (dues) and collecting it, held sales, closing the day.
-- A counter sale is not a website order: it has no cart, no address and no delivery, so it has its own tables.
-- Money is whole paisa. The shop rules (cashier discount limit, owner's phone) are rows in `settings` (`rules.*`).

-- one per press of "Close the day"; the sales, returns and dues collected in cash that it counted point at it
CREATE TABLE counter_closings (
    id                   uuid PRIMARY KEY,
    idempotency_key      uuid NOT NULL CONSTRAINT counter_closings_once UNIQUE,
    -- the Dhaka day it was closed on
    day                  date NOT NULL,
    -- left in the drawer by the closing before
    opening_paisa        bigint NOT NULL,
    -- how many sales had a cash part
    sales                integer NOT NULL,
    cash_sales_paisa     bigint NOT NULL,
    cash_collected_paisa bigint NOT NULL,
    cash_refunds_paisa   bigint NOT NULL,
    -- whole taka
    expected_paisa       bigint NOT NULL,
    counted_paisa        bigint NOT NULL,
    difference_paisa     bigint NOT NULL,
    carried_paisa        bigint NOT NULL,
    note                 text CONSTRAINT counter_closings_note_short CHECK (char_length(note) <= 200),
    closed_by            uuid NOT NULL REFERENCES staff_users (id),
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT counter_closings_whole_taka CHECK (
        counted_paisa >= 0 AND counted_paisa % 100 = 0 AND carried_paisa >= 0 AND carried_paisa % 100 = 0
        AND expected_paisa % 100 = 0),
    CONSTRAINT counter_closings_carried_within_counted CHECK (carried_paisa <= counted_paisa),
    CONSTRAINT counter_closings_difference_adds_up CHECK (difference_paisa = counted_paisa - expected_paisa)
);
CREATE INDEX counter_closings_newest ON counter_closings (created_at DESC, id DESC);

CREATE TABLE counter_sales (
    id              uuid PRIMARY KEY,
    -- the receipt says KC-<number>
    number          bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT counter_sales_number_unique UNIQUE,
    -- one press of "Confirm payment", however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT counter_sales_once UNIQUE,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    phone           text CONSTRAINT counter_sales_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    name            text CONSTRAINT counter_sales_name_short CHECK (char_length(name) BETWEEN 1 AND 80),
    items_paisa     bigint NOT NULL,
    discount_paisa  bigint NOT NULL,
    tax_paisa       bigint NOT NULL,
    tax_included    boolean NOT NULL,
    total_paisa     bigint NOT NULL,
    -- the method chosen first; `*_paisa` below say how the total was really paid
    payment         text NOT NULL CONSTRAINT counter_sales_payment_known CHECK (payment IN ('cash', 'bkash', 'card', 'due')),
    cash_paisa      bigint NOT NULL DEFAULT 0,
    bkash_paisa     bigint NOT NULL DEFAULT 0,
    card_paisa      bigint NOT NULL DEFAULT 0,
    -- sold on credit
    due_paisa       bigint NOT NULL DEFAULT 0,
    -- one bKash payment pays for one sale, ever
    bkash_trx       text CONSTRAINT counter_sales_bkash_trx_unique UNIQUE
                    CONSTRAINT counter_sales_bkash_trx_shape CHECK (bkash_trx ~ '^[A-Z0-9]{8,12}$'),
    -- the cash handed over, when it was typed: for the change on the receipt
    received_paisa  bigint,
    closing_id      uuid REFERENCES counter_closings (id) DEFERRABLE INITIALLY DEFERRED,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT counter_sales_amounts_not_negative CHECK (
        items_paisa >= 0 AND discount_paisa >= 0 AND tax_paisa >= 0 AND total_paisa >= 0 AND cash_paisa >= 0
        AND bkash_paisa >= 0 AND card_paisa >= 0 AND due_paisa >= 0 AND received_paisa >= 0 IS NOT FALSE),
    CONSTRAINT counter_sales_discount_within_items CHECK (discount_paisa <= items_paisa),
    CONSTRAINT counter_sales_total_adds_up CHECK (
        total_paisa = items_paisa - discount_paisa + CASE WHEN tax_included THEN 0 ELSE tax_paisa END),
    CONSTRAINT counter_sales_parts_add_up CHECK (cash_paisa + bkash_paisa + card_paisa + due_paisa = total_paisa),
    CONSTRAINT counter_sales_credit_has_a_phone CHECK (due_paisa = 0 OR phone IS NOT NULL),
    CONSTRAINT counter_sales_bkash_has_its_id CHECK ((bkash_paisa > 0) = (bkash_trx IS NOT NULL))
);
CREATE INDEX counter_sales_newest ON counter_sales (created_at DESC, id DESC);
CREATE INDEX counter_sales_phone ON counter_sales (phone, created_at) WHERE phone IS NOT NULL;
CREATE INDEX counter_sales_open_drawer ON counter_sales (created_at) WHERE closing_id IS NULL;

CREATE TABLE counter_sale_items (
    id               uuid PRIMARY KEY,
    sale_id          uuid NOT NULL REFERENCES counter_sales (id),
    variant_id       uuid NOT NULL REFERENCES variants (id),
    product_id       uuid NOT NULL REFERENCES products (id),
    title            text NOT NULL,
    variant_title    text NOT NULL,
    sku              text,
    thumbnail        text,
    quantity         integer NOT NULL CONSTRAINT counter_sale_items_quantity_positive CHECK (quantity > 0),
    -- pieces that really left the shelf: zero for a product that is not counted
    from_shelf       integer NOT NULL,
    -- pieces brought back since
    returned         integer NOT NULL DEFAULT 0,
    unit_price_paisa bigint NOT NULL,
    -- this line's share of every discount, before tax
    discount_paisa   bigint NOT NULL DEFAULT 0,
    tax_paisa        bigint NOT NULL DEFAULT 0,
    unit_cost_paisa  bigint,
    position         integer NOT NULL,
    CONSTRAINT counter_sale_items_shelf_within_quantity CHECK (from_shelf IN (0, quantity)),
    CONSTRAINT counter_sale_items_returned_within_quantity CHECK (returned BETWEEN 0 AND quantity),
    CONSTRAINT counter_sale_items_amounts_not_negative CHECK (
        unit_price_paisa >= 0 AND discount_paisa >= 0 AND tax_paisa >= 0 AND unit_cost_paisa >= 0 IS NOT FALSE)
);
CREATE INDEX counter_sale_items_sale ON counter_sale_items (sale_id, position);
CREATE INDEX counter_sale_items_variant ON counter_sale_items (variant_id);

CREATE TABLE counter_returns (
    id              uuid PRIMARY KEY,
    idempotency_key uuid NOT NULL CONSTRAINT counter_returns_once UNIQUE,
    sale_id         uuid NOT NULL REFERENCES counter_sales (id),
    -- what went back to the customer, or came off what they owe (`due`)
    amount_paisa    bigint NOT NULL CONSTRAINT counter_returns_amount_not_negative CHECK (amount_paisa >= 0),
    -- how the money part went back; `due` when all of it came off what was owed
    refund_by       text NOT NULL CONSTRAINT counter_returns_refund_by_known CHECK (refund_by IN ('cash', 'bkash', 'card', 'due')),
    -- the part of `amount_paisa` taken off what the customer owed; the rest went back as money
    off_due_paisa   bigint NOT NULL DEFAULT 0,
    note            text CONSTRAINT counter_returns_note_short CHECK (char_length(note) <= 200),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    closing_id      uuid REFERENCES counter_closings (id) DEFERRABLE INITIALLY DEFERRED,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT counter_returns_off_due_within_amount CHECK (off_due_paisa BETWEEN 0 AND amount_paisa),
    CONSTRAINT counter_returns_due_is_all_off_due CHECK (refund_by <> 'due' OR off_due_paisa = amount_paisa)
);
CREATE INDEX counter_returns_sale ON counter_returns (sale_id);
CREATE INDEX counter_returns_newest ON counter_returns (created_at DESC);

CREATE TABLE counter_return_items (
    id           uuid PRIMARY KEY,
    return_id    uuid NOT NULL REFERENCES counter_returns (id),
    sale_item_id uuid NOT NULL REFERENCES counter_sale_items (id),
    quantity     integer NOT NULL CONSTRAINT counter_return_items_quantity_positive CHECK (quantity > 0),
    -- given back for these pieces, and the tax inside that
    refund_paisa bigint NOT NULL,
    tax_paisa    bigint NOT NULL,
    -- pieces put back on the shelf
    to_shelf     integer NOT NULL,
    CONSTRAINT counter_return_items_amounts CHECK (refund_paisa >= 0 AND tax_paisa BETWEEN 0 AND refund_paisa),
    CONSTRAINT counter_return_items_shelf_within_quantity CHECK (to_shelf BETWEEN 0 AND quantity)
);
CREATE INDEX counter_return_items_item ON counter_return_items (sale_item_id);

-- money collected from a customer who bought on credit; shared over their sales, oldest first
CREATE TABLE counter_due_payments (
    id              uuid PRIMARY KEY,
    idempotency_key uuid NOT NULL CONSTRAINT counter_due_payments_once UNIQUE,
    phone           text NOT NULL,
    amount_paisa    bigint NOT NULL CONSTRAINT counter_due_payments_amount_positive CHECK (amount_paisa > 0),
    method          text NOT NULL CONSTRAINT counter_due_payments_method_known CHECK (method IN ('cash', 'bkash', 'card')),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    closing_id      uuid REFERENCES counter_closings (id) DEFERRABLE INITIALLY DEFERRED,
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX counter_due_payments_newest ON counter_due_payments (created_at DESC);

CREATE TABLE counter_due_parts (
    payment_id   uuid NOT NULL REFERENCES counter_due_payments (id),
    sale_id      uuid NOT NULL REFERENCES counter_sales (id),
    amount_paisa bigint NOT NULL CONSTRAINT counter_due_parts_amount_positive CHECK (amount_paisa > 0),
    PRIMARY KEY (payment_id, sale_id)
);
CREATE INDEX counter_due_parts_sale ON counter_due_parts (sale_id);

-- money is only ever added to: a mistake is put right by a return or a correction, never by changing these
CREATE TRIGGER counter_returns_append_only BEFORE DELETE OR TRUNCATE ON counter_returns
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
CREATE TRIGGER counter_return_items_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON counter_return_items
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
CREATE TRIGGER counter_due_payments_append_only BEFORE DELETE OR TRUNCATE ON counter_due_payments
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
CREATE TRIGGER counter_due_parts_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON counter_due_parts
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();

-- a sale parked while the next customer is served; shared by every till, holds no stock
CREATE TABLE counter_held (
    id         uuid PRIMARY KEY,
    -- [{ variant_id, quantity }], as the till sent it
    lines      jsonb NOT NULL,
    phone      text NOT NULL DEFAULT '' CONSTRAINT counter_held_phone_short CHECK (char_length(phone) <= 20),
    discount   text NOT NULL DEFAULT '' CONSTRAINT counter_held_discount_short CHECK (char_length(discount) <= 10),
    created_by uuid NOT NULL REFERENCES staff_users (id),
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE stock_movements ADD COLUMN counter_sale_id uuid REFERENCES counter_sales (id);
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_reason_known;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_reason_known
    CHECK (reason IN ('count', 'order', 'release', 'deliver', 'return', 'writeoff', 'writeoff_undo',
                      'purchase', 'purchase_removed', 'counter_sale', 'counter_return'));
