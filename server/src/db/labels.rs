//! Barcode labels: what is printed on them, and the shop barcode made for a product that has none.

use sqlx::PgConnection;
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Shelf {
    pub title: String,
    pub variant_title: Option<String>,
    pub price_paisa: i64,
    pub barcode: Option<String>,
}

/// The variant, held until the transaction ends: a second print of it at the same moment waits here, then sees the
/// barcode the first one gave it. `None` when it is not in the shop.
pub async fn hold(db: &mut PgConnection, variant: Uuid) -> sqlx::Result<Option<Shelf>> {
    sqlx::query_as(
        "SELECT p.title, nullif(v.title, 'Default') AS variant_title, v.price_paisa, nullif(btrim(v.barcode), '') AS barcode
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = $1 AND v.deleted_at IS NULL AND p.deleted_at IS NULL
         FOR UPDATE OF v",
    )
    .bind(variant)
    .fetch_optional(db)
    .await
}

/// The next number for a shop barcode. Numbers taken by a transaction that failed are skipped, never reused.
pub async fn next_number(db: &mut PgConnection) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT nextval('shop_barcode_numbers')")
        .fetch_one(db)
        .await
}

/// Some product already scans as `code`: its barcode or its SKU, or a code the shop made before.
pub async fn taken(db: &mut PgConnection, code: &str) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM variants WHERE barcode = $1 OR sku = $1)
             OR EXISTS (SELECT 1 FROM shop_barcodes WHERE code = $1)",
    )
    .bind(code)
    .fetch_one(db)
    .await
}

/// Keeps the code as the shop's, and saves it as the variant's barcode. A variant given a code before (whose barcode
/// was later removed by hand) has its record moved to the new code.
pub async fn give(
    db: &mut PgConnection,
    variant: Uuid,
    code: &str,
    staff: Uuid,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO shop_barcodes (code, variant_id, staff_id) VALUES ($1, $2, $3)
         ON CONFLICT (variant_id) DO UPDATE SET code = EXCLUDED.code, staff_id = EXCLUDED.staff_id, created_at = now()",
    )
    .bind(code)
    .bind(variant)
    .bind(staff)
    .execute(&mut *db)
    .await?;
    sqlx::query("UPDATE variants SET barcode = $2, updated_at = now() WHERE id = $1")
        .bind(variant)
        .bind(code)
        .execute(db)
        .await?;
    Ok(())
}
