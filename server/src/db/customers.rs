//! Customers, as the orders know them: one per mobile number.

use chrono::{DateTime, Utc};
use sqlx::PgPool;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Customer {
    pub phone: String,
    pub name: String,
    pub district: String,
    /// The latest e-mail address they gave that looks real (not the stand-in made from the phone).
    pub email: Option<String>,
    pub orders: i64,
    pub sales_paisa: i64,
    pub first_at: DateTime<Utc>,
    pub last_at: DateTime<Utc>,
}

/// Everything about each customer, worked out from their orders. The one argument is what to read the orders from: all
/// of them, or only the orders of some of the numbers.
macro_rules! grouped {
    ($orders:literal) => {
        concat!(
            "people AS (
             SELECT phone,
                    (array_agg(trim(first_name || ' ' || last_name) ORDER BY created_at DESC, number DESC))[1] AS name,
                    (array_agg(district ORDER BY created_at DESC, number DESC))[1] AS district,
                    (array_agg(email ORDER BY created_at DESC, number DESC)
                        FILTER (WHERE email LIKE '%_@_%' AND email NOT LIKE '%@phone.invalid'))[1] AS email,
                    count(*) AS orders,
                    coalesce(sum(total_paisa) FILTER (WHERE status = ANY($1)), 0)::bigint AS sales_paisa,
                    min(created_at) AS first_at,
                    max(created_at) AS last_at
             FROM orders ",
            $orders,
            " GROUP BY phone
         )
         "
        )
    };
}

macro_rules! matching {
    () => {
        " FROM people
          WHERE $2::text IS NULL OR position(lower($2) IN lower(name)) > 0 OR position($2 IN phone) > 0"
    };
}

/// One page, whoever ordered last first, and how many match in all. `sales` lists the statuses that count as money.
pub async fn page(
    db: &PgPool,
    sales: &[&str],
    words: Option<&str>,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Customer>, i64)> {
    let Some(words) = words else {
        return everyone(db, sales, limit, offset).await;
    };
    // a name is the name on the number's latest order, so to look in names every number is worked out first
    let count = sqlx::query_scalar(concat!(
        "WITH ",
        grouped!(""),
        "SELECT count(*)",
        matching!()
    ))
    .bind(sales)
    .bind(words)
    .fetch_one(db)
    .await?;
    let people = sqlx::query_as(concat!(
        "WITH ",
        grouped!(""),
        "SELECT phone, name, district, email, orders, sales_paisa, first_at, last_at",
        matching!(),
        " ORDER BY last_at DESC, phone LIMIT $3 OFFSET $4"
    ))
    .bind(sales)
    .bind(words)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((people, count))
}

/// The same page when nothing was searched for. Only the numbers on this page need their figures worked out: the
/// numbers of the latest orders are found first (the page's size, not the shop's), then only their orders are read.
async fn everyone(
    db: &PgPool,
    sales: &[&str],
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Customer>, i64)> {
    let count = sqlx::query_scalar(
        "SELECT count(*) FROM (SELECT phone FROM orders GROUP BY phone) AS numbers",
    )
    .fetch_one(db)
    .await?;
    let people = sqlx::query_as(concat!(
        "WITH latest AS (
             SELECT phone FROM orders GROUP BY phone ORDER BY max(created_at) DESC, phone LIMIT $2 OFFSET $3
         ), ",
        grouped!("WHERE phone IN (SELECT phone FROM latest)"),
        "SELECT phone, name, district, email, orders, sales_paisa, first_at, last_at FROM people
         ORDER BY last_at DESC, phone"
    ))
    .bind(sales)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((people, count))
}
