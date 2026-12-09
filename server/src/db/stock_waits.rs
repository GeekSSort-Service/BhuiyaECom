//! Numbers waiting for sold-out items.

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

/// A published item that can be waited for: `Some(true)` when none of it is free to sell.
pub async fn sold_out(db: &PgPool, variant: Uuid) -> sqlx::Result<Option<bool>> {
    sqlx::query_scalar(
        "SELECT v.stock_tracked AND v.on_hand <= v.reserved
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = $1 AND v.deleted_at IS NULL AND p.status = 'published' AND p.deleted_at IS NULL",
    )
    .bind(variant)
    .fetch_optional(db)
    .await
}

/// Keeps the number; a number already waiting for this item is left as it is.
pub async fn add(
    db: impl PgExecutor<'_>,
    variant: Uuid,
    phone: &str,
    staff: Option<Uuid>,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO stock_waits (id, variant_id, phone, staff_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (variant_id, phone) WHERE told_at IS NULL DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(variant)
    .bind(phone)
    .bind(staff)
    .execute(db)
    .await?;
    Ok(())
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Waiting {
    pub id: Uuid,
    pub variant_id: Uuid,
    pub product_title: String,
    pub variant_title: String,
    pub phone: String,
    pub asked_at: DateTime<Utc>,
    pub typed_in: bool,
    /// Free to sell now; `None`: not counted.
    pub available: Option<i32>,
}

/// Everyone still waiting: items that are back first, then the longest waiting.
pub async fn waiting(db: &PgPool, most: i64) -> sqlx::Result<Vec<Waiting>> {
    sqlx::query_as(
        "SELECT w.id, w.variant_id, p.title AS product_title, v.title AS variant_title, w.phone,
                w.created_at AS asked_at, w.staff_id IS NOT NULL AS typed_in,
                CASE WHEN v.stock_tracked THEN v.on_hand - v.reserved END AS available
         FROM stock_waits w JOIN variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id
         WHERE w.told_at IS NULL
         ORDER BY (v.stock_tracked AND v.on_hand <= v.reserved), w.created_at, w.id
         LIMIT $1",
    )
    .bind(most)
    .fetch_all(db)
    .await
}

/// Takes one off the list.
pub async fn remove(db: &PgPool, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM stock_waits WHERE id = $1 AND told_at IS NULL")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

/// Marks as told up to `most` waits whose item is on sale again, and gives their ids. Another worker skips the ones
/// held here.
pub async fn take_back(transaction: &mut PgConnection, most: i64) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        "UPDATE stock_waits SET told_at = now() WHERE id IN (
             SELECT w.id FROM stock_waits w
             JOIN variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id
             WHERE w.told_at IS NULL AND v.deleted_at IS NULL AND p.status = 'published' AND p.deleted_at IS NULL
               AND (NOT v.stock_tracked OR v.on_hand > v.reserved)
             ORDER BY w.created_at, w.id LIMIT $1 FOR UPDATE OF w SKIP LOCKED)
         RETURNING id",
    )
    .bind(most)
    .fetch_all(transaction)
    .await
}

/// What the message needs: (phone, product title, variant title, handle).
pub async fn facts(
    db: &mut PgConnection,
    id: Uuid,
) -> sqlx::Result<Option<(String, String, String, String)>> {
    sqlx::query_as(
        "SELECT w.phone, p.title, v.title, p.handle
         FROM stock_waits w JOIN variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id
         WHERE w.id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await
}
