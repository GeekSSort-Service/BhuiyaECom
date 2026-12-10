-- Phone numbers are stored in E.164 (+675XXXXXXXX for Papua New Guinea), not as Bangladeshi 01XXXXXXXXX.
-- The country's own rule (8 digits starting with 7) lives in the server (domain/phone.rs), so the database only checks the shape:
-- a plus, a non-zero first digit, 7 to 15 digits in all.
-- Numbers already stored as 01... (a database that held Bangladesh test data) become +880..., so nothing is lost or left refused.

ALTER TABLE orders             DROP CONSTRAINT orders_phone_is_a_mobile;
ALTER TABLE reviews            DROP CONSTRAINT reviews_phone_is_a_mobile;
ALTER TABLE support_tickets    DROP CONSTRAINT support_tickets_phone_is_a_mobile;
ALTER TABLE discount_codes     DROP CONSTRAINT discount_codes_loyalty_phone_is_a_mobile;
ALTER TABLE loyalty_balances   DROP CONSTRAINT loyalty_balances_phone_is_a_mobile;
ALTER TABLE loyalty_entries    DROP CONSTRAINT loyalty_entries_phone_is_a_mobile;
ALTER TABLE counter_sales      DROP CONSTRAINT counter_sales_phone_is_a_mobile;
ALTER TABLE crm_contacts       DROP CONSTRAINT crm_contacts_phone_is_a_mobile;
ALTER TABLE stock_waits        DROP CONSTRAINT stock_waits_phone_is_a_mobile;

-- some of these tables refuse any change to a row (history), so their triggers are off for this one rewrite and back on right after
ALTER TABLE orders DISABLE TRIGGER USER;
ALTER TABLE reviews DISABLE TRIGGER USER;
ALTER TABLE support_tickets DISABLE TRIGGER USER;
ALTER TABLE discount_codes DISABLE TRIGGER USER;
ALTER TABLE loyalty_balances DISABLE TRIGGER USER;
ALTER TABLE loyalty_entries DISABLE TRIGGER USER;
ALTER TABLE counter_sales DISABLE TRIGGER USER;
ALTER TABLE crm_contacts DISABLE TRIGGER USER;
ALTER TABLE stock_waits DISABLE TRIGGER USER;

UPDATE orders           SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE reviews          SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE support_tickets  SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE discount_codes   SET loyalty_phone = '+880' || substr(loyalty_phone, 2) WHERE loyalty_phone ~ '^01';
UPDATE loyalty_balances SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE loyalty_entries  SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE counter_sales    SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE crm_contacts     SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';
UPDATE stock_waits      SET phone = '+880' || substr(phone, 2)         WHERE phone ~ '^01';

ALTER TABLE orders ENABLE TRIGGER USER;
ALTER TABLE reviews ENABLE TRIGGER USER;
ALTER TABLE support_tickets ENABLE TRIGGER USER;
ALTER TABLE discount_codes ENABLE TRIGGER USER;
ALTER TABLE loyalty_balances ENABLE TRIGGER USER;
ALTER TABLE loyalty_entries ENABLE TRIGGER USER;
ALTER TABLE counter_sales ENABLE TRIGGER USER;
ALTER TABLE crm_contacts ENABLE TRIGGER USER;
ALTER TABLE stock_waits ENABLE TRIGGER USER;

ALTER TABLE orders           ADD CONSTRAINT orders_phone_is_e164           CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE reviews          ADD CONSTRAINT reviews_phone_is_e164          CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE support_tickets  ADD CONSTRAINT support_tickets_phone_is_e164  CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE discount_codes   ADD CONSTRAINT discount_codes_loyalty_phone_is_e164 CHECK (loyalty_phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE loyalty_balances ADD CONSTRAINT loyalty_balances_phone_is_e164 CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE loyalty_entries  ADD CONSTRAINT loyalty_entries_phone_is_e164  CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE counter_sales    ADD CONSTRAINT counter_sales_phone_is_e164    CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE crm_contacts     ADD CONSTRAINT crm_contacts_phone_is_e164     CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE stock_waits      ADD CONSTRAINT stock_waits_phone_is_e164      CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');
