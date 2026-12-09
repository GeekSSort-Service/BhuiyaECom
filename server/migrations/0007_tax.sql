-- VAT, GST or sales tax (spec/04 4.10). The shop's own setting lives in `settings` (tax.on, tax.rate_bp, ...).
-- Rates are hundredths of a percent: 15% is 1500.

-- a product taxed differently from the shop: 0 is exempt
CREATE TABLE product_tax_rates (
    product_id uuid PRIMARY KEY REFERENCES products (id),
    rate_bp    integer NOT NULL CONSTRAINT product_tax_rates_rate_known CHECK (rate_bp BETWEEN 0 AND 5000),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- whether the order's tax was inside its prices (then it is not part of the total) or added on top
ALTER TABLE orders ADD COLUMN tax_included boolean NOT NULL DEFAULT true;
ALTER TABLE orders DROP CONSTRAINT orders_total_adds_up;
ALTER TABLE orders ADD CONSTRAINT orders_total_adds_up CHECK (
    total_paisa = subtotal_paisa - discount_paisa + delivery_paisa + CASE WHEN tax_included THEN 0 ELSE tax_paisa END);
