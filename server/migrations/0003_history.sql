-- History: who changed what. Written in the same transaction as the change, and only ever added to.
CREATE TABLE activity (
    id         uuid PRIMARY KEY,
    -- NULL: the server's own command, or the program itself
    staff_id   uuid REFERENCES staff_users (id),
    kind       text NOT NULL,
    area       text NOT NULL CONSTRAINT activity_area_known
               CHECK (area IN ('sales', 'stock', 'buying', 'customers', 'settings')),
    title      text NOT NULL CONSTRAINT activity_title_short CHECK (char_length(title) <= 200),
    detail     text CONSTRAINT activity_detail_short CHECK (char_length(detail) <= 300),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_newest ON activity (created_at DESC, id DESC);
CREATE TRIGGER activity_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON activity
    FOR EACH STATEMENT EXECUTE FUNCTION refuse_changing_history();
