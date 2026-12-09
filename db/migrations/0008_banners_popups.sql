-- Banners and popups: what the website shows besides products (spec/07 §2.1, §2.2). The owner's. Pictures are paths
-- of uploaded files (`/static/...`); the website gets them as full addresses. A deleted one is only marked.

CREATE TABLE banners (
    id              uuid PRIMARY KEY,
    -- one press of Save, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT banners_once UNIQUE,
    -- the owner's name for it, the picture's alt text, a slide's headline, a pill's words
    title           text NOT NULL CONSTRAINT banners_title_length CHECK (char_length(title) BETWEEN 1 AND 200),
    image           text,
    -- a different picture for phones, only where the place offers one
    image_mobile    text,
    -- a page of the shop (`/categories/x`) or an https address; NULL: not a link
    link            text CONSTRAINT banners_link_short CHECK (char_length(link) <= 500),
    -- only a slide has a button; NULL: the website's own words
    button_label    text CONSTRAINT banners_button_short CHECK (char_length(button_label) <= 40),
    -- the place on the website (src/domain/content.rs SLOTS)
    placement       text NOT NULL CONSTRAINT banners_placement_known CHECK (placement IN
                    ('after_hero', 'after_best_sellers', 'after_why', 'after_categories', 'after_reviews',
                     'after_trending', 'after_shelves', 'after_order_story', 'after_new_arrivals', 'after_faq',
                     'after_blog', 'strip', 'deals', 'brands', 'offers', 'concerns', 'app', 'pill', 'slide')),
    active          boolean NOT NULL DEFAULT true,
    -- NULL: no start or no end
    starts_at       timestamptz,
    ends_at         timestamptz,
    -- lower shows first among the banners of one place
    rank            integer NOT NULL DEFAULT 0 CONSTRAINT banners_rank_range CHECK (rank BETWEEN 0 AND 9999),
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    CONSTRAINT banners_dates_in_order CHECK (ends_at > starts_at),
    -- a pill in the menu is words only; every other place shows a picture
    CONSTRAINT banners_picture_needed CHECK ((placement = 'pill') = (image IS NULL))
);
CREATE INDEX banners_in_order ON banners (rank, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE popups (
    id              uuid PRIMARY KEY,
    idempotency_key uuid NOT NULL CONSTRAINT popups_once UNIQUE,
    -- the owner's name for it
    name            text NOT NULL CONSTRAINT popups_name_length CHECK (char_length(name) BETWEEN 1 AND 200),
    -- new popups start hidden
    active          boolean NOT NULL DEFAULT false,
    trigger         text NOT NULL DEFAULT 'delay' CONSTRAINT popups_trigger_known
                    CHECK (trigger IN ('delay', 'exit_intent', 'after_order')),
    delay_seconds   integer NOT NULL DEFAULT 6 CONSTRAINT popups_delay_range CHECK (delay_seconds BETWEEN 0 AND 600),
    -- `{all}` or some of the others; the website ignores it for after_order
    pages           text[] NOT NULL DEFAULT '{all}' CONSTRAINT popups_pages_known
                    CHECK (cardinality(pages) >= 1 AND pages <@ ARRAY['all', 'home', 'product', 'category', 'blog']),
    -- 0: every visit
    frequency_days  integer NOT NULL DEFAULT 7 CONSTRAINT popups_frequency_range CHECK (frequency_days BETWEEN 0 AND 365),
    headline        text NOT NULL CONSTRAINT popups_headline_length CHECK (char_length(headline) BETWEEN 1 AND 200),
    body            text CONSTRAINT popups_body_short CHECK (char_length(body) <= 1000),
    image           text,
    -- shown only, upper case
    code            text CONSTRAINT popups_code_short CHECK (char_length(code) <= 40 AND code = upper(code)),
    cta_label       text CONSTRAINT popups_cta_label_short CHECK (char_length(cta_label) <= 40),
    cta_url         text CONSTRAINT popups_cta_url_short CHECK (char_length(cta_url) <= 500),
    theme           text NOT NULL DEFAULT 'green' CONSTRAINT popups_theme_known
                    CHECK (theme IN ('green', 'lime', 'ink', 'white')),
    style_picture   text NOT NULL DEFAULT 'top' CONSTRAINT popups_picture_known CHECK (style_picture IN ('top', 'side')),
    style_align     text NOT NULL DEFAULT 'left' CONSTRAINT popups_align_known CHECK (style_align IN ('left', 'center')),
    style_button    text NOT NULL DEFAULT 'filled' CONSTRAINT popups_button_known
                    CHECK (style_button IN ('filled', 'outline')),
    starts_at       timestamptz,
    ends_at         timestamptz,
    staff_id        uuid NOT NULL REFERENCES staff_users (id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    CONSTRAINT popups_dates_in_order CHECK (ends_at > starts_at)
);
CREATE INDEX popups_newest ON popups (created_at DESC) WHERE deleted_at IS NULL;
