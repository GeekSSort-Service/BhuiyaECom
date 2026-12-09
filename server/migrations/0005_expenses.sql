-- Running costs. Not what is paid for products: that is a purchase.
CREATE TABLE expenses (
    id              uuid PRIMARY KEY,
    -- one press of Save, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT expenses_once UNIQUE,
    -- the Dhaka day it was paid
    spent_on        date NOT NULL,
    category        text NOT NULL CONSTRAINT expenses_category_known CHECK (category IN
                    ('rent', 'salaries', 'ads', 'courier', 'packaging', 'utilities', 'payment_fees',
                     'stock_purchase_other', 'other')),
    -- whole taka, as the old admin took it
    amount_paisa    bigint NOT NULL CONSTRAINT expenses_whole_taka
                    CHECK (amount_paisa > 0 AND amount_paisa <= 10000000000 AND amount_paisa % 100 = 0),
    note            text CONSTRAINT expenses_note_short CHECK (char_length(note) <= 200),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz
);
CREATE INDEX expenses_by_day ON expenses (spent_on DESC, created_at DESC) WHERE deleted_at IS NULL;
