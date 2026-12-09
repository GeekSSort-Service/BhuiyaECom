-- Orders found by mobile number: the order desk filtered by a phone, and the "earlier orders" figures beside each order
-- (they join an order to the earlier orders of the same phone). Without this, both read every order in the shop, and
-- take longer with every order placed. `number` second, so the earlier orders (`number <` this one) are in the index too.
CREATE INDEX orders_by_phone ON orders (phone, number);
