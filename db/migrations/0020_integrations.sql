-- Meta's Purchase event (Conversions API, spec/05 6.2) goes out through the message queue like an SMS: one row per
-- website order, written with the "order placed" event, sent by the worker outside any transaction, retried, and shown
-- in the send log. `recipient` is `meta`; `body_text` is the event exactly as sent (the phone only as its SHA-256).
-- The existing UNIQUE (outbox_id, channel, recipient) makes it once per order.
ALTER TABLE messages DROP CONSTRAINT messages_channel_known;
ALTER TABLE messages ADD CONSTRAINT messages_channel_known CHECK (channel IN ('sms', 'email', 'telegram', 'meta'));
