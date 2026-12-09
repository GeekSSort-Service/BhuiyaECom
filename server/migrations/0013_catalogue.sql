-- Category pictures and order, a product's page details, and product imports (spec/04 4.11, spec/07 2.5, spec/08
-- §2.13, §2.21, §3.3, §3.4, §4.8).

-- Two pictures a category may have: the small one on the home page and the big one in the home banner. Paths of
-- pictures uploaded to this shop (`/static/...`), never outside addresses.
ALTER TABLE categories ADD COLUMN image text;
ALTER TABLE categories ADD COLUMN hero_image text;

-- What the product page says besides the description (benefits, how to use, questions, videos...). Kept as one
-- object; the server checks its shape before saving.
ALTER TABLE products ADD COLUMN page_details jsonb NOT NULL DEFAULT '{}'
    CONSTRAINT products_page_details_object CHECK (jsonb_typeof(page_details) = 'object');
-- A prescription medicine: the website may show it but not sell it online.
ALTER TABLE products ADD COLUMN restricted boolean NOT NULL DEFAULT false;
-- Picture addresses from an imported file on another website. Not fetched yet (that is a call to an outside server)
-- and never shown: only pictures uploaded to this shop are.
ALTER TABLE products ADD COLUMN pictures_to_fetch text[] NOT NULL DEFAULT '{}';

-- One uploaded file: checked (the preview) and then, once, imported.
CREATE TABLE product_imports (
    id              uuid PRIMARY KEY,
    -- one press of "Check the file", however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT product_imports_once UNIQUE,
    file_name       text NOT NULL CONSTRAINT product_imports_file_name_short CHECK (char_length(file_name) <= 200),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    status          text NOT NULL DEFAULT 'checked'
                    CONSTRAINT product_imports_status_known CHECK (status IN ('checked', 'imported')),
    -- the products read from the file, as the preview showed them
    plan            jsonb NOT NULL,
    total           integer NOT NULL CONSTRAINT product_imports_total_not_negative CHECK (total >= 0),
    -- filled in when imported
    created         integer,
    skipped         integer,
    failed          jsonb,
    published       boolean,
    imported_by     uuid REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    imported_at     timestamptz,
    CONSTRAINT product_imports_result_complete CHECK (
        (status = 'checked' AND created IS NULL AND imported_at IS NULL)
        OR (status = 'imported' AND created IS NOT NULL AND skipped IS NOT NULL AND failed IS NOT NULL
            AND published IS NOT NULL AND imported_at IS NOT NULL))
);
CREATE INDEX product_imports_newest ON product_imports (created_at DESC, id DESC);

-- which import made a product, so the result can list them
ALTER TABLE products ADD COLUMN import_id uuid REFERENCES product_imports (id);
CREATE INDEX products_by_import ON products (import_id) WHERE import_id IS NOT NULL;
