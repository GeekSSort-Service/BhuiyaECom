//! Buyers' reviews (spec/06 2.5, 3.8). Pictures are kept as `/static/...` paths; the website and the screens get
//! whole addresses.

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Review {
    pub id: Uuid,
    pub product_id: Uuid,
    pub phone: String,
    pub name: String,
    pub rating: i32,
    pub title: Option<String>,
    pub body: String,
    pub images: Vec<String>,
    pub helpful: i32,
    pub verified: bool,
    pub status: String,
    pub reply: Option<String>,
    pub created_at: DateTime<Utc>,
}

const COLUMNS: &str = "id, product_id, phone, name, rating, title, body, images, helpful, verified, status, reply, created_at";

/// A product shoppers may review: published and not deleted.
pub async fn product_on_sale(db: &PgPool, product: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM products WHERE id = $1 AND status = 'published' AND deleted_at IS NULL)",
    )
    .bind(product)
    .fetch_one(db)
    .await
}

pub struct New<'a> {
    pub product: Uuid,
    pub phone: &'a str,
    pub name: &'a str,
    pub rating: i32,
    pub title: Option<&'a str>,
    pub body: &'a str,
    pub images: &'a [String],
}

/// `None`: this phone has already reviewed this product, nothing was saved.
pub async fn insert(db: &PgPool, new: &New<'_>) -> sqlx::Result<Option<Review>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "INSERT INTO reviews (id, product_id, phone, name, rating, title, body, images)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT ON CONSTRAINT reviews_one_per_phone DO NOTHING RETURNING {COLUMNS}"
    )))
    .bind(Uuid::now_v7())
    .bind(new.product)
    .bind(new.phone)
    .bind(new.name)
    .bind(new.rating)
    .bind(new.title)
    .bind(new.body)
    .bind(new.images)
    .fetch_optional(db)
    .await
}

pub async fn of_phone(db: &PgPool, product: Uuid, phone: &str) -> sqlx::Result<Option<Review>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM reviews WHERE product_id = $1 AND phone = $2"
    )))
    .bind(product)
    .bind(phone)
    .fetch_optional(db)
    .await
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sort {
    Recent,
    Helpful,
    High,
    Low,
}

impl Sort {
    fn order(self) -> &'static str {
        match self {
            Sort::Recent => "created_at DESC, id DESC",
            Sort::Helpful => "helpful DESC, created_at DESC, id DESC",
            Sort::High => "rating DESC, created_at DESC, id DESC",
            Sort::Low => "rating ASC, created_at DESC, id DESC",
        }
    }
}

/// What the website asks for.
pub struct Shown {
    pub product: Uuid,
    pub rating: Option<i32>,
    pub with_photos: bool,
    pub sort: Sort,
    pub limit: i64,
    pub offset: i64,
}

macro_rules! published {
    () => {
        "FROM reviews WHERE product_id = $1 AND status = 'published'
           AND ($2::int IS NULL OR rating = $2) AND (NOT $3 OR cardinality(images) > 0)"
    };
}

/// One page of a product's published reviews, and how many match in all.
pub async fn published(db: &PgPool, asked: &Shown) -> sqlx::Result<(Vec<Review>, i64)> {
    let count = sqlx::query_scalar(concat!("SELECT count(*) ", published!()))
        .bind(asked.product)
        .bind(asked.rating)
        .bind(asked.with_photos)
        .fetch_one(db)
        .await?;
    let reviews = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} {} ORDER BY {} LIMIT $4 OFFSET $5",
        published!(),
        asked.sort.order()
    )))
    .bind(asked.product)
    .bind(asked.rating)
    .bind(asked.with_photos)
    .bind(asked.limit)
    .bind(asked.offset)
    .fetch_all(db)
    .await?;
    Ok((reviews, count))
}

/// A product's published reviews in figures.
#[derive(Debug, Default, sqlx::FromRow)]
pub struct Stars {
    pub count: i64,
    pub sum: i64,
    pub ones: i64,
    pub twos: i64,
    pub threes: i64,
    pub fours: i64,
    pub fives: i64,
    pub with_photos: i64,
}

pub async fn stars(db: &PgPool, product: Uuid) -> sqlx::Result<Stars> {
    sqlx::query_as(
        "SELECT count(*) AS count, COALESCE(sum(rating), 0)::bigint AS sum,
                count(*) FILTER (WHERE rating = 1) AS ones, count(*) FILTER (WHERE rating = 2) AS twos,
                count(*) FILTER (WHERE rating = 3) AS threes, count(*) FILTER (WHERE rating = 4) AS fours,
                count(*) FILTER (WHERE rating = 5) AS fives,
                count(*) FILTER (WHERE cardinality(images) > 0) AS with_photos
         FROM reviews WHERE product_id = $1 AND status = 'published'",
    )
    .bind(product)
    .fetch_one(db)
    .await
}

/// `(product, number of reviews, stars in all)` of the products that have published reviews.
pub async fn totals(db: &PgPool, products: &[Uuid]) -> sqlx::Result<Vec<(Uuid, i64, i64)>> {
    sqlx::query_as(
        "SELECT product_id, count(*), sum(rating)::bigint FROM reviews
         WHERE product_id = ANY($1) AND status = 'published' GROUP BY product_id",
    )
    .bind(products)
    .fetch_all(db)
    .await
}

#[derive(Debug, sqlx::FromRow)]
pub struct Photo {
    pub review_id: Uuid,
    pub path: String,
    pub rating: i32,
    pub name: String,
}

/// Up to 24 pictures from the newest 200 published reviews of a product.
pub async fn photos(db: &PgPool, product: Uuid) -> sqlx::Result<Vec<Photo>> {
    sqlx::query_as(
        "SELECT r.id AS review_id, p.path, r.rating, r.name
         FROM (SELECT id, rating, name, images, created_at FROM reviews
               WHERE product_id = $1 AND status = 'published' ORDER BY created_at DESC, id DESC LIMIT 200) r
         CROSS JOIN LATERAL unnest(r.images) WITH ORDINALITY AS p(path, n)
         ORDER BY r.created_at DESC, r.id DESC, p.n LIMIT 24",
    )
    .bind(product)
    .fetch_all(db)
    .await
}

/// One vote per address. The new count, or `None` when the review is not on the website. Counting is one `UPDATE`,
/// so votes at the same moment are all kept.
pub async fn vote(db: &PgPool, review: Uuid, voter: &str) -> sqlx::Result<Option<i32>> {
    let mut transaction = db.begin().await?;
    let new: Option<i32> = sqlx::query_scalar(
        "INSERT INTO review_votes (review_id, voter)
         SELECT id, $2 FROM reviews WHERE id = $1 AND status = 'published'
         ON CONFLICT DO NOTHING RETURNING 1",
    )
    .bind(review)
    .bind(voter)
    .fetch_optional(&mut *transaction)
    .await?;
    let helpful = if new.is_some() {
        sqlx::query_scalar(
            "UPDATE reviews SET helpful = helpful + 1 WHERE id = $1 RETURNING helpful",
        )
        .bind(review)
        .fetch_optional(&mut *transaction)
        .await?
    } else {
        sqlx::query_scalar("SELECT helpful FROM reviews WHERE id = $1 AND status = 'published'")
            .bind(review)
            .fetch_optional(&mut *transaction)
            .await?
    };
    transaction.commit().await?;
    Ok(helpful)
}

/// A review for the owner's list, with its product.
#[derive(Debug, sqlx::FromRow)]
pub struct Row {
    #[sqlx(flatten)]
    pub review: Review,
    pub product_title: String,
    pub product_thumbnail: Option<String>,
}

/// What the owner looks for. `None` lets everything through.
#[derive(Default)]
pub struct Filter {
    pub status: Option<String>,
    pub product: Option<Uuid>,
    pub rating: Option<i32>,
    /// Part of the name, title or words.
    pub words: Option<String>,
}

macro_rules! matching {
    () => {
        "FROM reviews r JOIN products p ON p.id = r.product_id
         WHERE ($1::text IS NULL OR r.status = $1)
           AND ($2::uuid IS NULL OR r.product_id = $2)
           AND ($3::int IS NULL OR r.rating = $3)
           AND ($4::text IS NULL OR position(lower($4) IN lower(r.name || ' ' || coalesce(r.title, '') || ' ' || r.body)) > 0)"
    };
}

/// One page, newest first, and how many match in all.
pub async fn page(
    db: &PgPool,
    filter: &Filter,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Row>, i64)> {
    let count = sqlx::query_scalar(concat!("SELECT count(*) ", matching!()))
        .bind(&filter.status)
        .bind(filter.product)
        .bind(filter.rating)
        .bind(&filter.words)
        .fetch_one(db)
        .await?;
    let rows = sqlx::query_as(concat!(
        "SELECT r.id, r.product_id, r.phone, r.name, r.rating, r.title, r.body, r.images, r.helpful, r.verified,
                r.status, r.reply, r.created_at, p.title AS product_title,
                (SELECT i.url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1)
                    AS product_thumbnail ",
        matching!(),
        " ORDER BY r.created_at DESC, r.id DESC LIMIT $5 OFFSET $6"
    ))
    .bind(&filter.status)
    .bind(filter.product)
    .bind(filter.rating)
    .bind(&filter.words)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((rows, count))
}

/// How many reviews are in each state: `(state, count)`.
pub async fn counts(db: &PgPool) -> sqlx::Result<Vec<(String, i64)>> {
    sqlx::query_as("SELECT status, count(*) FROM reviews GROUP BY status")
        .fetch_all(db)
        .await
}

pub async fn one(db: &PgPool, id: Uuid) -> sqlx::Result<Option<Row>> {
    sqlx::query_as(
        "SELECT r.id, r.product_id, r.phone, r.name, r.rating, r.title, r.body, r.images, r.helpful, r.verified,
                r.status, r.reply, r.created_at, p.title AS product_title,
                (SELECT i.url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1)
                    AS product_thumbnail
         FROM reviews r JOIN products p ON p.id = r.product_id WHERE r.id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await
}

/// Locked until the transaction ends.
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Review>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM reviews WHERE id = $1 FOR UPDATE"
    )))
    .bind(id)
    .fetch_optional(transaction)
    .await
}

/// The owner's part: the state and the public reply. The words are never changed.
pub async fn moderate(
    transaction: &mut PgConnection,
    id: Uuid,
    status: &str,
    reply: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE reviews SET status = $2, reply = $3, updated_at = now() WHERE id = $1")
        .bind(id)
        .bind(status)
        .bind(reply)
        .execute(transaction)
        .await?;
    Ok(())
}
