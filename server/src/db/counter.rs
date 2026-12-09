//! The till's records (spec/03): counter sales and their lines, returns, credit collected, held sales, closings and
//! the shop rules. Stock itself changes only in `db::stock`. Money is paisa.

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::counter::TillLayout;

/// A product as the till shows it: published, not deleted.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Item {
    pub variant_id: Uuid,
    pub product_id: Uuid,
    pub title: String,
    pub variant_title: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub thumbnail: Option<String>,
    pub price_paisa: i64,
    pub compare_at_paisa: Option<i64>,
    pub cost_paisa: Option<i64>,
    /// `None`: not counted.
    pub available: Option<i32>,
    pub product_tax_bp: Option<i32>,
}

const ITEM: &str = "SELECT v.id AS variant_id, p.id AS product_id, p.title, v.title AS variant_title, v.sku, v.barcode,
       (SELECT url FROM product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1) AS thumbnail,
       v.price_paisa, v.compare_at_paisa, v.cost_paisa,
       CASE WHEN v.stock_tracked THEN v.on_hand - v.reserved END AS available,
       (SELECT rate_bp FROM product_tax_rates r WHERE r.product_id = p.id) AS product_tax_bp
FROM variants v JOIN products p ON p.id = v.product_id
WHERE v.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published'";

/// These variants, if they can be sold.
pub async fn items(db: impl PgExecutor<'_>, variants: &[Uuid]) -> sqlx::Result<Vec<Item>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!("{ITEM} AND v.id = ANY($1)")))
        .bind(variants)
        .fetch_all(db)
        .await
}

/// Variants whose barcode or SKU is exactly `code`.
pub async fn by_code(db: &PgPool, code: &str) -> sqlx::Result<Vec<Item>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ITEM} AND (v.barcode = $1 OR v.sku = $1) ORDER BY p.title, v.position LIMIT 5"
    )))
    .bind(code)
    .fetch_all(db)
    .await
}

/// The variants of the first `products` products whose name holds `words`, by name.
pub async fn by_name(db: &PgPool, words: &str, products: i64) -> sqlx::Result<Vec<Item>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ITEM} AND p.id IN (
             SELECT id FROM products WHERE deleted_at IS NULL AND status = 'published'
               AND (title ILIKE '%' || $1 || '%' OR coalesce(subtitle, '') ILIKE '%' || $1 || '%')
             ORDER BY title, id LIMIT $2)
         ORDER BY p.title, p.id, v.position"
    )))
    .bind(
        words
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_"),
    )
    .bind(products)
    .fetch_all(db)
    .await
}

/// A page of products by name, in a category when one is given; `(variants, how many products in all)`.
pub async fn page(
    db: &PgPool,
    category: Option<Uuid>,
    offset: i64,
    limit: i64,
) -> sqlx::Result<(Vec<Item>, i64)> {
    let wanted = "SELECT id, title FROM products p WHERE deleted_at IS NULL AND status = 'published'
                    AND ($1::uuid IS NULL OR EXISTS (SELECT 1 FROM product_categories c
                                                     WHERE c.product_id = p.id AND c.category_id = $1))";
    let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM ({wanted}) w"
    )))
    .bind(category)
    .fetch_one(db)
    .await?;
    let items = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ITEM} AND p.id IN (SELECT id FROM ({wanted} ORDER BY title, id OFFSET $2 LIMIT $3) w)
         ORDER BY p.title, p.id, v.position"
    )))
    .bind(category)
    .bind(offset)
    .bind(limit)
    .fetch_all(db)
    .await?;
    Ok((items, count))
}

/// The top categories, for the till's tabs: `(id, name)`.
pub async fn categories(db: &PgPool) -> sqlx::Result<Vec<(Uuid, String)>> {
    sqlx::query_as("SELECT id, name FROM categories WHERE parent_id IS NULL AND active ORDER BY position, name")
        .fetch_all(db)
        .await
}

/// Another variant that already has this barcode.
pub async fn barcode_taken(db: &PgPool, code: &str, variant: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM variants WHERE barcode = $1 AND id <> $2 AND deleted_at IS NULL)",
    )
    .bind(code)
    .bind(variant)
    .fetch_one(db)
    .await
}

/// The title of the product, when the variant is there.
pub async fn set_barcode(
    transaction: &mut PgConnection,
    variant: Uuid,
    code: &str,
) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "UPDATE variants v SET barcode = $2, updated_at = now() FROM products p
         WHERE v.id = $1 AND v.deleted_at IS NULL AND p.id = v.product_id RETURNING p.title",
    )
    .bind(variant)
    .bind(code)
    .fetch_optional(transaction)
    .await
}

pub struct NewSale<'a> {
    pub id: Uuid,
    pub key: Uuid,
    pub staff: Uuid,
    pub phone: Option<&'a str>,
    pub name: Option<&'a str>,
    pub items_paisa: i64,
    pub discount_paisa: i64,
    pub tax_paisa: i64,
    pub tax_included: bool,
    pub total_paisa: i64,
    pub payment: &'a str,
    pub parts: [i64; 4],
    pub bkash_trx: Option<&'a str>,
    pub received_paisa: Option<i64>,
    /// Loyalty points spent on it, and what they took off (inside `discount_paisa`).
    pub points_used: i64,
    pub points_paisa: i64,
}

/// The sale's number; `Ok(None)`: this key was used before, nothing was written.
pub async fn insert_sale(
    transaction: &mut PgConnection,
    sale: &NewSale<'_>,
) -> sqlx::Result<Option<i64>> {
    let [cash, bkash, card, due] = sale.parts;
    sqlx::query_scalar(
        "INSERT INTO counter_sales (id, idempotency_key, staff_id, phone, name, items_paisa, discount_paisa, tax_paisa,
                                    tax_included, total_paisa, payment, cash_paisa, bkash_paisa, card_paisa,
                                    due_paisa, bkash_trx, received_paisa, points_used, points_paisa, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
                 clock_timestamp())
         ON CONFLICT ON CONSTRAINT counter_sales_once DO NOTHING
         RETURNING number",
    )
    .bind(sale.id)
    .bind(sale.key)
    .bind(sale.staff)
    .bind(sale.phone)
    .bind(sale.name)
    .bind(sale.items_paisa)
    .bind(sale.discount_paisa)
    .bind(sale.tax_paisa)
    .bind(sale.tax_included)
    .bind(sale.total_paisa)
    .bind(sale.payment)
    .bind(cash)
    .bind(bkash)
    .bind(card)
    .bind(due)
    .bind(sale.bkash_trx)
    .bind(sale.received_paisa)
    .bind(sale.points_used)
    .bind(sale.points_paisa)
    .fetch_optional(transaction)
    .await
}

pub struct NewLine<'a> {
    pub sale: Uuid,
    pub item: &'a Item,
    pub quantity: i32,
    pub from_shelf: i32,
    pub discount_paisa: i64,
    pub tax_paisa: i64,
    pub position: i32,
}

pub async fn insert_line(transaction: &mut PgConnection, line: &NewLine<'_>) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO counter_sale_items (id, sale_id, variant_id, product_id, title, variant_title, sku, thumbnail,
                                         quantity, from_shelf, unit_price_paisa, discount_paisa, tax_paisa,
                                         unit_cost_paisa, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)",
    )
    .bind(Uuid::now_v7())
    .bind(line.sale)
    .bind(line.item.variant_id)
    .bind(line.item.product_id)
    .bind(&line.item.title)
    .bind(&line.item.variant_title)
    .bind(&line.item.sku)
    .bind(&line.item.thumbnail)
    .bind(line.quantity)
    .bind(line.from_shelf)
    .bind(line.item.price_paisa)
    .bind(line.discount_paisa)
    .bind(line.tax_paisa)
    .bind(line.item.cost_paisa)
    .bind(line.position)
    .execute(transaction)
    .await?;
    Ok(())
}

pub async fn sale_by_key(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM counter_sales WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

/// The sale that a bKash ID paid for.
pub async fn sale_by_trx(db: &PgPool, trx: &str) -> sqlx::Result<Option<i64>> {
    sqlx::query_scalar("SELECT number FROM counter_sales WHERE bkash_trx = $1")
        .bind(trx)
        .fetch_optional(db)
        .await
}

pub async fn sale_by_number(db: &PgPool, number: i64) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM counter_sales WHERE number = $1")
        .bind(number)
        .fetch_optional(db)
        .await
}

/// A sale with what happened to it since.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Sale {
    pub id: Uuid,
    pub number: i64,
    pub created_at: DateTime<Utc>,
    pub staff_name: String,
    pub phone: Option<String>,
    pub name: Option<String>,
    pub items_paisa: i64,
    pub discount_paisa: i64,
    pub tax_paisa: i64,
    pub tax_included: bool,
    pub total_paisa: i64,
    pub payment: String,
    pub cash_paisa: i64,
    pub bkash_paisa: i64,
    pub card_paisa: i64,
    pub due_paisa: i64,
    pub bkash_trx: Option<String>,
    pub received_paisa: Option<i64>,
    pub points_used: i64,
    pub points_paisa: i64,
    /// Credit collected since.
    pub collected_paisa: i64,
    /// Returns taken off what was owed.
    pub returned_due_paisa: i64,
    /// Money given back.
    pub refunded_paisa: i64,
}

const SALE: &str = "SELECT s.id, s.number, s.created_at, u.name AS staff_name, s.phone, s.name, s.items_paisa,
       s.discount_paisa, s.tax_paisa, s.tax_included, s.total_paisa, s.payment, s.cash_paisa, s.bkash_paisa,
       s.card_paisa, s.due_paisa, s.bkash_trx, s.received_paisa, s.points_used, s.points_paisa,
       (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_due_parts d WHERE d.sale_id = s.id)
           AS collected_paisa,
       (SELECT coalesce(sum(off_due_paisa), 0)::bigint FROM counter_returns r WHERE r.sale_id = s.id)
           AS returned_due_paisa,
       (SELECT coalesce(sum(amount_paisa - off_due_paisa), 0)::bigint FROM counter_returns r WHERE r.sale_id = s.id)
           AS refunded_paisa
FROM counter_sales s JOIN staff_users u ON u.id = s.staff_id";

pub async fn sale(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Sale>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!("{SALE} WHERE s.id = $1")))
        .bind(id)
        .fetch_optional(db)
        .await
}

/// The sale, held until the transaction ends: of two returns at once, the second waits and sees the first.
pub async fn lock_sale(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Sale>> {
    let held: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM counter_sales WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *transaction)
            .await?;
    match held {
        Some(id) => sale(transaction, id).await,
        None => Ok(None),
    }
}

/// The newest sales made since `since`, at most `most`.
pub async fn sales_since(db: &PgPool, since: DateTime<Utc>, most: i64) -> sqlx::Result<Vec<Sale>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{SALE} WHERE s.created_at >= $1 ORDER BY s.created_at DESC, s.number DESC LIMIT $2"
    )))
    .bind(since)
    .bind(most)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Line {
    pub id: Uuid,
    pub sale_id: Uuid,
    pub variant_id: Uuid,
    pub title: String,
    pub variant_title: String,
    pub sku: Option<String>,
    pub thumbnail: Option<String>,
    pub quantity: i32,
    pub from_shelf: i32,
    pub returned: i32,
    pub unit_price_paisa: i64,
    pub discount_paisa: i64,
    pub tax_paisa: i64,
    /// Given back for this line so far, and the tax in it.
    pub refunded_paisa: i64,
    pub refunded_tax_paisa: i64,
}

pub async fn lines(db: impl PgExecutor<'_>, sales: &[Uuid]) -> sqlx::Result<Vec<Line>> {
    sqlx::query_as(
        "SELECT i.id, i.sale_id, i.variant_id, i.title, i.variant_title, i.sku, i.thumbnail, i.quantity, i.from_shelf,
                i.returned, i.unit_price_paisa, i.discount_paisa, i.tax_paisa,
                coalesce((SELECT sum(refund_paisa) FROM counter_return_items r WHERE r.sale_item_id = i.id), 0)::bigint
                    AS refunded_paisa,
                coalesce((SELECT sum(tax_paisa) FROM counter_return_items r WHERE r.sale_item_id = i.id), 0)::bigint
                    AS refunded_tax_paisa
         FROM counter_sale_items i WHERE i.sale_id = ANY($1) ORDER BY i.sale_id, i.position",
    )
    .bind(sales)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Returned {
    pub sale_id: Uuid,
    pub amount_paisa: i64,
    pub refund_by: String,
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}

pub async fn returns(db: impl PgExecutor<'_>, sales: &[Uuid]) -> sqlx::Result<Vec<Returned>> {
    sqlx::query_as(
        "SELECT sale_id, amount_paisa, refund_by, note, created_at FROM counter_returns
         WHERE sale_id = ANY($1) ORDER BY created_at",
    )
    .bind(sales)
    .fetch_all(db)
    .await
}

/// Changes how a sale was paid (one method only). The bKash ID is checked by its UNIQUE rule.
pub async fn set_payment(
    transaction: &mut PgConnection,
    id: Uuid,
    payment: &str,
    parts: [i64; 4],
    trx: Option<&str>,
) -> sqlx::Result<()> {
    let [cash, bkash, card, due] = parts;
    sqlx::query(
        "UPDATE counter_sales SET payment = $2, cash_paisa = $3, bkash_paisa = $4, card_paisa = $5, due_paisa = $6,
                                  bkash_trx = $7
         WHERE id = $1",
    )
    .bind(id)
    .bind(payment)
    .bind(cash)
    .bind(bkash)
    .bind(card)
    .bind(due)
    .bind(trx)
    .execute(transaction)
    .await?;
    Ok(())
}

/// `Ok(false)`: this key was used before, nothing was written.
pub async fn insert_return(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    sale: Uuid,
    refund_by: &str,
    note: Option<&str>,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO counter_returns (id, idempotency_key, sale_id, amount_paisa, refund_by, note, staff_id, created_at)
         VALUES ($1, $2, $3, 0, $4, $5, $6, clock_timestamp())
         ON CONFLICT ON CONSTRAINT counter_returns_once DO NOTHING RETURNING id",
    )
    .bind(id)
    .bind(key)
    .bind(sale)
    .bind(refund_by)
    .bind(note)
    .bind(staff)
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

pub async fn set_return_amount(
    transaction: &mut PgConnection,
    id: Uuid,
    amount: i64,
    off_due: i64,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE counter_returns SET amount_paisa = $2, off_due_paisa = $3 WHERE id = $1")
        .bind(id)
        .bind(amount)
        .bind(off_due)
        .execute(transaction)
        .await?;
    Ok(())
}

/// `(sale, amount, refund_by, off_due)` of the return made with this key.
pub async fn return_by_key(
    db: impl PgExecutor<'_>,
    key: Uuid,
) -> sqlx::Result<Option<(Uuid, i64, String, i64)>> {
    sqlx::query_as(
        "SELECT sale_id, amount_paisa, refund_by, off_due_paisa FROM counter_returns WHERE idempotency_key = $1",
    )
    .bind(key)
    .fetch_optional(db)
    .await
}

pub struct ReturnLine {
    pub return_id: Uuid,
    pub item: Uuid,
    pub quantity: i32,
    pub refund_paisa: i64,
    pub tax_paisa: i64,
    pub to_shelf: i32,
}

/// Marks the pieces as returned, if that many are still out. `false`: they are not; nothing changed.
pub async fn mark_returned(
    transaction: &mut PgConnection,
    item: Uuid,
    quantity: i32,
) -> sqlx::Result<bool> {
    let marked: Option<Uuid> = sqlx::query_scalar(
        "UPDATE counter_sale_items SET returned = returned + $2 WHERE id = $1 AND returned + $2 <= quantity
         RETURNING id",
    )
    .bind(item)
    .bind(quantity)
    .fetch_optional(transaction)
    .await?;
    Ok(marked.is_some())
}

pub async fn insert_return_line(
    transaction: &mut PgConnection,
    line: &ReturnLine,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO counter_return_items (id, return_id, sale_item_id, quantity, refund_paisa, tax_paisa, to_shelf)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(Uuid::now_v7())
    .bind(line.return_id)
    .bind(line.item)
    .bind(line.quantity)
    .bind(line.refund_paisa)
    .bind(line.tax_paisa)
    .bind(line.to_shelf)
    .execute(transaction)
    .await?;
    Ok(())
}

/// A credit sale with something still owed on it, or that had.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Credit {
    pub sale_id: Uuid,
    pub number: i64,
    pub created_at: DateTime<Utc>,
    pub phone: String,
    pub name: Option<String>,
    pub due_paisa: i64,
    pub collected_paisa: i64,
    pub returned_due_paisa: i64,
}

const CREDIT: &str = "SELECT s.id AS sale_id, s.number, s.created_at, s.phone, s.name, s.due_paisa,
       (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_due_parts d WHERE d.sale_id = s.id)
           AS collected_paisa,
       (SELECT coalesce(sum(off_due_paisa), 0)::bigint FROM counter_returns r WHERE r.sale_id = s.id)
           AS returned_due_paisa
FROM counter_sales s WHERE s.due_paisa > 0 AND s.phone IS NOT NULL";

/// Every credit sale, oldest first.
pub async fn credits(db: &PgPool) -> sqlx::Result<Vec<Credit>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{CREDIT} ORDER BY s.created_at, s.number"
    )))
    .fetch_all(db)
    .await
}

/// One number's credit sales, oldest first, held: of two collections at once the second waits and sees the first.
pub async fn credits_of_held(
    transaction: &mut PgConnection,
    phone: &str,
) -> sqlx::Result<Vec<Credit>> {
    sqlx::query(
        "SELECT id FROM counter_sales WHERE phone = $1 AND due_paisa > 0 ORDER BY id FOR UPDATE",
    )
    .bind(phone)
    .execute(&mut *transaction)
    .await?;
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{CREDIT} AND s.phone = $1 ORDER BY s.created_at, s.number"
    )))
    .bind(phone)
    .fetch_all(transaction)
    .await
}

/// `Ok(false)`: this key was used before, nothing was written.
pub async fn insert_due_payment(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    phone: &str,
    amount: i64,
    method: &str,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO counter_due_payments (id, idempotency_key, phone, amount_paisa, method, staff_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())
         ON CONFLICT ON CONSTRAINT counter_due_payments_once DO NOTHING RETURNING id",
    )
    .bind(id)
    .bind(key)
    .bind(phone)
    .bind(amount)
    .bind(method)
    .bind(staff)
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

pub async fn insert_due_part(
    transaction: &mut PgConnection,
    payment: Uuid,
    sale: Uuid,
    amount: i64,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO counter_due_parts (payment_id, sale_id, amount_paisa) VALUES ($1, $2, $3)",
    )
    .bind(payment)
    .bind(sale)
    .bind(amount)
    .execute(transaction)
    .await?;
    Ok(())
}

/// `(phone, amount, method)` of the collection made with this key.
pub async fn due_payment_by_key(
    db: impl PgExecutor<'_>,
    key: Uuid,
) -> sqlx::Result<Option<(String, i64, String)>> {
    sqlx::query_as(
        "SELECT phone, amount_paisa, method FROM counter_due_payments WHERE idempotency_key = $1",
    )
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Money in and out since `since`, for the day's figures.
#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct Day {
    pub count: i64,
    pub cash_paisa: i64,
    pub bkash_paisa: i64,
    pub card_paisa: i64,
    pub due_paisa: i64,
    pub collected_cash_paisa: i64,
    pub collected_bkash_paisa: i64,
    pub collected_card_paisa: i64,
    pub refunded_cash_paisa: i64,
    pub refunded_bkash_paisa: i64,
    pub refunded_card_paisa: i64,
    pub refunded_due_paisa: i64,
}

pub async fn day(db: &PgPool, since: DateTime<Utc>) -> sqlx::Result<Day> {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM counter_sales WHERE created_at >= $1) AS count,
                (SELECT coalesce(sum(cash_paisa), 0)::bigint FROM counter_sales WHERE created_at >= $1) AS cash_paisa,
                (SELECT coalesce(sum(bkash_paisa), 0)::bigint FROM counter_sales WHERE created_at >= $1) AS bkash_paisa,
                (SELECT coalesce(sum(card_paisa), 0)::bigint FROM counter_sales WHERE created_at >= $1) AS card_paisa,
                (SELECT coalesce(sum(due_paisa), 0)::bigint FROM counter_sales WHERE created_at >= $1) AS due_paisa,
                (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_due_payments
                  WHERE created_at >= $1 AND method = 'cash') AS collected_cash_paisa,
                (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_due_payments
                  WHERE created_at >= $1 AND method = 'bkash') AS collected_bkash_paisa,
                (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_due_payments
                  WHERE created_at >= $1 AND method = 'card') AS collected_card_paisa,
                (SELECT coalesce(sum(amount_paisa - off_due_paisa), 0)::bigint FROM counter_returns
                  WHERE created_at >= $1 AND refund_by = 'cash') AS refunded_cash_paisa,
                (SELECT coalesce(sum(amount_paisa - off_due_paisa), 0)::bigint FROM counter_returns
                  WHERE created_at >= $1 AND refund_by = 'bkash') AS refunded_bkash_paisa,
                (SELECT coalesce(sum(amount_paisa - off_due_paisa), 0)::bigint FROM counter_returns
                  WHERE created_at >= $1 AND refund_by = 'card') AS refunded_card_paisa,
                (SELECT coalesce(sum(off_due_paisa), 0)::bigint FROM counter_returns
                  WHERE created_at >= $1) AS refunded_due_paisa",
    )
    .bind(since)
    .fetch_one(db)
    .await
}

/// The start of today, Dhaka time.
pub async fn this_morning(db: &PgPool) -> sqlx::Result<DateTime<Utc>> {
    sqlx::query_scalar(
        "SELECT ((now() AT TIME ZONE 'Asia/Dhaka')::date)::timestamp AT TIME ZONE 'Asia/Dhaka'",
    )
    .fetch_one(db)
    .await
}

/// `(sales, orders)` made with this phone number.
pub async fn customer(db: &PgPool, phone: &str) -> sqlx::Result<(i64, i64, Option<String>)> {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM counter_sales WHERE phone = $1),
                (SELECT count(*) FROM orders WHERE phone = $1),
                coalesce((SELECT name FROM counter_sales WHERE phone = $1 AND name IS NOT NULL
                          ORDER BY created_at DESC LIMIT 1),
                         (SELECT trim(first_name || ' ' || last_name) FROM orders WHERE phone = $1
                          ORDER BY created_at DESC LIMIT 1))",
    )
    .bind(phone)
    .fetch_one(db)
    .await
}

/// What is in the drawer and not yet counted by a closing.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Drawer {
    pub opening_paisa: i64,
    pub since: Option<DateTime<Utc>>,
    pub sales: i64,
    pub cash_sales_paisa: i64,
    pub cash_collected_paisa: i64,
    pub cash_refunds_paisa: i64,
}

pub async fn drawer(db: impl PgExecutor<'_>) -> sqlx::Result<Drawer> {
    sqlx::query_as(
        "SELECT coalesce((SELECT carried_paisa FROM counter_closings ORDER BY created_at DESC, id DESC LIMIT 1), 0)
                    AS opening_paisa,
                (SELECT created_at FROM counter_closings ORDER BY created_at DESC, id DESC LIMIT 1) AS since,
                (SELECT count(*) FROM counter_sales WHERE closing_id IS NULL AND cash_paisa > 0) AS sales,
                (SELECT coalesce(sum(cash_paisa), 0)::bigint FROM counter_sales
                  WHERE closing_id IS NULL AND cash_paisa > 0) AS cash_sales_paisa,
                (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_due_payments
                  WHERE closing_id IS NULL AND method = 'cash') AS cash_collected_paisa,
                (SELECT coalesce(sum(amount_paisa - off_due_paisa), 0)::bigint FROM counter_returns
                  WHERE closing_id IS NULL AND refund_by = 'cash') AS cash_refunds_paisa",
    )
    .fetch_one(db)
    .await
}

/// The cash rows not counted yet become this closing's, and their sums are returned. A row another till is still
/// writing is not seen, so it falls to the next closing: nothing is counted twice or left out.
pub async fn claim(
    transaction: &mut PgConnection,
    closing: Uuid,
) -> sqlx::Result<(i64, i64, i64, i64)> {
    sqlx::query_as(
        "WITH s AS (UPDATE counter_sales SET closing_id = $1 WHERE closing_id IS NULL AND cash_paisa > 0
                    RETURNING cash_paisa),
              d AS (UPDATE counter_due_payments SET closing_id = $1 WHERE closing_id IS NULL AND method = 'cash'
                    RETURNING amount_paisa),
              r AS (UPDATE counter_returns SET closing_id = $1 WHERE closing_id IS NULL AND refund_by = 'cash'
                    RETURNING amount_paisa - off_due_paisa AS amount_paisa)
         SELECT (SELECT count(*) FROM s), (SELECT coalesce(sum(cash_paisa), 0)::bigint FROM s),
                (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM d),
                (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM r)",
    )
    .bind(closing)
    .fetch_one(transaction)
    .await
}

/// One closing at a time: the opening of one is what the one before left.
pub async fn lock_closings(transaction: &mut PgConnection) -> sqlx::Result<()> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('counter_closing'))")
        .execute(transaction)
        .await?;
    Ok(())
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Closing {
    pub id: Uuid,
    pub day: NaiveDate,
    pub opening_paisa: i64,
    pub sales: i32,
    pub cash_sales_paisa: i64,
    pub cash_collected_paisa: i64,
    pub cash_refunds_paisa: i64,
    pub expected_paisa: i64,
    pub counted_paisa: i64,
    pub difference_paisa: i64,
    pub carried_paisa: i64,
    pub note: Option<String>,
    pub closed_by: String,
    pub created_at: DateTime<Utc>,
}

const CLOSING: &str = "SELECT c.id, c.day, c.opening_paisa, c.sales, c.cash_sales_paisa, c.cash_collected_paisa,
       c.cash_refunds_paisa, c.expected_paisa, c.counted_paisa, c.difference_paisa, c.carried_paisa, c.note,
       u.name AS closed_by, c.created_at
FROM counter_closings c JOIN staff_users u ON u.id = c.closed_by";

pub struct NewClosing<'a> {
    pub id: Uuid,
    pub key: Uuid,
    pub opening_paisa: i64,
    pub sales: i32,
    pub cash_sales_paisa: i64,
    pub cash_collected_paisa: i64,
    pub cash_refunds_paisa: i64,
    pub expected_paisa: i64,
    pub counted_paisa: i64,
    pub carried_paisa: i64,
    pub note: Option<&'a str>,
    pub staff: Uuid,
}

/// `Ok(false)`: this key was used before, nothing was written.
pub async fn insert_closing(
    transaction: &mut PgConnection,
    new: &NewClosing<'_>,
) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO counter_closings (id, idempotency_key, day, opening_paisa, sales, cash_sales_paisa,
                                       cash_collected_paisa, cash_refunds_paisa, expected_paisa, counted_paisa,
                                       difference_paisa, carried_paisa, note, closed_by, created_at)
         VALUES ($1, $2, (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date, $3, $4, $5, $6, $7, $8, $9, $9 - $8,
                 $10, $11, $12, clock_timestamp())
         ON CONFLICT ON CONSTRAINT counter_closings_once DO NOTHING RETURNING id",
    )
    .bind(new.id)
    .bind(new.key)
    .bind(new.opening_paisa)
    .bind(new.sales)
    .bind(new.cash_sales_paisa)
    .bind(new.cash_collected_paisa)
    .bind(new.cash_refunds_paisa)
    .bind(new.expected_paisa)
    .bind(new.counted_paisa)
    .bind(new.carried_paisa)
    .bind(new.note)
    .bind(new.staff)
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

pub async fn closing(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Closing>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!("{CLOSING} WHERE c.id = $1")))
        .bind(id)
        .fetch_optional(db)
        .await
}

pub async fn closing_by_key(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<Closing>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{CLOSING} WHERE c.idempotency_key = $1"
    )))
    .bind(key)
    .fetch_optional(db)
    .await
}

/// The newest closings first.
pub async fn closings(db: impl PgExecutor<'_>, most: i64) -> sqlx::Result<Vec<Closing>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{CLOSING} ORDER BY c.created_at DESC, c.id DESC LIMIT $1"
    )))
    .bind(most)
    .fetch_all(db)
    .await
}

pub async fn correct_closing(
    transaction: &mut PgConnection,
    id: Uuid,
    counted: i64,
    carried: i64,
    note: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE counter_closings SET counted_paisa = $2, carried_paisa = $3, difference_paisa = $2 - expected_paisa,
                                     note = $4, updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(counted)
    .bind(carried)
    .bind(note)
    .execute(transaction)
    .await?;
    Ok(())
}

/// A message for the outbox worker, written in the same transaction as what it tells about.
pub async fn outbox(
    transaction: &mut PgConnection,
    kind: &str,
    payload: serde_json::Value,
) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO outbox (id, kind, payload) VALUES ($1, $2, $3)")
        .bind(Uuid::now_v7())
        .bind(kind)
        .bind(payload)
        .execute(transaction)
        .await?;
    Ok(())
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Held {
    pub id: Uuid,
    pub lines: serde_json::Value,
    pub phone: String,
    pub discount: String,
    pub created_by: String,
    pub created_at: DateTime<Utc>,
}

/// The 100 oldest.
pub async fn held(db: &PgPool) -> sqlx::Result<Vec<Held>> {
    sqlx::query_as(
        "SELECT h.id, h.lines, h.phone, h.discount, u.name AS created_by, h.created_at
         FROM counter_held h JOIN staff_users u ON u.id = h.created_by ORDER BY h.created_at, h.id LIMIT 100",
    )
    .fetch_all(db)
    .await
}

pub async fn hold(
    db: &PgPool,
    id: Uuid,
    lines: serde_json::Value,
    phone: &str,
    discount: &str,
    by: Uuid,
) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO counter_held (id, lines, phone, discount, created_by) VALUES ($1, $2, $3, $4, $5)")
        .bind(id)
        .bind(lines)
        .bind(phone)
        .bind(discount)
        .bind(by)
        .execute(db)
        .await?;
    Ok(())
}

/// Taking back one already taken is no error.
pub async fn unhold(db: &PgPool, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM counter_held WHERE id = $1")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

/// The shop rules (spec/03 2.7): the cashier's discount limit in percent (`None`: no limit) and the owner's phone for
/// the day-closed message.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Rules {
    pub cashier_discount_max: Option<u32>,
    pub owner_phone: Option<String>,
    pub till_layout: TillLayout,
}

const LAYOUT: &str = "rules.till_layout";
const LIMIT: &str = "rules.cashier_discount_max";
const OWNER_PHONE: &str = "rules.owner_phone";

pub async fn rules(db: impl PgExecutor<'_>) -> sqlx::Result<Rules> {
    let (limit, phone, layout): (Option<i64>, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT (SELECT (value #>> '{}')::bigint FROM settings WHERE key = $1 AND jsonb_typeof(value) = 'number'),
                (SELECT value #>> '{}' FROM settings WHERE key = $2 AND jsonb_typeof(value) = 'string'),
                (SELECT value #>> '{}' FROM settings WHERE key = $3 AND jsonb_typeof(value) = 'string')",
    )
    .bind(LIMIT)
    .bind(OWNER_PHONE)
    .bind(LAYOUT)
    .fetch_one(db)
    .await?;
    Ok(Rules {
        cashier_discount_max: limit
            .and_then(|l| u32::try_from(l).ok())
            .filter(|l| *l <= 100),
        owner_phone: phone,
        till_layout: layout
            .as_deref()
            .and_then(TillLayout::parse)
            .unwrap_or_default(),
    })
}

/// Saves the rules; `None` takes one away.
pub async fn save_rules(
    transaction: &mut PgConnection,
    rules: &Rules,
    by: Uuid,
) -> sqlx::Result<()> {
    let values = [
        (
            LIMIT,
            rules.cashier_discount_max.map(serde_json::Value::from),
        ),
        (
            OWNER_PHONE,
            rules.owner_phone.clone().map(serde_json::Value::from),
        ),
        (
            LAYOUT,
            Some(serde_json::Value::from(rules.till_layout.as_str())),
        ),
    ];
    for (key, value) in values {
        match value {
            Some(value) => {
                sqlx::query(
                    "INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
                     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by,
                                                     updated_at = now()",
                )
                .bind(key)
                .bind(value)
                .bind(by)
                .execute(&mut *transaction)
                .await?;
            }
            None => {
                sqlx::query("DELETE FROM settings WHERE key = $1")
                    .bind(key)
                    .execute(&mut *transaction)
                    .await?;
            }
        }
    }
    Ok(())
}

/// Held so that two owners saving at once write History in order.
pub async fn lock_rules(transaction: &mut PgConnection) -> sqlx::Result<Rules> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('shop_rules'))")
        .execute(&mut *transaction)
        .await?;
    rules(&mut *transaction).await
}

/// Which earlier sales. `None` lets everything through. Days are Dhaka days, both included.
#[derive(Debug, Default)]
pub struct PastFilter {
    pub number: Option<i64>,
    /// Part of the mobile number.
    pub phone: Option<String>,
    /// Part of the customer's name, any case.
    pub name: Option<String>,
    pub from: Option<NaiveDate>,
    pub to: Option<NaiveDate>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Past {
    pub id: Uuid,
    pub number: i64,
    pub created_at: DateTime<Utc>,
    pub name: Option<String>,
    pub phone: Option<String>,
    /// `2 × Fan, 1 × Brush`
    pub items: String,
    pub pieces: i64,
    pub cash_paisa: i64,
    pub bkash_paisa: i64,
    pub card_paisa: i64,
    pub due_paisa: i64,
    pub total_paisa: i64,
    /// Given back since, or taken off what was owed.
    pub returned_paisa: i64,
    pub sold_by: String,
}

macro_rules! past_matching {
    () => {
        "FROM counter_sales s JOIN staff_users u ON u.id = s.staff_id
         WHERE ($1::bigint IS NULL OR s.number = $1)
           AND ($2::text IS NULL OR position($2 IN s.phone) > 0)
           AND ($3::text IS NULL OR position(lower($3) IN lower(s.name)) > 0)
           AND ($4::date IS NULL OR s.created_at >= $4::date::timestamp AT TIME ZONE 'Asia/Dhaka')
           AND ($5::date IS NULL OR s.created_at < ($5::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka')"
    };
}

/// One page, newest first; and for everything that matches, how many and what they came to less what was given back.
pub async fn past(
    db: &PgPool,
    filter: &PastFilter,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Past>, i64, i64)> {
    let (count, total): (i64, i64) = sqlx::query_as(concat!(
        "SELECT count(*),
                coalesce(sum(s.total_paisa - (SELECT coalesce(sum(r.amount_paisa), 0) FROM counter_returns r
                                              WHERE r.sale_id = s.id)), 0)::bigint ",
        past_matching!()
    ))
    .bind(filter.number)
    .bind(&filter.phone)
    .bind(&filter.name)
    .bind(filter.from)
    .bind(filter.to)
    .fetch_one(db)
    .await?;
    let sales = sqlx::query_as(concat!(
        "SELECT s.id, s.number, s.created_at, s.name, s.phone,
                (SELECT string_agg(i.quantity || ' × ' || i.title
                        || CASE WHEN i.variant_title IN ('Default', 'Default variant', i.title) THEN ''
                                ELSE ' · ' || i.variant_title END, ', ' ORDER BY i.position)
                 FROM counter_sale_items i WHERE i.sale_id = s.id) AS items,
                (SELECT coalesce(sum(i.quantity), 0)::bigint FROM counter_sale_items i WHERE i.sale_id = s.id) AS pieces,
                s.cash_paisa, s.bkash_paisa, s.card_paisa, s.due_paisa, s.total_paisa,
                (SELECT coalesce(sum(r.amount_paisa), 0)::bigint FROM counter_returns r
                 WHERE r.sale_id = s.id) AS returned_paisa,
                u.name AS sold_by ",
        past_matching!(),
        " ORDER BY s.created_at DESC, s.id DESC LIMIT $6 OFFSET $7"
    ))
    .bind(filter.number)
    .bind(&filter.phone)
    .bind(&filter.name)
    .bind(filter.from)
    .bind(filter.to)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((sales, count, total))
}
