//! Products taxed differently from the shop, and a month's tax figures (spec/04 4.10).

use chrono::NaiveDate;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, sqlx::FromRow)]
pub struct MonthFigures {
    pub orders: i64,
    pub sales_paisa: i64,
    pub collected_paisa: i64,
    pub paid_paisa: i64,
}

/// The month starting on `first`, a Dhaka month: orders with a status in `sales`, counter sales less what was given
/// back on them, and purchases that arrived in it.
pub async fn month(db: &PgPool, first: NaiveDate, sales: &[&str]) -> sqlx::Result<MonthFigures> {
    sqlx::query_as(
        "WITH bounds AS (
             SELECT $1::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS starts,
                    ($1::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Dhaka' AS ends),
         counter AS (
             SELECT s.total_paisa
                        - (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM counter_returns r WHERE r.sale_id = s.id)
                        AS sales_paisa,
                    s.tax_paisa
                        - (SELECT coalesce(sum(ri.tax_paisa), 0)::bigint FROM counter_return_items ri
                           JOIN counter_sale_items i ON i.id = ri.sale_item_id WHERE i.sale_id = s.id)
                        AS tax_paisa
             FROM counter_sales s, bounds WHERE s.created_at >= starts AND s.created_at < ends)
         SELECT (SELECT count(*) FROM orders, bounds
                  WHERE status = ANY($2) AND created_at >= starts AND created_at < ends)
                + (SELECT count(*) FROM counter) AS orders,
                (SELECT COALESCE(sum(total_paisa), 0)::bigint FROM orders, bounds
                  WHERE status = ANY($2) AND created_at >= starts AND created_at < ends)
                + (SELECT COALESCE(sum(sales_paisa), 0)::bigint FROM counter) AS sales_paisa,
                (SELECT COALESCE(sum(tax_paisa), 0)::bigint FROM orders, bounds
                  WHERE status = ANY($2) AND created_at >= starts AND created_at < ends)
                + (SELECT COALESCE(sum(tax_paisa), 0)::bigint FROM counter) AS collected_paisa,
                (SELECT COALESCE(sum(tax_paisa), 0)::bigint FROM purchases
                  WHERE deleted_at IS NULL AND bought_on >= $1
                    AND bought_on < ($1::date + interval '1 month')::date) AS paid_paisa",
    )
    .bind(first)
    .bind(sales)
    .fetch_one(db)
    .await
}

/// `(product, title, thumbnail, rate)` by title.
pub async fn product_rates(db: &PgPool) -> sqlx::Result<Vec<(Uuid, String, Option<String>, i32)>> {
    sqlx::query_as(
        "SELECT r.product_id, COALESCE(p.title, 'A deleted product'),
                (SELECT url FROM product_images i WHERE i.product_id = r.product_id ORDER BY position LIMIT 1),
                r.rate_bp
         FROM product_tax_rates r LEFT JOIN products p ON p.id = r.product_id AND p.deleted_at IS NULL
         ORDER BY 2",
    )
    .fetch_all(db)
    .await
}

/// Gives these products their own rate, or puts them back to the shop's (`None`). Returns the titles of those that
/// exist; others are left out.
pub async fn set_rates(
    transaction: &mut PgConnection,
    products: &[Uuid],
    rate_bp: Option<i32>,
) -> sqlx::Result<Vec<String>> {
    let found: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT id, title FROM products WHERE id = ANY($1) AND deleted_at IS NULL ORDER BY title",
    )
    .bind(products)
    .fetch_all(&mut *transaction)
    .await?;
    let ids: Vec<Uuid> = found.iter().map(|(id, _)| *id).collect();
    match rate_bp {
        Some(rate) => {
            sqlx::query(
                "INSERT INTO product_tax_rates (product_id, rate_bp) SELECT unnest($1::uuid[]), $2
                 ON CONFLICT (product_id) DO UPDATE SET rate_bp = excluded.rate_bp, updated_at = now()",
            )
            .bind(&ids)
            .bind(rate)
            .execute(&mut *transaction)
            .await?;
        }
        None => {
            sqlx::query("DELETE FROM product_tax_rates WHERE product_id = ANY($1)")
                .bind(&ids)
                .execute(&mut *transaction)
                .await?;
        }
    }
    Ok(found.into_iter().map(|(_, title)| title).collect())
}

pub async fn category_name(
    transaction: &mut PgConnection,
    category: Uuid,
) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("SELECT name FROM categories WHERE id = $1")
        .bind(category)
        .fetch_optional(transaction)
        .await
}

/// The products in the category now (that category only, not the ones under it).
pub async fn category_products(
    transaction: &mut PgConnection,
    category: Uuid,
) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        "SELECT pc.product_id FROM product_categories pc JOIN products p ON p.id = pc.product_id
         WHERE pc.category_id = $1 AND p.deleted_at IS NULL",
    )
    .bind(category)
    .fetch_all(transaction)
    .await
}
