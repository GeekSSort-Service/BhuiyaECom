//! Messages from the website's contact form, and the shop's replies (spec/06 2.6, 3.7). Receipts and replies are put in
//! the `outbox` inside the change's own transaction; sending them waits for an SMS or e-mail provider.

use chrono::{DateTime, Utc};
use serde_json::Value;
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::support::REPLY_HOURS;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Ticket {
    pub id: Uuid,
    pub number: String,
    pub name: String,
    pub phone: String,
    pub email: Option<String>,
    pub order_number: Option<String>,
    pub topic: String,
    pub message: String,
    pub status: String,
    pub due_at: DateTime<Utc>,
    pub resolved_at: Option<DateTime<Utc>>,
    pub staff_note: Option<String>,
    pub created_at: DateTime<Utc>,
}

const COLUMNS: &str =
    "id, number, name, phone, email, order_number, topic, message, status, due_at, resolved_at,
                       staff_note, created_at";

pub struct New<'a> {
    pub id: Uuid,
    pub number: &'a str,
    pub name: &'a str,
    pub phone: &'a str,
    pub email: Option<&'a str>,
    pub order_number: Option<&'a str>,
    pub topic: &'a str,
    pub message: &'a str,
}

/// `false`: nothing was saved, because the same message from this phone is still open or the number is taken.
pub async fn insert(transaction: &mut PgConnection, new: &New<'_>) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO support_tickets (id, number, name, phone, email, order_number, topic, message, due_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(hours => $9))
         ON CONFLICT DO NOTHING RETURNING id",
    )
    .bind(new.id)
    .bind(new.number)
    .bind(new.name)
    .bind(new.phone)
    .bind(new.email)
    .bind(new.order_number)
    .bind(new.topic)
    .bind(new.message)
    .bind(i32::try_from(REPLY_HOURS).unwrap_or(72_i32))
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

/// The open ticket holding this very message from this phone.
pub async fn open_same(
    db: impl PgExecutor<'_>,
    phone: &str,
    message: &str,
) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "SELECT number FROM support_tickets WHERE phone = $1 AND md5(message) = md5($2) AND status = 'open'",
    )
    .bind(phone)
    .bind(message)
    .fetch_optional(db)
    .await
}

/// Receipts already queued for this phone in the last 24 hours.
pub async fn receipts_today(transaction: &mut PgConnection, phone: &str) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT count(*) FROM outbox m JOIN support_tickets t ON t.id::text = m.payload ->> 'ticket_id'
         WHERE m.kind = 'support_received' AND (m.payload ->> 'sms')::boolean AND t.phone = $1 AND m.created_at > now() - interval '24 hours'",
    )
    .bind(phone)
    .fetch_one(transaction)
    .await
}

/// A message to send later.
pub async fn queue(transaction: &mut PgConnection, kind: &str, payload: Value) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO outbox (id, kind, payload) VALUES ($1, $2, $3)")
        .bind(Uuid::now_v7())
        .bind(kind)
        .bind(payload)
        .execute(transaction)
        .await?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tab {
    Open,
    Overdue,
    Resolved,
    All,
}

/// What the owner looks for.
pub struct Filter {
    pub tab: Tab,
    /// Part of the number, name, phone, order number or message.
    pub words: Option<String>,
}

macro_rules! matching {
    () => {
        "FROM support_tickets
         WHERE ($1::text IS NULL OR status = $1) AND (NOT $2 OR due_at < now())
           AND ($3::text IS NULL OR position(lower($3) IN lower(number || ' ' || name || ' ' || phone || ' '
                || coalesce(order_number, '') || ' ' || coalesce(email, '') || ' ' || message)) > 0)"
    };
}

/// One page, and how many match in all. Open ones first, the most urgent first; then the newest resolved.
pub async fn page(
    db: &PgPool,
    filter: &Filter,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Ticket>, i64)> {
    let status = match filter.tab {
        Tab::Open | Tab::Overdue => Some("open"),
        Tab::Resolved => Some("resolved"),
        Tab::All => None,
    };
    let late = filter.tab == Tab::Overdue;
    let count = sqlx::query_scalar(concat!("SELECT count(*) ", matching!()))
        .bind(status)
        .bind(late)
        .bind(&filter.words)
        .fetch_one(db)
        .await?;
    let tickets = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} {}
         ORDER BY status = 'resolved', CASE WHEN status = 'open' THEN due_at END, resolved_at DESC, id DESC
         LIMIT $4 OFFSET $5",
        matching!()
    )))
    .bind(status)
    .bind(late)
    .bind(&filter.words)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((tickets, count))
}

/// `(open, of them overdue, resolved)`.
pub async fn counts(db: &PgPool) -> sqlx::Result<(i64, i64, i64)> {
    sqlx::query_as(
        "SELECT count(*) FILTER (WHERE status = 'open'), count(*) FILTER (WHERE status = 'open' AND due_at < now()),
                count(*) FILTER (WHERE status = 'resolved')
         FROM support_tickets",
    )
    .fetch_one(db)
    .await
}

pub async fn by_id(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Ticket>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM support_tickets WHERE id = $1"
    )))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// Locked until the transaction ends.
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Ticket>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM support_tickets WHERE id = $1 FOR UPDATE"
    )))
    .bind(id)
    .fetch_optional(transaction)
    .await
}

/// Sets the state (resolved now, or open again) and the note.
pub async fn set(
    transaction: &mut PgConnection,
    id: Uuid,
    resolved: bool,
    note: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE support_tickets
         SET status = CASE WHEN $2 THEN 'resolved' ELSE 'open' END,
             resolved_at = CASE WHEN NOT $2 THEN NULL WHEN status = 'resolved' THEN resolved_at ELSE now() END,
             staff_note = $3, updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(resolved)
    .bind(note)
    .execute(transaction)
    .await?;
    Ok(())
}

/// `None`: this key was used before, nothing was saved.
pub async fn insert_reply(
    transaction: &mut PgConnection,
    key: Uuid,
    ticket: Uuid,
    channel: &str,
    message: &str,
    staff: Uuid,
) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar(
        "INSERT INTO support_replies (id, idempotency_key, ticket_id, channel, message, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(ticket)
    .bind(channel)
    .bind(message)
    .bind(staff)
    .fetch_optional(transaction)
    .await
}

/// The ticket a reply with this key went to.
pub async fn reply_ticket(db: &PgPool, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT ticket_id FROM support_replies WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

#[derive(Debug, sqlx::FromRow)]
pub struct Reply {
    pub ticket_id: Uuid,
    pub channel: String,
    pub message: String,
    pub by: String,
    pub created_at: DateTime<Utc>,
}

/// The replies to these tickets, oldest first.
pub async fn replies(db: &PgPool, tickets: &[Uuid]) -> sqlx::Result<Vec<Reply>> {
    sqlx::query_as(
        "SELECT r.ticket_id, r.channel, r.message, s.name AS by, r.created_at
         FROM support_replies r JOIN staff_users s ON s.id = r.staff_id
         WHERE r.ticket_id = ANY($1) ORDER BY r.created_at, r.id",
    )
    .bind(tickets)
    .fetch_all(db)
    .await
}
