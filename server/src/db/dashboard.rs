//! The figures for the owner's dashboard. A day is an `Asia/Dhaka` day. `sales` is the list of statuses that count
//! (the rule is `domain::order::Status::counts_as_sale`). Counter sales count too, on the day they were made, less
//! what was brought back (spec/03).

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Day {
    pub date: NaiveDate,
    pub orders: i64,
    pub sales_paisa: i64,
    pub pieces: i64,
    /// The part of `sales_paisa` from website orders; the rest is the counter's.
    pub website_paisa: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Seller {
    pub product_id: Uuid,
    pub title: String,
    pub thumbnail: Option<String>,
    pub pieces: i64,
    pub previous_pieces: i64,
    pub sales_paisa: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Latest {
    pub id: Uuid,
    pub number: i64,
    pub first_name: String,
    pub last_name: String,
    pub district: String,
    pub status: String,
    pub total_paisa: i64,
    pub created_at: DateTime<Utc>,
}

pub async fn today(db: &PgPool) -> sqlx::Result<NaiveDate> {
    sqlx::query_scalar("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date")
        .fetch_one(db)
        .await
}

/// The days' figures, as the database is asked for them: `$1` today, `$2` how many days, `$3` the statuses that count.
/// Public so that a test can ask the database how it would run it.
#[doc(hidden)]
pub const DAILY: &str = "WITH counted AS (
             SELECT (o.created_at AT TIME ZONE 'Asia/Dhaka')::date AS date, o.total_paisa,
                    (SELECT coalesce(sum(i.quantity), 0) FROM order_items i WHERE i.order_id = o.id) AS pieces,
                    true AS website
             FROM orders o
             WHERE o.status = ANY($3)
               AND o.created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
             UNION ALL
             SELECT (s.created_at AT TIME ZONE 'Asia/Dhaka')::date,
                    s.total_paisa - (SELECT coalesce(sum(r.amount_paisa), 0)::bigint FROM counter_returns r
                                     WHERE r.sale_id = s.id),
                    (SELECT coalesce(sum(i.quantity - i.returned), 0)::bigint FROM counter_sale_items i
                     WHERE i.sale_id = s.id),
                    false
             FROM counter_sales s
             WHERE s.created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
         )
         SELECT d.date, count(c.date) AS orders,
                coalesce(sum(c.total_paisa), 0)::bigint AS sales_paisa,
                coalesce(sum(c.pieces), 0)::bigint AS pieces,
                coalesce(sum(c.total_paisa) FILTER (WHERE c.website), 0)::bigint AS website_paisa
         FROM (SELECT $1::date - back AS date FROM generate_series(0, $2::int - 1) AS back) d
         LEFT JOIN counted c ON c.date = d.date
         GROUP BY d.date
         ORDER BY d.date";

/// The `length` days ending with `today`, oldest first, empty days included.
pub async fn daily(
    db: &PgPool,
    today: NaiveDate,
    length: i32,
    sales: &[&str],
) -> sqlx::Result<Vec<Day>> {
    sqlx::query_as(DAILY)
        .bind(today)
        .bind(length)
        .bind(sales)
        .fetch_all(db)
        .await
}

/// How many orders placed in the last `days` days are in each state now.
pub async fn outcomes(
    db: &PgPool,
    today: NaiveDate,
    days: i32,
) -> sqlx::Result<Vec<(String, i64)>> {
    sqlx::query_as(
        "SELECT status, count(*) FROM orders
         WHERE created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
         GROUP BY status",
    )
    .bind(today)
    .bind(days)
    .fetch_all(db)
    .await
}

pub async fn count_in(db: &PgPool, status: &str) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT count(*) FROM orders WHERE status = $1")
        .bind(status)
        .fetch_one(db)
        .await
}

/// The products that sold in the last `days` days, most pieces first, with what they sold in the `days` before.
pub async fn sellers(
    db: &PgPool,
    today: NaiveDate,
    days: i32,
    sales: &[&str],
    most: i64,
) -> sqlx::Result<Vec<Seller>> {
    sqlx::query_as(
        "WITH lines AS (
             SELECT i.product_id, i.title, i.thumbnail, i.quantity, i.unit_price_paisa, o.created_at,
                    o.created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka' AS recent
             FROM order_items i JOIN orders o ON o.id = i.order_id
             WHERE o.status = ANY($3)
               AND o.created_at >= ($1::date - (2 * $2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
             UNION ALL
             SELECT i.product_id, i.title, i.thumbnail, i.quantity - i.returned, i.unit_price_paisa, s.created_at,
                    s.created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
             FROM counter_sale_items i JOIN counter_sales s ON s.id = i.sale_id
             WHERE i.quantity > i.returned
               AND s.created_at >= ($1::date - (2 * $2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
         )
         SELECT product_id,
                (array_agg(title ORDER BY created_at DESC))[1] AS title,
                (array_agg(thumbnail ORDER BY created_at DESC))[1] AS thumbnail,
                coalesce(sum(quantity) FILTER (WHERE recent), 0)::bigint AS pieces,
                coalesce(sum(quantity) FILTER (WHERE NOT recent), 0)::bigint AS previous_pieces,
                coalesce(sum(unit_price_paisa * quantity) FILTER (WHERE recent), 0)::bigint AS sales_paisa
         FROM lines
         GROUP BY product_id
         HAVING bool_or(recent)
         ORDER BY pieces DESC, sales_paisa DESC, product_id
         LIMIT $4",
    )
    .bind(today)
    .bind(days)
    .bind(sales)
    .bind(most)
    .fetch_all(db)
    .await
}

/// The newest orders, whatever became of them.
pub async fn latest(db: &PgPool, most: i64) -> sqlx::Result<Vec<Latest>> {
    sqlx::query_as(
        "SELECT id, number, first_name, last_name, district, status, total_paisa, created_at
         FROM orders ORDER BY created_at DESC, number DESC LIMIT $1",
    )
    .bind(most)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Sold {
    pub date: NaiveDate,
    pub sales_paisa: i64,
    pub pieces: i64,
    /// The cost saved on the order, else what the product costs now, else unknown.
    pub unit_cost_paisa: Option<i64>,
}

/// Every line sold in the last `days` days, for working out profit.
pub async fn sold_lines(
    db: &PgPool,
    today: NaiveDate,
    days: i32,
    sales: &[&str],
) -> sqlx::Result<Vec<Sold>> {
    sqlx::query_as(
        "SELECT (o.created_at AT TIME ZONE 'Asia/Dhaka')::date AS date,
                -- VAT inside the price belongs to the tax office, not to the shop
                i.unit_price_paisa * i.quantity - i.discount_paisa
                    - CASE WHEN o.tax_included THEN i.tax_paisa ELSE 0 END AS sales_paisa,
                i.quantity::bigint AS pieces,
                coalesce(i.unit_cost_paisa, v.cost_paisa) AS unit_cost_paisa
         FROM order_items i JOIN orders o ON o.id = i.order_id JOIN variants v ON v.id = i.variant_id
         WHERE o.status = ANY($3)
           AND o.created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'
         UNION ALL
         -- at the counter: less what was given back for returned pieces, without its tax
         SELECT (s.created_at AT TIME ZONE 'Asia/Dhaka')::date,
                i.unit_price_paisa * i.quantity - i.discount_paisa
                    - CASE WHEN s.tax_included THEN i.tax_paisa ELSE 0 END
                    - (SELECT coalesce(sum(r.refund_paisa - r.tax_paisa), 0)::bigint FROM counter_return_items r
                       WHERE r.sale_item_id = i.id),
                (i.quantity - i.returned)::bigint,
                coalesce(i.unit_cost_paisa, v.cost_paisa)
         FROM counter_sale_items i JOIN counter_sales s ON s.id = i.sale_id JOIN variants v ON v.id = i.variant_id
         WHERE s.created_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'",
    )
    .bind(today)
    .bind(days)
    .bind(sales)
    .fetch_all(db)
    .await
}

/// (running costs, written-off goods) of the last `days` Dhaka days, paisa.
pub async fn taken_off(db: &PgPool, today: NaiveDate, days: i32) -> sqlx::Result<(i64, i64)> {
    sqlx::query_as(
        "SELECT (SELECT coalesce(sum(amount_paisa), 0)::bigint FROM expenses
                 WHERE deleted_at IS NULL AND spent_on >= $1::date - ($2::int - 1)),
                (SELECT coalesce(sum(quantity * coalesce(cost_paisa, 0)), 0)::bigint FROM write_offs
                 WHERE undone_at IS NULL AND day >= $1::date - ($2::int - 1))",
    )
    .bind(today)
    .bind(days)
    .fetch_one(db)
    .await
}

/// Cash on delivery collected: (orders, paisa) of the orders delivered in the last `days` Dhaka days, counted on the
/// day they were delivered.
pub async fn collected(db: &PgPool, today: NaiveDate, days: i32) -> sqlx::Result<(i64, i64)> {
    sqlx::query_as(
        "SELECT count(*), coalesce(sum(due_paisa), 0)::bigint FROM orders
         WHERE status = 'delivered'
           AND delivered_at >= ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka'",
    )
    .bind(today)
    .bind(days)
    .fetch_one(db)
    .await
}

/// Money handed back at the till today (Dhaka): returns paid out in cash, bKash or card. What was only taken off a
/// customer's credit is not money handed back.
pub async fn refunds_today(db: &PgPool, today: NaiveDate) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT coalesce(sum(amount_paisa - off_due_paisa), 0)::bigint FROM counter_returns
         WHERE created_at >= $1::date::timestamp AT TIME ZONE 'Asia/Dhaka'
           AND created_at < ($1::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka'",
    )
    .bind(today)
    .fetch_one(db)
    .await
}

/// A delivered cash-on-delivery order whose cash is still with the courier.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WithCourier {
    pub id: Uuid,
    pub number: i64,
    pub first_name: String,
    pub last_name: String,
    pub courier: String,
    /// The cash the rider collected: the order's total, less an advance.
    pub total_paisa: i64,
    pub delivered_at: Option<DateTime<Utc>>,
}

/// The rule, in one place: delivered, handed to a courier (not the shop's own hand-over, `manual`), and no payout
/// recorded for it yet.
macro_rules! with_courier {
    () => {
        "o.status = 'delivered' AND o.payout_id IS NULL
         AND EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.courier <> 'manual')"
    };
}

/// Every order whose cash is still with a courier, oldest delivery first.
pub async fn with_couriers(db: &PgPool) -> sqlx::Result<Vec<WithCourier>> {
    sqlx::query_as(concat!(
        "SELECT o.id, o.number, o.first_name, o.last_name,
                (SELECT s.courier FROM shipments s WHERE s.order_id = o.id) AS courier,
                o.due_paisa AS total_paisa, o.delivered_at
         FROM orders o WHERE ",
        with_courier!(),
        " ORDER BY o.delivered_at NULLS FIRST, o.number"
    ))
    .fetch_all(db)
    .await
}

/// (orders, paisa) still with couriers.
pub async fn with_couriers_total(db: &PgPool) -> sqlx::Result<(i64, i64)> {
    sqlx::query_as(concat!(
        "SELECT count(*), coalesce(sum(o.due_paisa), 0)::bigint FROM orders o WHERE ",
        with_courier!()
    ))
    .fetch_one(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Payout {
    pub id: Uuid,
    pub orders: i32,
    pub amount_paisa: i64,
}

/// `None`: this key was used before.
pub async fn insert_payout(
    db: &mut PgConnection,
    key: Uuid,
    staff: Uuid,
) -> sqlx::Result<Option<Uuid>> {
    // the counts are filled in once the orders are marked, in the same transaction
    sqlx::query_scalar(
        "INSERT INTO courier_payouts (id, idempotency_key, orders, amount_paisa, staff_id)
         VALUES ($1, $2, 1, 0, $3) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(staff)
    .fetch_optional(db)
    .await
}

pub async fn payout_by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Payout>> {
    sqlx::query_as(
        "SELECT id, orders, amount_paisa FROM courier_payouts WHERE idempotency_key = $1",
    )
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Points the given orders at the payout, only those whose cash is still with a courier: one conditional `UPDATE`,
/// so two people marking the same order at once mark it once. Returns (number, total) of each one marked.
pub async fn mark_paid(
    db: &mut PgConnection,
    payout: Uuid,
    orders: &[Uuid],
) -> sqlx::Result<Vec<(i64, i64)>> {
    sqlx::query_as(concat!(
        "UPDATE orders o SET payout_id = $1, updated_at = now() WHERE o.id = ANY($2) AND ",
        with_courier!(),
        " RETURNING o.number, o.due_paisa"
    ))
    .bind(payout)
    .bind(orders)
    .fetch_all(db)
    .await
}

pub async fn finish_payout(
    db: &mut PgConnection,
    payout: Uuid,
    orders: i32,
    amount: i64,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE courier_payouts SET orders = $2, amount_paisa = $3 WHERE id = $1")
        .bind(payout)
        .bind(orders)
        .bind(amount)
        .execute(db)
        .await
        .map(|_| ())
}

/// A product with pieces on the shelf and no sale in the last `days` days.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Idle {
    pub product_id: Uuid,
    pub title: String,
    pub thumbnail: Option<String>,
    pub pieces: i64,
    /// At cost; `None` when a variant on the shelf has no cost price.
    pub value_paisa: Option<i64>,
}

/// Published products with counted stock on the shelf that sold nothing in the last `days` Dhaka days, the most money
/// tied up first. Products added in those days are left out: they have not had the time to sell.
pub async fn not_selling(
    db: &PgPool,
    today: NaiveDate,
    days: i32,
    sales: &[&str],
) -> sqlx::Result<Vec<Idle>> {
    sqlx::query_as(
        "WITH since AS (SELECT ($1::date - ($2::int - 1))::timestamp AT TIME ZONE 'Asia/Dhaka' AS at),
         sold AS (
             SELECT i.product_id FROM order_items i JOIN orders o ON o.id = i.order_id
             WHERE o.status = ANY($3) AND o.created_at >= (SELECT at FROM since)
             UNION
             SELECT i.product_id FROM counter_sale_items i JOIN counter_sales s ON s.id = i.sale_id
             WHERE i.quantity > i.returned AND s.created_at >= (SELECT at FROM since)
         )
         SELECT p.id AS product_id, p.title,
                (SELECT m.url FROM product_images m WHERE m.product_id = p.id ORDER BY m.position, m.id LIMIT 1)
                    AS thumbnail,
                sum(v.on_hand)::bigint AS pieces,
                CASE WHEN bool_and(v.cost_paisa IS NOT NULL)
                     THEN sum(v.on_hand::bigint * v.cost_paisa)::bigint END AS value_paisa
         FROM products p JOIN variants v ON v.product_id = p.id
         WHERE p.deleted_at IS NULL AND p.status = 'published' AND p.created_at < (SELECT at FROM since)
           AND v.deleted_at IS NULL AND v.stock_tracked AND v.on_hand > 0
           AND p.id NOT IN (SELECT product_id FROM sold WHERE product_id IS NOT NULL)
         GROUP BY p.id
         ORDER BY value_paisa DESC NULLS LAST, pieces DESC, lower(p.title), p.id",
    )
    .bind(today)
    .bind(days)
    .bind(sales)
    .fetch_all(db)
    .await
}
