-- Blog posts (spec/07 2.3). The text is HTML from the admin's editor, cleaned by the server before it is saved.
-- A post on the website: published, and its date has come.

CREATE TABLE blog_posts (
    id              uuid PRIMARY KEY,
    -- one press of Save on a new post, however many times it is sent
    idempotency_key uuid NOT NULL CONSTRAINT blog_posts_once UNIQUE,
    title           text NOT NULL CONSTRAINT blog_posts_title_length CHECK (char_length(title) BETWEEN 1 AND 200),
    -- the web address: /blog/<slug>; Bangla letters are kept
    slug            text NOT NULL CONSTRAINT blog_posts_slug_unique UNIQUE
                    CONSTRAINT blog_posts_slug_length CHECK (char_length(slug) BETWEEN 1 AND 120),
    excerpt         text CONSTRAINT blog_posts_excerpt_short CHECK (char_length(excerpt) <= 500),
    content         text NOT NULL DEFAULT '' CONSTRAINT blog_posts_content_size CHECK (char_length(content) <= 200000),
    -- counted when the text is saved, for the reading time
    words           integer NOT NULL DEFAULT 0 CONSTRAINT blog_posts_words_not_negative CHECK (words >= 0),
    cover_image     text CONSTRAINT blog_posts_cover_short CHECK (char_length(cover_image) <= 500),
    tags            text[] NOT NULL DEFAULT '{}',
    author          text CONSTRAINT blog_posts_author_short CHECK (char_length(author) <= 100),
    lang            text NOT NULL DEFAULT 'en' CONSTRAINT blog_posts_lang_known CHECK (lang IN ('en', 'bn')),
    status          text NOT NULL DEFAULT 'draft' CONSTRAINT blog_posts_status_known CHECK (status IN ('draft', 'published')),
    published_at    timestamptz,
    seo_title       text CONSTRAINT blog_posts_seo_title_short CHECK (char_length(seo_title) <= 120),
    seo_description text CONSTRAINT blog_posts_seo_description_short CHECK (char_length(seo_description) <= 300),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    -- a published post always has its date
    CONSTRAINT blog_posts_published_dated CHECK (status = 'draft' OR published_at IS NOT NULL)
);
CREATE INDEX blog_posts_newest ON blog_posts (created_at DESC);
CREATE INDEX blog_posts_on_website ON blog_posts (published_at DESC) WHERE status = 'published';
CREATE INDEX blog_posts_tags ON blog_posts USING gin (tags);
