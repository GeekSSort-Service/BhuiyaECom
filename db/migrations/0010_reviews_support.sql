-- Buyers' reviews of products, and messages from the website's contact form (spec/06 2.5, 2.6, rules T and V).

-- A review is written on the website and waits for the owner: nothing appears on the website until it is published.
-- Its words, rating and photos are never changed by staff; only its status and the shop's public reply.
CREATE TABLE reviews (
    id         uuid PRIMARY KEY,
    product_id uuid NOT NULL REFERENCES products (id),
    -- 01XXXXXXXXX; never shown on the website
    phone      text NOT NULL CONSTRAINT reviews_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    name       text NOT NULL CONSTRAINT reviews_name_length CHECK (char_length(name) BETWEEN 2 AND 60),
    rating     integer NOT NULL CONSTRAINT reviews_rating_known CHECK (rating BETWEEN 1 AND 5),
    title      text CONSTRAINT reviews_title_short CHECK (char_length(title) <= 120),
    body       text NOT NULL CONSTRAINT reviews_body_length CHECK (char_length(body) BETWEEN 10 AND 2000),
    -- paths of pictures uploaded to this server, `/static/<name>`
    images     text[] NOT NULL DEFAULT '{}' CONSTRAINT reviews_images_few CHECK (cardinality(images) <= 4),
    helpful    integer NOT NULL DEFAULT 0 CONSTRAINT reviews_helpful_not_negative CHECK (helpful >= 0),
    -- a review proven to come from an order; the website has no way to prove it yet
    verified   boolean NOT NULL DEFAULT false,
    status     text NOT NULL DEFAULT 'pending' CONSTRAINT reviews_status_known CHECK (
               status IN ('pending', 'published', 'hidden')),
    reply      text CONSTRAINT reviews_reply_short CHECK (char_length(reply) BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    -- one review of a product per phone: a second press of Send, or a second try, finds the first
    CONSTRAINT reviews_one_per_phone UNIQUE (product_id, phone)
);
CREATE INDEX reviews_of_product ON reviews (product_id, created_at DESC) WHERE status = 'published';
CREATE INDEX reviews_newest ON reviews (status, created_at DESC, id);

-- who found a review helpful: one vote per review per address
CREATE TABLE review_votes (
    review_id  uuid NOT NULL REFERENCES reviews (id),
    voter      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (review_id, voter)
);

CREATE TABLE support_tickets (
    id           uuid PRIMARY KEY,
    -- what the customer is told: T-<Dhaka yymmdd>-<4 hex>
    number       text NOT NULL CONSTRAINT support_tickets_number_unique UNIQUE
                 CONSTRAINT support_tickets_number_shape CHECK (number ~ '^T-[0-9]{6}-[0-9A-F]{4}$'),
    name         text NOT NULL CONSTRAINT support_tickets_name_length CHECK (char_length(name) BETWEEN 2 AND 80),
    phone        text NOT NULL CONSTRAINT support_tickets_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    email        text CONSTRAINT support_tickets_email_short CHECK (char_length(email) BETWEEN 3 AND 120),
    order_number text CONSTRAINT support_tickets_order_short CHECK (char_length(order_number) BETWEEN 1 AND 30),
    topic        text NOT NULL DEFAULT 'other' CONSTRAINT support_tickets_topic_known CHECK (
                 topic IN ('order', 'delivery', 'product', 'refund', 'other')),
    message      text NOT NULL CONSTRAINT support_tickets_message_length CHECK (
                 char_length(message) BETWEEN 10 AND 3000),
    status       text NOT NULL DEFAULT 'open' CONSTRAINT support_tickets_status_known CHECK (
                 status IN ('open', 'resolved')),
    -- the reply promised by: 72 hours after it came
    due_at       timestamptz NOT NULL,
    resolved_at  timestamptz,
    -- only staff see it
    staff_note   text CONSTRAINT support_tickets_note_short CHECK (char_length(staff_note) BETWEEN 1 AND 3000),
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT support_tickets_resolved_when CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))
);
CREATE INDEX support_tickets_waiting ON support_tickets (status, due_at, id);
-- the same message sent twice while the first is open is one ticket
CREATE UNIQUE INDEX support_tickets_once ON support_tickets (phone, md5(message)) WHERE status = 'open';

-- what the shop answered; sent later through the outbox
CREATE TABLE support_replies (
    id              uuid PRIMARY KEY,
    -- one press of Send, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT support_replies_once UNIQUE,
    ticket_id       uuid NOT NULL REFERENCES support_tickets (id),
    channel         text NOT NULL CONSTRAINT support_replies_channel_known CHECK (channel IN ('sms', 'email')),
    message         text NOT NULL CONSTRAINT support_replies_message_length CHECK (
                    char_length(message) BETWEEN 1 AND 1000),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX support_replies_ticket ON support_replies (ticket_id, created_at);
CREATE TRIGGER support_replies_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON support_replies
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
