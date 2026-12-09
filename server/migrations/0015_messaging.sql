-- Messages to customers and the owner (SMS, e-mail, Telegram), the owner's wording for them, and reminders (CRM).

-- An outbox row is an event ("an order was placed"). The worker turns it into the messages below, in one transaction,
-- and marks it done. A kind nobody writes messages for is marked done with the reason.
ALTER TABLE outbox ADD COLUMN failed_at timestamptz;
-- something that can be pressed twice (a test message, a reminder) carries the key of the press
ALTER TABLE outbox ADD COLUMN idempotency_key uuid CONSTRAINT outbox_once UNIQUE;

-- one message to one recipient on one channel: also the send log
CREATE TABLE messages (
    id           uuid PRIMARY KEY,
    outbox_id    uuid NOT NULL REFERENCES outbox (id),
    -- which wording: `sms.order_placed`, `email.order_placed`, `telegram.order_placed`
    template     text NOT NULL,
    channel      text NOT NULL CONSTRAINT messages_channel_known CHECK (channel IN ('sms', 'email', 'telegram')),
    -- `01XXXXXXXXX`, an e-mail address, or `owner` for Telegram
    recipient    text NOT NULL,
    subject      text NOT NULL DEFAULT '',
    body_text    text NOT NULL,
    body_html    text,
    -- waiting → sent | not_connected (nothing was called: the keys are not set) | failed (gave up)
    status       text NOT NULL DEFAULT 'waiting'
                 CONSTRAINT messages_status_known CHECK (status IN ('waiting', 'sent', 'not_connected', 'failed')),
    attempts     integer NOT NULL DEFAULT 0,
    run_at       timestamptz NOT NULL DEFAULT now(),
    -- a worker that took the message holds it until then; longer than the longest timeout
    locked_until timestamptz,
    last_error   text,
    -- `bulksmsbd`, `alpha`, `resend`, `telegram`, `placeholder`
    sent_via     text,
    -- the provider's id for it
    provider_id  text,
    sent_at      timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now(),
    -- an event never gives one recipient the same message twice, however often it is looked at
    CONSTRAINT messages_once UNIQUE (outbox_id, channel, recipient)
);
CREATE INDEX messages_waiting ON messages (run_at) WHERE status = 'waiting';
CREATE INDEX messages_newest ON messages (created_at DESC);

-- the owner's wording; no row = the standard wording in the program
CREATE TABLE message_templates (
    key        text PRIMARY KEY,
    subject    text NOT NULL DEFAULT '' CONSTRAINT message_templates_subject_short CHECK (char_length(subject) <= 200),
    body       text NOT NULL CONSTRAINT message_templates_body_length CHECK (char_length(body) BETWEEN 1 AND 5000),
    enabled    boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES staff_users (id)
);

-- how many days one piece of a product lasts (spec/06 M3 `kc_refill_days`); no row = not set
CREATE TABLE product_lasts (
    product_id uuid PRIMARY KEY REFERENCES products (id),
    days       integer NOT NULL CONSTRAINT product_lasts_days_range CHECK (days BETWEEN 1 AND 730),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES staff_users (id)
);

-- what was said to a customer, and when to call again (spec/06 2.2 `kc_contact`); only ever added to
CREATE TABLE crm_contacts (
    id              uuid PRIMARY KEY,
    -- one press of a button
    idempotency_key uuid CONSTRAINT crm_contacts_once UNIQUE,
    phone           text NOT NULL CONSTRAINT crm_contacts_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    product_id      uuid REFERENCES products (id),
    order_id        uuid REFERENCES orders (id),
    how             text NOT NULL CONSTRAINT crm_contacts_how_known
                    CHECK (how IN ('sms', 'whatsapp', 'call', 'note', 'stop', 'resume', 'followup')),
    note            text CONSTRAINT crm_contacts_note_length CHECK (char_length(note) BETWEEN 1 AND 500),
    due_on          date,
    -- NULL: the daily automatic reminder
    staff_id        uuid REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT crm_contacts_line CHECK ((how IN ('sms', 'whatsapp', 'call')) = (product_id IS NOT NULL AND order_id IS NOT NULL)),
    CONSTRAINT crm_contacts_due_only_on_followup CHECK (due_on IS NULL OR how = 'followup'),
    CONSTRAINT crm_contacts_note_needed CHECK (how <> 'note' OR note IS NOT NULL)
);
CREATE INDEX crm_contacts_phone ON crm_contacts (phone, created_at);
-- the daily job reminds one line once (two runs at the same moment cannot both write it)
CREATE UNIQUE INDEX crm_contacts_auto_once ON crm_contacts (phone, product_id, order_id) WHERE staff_id IS NULL;
CREATE TRIGGER crm_contacts_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON crm_contacts
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
