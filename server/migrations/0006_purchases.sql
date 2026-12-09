-- Stock bought from suppliers. The supplier is the name as typed (the old shop kept no supplier list; DATABASE.md's
-- `suppliers` table can be added when one is wanted).

CREATE TABLE purchases (
    id              uuid PRIMARY KEY,
    -- one press of Save, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT purchases_once UNIQUE,
    supplier        text NOT NULL CONSTRAINT purchases_supplier_named CHECK (char_length(supplier) BETWEEN 1 AND 120),
    -- the Dhaka day the goods arrived
    bought_on       date NOT NULL,
    invoice_no      text CONSTRAINT purchases_invoice_short CHECK (char_length(invoice_no) <= 60),
    note            text CONSTRAINT purchases_note_short CHECK (char_length(note) <= 200),
    -- whole taka
    total_paisa     bigint NOT NULL CONSTRAINT purchases_total_whole_taka CHECK (total_paisa >= 0 AND total_paisa % 100 = 0),
    paid_paisa      bigint NOT NULL CONSTRAINT purchases_paid_whole_taka CHECK (paid_paisa >= 0 AND paid_paisa % 100 = 0),
    -- the supplier's VAT, already inside the total
    tax_paisa       bigint NOT NULL DEFAULT 0,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    CONSTRAINT purchases_paid_within_total CHECK (paid_paisa <= total_paisa),
    CONSTRAINT purchases_tax_within_total CHECK (tax_paisa >= 0 AND tax_paisa <= total_paisa)
);
CREATE INDEX purchases_by_day ON purchases (bought_on DESC, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX purchases_open ON purchases (lower(supplier), bought_on) WHERE deleted_at IS NULL AND total_paisa > paid_paisa;

CREATE TABLE purchase_items (
    id          uuid PRIMARY KEY,
    purchase_id uuid NOT NULL REFERENCES purchases (id),
    variant_id  uuid NOT NULL REFERENCES variants (id),
    title       text NOT NULL,
    quantity    integer NOT NULL CONSTRAINT purchase_items_quantity_positive CHECK (quantity > 0),
    cost_paisa  bigint NOT NULL CONSTRAINT purchase_items_cost_not_negative CHECK (cost_paisa >= 0),
    -- the month printed on these packs
    expiry      text CONSTRAINT purchase_items_expiry_is_a_month CHECK (expiry ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    position    integer NOT NULL
);
CREATE INDEX purchase_items_purchase ON purchase_items (purchase_id, position);
CREATE INDEX purchase_items_variant ON purchase_items (variant_id);

CREATE TABLE supplier_payments (
    id              uuid PRIMARY KEY,
    idempotency_key uuid NOT NULL CONSTRAINT supplier_payments_once UNIQUE,
    supplier        text NOT NULL,
    amount_paisa    bigint NOT NULL CONSTRAINT supplier_payments_amount_positive CHECK (amount_paisa > 0),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER supplier_payments_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON supplier_payments
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_reason_known;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_reason_known
    CHECK (reason IN ('count', 'order', 'release', 'deliver', 'return', 'writeoff', 'writeoff_undo',
                      'purchase', 'purchase_removed'));

-- when the expiry month was last typed by hand: deliveries before it stop counting as separate batches
ALTER TABLE products ADD COLUMN expiry_set_at timestamptz;
