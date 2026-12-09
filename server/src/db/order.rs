//! Reading orders.

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Order {
    pub id: Uuid,
    pub number: i64,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub address: String,
    pub area: String,
    pub district: String,
    pub division: String,
    pub email: Option<String>,
    pub note: String,
    pub status: String,
    pub subtotal_paisa: i64,
    pub discount_paisa: i64,
    /// The discount code that gave it, as it was written then.
    pub discount_code: Option<String>,
    pub delivery_paisa: i64,
    pub tax_paisa: i64,
    /// The tax was inside the prices (else it was added on top).
    pub tax_included: bool,
    pub total_paisa: i64,
    /// The cash to collect: the total, less a delivery charge paid in advance.
    pub due_paisa: i64,
    pub created_at: DateTime<Utc>,
    /// When the cash was collected.
    pub delivered_at: Option<DateTime<Utc>>,
    /// A returned parcel's goods were put back on the shelf.
    pub restocked_at: Option<DateTime<Utc>>,
    /// `web`, `app`, or where the shop took it when it typed the order in.
    pub source: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Item {
    pub id: Uuid,
    pub order_id: Uuid,
    pub variant_id: Uuid,
    pub product_id: Uuid,
    pub product_handle: String,
    pub thumbnail: Option<String>,
    pub title: String,
    pub variant_title: String,
    pub sku: Option<String>,
    pub quantity: i32,
    pub reserved_quantity: i32,
    pub unit_price_paisa: i64,
    pub compare_at_paisa: Option<i64>,
    /// The bundle it was sold in, as it was named then.
    pub bundle_id: Option<Uuid>,
    pub bundle_title: Option<String>,
    pub bundle_group: Option<Uuid>,
}

macro_rules! order_columns {
    () => {
        "o.id, o.number, o.first_name, o.last_name, o.phone, o.address, o.area, o.district, o.division, o.email, o.note,
         o.status, o.subtotal_paisa, o.discount_paisa, o.discount_code, o.delivery_paisa, o.tax_paisa, o.tax_included, o.total_paisa, o.due_paisa, o.created_at,
         o.delivered_at, o.restocked_at, o.source"
    };
}

pub async fn by_id(db: &PgPool, id: Uuid) -> sqlx::Result<Option<Order>> {
    sqlx::query_as(concat!(
        "SELECT ",
        order_columns!(),
        " FROM orders o WHERE o.id = $1"
    ))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// The order with this number, only when it was placed with this phone (guest tracking).
pub async fn by_number_and_phone(
    db: &PgPool,
    number: i64,
    phone: &str,
) -> sqlx::Result<Option<Order>> {
    sqlx::query_as(concat!(
        "SELECT ",
        order_columns!(),
        " FROM orders o WHERE o.number = $1 AND o.phone = $2"
    ))
    .bind(number)
    .bind(phone)
    .fetch_optional(db)
    .await
}

/// When staff confirmed the order (booking a pending order confirms it too).
pub async fn confirmed_at(db: &PgPool, order: Uuid) -> sqlx::Result<Option<DateTime<Utc>>> {
    sqlx::query_scalar(
        "SELECT min(created_at) FROM order_events WHERE order_id = $1 AND to_status IN ('confirmed', 'booked')",
    )
    .bind(order)
    .fetch_one(db)
    .await
}

/// The order, only for the holder of the cart it came from.
pub async fn for_cart_holder(
    db: &PgPool,
    id: Uuid,
    cart_token: &str,
) -> sqlx::Result<Option<Order>> {
    sqlx::query_as(concat!(
        "SELECT ",
        order_columns!(),
        " FROM orders o JOIN carts c ON c.id = o.cart_id WHERE o.id = $1 AND c.token_hash = sha256($2)"
    ))
    .bind(id)
    .bind(cart_token.as_bytes())
    .fetch_optional(db)
    .await
}

/// The lines of all these orders, each order's in the order of its cart.
pub async fn items(db: &PgPool, orders: &[Uuid]) -> sqlx::Result<Vec<Item>> {
    sqlx::query_as(
        "SELECT id, order_id, variant_id, product_id, product_handle, thumbnail, title, variant_title, sku, quantity,
                reserved_quantity, unit_price_paisa, compare_at_paisa, bundle_id, bundle_title, bundle_group
         FROM order_items WHERE order_id = ANY($1) ORDER BY position, id",
    )
    .bind(orders)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Event {
    pub from_status: Option<String>,
    pub to_status: String,
    /// The member of staff's name, or `shopper`.
    pub by: String,
    pub note: Option<String>,
    pub created_at: DateTime<Utc>,
}

pub async fn events(db: &PgPool, order: Uuid) -> sqlx::Result<Vec<Event>> {
    sqlx::query_as(
        "SELECT e.from_status, e.to_status, COALESCE(s.name, e.actor) AS by, e.note, e.created_at
         FROM order_events e LEFT JOIN staff_users s ON e.actor = 'staff:' || s.id::text
         WHERE e.order_id = $1 ORDER BY e.created_at, e.id",
    )
    .bind(order)
    .fetch_all(db)
    .await
}

/// A call about a waiting order that did not settle it.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Call {
    pub order_id: Uuid,
    pub outcome: String,
    pub note: String,
    /// The member of staff's name.
    pub by: String,
    pub created_at: DateTime<Utc>,
}

/// The calls of all these orders, oldest first.
pub async fn calls(db: &PgPool, orders: &[Uuid]) -> sqlx::Result<Vec<Call>> {
    sqlx::query_as(
        "SELECT c.order_id, c.outcome, c.note, s.name AS by, c.created_at
         FROM order_calls c JOIN staff_users s ON s.id = c.staff_id
         WHERE c.order_id = ANY($1) ORDER BY c.created_at, c.id",
    )
    .bind(orders)
    .fetch_all(db)
    .await
}

/// A delivery charge paid in advance and still in force.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Advance {
    pub order_id: Uuid,
    pub amount_paisa: i64,
    pub method: String,
    pub trx_id: String,
    pub by: String,
    pub received_at: DateTime<Utc>,
}

pub async fn advances(db: &PgPool, orders: &[Uuid]) -> sqlx::Result<Vec<Advance>> {
    sqlx::query_as(
        "SELECT a.order_id, a.amount_paisa, a.method, a.trx_id, s.name AS by, a.received_at
         FROM order_advances a JOIN staff_users s ON s.id = a.staff_id
         WHERE a.order_id = ANY($1) AND a.returned_at IS NULL",
    )
    .bind(orders)
    .fetch_all(db)
    .await
}

/// What to look for on the order desk. `None` lets everything through.
#[derive(Default)]
pub struct Filter {
    /// Any of these statuses.
    pub status: Option<Vec<String>>,
    pub number: Option<i64>,
    pub phone: Option<String>,
    /// Part of the buyer's name, address, area or district, or of a product on the order, as typed.
    pub words: Option<String>,
    /// `Some(true)`: delivered inside Dhaka (the district `inside_district`); `Some(false)`: anywhere else.
    pub inside_dhaka: Option<bool>,
}

macro_rules! matching {
    () => {
        "FROM orders o
         WHERE ($1::text[] IS NULL OR o.status = ANY($1))
           AND ($2::bigint IS NULL OR o.number = $2)
           AND ($3::text IS NULL OR o.phone = $3)
           AND ($4::text IS NULL
                -- the typed words are looked for as typed, so `%`, `_` and `\\` are made plain for LIKE; the text
                -- searched is the text the `orders_words` and `order_items_words` indexes hold (migration 0029)
                OR lower(o.first_name || ' ' || o.last_name || ' ' || o.address || ' ' || o.area || ' ' || o.district)
                   LIKE '%' || replace(replace(replace(lower($4), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%'
                OR o.id = ANY (ARRAY(SELECT i.order_id FROM order_items i
                                     WHERE lower(i.title || ' ' || i.variant_title)
                                           LIKE '%' || replace(replace(replace(lower($4), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%')))
           AND ($5::bool IS NULL OR (o.district = $6) = $5)"
    };
}

/// The condition and table the order list and its count both use, as the database is asked for it. Public so that a
/// test can ask the database how it would run it.
#[doc(hidden)]
pub const MATCHING: &str = matching!();

/// One page, newest first, and how many match in all. `inside_district` is the district that counts as inside Dhaka.
pub async fn page(
    db: &PgPool,
    filter: &Filter,
    inside_district: &str,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Order>, i64)> {
    let count = sqlx::query_scalar(concat!("SELECT count(*) ", matching!()))
        .bind(&filter.status)
        .bind(filter.number)
        .bind(&filter.phone)
        .bind(&filter.words)
        .bind(filter.inside_dhaka)
        .bind(inside_district)
        .fetch_one(db)
        .await?;
    let orders = sqlx::query_as(concat!(
        "SELECT ",
        order_columns!(),
        " ",
        matching!(),
        " ORDER BY o.number DESC LIMIT $7 OFFSET $8"
    ))
    .bind(&filter.status)
    .bind(filter.number)
    .bind(&filter.phone)
    .bind(&filter.words)
    .bind(filter.inside_dhaka)
    .bind(inside_district)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((orders, count))
}

/// What each order's mobile number did with its earlier orders (placed before it): every one, delivered, and
/// cancelled or returned. Orders with no earlier one are left out.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Earlier {
    pub order_id: Uuid,
    pub orders: i64,
    pub delivered: i64,
    pub refused: i64,
}

pub async fn earlier(db: &PgPool, orders: &[Uuid]) -> sqlx::Result<Vec<Earlier>> {
    sqlx::query_as(
        "SELECT o.id AS order_id, count(*) AS orders,
                count(*) FILTER (WHERE p.status = 'delivered') AS delivered,
                count(*) FILTER (WHERE p.status IN ('cancelled', 'returned')) AS refused
         FROM orders o JOIN orders p ON p.phone = o.phone AND p.number < o.number
         WHERE o.id = ANY($1)
         GROUP BY o.id",
    )
    .bind(orders)
    .fetch_all(db)
    .await
}

/// How many orders are in each state.
pub async fn tab_counts(db: &PgPool) -> sqlx::Result<Vec<(String, i64)>> {
    sqlx::query_as("SELECT status, count(*) FROM orders GROUP BY status")
        .fetch_all(db)
        .await
}

/// An order's parcel: booked with a courier, being booked, or handed over by hand.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Shipment {
    pub order_id: Uuid,
    pub courier: String,
    pub state: String,
    pub placeholder: bool,
    pub consignment_id: Option<String>,
    pub tracking_code: Option<String>,
    pub tracking_url: Option<String>,
    pub courier_status: String,
    pub booked_at: Option<DateTime<Utc>>,
    pub checked_at: Option<DateTime<Utc>>,
}

pub async fn shipments(db: &PgPool, orders: &[Uuid]) -> sqlx::Result<Vec<Shipment>> {
    sqlx::query_as(
        "SELECT order_id, courier, state, placeholder, consignment_id, tracking_code, tracking_url, courier_status,
                booked_at, checked_at
         FROM shipments WHERE order_id = ANY($1)",
    )
    .bind(orders)
    .fetch_all(db)
    .await
}
