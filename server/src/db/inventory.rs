//! The Inventory list and write-offs. Stock itself changes only in `db::stock`.

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Row {
    pub variant_id: Uuid,
    pub product_id: Uuid,
    pub title: String,
    pub variant_title: Option<String>,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub thumbnail: Option<String>,
    pub stock_tracked: bool,
    pub on_hand: i32,
    pub reserved: i32,
    pub cost_paisa: Option<i64>,
    pub price_paisa: i64,
    pub compare_at_paisa: Option<i64>,
    pub expiry: Option<String>,
    pub categories: Vec<Uuid>,
    pub description: Option<String>,
    pub page_details: serde_json::Value,
}

/// Every variant of every published product, by product name. A single shop's list is small enough to read whole.
pub async fn rows(db: &PgPool) -> sqlx::Result<Vec<Row>> {
    sqlx::query_as(
        "SELECT v.id AS variant_id, p.id AS product_id, p.title, nullif(v.title, 'Default') AS variant_title,
                v.sku, v.barcode,
                (SELECT i.url FROM product_images i WHERE i.product_id = p.id ORDER BY i.position, i.id LIMIT 1) AS thumbnail,
                v.stock_tracked, v.on_hand, v.reserved, v.cost_paisa, v.price_paisa, v.compare_at_paisa, p.expiry,
                ARRAY(SELECT pc.category_id FROM product_categories pc WHERE pc.product_id = p.id) AS categories,
                p.description, p.page_details
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published'
         ORDER BY lower(p.title), p.id, v.position, v.id",
    )
    .fetch_all(db)
    .await
}

/// One dated delivery of a variant still standing: (variant, month on the pack, pieces).
pub type Delivery = (Uuid, String, i32);

/// The dated deliveries since each product's month was last typed by hand, newest first.
pub async fn deliveries(db: &PgPool) -> sqlx::Result<Vec<Delivery>> {
    sqlx::query_as(
        "SELECT i.variant_id, i.expiry, i.quantity
         FROM purchase_items i
         JOIN purchases b ON b.id = i.purchase_id
         JOIN variants v ON v.id = i.variant_id
         JOIN products p ON p.id = v.product_id
         WHERE b.deleted_at IS NULL AND i.expiry IS NOT NULL
           AND (p.expiry_set_at IS NULL OR b.created_at > p.expiry_set_at)
         ORDER BY b.created_at DESC, b.id DESC, i.position DESC",
    )
    .fetch_all(db)
    .await
}

/// The category and its subcategories; `None` when there is no such category.
pub async fn category_with_children(db: &PgPool, id: Uuid) -> sqlx::Result<Option<Vec<Uuid>>> {
    let found: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM categories WHERE id = $1 OR parent_id = $1")
            .bind(id)
            .fetch_all(db)
            .await?;
    Ok(found.contains(&id).then_some(found))
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WriteOff {
    pub id: Uuid,
    pub variant_id: Uuid,
    pub title: String,
    pub quantity: i32,
    pub cost_paisa: Option<i64>,
    pub reason: String,
    pub note: Option<String>,
    pub day: NaiveDate,
    pub created_at: DateTime<Utc>,
}

macro_rules! columns {
    () => {
        "id, variant_id, title, quantity, cost_paisa, reason, note, day, created_at"
    };
}

pub struct New<'a> {
    pub key: Uuid,
    pub variant: Uuid,
    pub quantity: i32,
    pub reason: &'a str,
    pub note: Option<&'a str>,
    pub staff: Uuid,
}

/// Writes the record, with the product's name and cost as they are now. `None`: this key was already used, or there is
/// no such variant.
pub async fn insert_write_off(
    db: &mut PgConnection,
    new: &New<'_>,
) -> sqlx::Result<Option<WriteOff>> {
    sqlx::query_as(concat!(
        "INSERT INTO write_offs (id, idempotency_key, variant_id, title, quantity, cost_paisa, reason, note, day, staff_id)
         SELECT $1, $2, v.id, CASE WHEN v.title = 'Default' THEN p.title ELSE p.title || ' (' || v.title || ')' END,
                $4, v.cost_paisa, $5, $6, (now() AT TIME ZONE 'Asia/Dhaka')::date, $7
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = $3 AND v.deleted_at IS NULL
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING ",
        columns!()
    ))
    .bind(Uuid::now_v7())
    .bind(new.key)
    .bind(new.variant)
    .bind(new.quantity)
    .bind(new.reason)
    .bind(new.note)
    .bind(new.staff)
    .fetch_optional(db)
    .await
}

pub async fn by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<WriteOff>> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM write_offs WHERE idempotency_key = $1"
    ))
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Marks it undone, only if it was not already: of two presses one gets the record.
pub async fn mark_undone(db: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<WriteOff>> {
    sqlx::query_as(concat!(
        "UPDATE write_offs SET undone_at = now() WHERE id = $1 AND undone_at IS NULL RETURNING ",
        columns!()
    ))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// Those of the last 30 Dhaka days that still stand, newest first.
pub async fn recent(db: &PgPool) -> sqlx::Result<Vec<WriteOff>> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM write_offs
          WHERE undone_at IS NULL AND day >= (now() AT TIME ZONE 'Asia/Dhaka')::date - 29
          ORDER BY created_at DESC, id DESC"
    ))
    .fetch_all(db)
    .await
}
