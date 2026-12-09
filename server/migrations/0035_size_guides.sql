-- A measurement table typed once and shown on every product of its categories.
CREATE TABLE size_guides (
    id         uuid PRIMARY KEY,
    -- one press of Save, so that a repeat makes one guide
    request_id uuid NOT NULL CONSTRAINT size_guides_once UNIQUE,
    title      text NOT NULL,
    columns    jsonb NOT NULL,
    rows       jsonb NOT NULL,
    note       text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
-- one guide for a category; a category below it without one uses its parent's
ALTER TABLE categories ADD COLUMN size_guide_id uuid REFERENCES size_guides (id) ON DELETE SET NULL;
