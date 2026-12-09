//! Goods bought from suppliers, and payments to them (spec/04 4.5 and 4.6). Stock itself changes only in `db::stock`.
//! A supplier is the name as typed; names that differ only in capitals or spaces are the same supplier.

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Purchase {
    pub id: Uuid,
    pub supplier: String,
    pub bought_on: NaiveDate,
    pub invoice_no: Option<String>,
    pub note: Option<String>,
    pub total_paisa: i64,
    pub paid_paisa: i64,
    pub tax_paisa: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Item {
    pub purchase_id: Uuid,
    pub variant_id: Uuid,
    pub title: String,
    pub quantity: i32,
    pub cost_paisa: i64,
    pub expiry: Option<String>,
}

const COLUMNS: &str =
    "id, supplier, bought_on, invoice_no, note, total_paisa, paid_paisa, tax_paisa, created_at";

/// How a variant is named on a purchase: the product, and the variant when it is not the only one.
const TITLE: &str =
    "CASE WHEN v.title = 'Default' THEN p.title ELSE p.title || ' · ' || v.title END";

/// The variants named on a purchase, with their titles. Missing or deleted ones are left out.
pub async fn titles(db: &PgPool, variants: &[Uuid]) -> sqlx::Result<Vec<(Uuid, String)>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT v.id, {TITLE} FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = ANY($1) AND v.deleted_at IS NULL AND p.deleted_at IS NULL"
    )))
    .bind(variants)
    .fetch_all(db)
    .await
}

pub struct New<'a> {
    pub id: Uuid,
    pub key: Uuid,
    pub supplier: &'a str,
    pub bought_on: NaiveDate,
    pub invoice_no: Option<&'a str>,
    pub note: Option<&'a str>,
    pub total_paisa: i64,
    pub paid_paisa: i64,
    pub tax_paisa: i64,
    pub staff: Uuid,
}

/// `false`: this key was used before, nothing was saved.
pub async fn insert(transaction: &mut PgConnection, new: &New<'_>) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO purchases (id, idempotency_key, supplier, bought_on, invoice_no, note, total_paisa, paid_paisa,
                                tax_paisa, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(new.id)
    .bind(new.key)
    .bind(new.supplier)
    .bind(new.bought_on)
    .bind(new.invoice_no)
    .bind(new.note)
    .bind(new.total_paisa)
    .bind(new.paid_paisa)
    .bind(new.tax_paisa)
    .bind(new.staff)
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

pub async fn insert_item(
    transaction: &mut PgConnection,
    purchase: Uuid,
    item: &Item,
    position: i32,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO purchase_items (id, purchase_id, variant_id, title, quantity, cost_paisa, expiry, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(Uuid::now_v7())
    .bind(purchase)
    .bind(item.variant_id)
    .bind(&item.title)
    .bind(item.quantity)
    .bind(item.cost_paisa)
    .bind(&item.expiry)
    .bind(position)
    .execute(transaction)
    .await?;
    Ok(())
}

/// The new cost of a piece, and the new selling price when one was typed.
pub async fn set_cost(
    transaction: &mut PgConnection,
    variant: Uuid,
    cost_paisa: i64,
    price_paisa: Option<i64>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE variants SET cost_paisa = $2, price_paisa = COALESCE($3, price_paisa), updated_at = now() WHERE id = $1",
    )
    .bind(variant)
    .bind(cost_paisa)
    .bind(price_paisa)
    .execute(transaction)
    .await?;
    Ok(())
}

/// The month printed on the packs that arrived on an empty shelf. Not stamped: it was not typed by hand.
pub async fn set_expiry(
    transaction: &mut PgConnection,
    product: Uuid,
    month: &str,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE products SET expiry = $2, updated_at = now() WHERE id = $1")
        .bind(product)
        .bind(month)
        .execute(transaction)
        .await?;
    Ok(())
}

pub async fn by_key(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<Purchase>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM purchases WHERE idempotency_key = $1"
    )))
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Locked until the transaction ends. `None`: not there, or deleted (also when someone deleted it while we waited).
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Purchase>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM purchases WHERE id = $1 AND deleted_at IS NULL FOR UPDATE"
    )))
    .bind(id)
    .fetch_optional(transaction)
    .await
}

pub async fn items(db: impl PgExecutor<'_>, purchases: &[Uuid]) -> sqlx::Result<Vec<Item>> {
    sqlx::query_as(
        "SELECT purchase_id, variant_id, title, quantity, cost_paisa, expiry FROM purchase_items
         WHERE purchase_id = ANY($1) ORDER BY purchase_id, position",
    )
    .bind(purchases)
    .fetch_all(db)
    .await
}

pub async fn mark_deleted(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE purchases SET deleted_at = now(), updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(transaction)
        .await?;
    Ok(())
}

pub struct Papers<'a> {
    pub supplier: &'a str,
    pub bought_on: NaiveDate,
    pub invoice_no: Option<&'a str>,
    pub note: Option<&'a str>,
    pub tax_paisa: i64,
}

pub async fn change(
    transaction: &mut PgConnection,
    id: Uuid,
    papers: &Papers<'_>,
) -> sqlx::Result<Purchase> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "UPDATE purchases SET supplier = $2, bought_on = $3, invoice_no = $4, note = $5, tax_paisa = $6,
                updated_at = now()
         WHERE id = $1 RETURNING {COLUMNS}"
    )))
    .bind(id)
    .bind(papers.supplier)
    .bind(papers.bought_on)
    .bind(papers.invoice_no)
    .bind(papers.note)
    .bind(papers.tax_paisa)
    .fetch_one(transaction)
    .await
}

/// The purchases that arrived in the month starting on `first`, newest first.
pub async fn month(db: &PgPool, first: NaiveDate) -> sqlx::Result<Vec<Purchase>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM purchases
         WHERE deleted_at IS NULL AND bought_on >= $1 AND bought_on < ($1::date + interval '1 month')::date
         ORDER BY bought_on DESC, created_at DESC"
    )))
    .bind(first)
    .fetch_all(db)
    .await
}

/// Every supplier with something still owed, by name; the name as last typed.
pub async fn dues(db: &PgPool) -> sqlx::Result<Vec<(String, i64)>> {
    sqlx::query_as(
        "SELECT (array_agg(btrim(supplier) ORDER BY bought_on DESC, created_at DESC))[1] AS name,
                sum(total_paisa - paid_paisa)::bigint
         FROM purchases WHERE deleted_at IS NULL
         GROUP BY lower(btrim(supplier))
         HAVING sum(total_paisa - paid_paisa) > 0
         ORDER BY 1",
    )
    .fetch_all(db)
    .await
}

/// Every supplier bought from, for the name box to suggest.
pub async fn suppliers(db: &PgPool) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar(
        "SELECT (array_agg(btrim(supplier) ORDER BY bought_on DESC, created_at DESC))[1] FROM purchases
         WHERE deleted_at IS NULL GROUP BY lower(btrim(supplier)) ORDER BY 1",
    )
    .fetch_all(db)
    .await
}

/// A supplier's purchases not yet paid in full, oldest first, locked: `(id, still owed)`.
pub async fn open_for(
    transaction: &mut PgConnection,
    supplier: &str,
) -> sqlx::Result<Vec<(Uuid, i64)>> {
    sqlx::query_as(
        "SELECT id, total_paisa - paid_paisa FROM purchases
         WHERE deleted_at IS NULL AND lower(btrim(supplier)) = lower(btrim($1)) AND total_paisa > paid_paisa
         ORDER BY bought_on, created_at
         FOR UPDATE",
    )
    .bind(supplier)
    .fetch_all(transaction)
    .await
}

/// What is owed to one supplier now.
pub async fn owed_to(db: impl PgExecutor<'_>, supplier: &str) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT COALESCE(sum(total_paisa - paid_paisa), 0)::bigint FROM purchases
         WHERE deleted_at IS NULL AND lower(btrim(supplier)) = lower(btrim($1))",
    )
    .bind(supplier)
    .fetch_one(db)
    .await
}

/// The supplier's name as last typed on a purchase.
pub async fn name_of(db: impl PgExecutor<'_>, supplier: &str) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "SELECT btrim(supplier) FROM purchases
         WHERE deleted_at IS NULL AND lower(btrim(supplier)) = lower(btrim($1))
         ORDER BY bought_on DESC, created_at DESC LIMIT 1",
    )
    .bind(supplier)
    .fetch_optional(db)
    .await
}

pub async fn add_paid(transaction: &mut PgConnection, id: Uuid, paisa: i64) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE purchases SET paid_paisa = paid_paisa + $2, updated_at = now() WHERE id = $1",
    )
    .bind(id)
    .bind(paisa)
    .execute(transaction)
    .await?;
    Ok(())
}

/// `false`: this key was used before.
pub async fn insert_payment(
    transaction: &mut PgConnection,
    key: Uuid,
    supplier: &str,
    paisa: i64,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO supplier_payments (id, idempotency_key, supplier, amount_paisa, staff_id)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(supplier)
    .bind(paisa)
    .bind(staff)
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

/// The supplier a payment with this key went to.
pub async fn payment_supplier(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("SELECT supplier FROM supplier_payments WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

#[derive(Debug, sqlx::FromRow)]
pub struct Low {
    pub variant_id: Uuid,
    pub title: String,
    pub thumbnail: Option<String>,
    pub available: i64,
    pub sold_30: i64,
    pub supplier: Option<String>,
    pub last_cost_paisa: Option<i64>,
}

/// Counted, published goods with five or fewer free (spec/04 4.5.7): sold in the last 30 Dhaka days (orders not
/// cancelled), and who supplied them last at what cost.
pub async fn running_low(db: &PgPool) -> sqlx::Result<Vec<Low>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "WITH sold AS (
             SELECT oi.variant_id, sum(oi.quantity)::bigint AS n
             FROM order_items oi JOIN orders o ON o.id = oi.order_id
             WHERE o.status <> 'cancelled'
               AND o.created_at >= ((now() AT TIME ZONE 'Asia/Dhaka')::date - 29)::timestamp AT TIME ZONE 'Asia/Dhaka'
             GROUP BY oi.variant_id),
         last AS (
             SELECT DISTINCT ON (pi.variant_id) pi.variant_id, btrim(pu.supplier) AS supplier, pi.cost_paisa
             FROM purchase_items pi JOIN purchases pu ON pu.id = pi.purchase_id
             WHERE pu.deleted_at IS NULL
             ORDER BY pi.variant_id, pu.bought_on DESC, pu.created_at DESC)
         SELECT v.id AS variant_id, {TITLE} AS title,
                (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1) AS thumbnail,
                (v.on_hand - v.reserved)::bigint AS available, COALESCE(sold.n, 0) AS sold_30,
                last.supplier, last.cost_paisa AS last_cost_paisa
         FROM variants v JOIN products p ON p.id = v.product_id
         LEFT JOIN sold ON sold.variant_id = v.id
         LEFT JOIN last ON last.variant_id = v.id
         WHERE v.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published' AND v.stock_tracked
           AND v.on_hand - v.reserved <= 5"
    )))
    .fetch_all(db)
    .await
}
