-- Collections: the owner's hand-picked lists of products ("School lunch"), shown in the website's top menu row.
-- Unlike a category a product can be in any number of them, and nothing about the product changes.

CREATE TABLE collections (
    id              uuid PRIMARY KEY,
    -- one press of "Save" on a new collection, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT collections_once UNIQUE,
    -- the website's address for it: /collections/<handle>
    handle          text NOT NULL CONSTRAINT collections_handle_shape
                    CHECK (handle ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(handle) <= 100),
    -- 60: it has to fit in a menu row
    title           text NOT NULL CONSTRAINT collections_title_length CHECK (char_length(title) BETWEEN 2 AND 60),
    description     text NOT NULL DEFAULT ''
                    CONSTRAINT collections_description_short CHECK (char_length(description) <= 1000),
    -- smaller first on the website, then by title
    position        integer NOT NULL DEFAULT 0 CONSTRAINT collections_position_range CHECK (position BETWEEN 0 AND 9999),
    in_menu         boolean NOT NULL DEFAULT true,
    -- off: not on the website at all
    active          boolean NOT NULL DEFAULT true,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz
);
-- the address of a deleted one can be used again
CREATE UNIQUE INDEX collections_handle_unique ON collections (handle) WHERE deleted_at IS NULL;

CREATE TABLE collection_products (
    collection_id uuid NOT NULL REFERENCES collections (id),
    product_id    uuid NOT NULL REFERENCES products (id),
    -- the order the owner picked them in
    position      integer NOT NULL DEFAULT 0,
    PRIMARY KEY (collection_id, product_id)
);
