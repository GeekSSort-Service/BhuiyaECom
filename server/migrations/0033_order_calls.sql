-- Calls to confirm an order that did not settle it. The order stays pending; the desk shows who still needs ringing.
CREATE TABLE order_calls (
    id         uuid PRIMARY KEY,
    order_id   uuid NOT NULL REFERENCES orders (id),
    -- one press of a button, so a repeat is one call
    request_id uuid NOT NULL UNIQUE,
    outcome    text NOT NULL CHECK (outcome IN ('no_answer', 'call_later')),
    note       text NOT NULL DEFAULT '',
    staff_id   uuid NOT NULL REFERENCES staff_users (id),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_calls_order ON order_calls (order_id, created_at);
