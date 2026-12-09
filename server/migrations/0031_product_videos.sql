-- Videos on a product: files this shop kept (`/static/<name>.mp4|.mov|.webm`), in the order the owner chose.
-- Like `product_images`, the table holds the path; the file's kind and size were checked when it was uploaded.
CREATE TABLE product_videos (
    id         uuid PRIMARY KEY,
    product_id uuid NOT NULL REFERENCES products (id),
    url        text NOT NULL,
    position   integer NOT NULL DEFAULT 0
);
CREATE INDEX product_videos_product ON product_videos (product_id, position);
