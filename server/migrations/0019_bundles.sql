-- Bundles (spec/04 4.12, spec/08 §2.19): several products sold together at one price.
--
-- A bundle is kept as a rule, never as copied prices: what each of its lines costs is worked out from the parts'
-- regular prices each time it is read (`domain::bundle`), like an automatic sale. A bag holds the marks of the bundle
-- it came from, not a price, so a bundle switched off, changed or deleted is noticed before an order is placed.

CREATE TABLE bundles (
    id              uuid PRIMARY KEY,
    -- one press of "Save" on a new bundle, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT bundles_once UNIQUE,
    title           text NOT NULL CONSTRAINT bundles_title_given CHECK (char_length(title) BETWEEN 2 AND 120),
    -- the website's address for it: /bundles/<handle>
    handle          text NOT NULL CONSTRAINT bundles_handle_shape CHECK (handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    description     text CONSTRAINT bundles_description_short CHECK (char_length(description) <= 1000),
    image           text CONSTRAINT bundles_image_short CHECK (char_length(image) <= 500),
    badge           text CONSTRAINT bundles_badge_short CHECK (char_length(badge) <= 40),
    theme           text NOT NULL DEFAULT 'green'
                    CONSTRAINT bundles_theme_known CHECK (theme IN ('green', 'lime', 'rose', 'sky', 'sun', 'cobalt', 'ink')),
    -- a whole percent off the parts' regular prices, or one price for the whole bundle in whole taka
    deal            text NOT NULL CONSTRAINT bundles_deal_known CHECK (deal IN ('percent', 'fixed_price')),
    percent         integer,
    price_paisa     bigint,
    active          boolean NOT NULL DEFAULT true,
    -- smaller first on the website
    rank            integer NOT NULL DEFAULT 0,
    -- empty: from now on / never ends
    starts_at       timestamptz,
    ends_at         timestamptz,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    -- kept so that the orders that had the bundle still point at it
    deleted_at      timestamptz,
    CONSTRAINT bundles_deal_fits CHECK (
        (deal = 'percent' AND percent BETWEEN 1 AND 90 AND price_paisa IS NULL)
        OR (deal = 'fixed_price' AND percent IS NULL AND price_paisa >= 100 AND price_paisa % 100 = 0)),
    CONSTRAINT bundles_ends_after_start CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);
CREATE UNIQUE INDEX bundles_handle_unique ON bundles (handle) WHERE deleted_at IS NULL;
CREATE INDEX bundles_shown ON bundles (rank, created_at DESC) WHERE deleted_at IS NULL;

-- the parts: 2 to 8 variants, each 1 to 20 pieces (the count is checked by the program)
CREATE TABLE bundle_items (
    bundle_id  uuid NOT NULL REFERENCES bundles (id),
    variant_id uuid NOT NULL REFERENCES variants (id),
    quantity   integer NOT NULL CONSTRAINT bundle_items_quantity_fits CHECK (quantity BETWEEN 1 AND 20),
    position   integer NOT NULL DEFAULT 0,
    PRIMARY KEY (bundle_id, variant_id)
);
CREATE INDEX bundle_items_variant ON bundle_items (variant_id);

-- A bag line may belong to a bundle. Each "add bundle" makes a new group of lines; a variant can then be in the bag on
-- its own and in one or more groups, so "one line per variant" now holds only for lines on their own.
ALTER TABLE cart_items ADD COLUMN bundle_id uuid REFERENCES bundles (id);
ALTER TABLE cart_items ADD COLUMN bundle_group uuid;
ALTER TABLE cart_items ADD CONSTRAINT cart_items_bundle_marks_together CHECK ((bundle_id IS NULL) = (bundle_group IS NULL));
ALTER TABLE cart_items DROP CONSTRAINT cart_items_one_line_per_variant;
CREATE UNIQUE INDEX cart_items_one_line_per_variant ON cart_items (cart_id, variant_id) WHERE bundle_group IS NULL;
ALTER TABLE cart_items ADD CONSTRAINT cart_items_one_line_per_bundle_part UNIQUE (cart_id, bundle_group, variant_id);

-- what an order line was sold as: copied when the order is placed
ALTER TABLE order_items ADD COLUMN bundle_id uuid REFERENCES bundles (id);
ALTER TABLE order_items ADD COLUMN bundle_title text;
ALTER TABLE order_items ADD COLUMN bundle_group uuid;
ALTER TABLE order_items ADD CONSTRAINT order_items_bundle_marks_together
    CHECK ((bundle_id IS NULL) = (bundle_title IS NULL) AND (bundle_id IS NULL) = (bundle_group IS NULL));
