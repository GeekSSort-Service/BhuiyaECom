-- Phase 1 tables (DATABASE.md). Every rule the database holds has a name, so a refusal says which rule it was.
-- Money is whole paisa (bigint). Times are timestamptz. Ids are made by the program (UUIDv7).
-- Once this has run on a real database it is never edited: a change is a new migration file.

CREATE TABLE staff_users (
    id            uuid PRIMARY KEY,
    email         text NOT NULL CONSTRAINT staff_users_email_unique UNIQUE
                  CONSTRAINT staff_users_email_lower_case CHECK (email = lower(email)),
    name          text NOT NULL,
    password_hash text NOT NULL,
    role          text NOT NULL CONSTRAINT staff_users_role_known CHECK (role IN ('owner', 'cashier')),
    disabled_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES staff_users (id),
    -- the token itself is never stored
    token_hash bytea NOT NULL CONSTRAINT sessions_token_hash_unique UNIQUE,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE categories (
    id          uuid PRIMARY KEY,
    parent_id   uuid REFERENCES categories (id),
    name        text NOT NULL,
    handle      text NOT NULL CONSTRAINT categories_handle_unique UNIQUE,
    description text NOT NULL DEFAULT '',
    position    integer NOT NULL DEFAULT 0,
    active      boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- one level: a category that has a parent is nobody's parent
CREATE FUNCTION categories_check_one_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- two changes at once could each look fine alone
    PERFORM pg_advisory_xact_lock(hashtext('categories_one_level'));
    IF NEW.parent_id IS NOT NULL AND (
        NEW.parent_id = NEW.id
        OR EXISTS (SELECT 1 FROM categories WHERE id = NEW.parent_id AND parent_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM categories WHERE parent_id = NEW.id)
    ) THEN
        RAISE EXCEPTION 'categories are one level deep'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'categories_one_level';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER categories_one_level BEFORE INSERT OR UPDATE OF parent_id ON categories
    FOR EACH ROW EXECUTE FUNCTION categories_check_one_level();

CREATE TABLE products (
    id          uuid PRIMARY KEY,
    handle      text NOT NULL CONSTRAINT products_handle_unique UNIQUE,
    title       text NOT NULL,
    subtitle    text,
    description text,
    status      text NOT NULL DEFAULT 'draft'
                CONSTRAINT products_status_known CHECK (status IN ('draft', 'published')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
CREATE INDEX products_newest ON products (created_at DESC, id) WHERE deleted_at IS NULL;

CREATE TABLE product_categories (
    product_id  uuid NOT NULL REFERENCES products (id),
    category_id uuid NOT NULL REFERENCES categories (id),
    PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_category ON product_categories (category_id);

CREATE TABLE product_images (
    id         uuid PRIMARY KEY,
    product_id uuid NOT NULL REFERENCES products (id),
    url        text NOT NULL,
    position   integer NOT NULL DEFAULT 0
);
CREATE INDEX product_images_product ON product_images (product_id, position);

CREATE TABLE variants (
    id               uuid PRIMARY KEY,
    product_id       uuid NOT NULL REFERENCES products (id),
    title            text NOT NULL,
    sku              text CONSTRAINT variants_sku_unique UNIQUE,
    barcode          text,
    price_paisa      bigint NOT NULL CONSTRAINT variants_price_not_negative CHECK (price_paisa >= 0),
    compare_at_paisa bigint CONSTRAINT variants_compare_at_not_negative CHECK (compare_at_paisa >= 0),
    cost_paisa       bigint CONSTRAINT variants_cost_not_negative CHECK (cost_paisa >= 0),
    stock_tracked    boolean NOT NULL DEFAULT false,
    on_hand          integer NOT NULL DEFAULT 0 CONSTRAINT variants_on_hand_not_negative CHECK (on_hand >= 0),
    reserved         integer NOT NULL DEFAULT 0 CONSTRAINT variants_reserved_not_negative CHECK (reserved >= 0),
    position         integer NOT NULL DEFAULT 0,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    -- old orders point at a variant, so it is never really deleted
    deleted_at       timestamptz,
    CONSTRAINT variants_reserved_within_on_hand CHECK (NOT stock_tracked OR reserved <= on_hand)
);
CREATE INDEX variants_product ON variants (product_id, position);
CREATE INDEX variants_barcode ON variants (barcode);
-- the website's selection buttons are built from these names
CREATE UNIQUE INDEX variants_title_unique_in_product ON variants (product_id, title) WHERE deleted_at IS NULL;

CREATE TABLE carts (
    id                 uuid PRIMARY KEY,
    -- the cart id the website holds is a secret; only its hash is kept
    token_hash         bytea NOT NULL CONSTRAINT carts_token_hash_unique UNIQUE,
    first_name         text,
    last_name          text,
    -- as typed: checked when the order is placed
    phone              text,
    address            text,
    area               text,
    district           text,
    division           text,
    email              text,
    note               text,
    sms_ok             boolean NOT NULL DEFAULT false,
    source             text NOT NULL DEFAULT 'web' CONSTRAINT carts_source_known CHECK (source IN ('web', 'app')),
    attribution        jsonb,
    delivery_zone      text CONSTRAINT carts_delivery_zone_known
                       CHECK (delivery_zone IN ('inside_dhaka', 'outside_dhaka')),
    completed_order_id uuid CONSTRAINT carts_completed_order_unique UNIQUE,
    expires_at         timestamptz NOT NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
    id         uuid PRIMARY KEY,
    cart_id    uuid NOT NULL REFERENCES carts (id) ON DELETE CASCADE,
    variant_id uuid NOT NULL REFERENCES variants (id),
    quantity   integer NOT NULL CONSTRAINT cart_items_quantity_positive CHECK (quantity > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT cart_items_one_line_per_variant UNIQUE (cart_id, variant_id)
);

CREATE TABLE orders (
    id              uuid PRIMARY KEY,
    -- the number the customer sees
    number          bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT orders_number_unique UNIQUE,
    idempotency_key uuid NOT NULL CONSTRAINT orders_idempotency_key_unique UNIQUE,
    cart_id         uuid NOT NULL CONSTRAINT orders_one_per_cart UNIQUE REFERENCES carts (id),
    first_name      text NOT NULL,
    last_name       text NOT NULL DEFAULT '',
    phone           text NOT NULL CONSTRAINT orders_phone_is_a_mobile CHECK (phone ~ '^01[3-9][0-9]{8}$'),
    address         text NOT NULL,
    area            text NOT NULL DEFAULT '',
    district        text NOT NULL,
    division        text NOT NULL DEFAULT '',
    email           text,
    note            text NOT NULL DEFAULT '',
    sms_ok          boolean NOT NULL DEFAULT false,
    source          text NOT NULL DEFAULT 'web' CONSTRAINT orders_source_known CHECK (source IN ('web', 'app')),
    attribution     jsonb,
    payment_method  text NOT NULL DEFAULT 'cod' CONSTRAINT orders_payment_is_cod CHECK (payment_method IN ('cod')),
    status          text NOT NULL DEFAULT 'pending' CONSTRAINT orders_status_known CHECK (
                    status IN ('pending', 'confirmed', 'booked', 'in_transit', 'delivered', 'returned', 'cancelled')),
    restocked_at    timestamptz,
    subtotal_paisa  bigint NOT NULL,
    discount_paisa  bigint NOT NULL DEFAULT 0,
    delivery_paisa  bigint NOT NULL,
    tax_paisa       bigint NOT NULL DEFAULT 0,
    total_paisa     bigint NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT orders_amounts_not_negative CHECK (
        subtotal_paisa >= 0 AND discount_paisa >= 0 AND delivery_paisa >= 0 AND tax_paisa >= 0 AND total_paisa >= 0),
    CONSTRAINT orders_discount_within_subtotal CHECK (discount_paisa <= subtotal_paisa),
    -- when tax comes, decide whether prices include it before changing this
    CONSTRAINT orders_total_adds_up CHECK (total_paisa = subtotal_paisa - discount_paisa + delivery_paisa)
);
CREATE INDEX orders_by_status ON orders (status, created_at DESC, id);
CREATE INDEX orders_newest ON orders (created_at DESC, id);

ALTER TABLE carts ADD CONSTRAINT carts_completed_order_exists
    FOREIGN KEY (completed_order_id) REFERENCES orders (id);

-- what was sold, as it was at that moment
CREATE TABLE order_items (
    id                uuid PRIMARY KEY,
    order_id          uuid NOT NULL REFERENCES orders (id),
    variant_id        uuid NOT NULL REFERENCES variants (id),
    product_id        uuid NOT NULL REFERENCES products (id),
    product_handle    text NOT NULL,
    thumbnail         text,
    title             text NOT NULL,
    variant_title     text NOT NULL,
    sku               text,
    quantity          integer NOT NULL CONSTRAINT order_items_quantity_positive CHECK (quantity > 0),
    -- how many were really held; zero for a product that is not counted
    reserved_quantity integer NOT NULL,
    unit_price_paisa  bigint NOT NULL,
    compare_at_paisa  bigint,
    discount_paisa    bigint NOT NULL DEFAULT 0,
    tax_paisa         bigint NOT NULL DEFAULT 0,
    unit_cost_paisa   bigint,
    position          integer NOT NULL DEFAULT 0,
    CONSTRAINT order_items_reserved_within_quantity CHECK (reserved_quantity BETWEEN 0 AND quantity),
    CONSTRAINT order_items_amounts_not_negative CHECK (
        unit_price_paisa >= 0 AND compare_at_paisa >= 0 IS NOT FALSE AND discount_paisa >= 0 AND tax_paisa >= 0
        AND unit_cost_paisa >= 0 IS NOT FALSE)
);
CREATE INDEX order_items_order ON order_items (order_id, position);

CREATE TABLE order_events (
    id          uuid PRIMARY KEY,
    order_id    uuid NOT NULL REFERENCES orders (id),
    from_status text,
    to_status   text NOT NULL,
    actor       text NOT NULL,
    note        text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT order_events_status_known CHECK (
        to_status IN ('pending', 'confirmed', 'booked', 'in_transit', 'delivered', 'returned', 'cancelled')
        AND from_status IN ('pending', 'confirmed', 'booked', 'in_transit', 'delivered', 'returned', 'cancelled')
            IS NOT FALSE)
);
CREATE INDEX order_events_order ON order_events (order_id, created_at);

CREATE TABLE stock_movements (
    id             uuid PRIMARY KEY,
    variant_id     uuid NOT NULL REFERENCES variants (id),
    on_hand_delta  integer NOT NULL,
    reserved_delta integer NOT NULL,
    reason         text NOT NULL CONSTRAINT stock_movements_reason_known
                   CHECK (reason IN ('count', 'order', 'release', 'deliver', 'return')),
    order_id       uuid REFERENCES orders (id),
    staff_id       uuid REFERENCES staff_users (id),
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_variant ON stock_movements (variant_id, created_at);

-- history is only ever added to
CREATE FUNCTION refuse_changing_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is only ever added to', TG_TABLE_NAME
        USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_append_only';
END $$;
CREATE TRIGGER order_events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON order_events
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
CREATE TRIGGER stock_movements_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_movements
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();

-- one row per setting, so saving one never wipes another
CREATE TABLE settings (
    key        text PRIMARY KEY,
    value      jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES staff_users (id)
);

-- messages written in the same transaction as the thing they tell about, sent later
CREATE TABLE outbox (
    id           uuid PRIMARY KEY,
    kind         text NOT NULL,
    payload      jsonb NOT NULL,
    run_at       timestamptz NOT NULL DEFAULT now(),
    attempts     integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    done_at      timestamptz,
    last_error   text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_waiting ON outbox (run_at) WHERE done_at IS NULL;
