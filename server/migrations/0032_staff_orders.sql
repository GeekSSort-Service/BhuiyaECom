-- Orders the shop types in itself, taken on Messenger, WhatsApp or the phone. The website's own stay 'web' or 'app'.
ALTER TABLE carts DROP CONSTRAINT carts_source_known;
ALTER TABLE carts ADD CONSTRAINT carts_source_known
    CHECK (source IN ('web', 'app', 'messenger', 'whatsapp', 'phone', 'other'));
ALTER TABLE orders DROP CONSTRAINT orders_source_known;
ALTER TABLE orders ADD CONSTRAINT orders_source_known
    CHECK (source IN ('web', 'app', 'messenger', 'whatsapp', 'phone', 'other'));
