//! Products, their variants and pictures, and categories.

use chrono::{DateTime, Utc};
use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Product {
    pub id: Uuid,
    pub handle: String,
    pub title: String,
    pub subtitle: Option<String>,
    pub description: Option<String>,
    pub status: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// What the product page says besides the description (`domain::page_details`).
    pub page_details: serde_json::Value,
    /// A prescription medicine: not sold online.
    pub restricted: bool,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Variant {
    pub id: Uuid,
    pub product_id: Uuid,
    pub title: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub price_paisa: i64,
    pub compare_at_paisa: Option<i64>,
    pub cost_paisa: Option<i64>,
    pub stock_tracked: bool,
    pub on_hand: i32,
    pub reserved: i32,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Image {
    pub id: Uuid,
    pub product_id: Uuid,
    pub url: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Video {
    pub id: Uuid,
    pub product_id: Uuid,
    pub url: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ProductCategory {
    pub product_id: Uuid,
    pub id: Uuid,
    pub name: String,
    pub handle: String,
    pub position: i32,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Category {
    pub id: Uuid,
    pub parent_id: Option<Uuid>,
    pub name: String,
    pub handle: String,
    pub description: String,
    pub position: i32,
    pub active: bool,
    pub updated_at: DateTime<Utc>,
    /// The small picture on the home page: an uploaded picture's path.
    pub image: Option<String>,
    /// The big picture in the home banner.
    pub hero_image: Option<String>,
}

/// A product with everything that hangs from it.
pub struct Whole {
    pub product: Product,
    pub variants: Vec<Variant>,
    pub images: Vec<Image>,
    pub videos: Vec<Video>,
    pub categories: Vec<ProductCategory>,
}

/// How a page of products is ordered. Every order ends in newest first, then the id, so pages never overlap.
#[derive(Default, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Order {
    #[default]
    Newest,
    Oldest,
    /// The cheapest variant first: what the shop prints as "from".
    PriceLowToHigh,
    PriceHighToLow,
}

/// Which products to list. An empty filter (`None`) lets everything through.
#[derive(Default)]
pub struct Filter {
    /// The admin also sees drafts and inactive categories, and searches barcodes.
    pub admin: bool,
    pub status: Option<String>,
    pub handles: Option<Vec<String>>,
    pub ids: Option<Vec<Uuid>>,
    pub category_ids: Option<Vec<Uuid>>,
    /// Only products in one of these collections, while it is on and not deleted.
    pub collection_ids: Option<Vec<Uuid>>,
    /// Text to find, as typed.
    pub search: Option<String>,
    pub order: Order,
    /// Only products that have a video.
    pub has_video: bool,
    /// Only products that can be bought now: some option is not counted, or has some left.
    pub in_stock: bool,
    /// Only products with a saving: an option whose old price is higher than its price, or a live automatic sale that covers the product.
    pub on_sale: bool,
}

/// The conditions shared by the page and its total.
macro_rules! matching {
    () => {
        "FROM products p
         WHERE p.deleted_at IS NULL
           AND ($1::text IS NULL OR p.status = $1)
           AND ($2::text[] IS NULL OR p.handle = ANY($2))
           AND ($3::uuid[] IS NULL OR p.id = ANY($3))
           AND ($4::uuid[] IS NULL OR EXISTS (
                SELECT 1 FROM product_categories pc WHERE pc.product_id = p.id AND pc.category_id = ANY($4)))
           AND ($5::text IS NULL OR p.title ILIKE $5 OR p.handle ILIKE $5 OR p.description ILIKE $5 OR EXISTS (
                SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL
                  AND (v.sku ILIKE $5 OR ($6 AND v.barcode ILIKE $5))))
           AND ($6 OR EXISTS (SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL))
           AND (NOT $7 OR EXISTS (SELECT 1 FROM product_videos pv WHERE pv.product_id = p.id))
           AND (NOT $8 OR EXISTS (
                SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL
                  AND (NOT v.stock_tracked OR v.on_hand - v.reserved > 0)))
           AND (NOT $9 OR EXISTS (
                SELECT 1 FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL
                  AND v.compare_at_paisa > v.price_paisa)
                OR EXISTS (
                SELECT 1 FROM automatic_sales s
                WHERE s.active AND s.deleted_at IS NULL
                  AND (s.starts_at IS NULL OR s.starts_at <= now()) AND (s.ends_at IS NULL OR s.ends_at > now())
                  AND (s.scope = 'all'
                    OR (s.scope = 'products' AND EXISTS (
                         SELECT 1 FROM automatic_sale_products sp WHERE sp.sale_id = s.id AND sp.product_id = p.id))
                    OR (s.scope = 'category' AND EXISTS (
                         SELECT 1 FROM automatic_sale_categories sc
                         JOIN product_categories pc ON pc.category_id = sc.category_id
                         WHERE sc.sale_id = s.id AND pc.product_id = p.id)))))
           AND ($10::uuid[] IS NULL OR EXISTS (
                SELECT 1 FROM collection_products cp JOIN collections c ON c.id = cp.collection_id
                WHERE cp.product_id = p.id AND c.id = ANY($10) AND c.active AND c.deleted_at IS NULL))"
    };
}

/// One page of products and how many match in all.
pub async fn page(
    db: &PgPool,
    filter: &Filter,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Whole>, i64)> {
    // the database's search signs are ordinary characters in what a person types
    let pattern = filter.search.as_deref().map(|text| {
        let plain = text
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        format!("%{plain}%")
    });

    let count: i64 = sqlx::query_scalar(concat!("SELECT count(*) ", matching!()))
        .bind(&filter.status)
        .bind(&filter.handles)
        .bind(&filter.ids)
        .bind(&filter.category_ids)
        .bind(&pattern)
        .bind(filter.admin)
        .bind(filter.has_video)
        .bind(filter.in_stock)
        .bind(filter.on_sale)
        .bind(&filter.collection_ids)
        .fetch_one(db)
        .await?;

    let products: Vec<Product> = sqlx::query_as(concat!(
        "SELECT p.id, p.handle, p.title, p.subtitle, p.description, p.status, p.created_at, p.updated_at,
                p.page_details, p.restricted ",
        matching!(),
        " ORDER BY CASE WHEN $11 THEN p.created_at END,
                   CASE WHEN $12 = 1 THEN (SELECT min(v.price_paisa) FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL) END ASC,
                   CASE WHEN $12 = 2 THEN (SELECT min(v.price_paisa) FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL) END DESC,
                   p.created_at DESC, p.id DESC LIMIT $13 OFFSET $14"
    ))
    .bind(&filter.status)
    .bind(&filter.handles)
    .bind(&filter.ids)
    .bind(&filter.category_ids)
    .bind(&pattern)
    .bind(filter.admin)
    .bind(filter.has_video)
    .bind(filter.in_stock)
    .bind(filter.on_sale)
    .bind(&filter.collection_ids)
    .bind(filter.order == Order::Oldest)
    .bind(match filter.order {
        Order::PriceLowToHigh => 1_i32,
        Order::PriceHighToLow => 2_i32,
        Order::Newest | Order::Oldest => 0_i32,
    })
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;

    Ok((with_parts(db, products, filter.admin).await?, count))
}

pub async fn one(db: &PgPool, id: Uuid) -> sqlx::Result<Option<Whole>> {
    let products: Vec<Product> = sqlx::query_as(
        "SELECT id, handle, title, subtitle, description, status, created_at, updated_at, page_details, restricted
         FROM products WHERE id = $1 AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_all(db)
    .await?;
    Ok(with_parts(db, products, true).await?.into_iter().next())
}

/// Three reads for the whole page, not three per product.
async fn with_parts(db: &PgPool, products: Vec<Product>, all: bool) -> sqlx::Result<Vec<Whole>> {
    let ids: Vec<Uuid> = products.iter().map(|product| product.id).collect();
    let variants: Vec<Variant> = sqlx::query_as(
        "SELECT id, product_id, title, sku, barcode, price_paisa, compare_at_paisa, cost_paisa, stock_tracked,
                on_hand, reserved
         FROM variants WHERE product_id = ANY($1) AND deleted_at IS NULL ORDER BY position, created_at, id",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    let images: Vec<Image> = sqlx::query_as(
        "SELECT id, product_id, url FROM product_images WHERE product_id = ANY($1) ORDER BY position, id",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    let videos: Vec<Video> = sqlx::query_as(
        "SELECT id, product_id, url FROM product_videos WHERE product_id = ANY($1) ORDER BY position, id",
    )
    .bind(&ids)
    .fetch_all(db)
    .await?;
    let categories: Vec<ProductCategory> = sqlx::query_as(
        "SELECT pc.product_id, c.id, c.name, c.handle, c.position
         FROM product_categories pc JOIN categories c ON c.id = pc.category_id
         LEFT JOIN categories parent ON parent.id = c.parent_id
         WHERE pc.product_id = ANY($1) AND ($2 OR (c.active AND COALESCE(parent.active, true)))
         ORDER BY c.position, c.name, c.id",
    )
    .bind(&ids)
    .bind(all)
    .fetch_all(db)
    .await?;

    Ok(products
        .into_iter()
        .map(|product| Whole {
            variants: variants
                .iter()
                .filter(|v| v.product_id == product.id)
                .cloned()
                .collect(),
            images: images
                .iter()
                .filter(|i| i.product_id == product.id)
                .cloned()
                .collect(),
            videos: videos
                .iter()
                .filter(|v| v.product_id == product.id)
                .cloned()
                .collect(),
            categories: categories
                .iter()
                .filter(|c| c.product_id == product.id)
                .cloned()
                .collect(),
            product,
        })
        .collect())
}

pub async fn variant(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Variant>> {
    sqlx::query_as(
        "SELECT id, product_id, title, sku, barcode, price_paisa, compare_at_paisa, cost_paisa, stock_tracked,
                on_hand, reserved
         FROM variants WHERE id = $1 AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_optional(db)
    .await
}

/// In the order they are shown. `all` includes switched-off ones.
pub async fn categories(db: &PgPool, all: bool) -> sqlx::Result<Vec<Category>> {
    sqlx::query_as(
        "SELECT c.id, c.parent_id, c.name, c.handle, c.description, c.position, c.active, c.updated_at,
                c.image, c.hero_image
         FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id
         WHERE $1 OR (c.active AND COALESCE(parent.active, true))
         ORDER BY c.position, c.name, c.id",
    )
    .bind(all)
    .fetch_all(db)
    .await
}
