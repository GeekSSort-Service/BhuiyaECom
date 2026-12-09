-- Searching the order desk for words (a buyer's name or address, a product on the order) looked at every order, one by
-- one, so it took longer with every order placed. These indexes cut a word into three-letter pieces (`pg_trgm`), so the
-- database can go straight to the orders that have them. The text indexed is exactly the text searched: see
-- `matching!` in src/db/order.rs. A search of one or two letters is too short for this and still reads every order.
--
-- `pg_trgm` is an extension that ships with PostgreSQL and is allowed to the owner of the database.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX orders_words ON orders
    USING gin ((lower(first_name || ' ' || last_name || ' ' || address || ' ' || area || ' ' || district)) gin_trgm_ops);

CREATE INDEX order_items_words ON order_items
    USING gin ((lower(title || ' ' || variant_title)) gin_trgm_ops);
