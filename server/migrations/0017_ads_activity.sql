-- Live activity (spec/07 2.4 `kc_analytics_event`): what the website reports about visits, for the owner's live view.
-- Nothing personal: no IP address, no city, no position, no amount (orders and money are read from `orders`). The page
-- is kept without its query, the referrer as a host name. Rows older than 90 days are deleted when the owner looks.
-- The ad exchange rate is a row in `settings` (`ads.rate_paisa`), so it needs no table.
CREATE TABLE site_events (
    id           uuid PRIMARY KEY,
    -- the website's own random id for one visit; not a person
    session_id   text NOT NULL CONSTRAINT site_events_session_shape CHECK (session_id ~ '^[A-Za-z0-9_-]{8,64}$'),
    type         text NOT NULL CONSTRAINT site_events_type_known CHECK (
                 type IN ('page_view', 'product_view', 'add_to_cart', 'checkout_start', 'order_complete')),
    path         text CONSTRAINT site_events_path_shape CHECK (path ~ '^/' AND char_length(path) <= 300),
    product_id   text CONSTRAINT site_events_product_short CHECK (char_length(product_id) <= 100),
    referrer     text CONSTRAINT site_events_referrer_short CHECK (char_length(referrer) <= 200),
    utm_source   text CONSTRAINT site_events_source_short CHECK (char_length(utm_source) <= 200),
    utm_medium   text CONSTRAINT site_events_medium_short CHECK (char_length(utm_medium) <= 200),
    utm_campaign text CONSTRAINT site_events_campaign_short CHECK (char_length(utm_campaign) <= 200),
    country_code text CONSTRAINT site_events_country_shape CHECK (country_code ~ '^[a-z]{2}$'),
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_events_newest ON site_events (created_at DESC, id DESC);
CREATE INDEX site_events_session ON site_events (session_id, created_at);
