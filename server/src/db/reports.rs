//! What the month report and the downloads read. Days are `Asia/Dhaka` days; `from` and `to` are both included.
//! `sales` lists the order statuses that count (the rule is `domain::order::Status::counts_as_sale`). Only reads.

use chrono::NaiveDate;
use sqlx::PgPool;
use uuid::Uuid;

/// Orders placed between `from` and `to` (Dhaka days, both included).
macro_rules! placed_between {
    ($column:literal) => {
        concat!(
            $column,
            " >= $1::date::timestamp AT TIME ZONE 'Asia/Dhaka' AND ",
            $column,
            " < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka'"
        )
    };
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct OrderDay {
    pub date: NaiveDate,
    pub orders: i64,
    pub sales_paisa: i64,
    pub delivery_paisa: i64,
    pub vat_paisa: i64,
    pub returned_orders: i64,
    pub returned_paisa: i64,
    pub cancelled_orders: i64,
}

/// The orders of each day that had any.
pub async fn order_days(
    db: &PgPool,
    from: NaiveDate,
    to: NaiveDate,
    sales: &[&str],
) -> sqlx::Result<Vec<OrderDay>> {
    sqlx::query_as(concat!(
        "SELECT (created_at AT TIME ZONE 'Asia/Dhaka')::date AS date,
                count(*) FILTER (WHERE status = ANY($3)) AS orders,
                coalesce(sum(total_paisa) FILTER (WHERE status = ANY($3)), 0)::bigint AS sales_paisa,
                coalesce(sum(delivery_paisa) FILTER (WHERE status = ANY($3)), 0)::bigint AS delivery_paisa,
                coalesce(sum(tax_paisa) FILTER (WHERE status = ANY($3)), 0)::bigint AS vat_paisa,
                count(*) FILTER (WHERE status = 'returned') AS returned_orders,
                coalesce(sum(total_paisa) FILTER (WHERE status = 'returned'), 0)::bigint AS returned_paisa,
                count(*) FILTER (WHERE status = 'cancelled') AS cancelled_orders
         FROM orders WHERE ",
        placed_between!("created_at"),
        " GROUP BY 1 ORDER BY 1"
    ))
    .bind(from)
    .bind(to)
    .bind(sales)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct CounterDay {
    pub date: NaiveDate,
    pub sales: i64,
    pub sales_paisa: i64,
    pub vat_paisa: i64,
}

/// The counter's sales of each day that had any: less what was given back, as the VAT page counts them.
pub async fn counter_days(
    db: &PgPool,
    from: NaiveDate,
    to: NaiveDate,
) -> sqlx::Result<Vec<CounterDay>> {
    sqlx::query_as(concat!(
        "SELECT (s.created_at AT TIME ZONE 'Asia/Dhaka')::date AS date,
                count(*) AS sales,
                sum(s.total_paisa
                    - (SELECT coalesce(sum(r.amount_paisa), 0)::bigint FROM counter_returns r
                       WHERE r.sale_id = s.id))::bigint AS sales_paisa,
                sum(s.tax_paisa
                    - (SELECT coalesce(sum(ri.tax_paisa), 0)::bigint FROM counter_return_items ri
                       JOIN counter_sale_items i ON i.id = ri.sale_item_id WHERE i.sale_id = s.id))::bigint
                    AS vat_paisa
         FROM counter_sales s WHERE ",
        placed_between!("s.created_at"),
        " GROUP BY 1 ORDER BY 1"
    ))
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Sold {
    pub date: NaiveDate,
    pub product_id: Uuid,
    /// As it was on the order.
    pub title: String,
    /// The line after its discount, VAT inside the price left out, delivery not included.
    pub sales_paisa: i64,
    pub pieces: i64,
    /// The cost saved on the order, else what the product costs now, else unknown.
    pub unit_cost_paisa: Option<i64>,
}

/// Every line of the orders that count and of the counter's sales (what was kept of it), for the profit (the same
/// rule as the dashboard's).
pub async fn sold_lines(
    db: &PgPool,
    from: NaiveDate,
    to: NaiveDate,
    sales: &[&str],
) -> sqlx::Result<Vec<Sold>> {
    sqlx::query_as(concat!(
        "SELECT date, product_id, title, sales_paisa, pieces, unit_cost_paisa FROM (
         SELECT o.created_at, i.id, (o.created_at AT TIME ZONE 'Asia/Dhaka')::date AS date, i.product_id, i.title,
                i.unit_price_paisa * i.quantity - i.discount_paisa
                    - CASE WHEN o.tax_included THEN i.tax_paisa ELSE 0 END AS sales_paisa,
                i.quantity::bigint AS pieces,
                coalesce(i.unit_cost_paisa, v.cost_paisa) AS unit_cost_paisa
         FROM order_items i JOIN orders o ON o.id = i.order_id JOIN variants v ON v.id = i.variant_id
         WHERE o.status = ANY($3) AND ",
        placed_between!("o.created_at"),
        // at the counter: less what was given back for returned pieces, without its tax
        " UNION ALL
         SELECT s.created_at, i.id, (s.created_at AT TIME ZONE 'Asia/Dhaka')::date, i.product_id, i.title,
                i.unit_price_paisa * i.quantity - i.discount_paisa
                    - CASE WHEN s.tax_included THEN i.tax_paisa ELSE 0 END
                    - (SELECT coalesce(sum(r.refund_paisa - r.tax_paisa), 0)::bigint FROM counter_return_items r
                       WHERE r.sale_item_id = i.id),
                (i.quantity - i.returned)::bigint,
                coalesce(i.unit_cost_paisa, v.cost_paisa)
         FROM counter_sale_items i JOIN counter_sales s ON s.id = i.sale_id JOIN variants v ON v.id = i.variant_id
         WHERE i.quantity > i.returned AND ",
        placed_between!("s.created_at"),
        // newest first, so a product's newest name is the one shown
        ") AS lines ORDER BY created_at DESC, id"
    ))
    .bind(from)
    .bind(to)
    .bind(sales)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Expense {
    pub spent_on: NaiveDate,
    pub category: String,
    pub amount_paisa: i64,
    pub note: Option<String>,
    pub by: Option<String>,
}

/// Running costs, oldest first.
pub async fn expenses(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<Vec<Expense>> {
    sqlx::query_as(
        "SELECT e.spent_on, e.category, e.amount_paisa, e.note, s.name AS by
         FROM expenses e LEFT JOIN staff_users s ON s.id = e.staff_id
         WHERE e.deleted_at IS NULL AND e.spent_on BETWEEN $1 AND $2
         ORDER BY e.spent_on, e.created_at, e.id",
    )
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Purchase {
    pub bought_on: NaiveDate,
    pub supplier: String,
    pub invoice_no: Option<String>,
    pub total_paisa: i64,
    pub paid_paisa: i64,
    pub tax_paisa: i64,
    pub note: Option<String>,
    /// `Soap × 10; Rice × 2`
    pub items: String,
}

/// Stock bought, oldest first.
pub async fn purchases(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<Vec<Purchase>> {
    sqlx::query_as(
        "SELECT p.bought_on, p.supplier, p.invoice_no, p.total_paisa, p.paid_paisa, p.tax_paisa, p.note,
                coalesce((SELECT string_agg(i.title || ' × ' || i.quantity, '; ' ORDER BY i.position)
                          FROM purchase_items i WHERE i.purchase_id = p.id), '') AS items
         FROM purchases p
         WHERE p.deleted_at IS NULL AND p.bought_on BETWEEN $1 AND $2
         ORDER BY p.bought_on, p.created_at, p.id",
    )
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}

/// What is owed to all suppliers today, whenever the goods came.
pub async fn supplier_due(db: &PgPool) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT coalesce(sum(total_paisa - paid_paisa), 0)::bigint FROM purchases WHERE deleted_at IS NULL",
    )
    .fetch_one(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WriteOff {
    pub day: NaiveDate,
    pub title: String,
    pub quantity: i32,
    pub cost_paisa: Option<i64>,
    pub reason: String,
    pub note: Option<String>,
}

/// Goods thrown away that were not undone, oldest first.
pub async fn write_offs(
    db: &PgPool,
    from: NaiveDate,
    to: NaiveDate,
) -> sqlx::Result<Vec<WriteOff>> {
    sqlx::query_as(
        "SELECT day, title, quantity, cost_paisa, reason, note FROM write_offs
         WHERE undone_at IS NULL AND day BETWEEN $1 AND $2
         ORDER BY day, created_at, id",
    )
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Order {
    pub number: i64,
    /// `2026-10-05 14:30`, Dhaka time
    pub placed: String,
    pub status: String,
    pub name: String,
    pub phone: String,
    pub email: Option<String>,
    pub address: String,
    pub area: String,
    pub district: String,
    pub pieces: i64,
    /// `Soap × 2; Rice (5 kg) × 1`
    pub items: String,
    pub subtotal_paisa: i64,
    pub discount_paisa: i64,
    pub delivery_paisa: i64,
    pub tax_paisa: i64,
    pub total_paisa: i64,
    pub payment_method: String,
    pub discount_code: Option<String>,
    pub note: String,
}

/// How many orders were placed in the days.
pub async fn count_orders(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<i64> {
    sqlx::query_scalar(concat!(
        "SELECT count(*) FROM orders WHERE ",
        placed_between!("created_at")
    ))
    .bind(from)
    .bind(to)
    .fetch_one(db)
    .await
}

/// Every order placed in the days, whatever became of it, oldest first.
pub async fn orders(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<Vec<Order>> {
    sqlx::query_as(concat!(
        "SELECT o.number, to_char(o.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') AS placed,
                o.status, trim(o.first_name || ' ' || o.last_name) AS name, o.phone, o.email,
                o.address, o.area, o.district,
                coalesce((SELECT sum(i.quantity) FROM order_items i WHERE i.order_id = o.id), 0)::bigint AS pieces,
                coalesce((SELECT string_agg(
                              CASE WHEN i.variant_title = 'Default' THEN i.title
                                   ELSE i.title || ' (' || i.variant_title || ')' END || ' × ' || i.quantity,
                              '; ' ORDER BY i.position, i.id)
                          FROM order_items i WHERE i.order_id = o.id), '') AS items,
                o.subtotal_paisa, o.discount_paisa, o.delivery_paisa, o.tax_paisa, o.total_paisa,
                o.payment_method, o.discount_code, o.note
         FROM orders o WHERE ",
        placed_between!("o.created_at"),
        " ORDER BY o.created_at, o.number"
    ))
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Stock {
    pub product: String,
    pub variant: Option<String>,
    pub status: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub categories: String,
    pub price_paisa: i64,
    pub compare_at_paisa: Option<i64>,
    pub cost_paisa: Option<i64>,
    pub stock_tracked: bool,
    pub on_hand: i32,
    pub reserved: i32,
    pub expiry: Option<String>,
}

/// Every variant of every product that is not deleted, drafts too, by product name.
pub async fn stock(db: &PgPool) -> sqlx::Result<Vec<Stock>> {
    sqlx::query_as(
        "SELECT p.title AS product, nullif(v.title, 'Default') AS variant, p.status, v.sku, v.barcode,
                coalesce((SELECT string_agg(c.name, '; ' ORDER BY c.name)
                          FROM product_categories pc JOIN categories c ON c.id = pc.category_id
                          WHERE pc.product_id = p.id), '') AS categories,
                v.price_paisa, v.compare_at_paisa, v.cost_paisa, v.stock_tracked, v.on_hand, v.reserved, p.expiry
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.deleted_at IS NULL AND p.deleted_at IS NULL
         ORDER BY lower(p.title), p.id, v.position, v.id",
    )
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Customer {
    pub phone: String,
    pub name: String,
    pub email: Option<String>,
    pub district: String,
    pub address: String,
    pub orders: i64,
    pub counted_orders: i64,
    pub sales_paisa: i64,
    pub first_at: String,
    pub last_at: String,
}

/// One row per mobile number, as the orders know them, whoever ordered last first.
pub async fn customers(db: &PgPool, sales: &[&str]) -> sqlx::Result<Vec<Customer>> {
    sqlx::query_as(
        "SELECT phone,
                (array_agg(trim(first_name || ' ' || last_name) ORDER BY created_at DESC, number DESC))[1] AS name,
                (array_agg(email ORDER BY created_at DESC, number DESC) FILTER (WHERE email IS NOT NULL))[1] AS email,
                (array_agg(district ORDER BY created_at DESC, number DESC))[1] AS district,
                (array_agg(address ORDER BY created_at DESC, number DESC))[1] AS address,
                count(*) AS orders,
                count(*) FILTER (WHERE status = ANY($1)) AS counted_orders,
                coalesce(sum(total_paisa) FILTER (WHERE status = ANY($1)), 0)::bigint AS sales_paisa,
                to_char(min(created_at) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS first_at,
                to_char(max(created_at) AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS last_at
         FROM orders GROUP BY phone ORDER BY max(created_at) DESC, phone",
    )
    .bind(sales)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct HistoryLine {
    /// `2026-10-05 14:30`, Dhaka time
    pub at: String,
    pub by: Option<String>,
    pub area: String,
    pub kind: String,
    pub title: String,
    pub detail: Option<String>,
}

pub async fn count_history(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<i64> {
    sqlx::query_scalar(concat!(
        "SELECT count(*) FROM activity WHERE ",
        placed_between!("created_at")
    ))
    .bind(from)
    .bind(to)
    .fetch_one(db)
    .await
}

/// History between the days, oldest first.
pub async fn history(
    db: &PgPool,
    from: NaiveDate,
    to: NaiveDate,
) -> sqlx::Result<Vec<HistoryLine>> {
    sqlx::query_as(concat!(
        "SELECT to_char(a.created_at AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD HH24:MI') AS at, s.name AS by,
                a.area, a.kind, a.title, a.detail
         FROM activity a LEFT JOIN staff_users s ON s.id = a.staff_id WHERE ",
        placed_between!("a.created_at"),
        " ORDER BY a.created_at, a.id"
    ))
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}
