-- Loyalty points spent at the till (spec/03 3.6-3.8, spec/06 L4-L6). A counter sale can spend the customer's points
-- in the same transaction: they come off the bill like a discount, but they are not a discount the cashier gave.

-- How many points the sale spent and what they took off. `discount_paisa` already holds them, so the totals still
-- add up; these say which part of it was points.
ALTER TABLE counter_sales
    ADD COLUMN points_used  bigint NOT NULL DEFAULT 0 CONSTRAINT counter_sales_points_not_negative CHECK (points_used >= 0),
    ADD COLUMN points_paisa bigint NOT NULL DEFAULT 0 CONSTRAINT counter_sales_points_paisa_not_negative CHECK (points_paisa >= 0),
    ADD CONSTRAINT counter_sales_points_within_discount CHECK (points_paisa <= discount_paisa),
    ADD CONSTRAINT counter_sales_points_need_a_phone CHECK (points_used = 0 OR phone IS NOT NULL),
    ADD CONSTRAINT counter_sales_points_both_or_none CHECK ((points_used = 0) = (points_paisa = 0));

-- A redeem at the till names its sale instead of a voucher code. A sale spends points once.
ALTER TABLE loyalty_entries
    ADD COLUMN counter_sale_id uuid REFERENCES counter_sales (id)
        CONSTRAINT loyalty_entries_one_per_sale UNIQUE;
ALTER TABLE loyalty_entries DROP CONSTRAINT loyalty_entries_redeem_has_code;
ALTER TABLE loyalty_entries ADD CONSTRAINT loyalty_entries_redeem_has_code CHECK (
    kind <> 'redeem' OR ((code_id IS NOT NULL OR counter_sale_id IS NOT NULL) AND points < 0 AND value_paisa > 0));
