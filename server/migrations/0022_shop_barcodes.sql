-- The shop's own barcodes, made for a product with none the first time its labels are printed (`20…`, 13 digits).
-- The code is also saved as the variant's barcode, so the till finds it; this table keeps which codes the shop made.

CREATE SEQUENCE shop_barcode_numbers MINVALUE 1 MAXVALUE 9999999999 NO CYCLE;

CREATE TABLE shop_barcodes (
    code       text PRIMARY KEY CONSTRAINT shop_barcodes_shape CHECK (code ~ '^20[0-9]{11}$'),
    -- one code per product variant, however many labels are printed at once
    variant_id uuid NOT NULL CONSTRAINT shop_barcodes_one_per_variant UNIQUE REFERENCES variants (id),
    staff_id   uuid NOT NULL REFERENCES staff_users (id),
    created_at timestamptz NOT NULL DEFAULT now()
);
