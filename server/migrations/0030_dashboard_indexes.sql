-- The dashboard's daily figures add up every order of the last half year (their day, their total, the pieces on them).
-- With these two indexes the database reads those figures from the indexes alone, not by opening each order and each
-- line of it: at 300,000 orders that is about 160 ms where it was about 700 ms. Each index holds exactly what that
-- query reads, see `DAILY` in src/db/dashboard.rs.
-- (`id` is in it because each order's lines are looked up by it)
CREATE INDEX orders_calendar ON orders (created_at, status) INCLUDE (total_paisa, id);
CREATE INDEX order_items_pieces ON order_items (order_id) INCLUDE (quantity);
