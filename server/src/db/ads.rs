//! What the Ads page reads: the orders of a range of Dhaka days with what the website saved about each visit, the ad
//! spend typed in Expenses, the owner's exchange rate; and the website's visit events for the live view.

use chrono::NaiveDate;
use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::money::Money;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Placed {
    pub status: String,
    pub total_paisa: i64,
    pub attribution: Option<serde_json::Value>,
}

/// Every order placed from `from` to `to` (Dhaka days, both included), oldest first.
pub async fn orders(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<Vec<Placed>> {
    sqlx::query_as(
        "SELECT status, total_paisa, attribution FROM orders
         WHERE created_at >= $1::date::timestamp AT TIME ZONE 'Asia/Dhaka'
           AND created_at < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka'
         ORDER BY created_at, number",
    )
    .bind(from)
    .bind(to)
    .fetch_all(db)
    .await
}

/// Expenses › Ads from `from` to `to`, paisa.
pub async fn spend(db: &PgPool, from: NaiveDate, to: NaiveDate) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT coalesce(sum(amount_paisa), 0)::bigint FROM expenses
         WHERE deleted_at IS NULL AND category = 'ads' AND spent_on BETWEEN $1 AND $2",
    )
    .bind(from)
    .bind(to)
    .fetch_one(db)
    .await
}

const RATE: &str = "ads.rate_paisa";

/// Paisa for one unit of the ad account's currency (৳122.50 a dollar is 12250); none until the owner types it.
pub async fn rate(db: impl PgExecutor<'_>) -> sqlx::Result<Option<i64>> {
    let stored: Option<Option<i64>> =
        sqlx::query_scalar("SELECT (value #>> '{}')::bigint FROM settings WHERE key = $1")
            .bind(RATE)
            .fetch_optional(db)
            .await?;
    Ok(stored.flatten().filter(|r| *r > 0))
}

fn rate_words(rate: Option<i64>) -> String {
    rate.map_or_else(
        || "none".to_owned(),
        |r| format!("{} a unit", Money::from_paisa(r).shown()),
    )
}

/// Saves the rate (or takes it away) with History. Says whether it changed; the row is locked, so two saves keep
/// their order and a repeat writes nothing.
pub async fn save_rate(db: &PgPool, wanted: Option<i64>, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    sqlx::query("SELECT key FROM settings WHERE key = $1 FOR UPDATE")
        .bind(RATE)
        .execute(&mut *transaction)
        .await?;
    let before = rate(&mut *transaction).await?;
    if before == wanted {
        transaction.rollback().await?;
        return Ok(false);
    }
    match wanted {
        Some(value) => {
            sqlx::query(
                "INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::bigint), $3)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
            )
            .bind(RATE)
            .bind(value)
            .bind(by)
            .execute(&mut *transaction)
            .await?;
        }
        None => {
            sqlx::query("DELETE FROM settings WHERE key = $1")
                .bind(RATE)
                .execute(&mut *transaction)
                .await?;
        }
    }
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::AdsRate,
        "Ad exchange rate",
        Some(&format!("{} → {}", rate_words(before), rate_words(wanted))),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// One visit event as it is stored: already cleaned by the handler.
#[derive(Debug, Clone, Default)]
pub struct NewEvent {
    pub session_id: String,
    pub kind: &'static str,
    pub path: Option<String>,
    pub product_id: Option<String>,
    pub referrer: Option<String>,
    pub utm_source: Option<String>,
    pub utm_medium: Option<String>,
    pub utm_campaign: Option<String>,
    pub country_code: Option<String>,
}

/// Saves the events of one report together.
pub async fn save_events(db: &PgPool, events: &[NewEvent]) -> sqlx::Result<()> {
    let column =
        |pick: fn(&NewEvent) -> Option<String>| events.iter().map(pick).collect::<Vec<_>>();
    sqlx::query(
        "INSERT INTO site_events (id, session_id, type, path, product_id, referrer, utm_source, utm_medium,
                                  utm_campaign, country_code)
         SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                              $8::text[], $9::text[], $10::text[])",
    )
    .bind(events.iter().map(|_| Uuid::now_v7()).collect::<Vec<_>>())
    .bind(column(|e| Some(e.session_id.clone())))
    .bind(column(|e| Some(e.kind.to_owned())))
    .bind(column(|e| e.path.clone()))
    .bind(column(|e| e.product_id.clone()))
    .bind(column(|e| e.referrer.clone()))
    .bind(column(|e| e.utm_source.clone()))
    .bind(column(|e| e.utm_medium.clone()))
    .bind(column(|e| e.utm_campaign.clone()))
    .bind(column(|e| e.country_code.clone()))
    .execute(db)
    .await?;
    Ok(())
}

/// Events are kept 90 days.
pub async fn forget_old_events(db: &PgPool) -> sqlx::Result<u64> {
    let done = sqlx::query("DELETE FROM site_events WHERE created_at < now() - interval '90 days'")
        .execute(db)
        .await?;
    Ok(done.rows_affected())
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Today {
    /// Different visits today.
    pub visitors: i64,
    /// Different visits in the last five minutes.
    pub now: i64,
    pub page_views: i64,
    pub product_view: i64,
    pub add_to_cart: i64,
    pub checkout_start: i64,
}

const TODAY: &str =
    "created_at >= (now() AT TIME ZONE 'Asia/Dhaka')::date::timestamp AT TIME ZONE 'Asia/Dhaka'";

pub async fn today(db: &PgPool) -> sqlx::Result<Today> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT count(DISTINCT session_id) AS visitors,
                count(DISTINCT session_id) FILTER (WHERE created_at >= now() - interval '5 minutes') AS now,
                count(*) FILTER (WHERE type = 'page_view') AS page_views,
                count(DISTINCT session_id) FILTER (WHERE type = 'product_view') AS product_view,
                count(DISTINCT session_id) FILTER (WHERE type = 'add_to_cart') AS add_to_cart,
                count(DISTINCT session_id) FILTER (WHERE type = 'checkout_start') AS checkout_start
         FROM site_events WHERE {TODAY}"
    )))
    .fetch_one(db)
    .await
}

/// The pages viewed most today: (path, views, visitors).
pub async fn top_pages(db: &PgPool, most: i64) -> sqlx::Result<Vec<(String, i64, i64)>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT path, count(*), count(DISTINCT session_id) FROM site_events
         WHERE type = 'page_view' AND path IS NOT NULL AND {TODAY}
         GROUP BY path ORDER BY count(*) DESC, count(DISTINCT session_id) DESC, path LIMIT $1"
    )))
    .bind(most)
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Event {
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub kind: String,
    pub path: Option<String>,
    pub country_code: Option<String>,
    pub referrer: Option<String>,
}

/// Today's newest events, newest first.
pub async fn latest(db: &PgPool, most: i64) -> sqlx::Result<Vec<Event>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT created_at, type AS kind, path, country_code, referrer FROM site_events
         WHERE {TODAY} ORDER BY created_at DESC, id DESC LIMIT $1"
    )))
    .bind(most)
    .fetch_all(db)
    .await
}

/// Orders placed today and the sales among them (`sales`: the statuses that count).
pub async fn orders_today(db: &PgPool, sales: &[&str]) -> sqlx::Result<(i64, i64)> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT count(*), coalesce(sum(total_paisa) FILTER (WHERE status = ANY($1)), 0)::bigint
         FROM orders WHERE {TODAY}"
    )))
    .bind(sales)
    .fetch_one(db)
    .await
}
