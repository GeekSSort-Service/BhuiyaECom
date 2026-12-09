//! Automatic sales (spec/04 4.8). A sale is a rule; the price it gives is worked out when it is read
//! (`domain::sale::best`), from the variant's price at that moment.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgExecutor};
use uuid::Uuid;

use crate::domain::discount::Off;
use crate::domain::money::{Money, MoneyError};
use crate::domain::sale;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Sale {
    pub id: Uuid,
    pub name: String,
    /// `percent` or `fixed`.
    pub kind: String,
    pub percent: Option<i32>,
    pub amount_paisa: Option<i64>,
    /// `all`, `category` or `products`.
    pub scope: String,
    pub active: bool,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub category_ids: Vec<Uuid>,
    pub product_ids: Vec<Uuid>,
    /// Products it covers now (not deleted), whatever their price.
    pub products: i64,
}

impl Sale {
    pub fn off(&self) -> Option<Off> {
        off_of(&self.kind, self.percent, self.amount_paisa)
    }
}

fn off_of(kind: &str, percent: Option<i32>, amount_paisa: Option<i64>) -> Option<Off> {
    match kind {
        "percent" => percent
            .and_then(|p| u32::try_from(p).ok())
            .map(Off::Percent),
        "fixed" => amount_paisa.map(|a| Off::Fixed(Money::from_paisa(a))),
        _ => None,
    }
}

/// What a new sale or a change holds, checked.
pub struct Fields {
    pub name: String,
    pub off: Off,
    pub scope: &'static str,
    pub category_ids: Vec<Uuid>,
    pub product_ids: Vec<Uuid>,
    pub active: bool,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
}

const SELECT: &str = "SELECT s.id, s.name, s.kind, s.percent, s.amount_paisa, s.scope, s.active, s.starts_at, s.ends_at,
            s.created_at,
            ARRAY(SELECT category_id FROM automatic_sale_categories WHERE sale_id = s.id ORDER BY category_id) AS category_ids,
            ARRAY(SELECT product_id FROM automatic_sale_products WHERE sale_id = s.id ORDER BY product_id) AS product_ids,
            (SELECT count(*) FROM products p
              WHERE p.deleted_at IS NULL AND (
                    s.scope = 'all'
                 OR (s.scope = 'products' AND p.id IN (SELECT product_id FROM automatic_sale_products WHERE sale_id = s.id))
                 OR (s.scope = 'category' AND p.id IN (
                        SELECT pc.product_id FROM product_categories pc
                        JOIN automatic_sale_categories sc ON sc.category_id = pc.category_id
                        WHERE sc.sale_id = s.id)))) AS products
     FROM automatic_sales s";

/// Every sale that is not deleted, newest first.
pub async fn list(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<Sale>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{SELECT} WHERE s.deleted_at IS NULL ORDER BY s.created_at DESC, s.id DESC"
    )))
    .fetch_all(db)
    .await
}

pub async fn one(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Sale>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{SELECT} WHERE s.id = $1 AND s.deleted_at IS NULL"
    )))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// The sale, held until the transaction ends, so two changes happen one after the other.
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Sale>> {
    let found: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM automatic_sales WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await?;
    match found {
        Some(id) => one(&mut *transaction, id).await,
        None => Ok(None),
    }
}

pub async fn by_key(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM automatic_sales WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

fn value(off: Off) -> (&'static str, Option<i32>, Option<i64>) {
    match off {
        Off::Percent(p) => ("percent", i32::try_from(p).ok(), None),
        Off::Fixed(amount) => ("fixed", None, Some(amount.paisa())),
    }
}

/// `Ok(false)`: this key was used before, nothing was saved.
pub async fn insert(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    fields: &Fields,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let (kind, percent, amount) = value(fields.off);
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO automatic_sales (id, idempotency_key, name, kind, percent, amount_paisa, scope, active, starts_at,
                                      ends_at, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(id)
    .bind(key)
    .bind(&fields.name)
    .bind(kind)
    .bind(percent)
    .bind(amount)
    .bind(fields.scope)
    .bind(fields.active)
    .bind(fields.starts_at)
    .bind(fields.ends_at)
    .bind(staff)
    .fetch_optional(&mut *transaction)
    .await?;
    if made.is_none() {
        return Ok(false);
    }
    set_targets(transaction, id, fields).await?;
    Ok(true)
}

pub async fn update(transaction: &mut PgConnection, id: Uuid, fields: &Fields) -> sqlx::Result<()> {
    let (kind, percent, amount) = value(fields.off);
    sqlx::query(
        "UPDATE automatic_sales SET name = $2, kind = $3, percent = $4, amount_paisa = $5, scope = $6, active = $7,
                starts_at = $8, ends_at = $9, updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(&fields.name)
    .bind(kind)
    .bind(percent)
    .bind(amount)
    .bind(fields.scope)
    .bind(fields.active)
    .bind(fields.starts_at)
    .bind(fields.ends_at)
    .execute(&mut *transaction)
    .await?;
    set_targets(transaction, id, fields).await
}

/// The categories and products it covers, replaced. Ones that do not exist fail with the database's foreign key.
async fn set_targets(
    transaction: &mut PgConnection,
    id: Uuid,
    fields: &Fields,
) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM automatic_sale_categories WHERE sale_id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query("DELETE FROM automatic_sale_products WHERE sale_id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    if fields.scope == "category" {
        sqlx::query(
            "INSERT INTO automatic_sale_categories (sale_id, category_id)
             SELECT $1, c FROM unnest($2::uuid[]) AS c ON CONFLICT DO NOTHING",
        )
        .bind(id)
        .bind(&fields.category_ids)
        .execute(&mut *transaction)
        .await?;
    }
    if fields.scope == "products" {
        sqlx::query(
            "INSERT INTO automatic_sale_products (sale_id, product_id)
             SELECT $1, p FROM unnest($2::uuid[]) AS p ON CONFLICT DO NOTHING",
        )
        .bind(id)
        .bind(&fields.product_ids)
        .execute(&mut *transaction)
        .await?;
    }
    Ok(())
}

pub async fn delete(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE automatic_sales SET deleted_at = now(), updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(transaction)
        .await?;
    Ok(())
}

/// Category names by id, products' titles by id: for the screen and History.
pub async fn names(
    db: impl PgExecutor<'_>,
    categories: &[Uuid],
    products: &[Uuid],
) -> sqlx::Result<HashMap<Uuid, String>> {
    let rows: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT id, name FROM categories WHERE id = ANY($1)
         UNION ALL SELECT id, title FROM products WHERE id = ANY($2)",
    )
    .bind(categories)
    .bind(products)
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().collect())
}

/// The live sales that cover each of these products, now (inside a transaction: when it began).
#[derive(Debug, Default)]
pub struct Offers {
    by_product: HashMap<Uuid, Vec<(Uuid, Off)>>,
}

/// A variant's price with the sales taken into account.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Priced {
    /// What the customer pays.
    pub price: Money,
    /// The sale that gave it; its regular price is then shown crossed out.
    pub sale: Option<Uuid>,
}

impl Offers {
    /// The lowest price for a variant of `product` whose own price is `regular`.
    pub fn price(&self, product: Uuid, regular: Money) -> Result<Priced, MoneyError> {
        let sales = self
            .by_product
            .get(&product)
            .map(Vec::as_slice)
            .unwrap_or_default();
        Ok(match sale::best(regular, sales.iter().copied())? {
            Some((sale, price)) => Priced {
                price,
                sale: Some(sale),
            },
            None => Priced {
                price: regular,
                sale: None,
            },
        })
    }
}

pub async fn offers(db: impl PgExecutor<'_>, products: &[Uuid]) -> sqlx::Result<Offers> {
    if products.is_empty() {
        return Ok(Offers::default());
    }
    #[derive(sqlx::FromRow)]
    struct Row {
        product_id: Uuid,
        id: Uuid,
        kind: String,
        percent: Option<i32>,
        amount_paisa: Option<i64>,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT p.id AS product_id, s.id, s.kind, s.percent, s.amount_paisa
         FROM unnest($1::uuid[]) AS p (id)
         JOIN automatic_sales s
           ON s.active AND s.deleted_at IS NULL
          AND (s.starts_at IS NULL OR s.starts_at <= now()) AND (s.ends_at IS NULL OR s.ends_at > now())
         WHERE s.scope = 'all'
            OR (s.scope = 'products' AND EXISTS (
                    SELECT 1 FROM automatic_sale_products sp WHERE sp.sale_id = s.id AND sp.product_id = p.id))
            OR (s.scope = 'category' AND EXISTS (
                    SELECT 1 FROM automatic_sale_categories sc
                    JOIN product_categories pc ON pc.category_id = sc.category_id
                    WHERE sc.sale_id = s.id AND pc.product_id = p.id))
         ORDER BY s.created_at, s.id",
    )
    .bind(products)
    .fetch_all(db)
    .await?;
    let mut offers = Offers::default();
    for row in rows {
        if let Some(off) = off_of(&row.kind, row.percent, row.amount_paisa) {
            offers
                .by_product
                .entry(row.product_id)
                .or_default()
                .push((row.id, off));
        }
    }
    Ok(offers)
}
