//! Reminders (CRM): what customers bought and when it runs out, what was said to them, and how long products last.

use std::collections::HashMap;

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::crm::{self, How, Said, Settings, Tab};

/// One product a customer bought, from their newest delivered order with it.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Bought {
    pub phone: String,
    pub name: String,
    pub product_id: Uuid,
    pub order_id: Uuid,
    pub number: i64,
    pub sms_ok: bool,
    /// The Dhaka day it was delivered (the day it was ordered when the delivery was not recorded).
    pub bought_on: NaiveDate,
    pub quantity: i64,
    pub days: i32,
    pub title: String,
    pub handle: String,
    pub thumbnail: Option<String>,
    /// Delivered orders of this customer with this product.
    pub times: i64,
}

/// What customers bought of products that have "lasts about", one row per customer and product, for delivered
/// orders the customer has not ordered again since. `phone`: only that customer.
pub async fn bought(db: &mut PgConnection, phone: Option<&str>) -> sqlx::Result<Vec<Bought>> {
    sqlx::query_as(
        "WITH bought AS (
             SELECT DISTINCT ON (o.phone, i.product_id)
                    o.phone, trim(o.first_name || ' ' || o.last_name) AS name, i.product_id, o.id AS order_id,
                    o.number, o.sms_ok, o.created_at,
                    (coalesce((SELECT max(e.created_at) FROM order_events e
                               WHERE e.order_id = o.id AND e.to_status = 'delivered'), o.created_at)
                        AT TIME ZONE 'Asia/Dhaka')::date AS bought_on
             FROM orders o JOIN order_items i ON i.order_id = o.id
             JOIN product_lasts l ON l.product_id = i.product_id
             WHERE o.status = 'delivered' AND ($1::text IS NULL OR o.phone = $1)
             ORDER BY o.phone, i.product_id, o.created_at DESC, o.id DESC)
         SELECT b.phone, b.name, b.product_id, b.order_id, b.number, b.sms_ok, b.bought_on,
                (SELECT sum(i.quantity) FROM order_items i WHERE i.order_id = b.order_id AND i.product_id = b.product_id)
                    AS quantity,
                l.days, p.title, p.handle,
                (SELECT url FROM product_images m WHERE m.product_id = p.id ORDER BY position, id LIMIT 1) AS thumbnail,
                (SELECT count(DISTINCT o2.id) FROM orders o2 JOIN order_items i2 ON i2.order_id = o2.id
                 WHERE o2.phone = b.phone AND i2.product_id = b.product_id AND o2.status = 'delivered') AS times
         FROM bought b JOIN product_lasts l ON l.product_id = b.product_id JOIN products p ON p.id = b.product_id
         WHERE NOT EXISTS (
             SELECT 1 FROM orders o3 JOIN order_items i3 ON i3.order_id = o3.id
             WHERE o3.phone = b.phone AND i3.product_id = b.product_id AND o3.created_at > b.created_at
               AND o3.status NOT IN ('cancelled', 'returned'))",
    )
    .bind(phone)
    .fetch_all(db)
    .await
}

/// One row of the contact log.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Contact {
    pub id: Uuid,
    pub phone: String,
    pub product_id: Option<Uuid>,
    pub order_id: Option<Uuid>,
    pub how: String,
    pub note: Option<String>,
    pub due_on: Option<NaiveDate>,
    /// `None`: the automatic reminder.
    pub by: Option<String>,
    pub created_at: DateTime<Utc>,
    /// The Dhaka day of `created_at`.
    pub day: NaiveDate,
    pub product: Option<String>,
}

impl Contact {
    pub fn said(&self) -> Option<Said> {
        How::parse(&self.how).map(|how| Said {
            how,
            due_on: self.due_on,
        })
    }
}

/// Every contact, oldest first, grouped by phone. `phone`: only that customer.
pub async fn contacts(
    db: &mut PgConnection,
    phone: Option<&str>,
) -> sqlx::Result<HashMap<String, Vec<Contact>>> {
    let rows: Vec<Contact> = sqlx::query_as(
        "SELECT c.id, c.phone, c.product_id, c.order_id, c.how, c.note, c.due_on, s.name AS by, c.created_at,
                (c.created_at AT TIME ZONE 'Asia/Dhaka')::date AS day, p.title AS product
         FROM crm_contacts c LEFT JOIN staff_users s ON s.id = c.staff_id LEFT JOIN products p ON p.id = c.product_id
         WHERE ($1::text IS NULL OR c.phone = $1) ORDER BY c.created_at, c.id",
    )
    .bind(phone)
    .fetch_all(db)
    .await?;
    let mut by_phone: HashMap<String, Vec<Contact>> = HashMap::new();
    for row in rows {
        by_phone.entry(row.phone.clone()).or_default().push(row);
    }
    Ok(by_phone)
}

/// A product bought with where it stands.
#[derive(Debug, Clone)]
pub struct Line {
    pub bought: Bought,
    pub days_left: i64,
    /// The newest reminder about this purchase.
    pub contacted: Option<Contact>,
    pub stopped: bool,
    pub can_sms: bool,
    pub tab: Option<Tab>,
}

/// The lines, soonest to run out first. Lines that ran out more than 45 days ago are left out (spec/06 M3).
pub async fn lines(
    db: &mut PgConnection,
    phone: Option<&str>,
    settings: &Settings,
    today: NaiveDate,
) -> sqlx::Result<Vec<Line>> {
    let bought = bought(&mut *db, phone).await?;
    let contacts = contacts(&mut *db, phone).await?;
    let mut lines = Vec::new();
    for b in bought {
        let quantity = i32::try_from(b.quantity).unwrap_or(i32::MAX);
        let Some(days_left) = crm::days_left(b.bought_on, b.days, quantity, today) else {
            continue;
        };
        if days_left < crm::FORGET_AFTER_DAYS.saturating_neg() {
            continue;
        }
        let log = contacts
            .get(&b.phone)
            .map(Vec::as_slice)
            .unwrap_or_default();
        let said: Vec<Said> = log.iter().filter_map(Contact::said).collect();
        let stopped = crm::stopped(&said);
        let contacted = log
            .iter()
            .rev()
            .find(|c| {
                c.product_id == Some(b.product_id)
                    && c.order_id == Some(b.order_id)
                    && How::parse(&c.how).is_some_and(How::reminds)
            })
            .cloned();
        let can_sms = crm::can_sms(stopped, b.sms_ok, false, settings.counter_sms);
        let tab = crm::tab(
            days_left,
            contacted.is_some(),
            stopped,
            settings.days_before,
        );
        lines.push(Line {
            bought: b,
            days_left,
            contacted,
            stopped,
            can_sms,
            tab,
        });
    }
    lines.sort_by(|a, b| {
        a.days_left
            .cmp(&b.days_left)
            .then_with(|| a.bought.phone.cmp(&b.bought.phone))
    });
    Ok(lines)
}

/// Everyone who bought (orders that count as sales), with what they spent.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Customer {
    pub phone: String,
    pub name: String,
    /// Website orders and counter sales together.
    pub orders: i64,
    pub pieces: i64,
    pub spent_paisa: i64,
    pub first_at: DateTime<Utc>,
    pub last_at: DateTime<Utc>,
    /// Of `orders`, how many were website orders and how many counter sales (with the customer's phone).
    pub web_orders: i64,
    pub counter_sales: i64,
}

/// Every customer who bought: website orders that count as sales, and counter sales where the phone was typed. A
/// counter sale counts in full even when some of it was brought back.
pub async fn customers(db: &mut PgConnection, phone: Option<&str>) -> sqlx::Result<Vec<Customer>> {
    sqlx::query_as(
        "WITH bought AS (
             SELECT o.phone, trim(o.first_name || ' ' || o.last_name) AS name, o.created_at, o.total_paisa,
                    coalesce((SELECT sum(i.quantity) FROM order_items i WHERE i.order_id = o.id), 0) AS pieces,
                    true AS web
             FROM orders o WHERE o.status NOT IN ('cancelled', 'returned') AND ($1::text IS NULL OR o.phone = $1)
             UNION ALL
             SELECT s.phone, coalesce(trim(s.name), ''), s.created_at, s.total_paisa,
                    coalesce((SELECT sum(i.quantity) FROM counter_sale_items i WHERE i.sale_id = s.id), 0), false
             FROM counter_sales s WHERE s.phone IS NOT NULL AND ($1::text IS NULL OR s.phone = $1))
         SELECT phone, coalesce((array_agg(name ORDER BY created_at DESC) FILTER (WHERE name <> ''))[1], '') AS name,
                count(*) AS orders, coalesce(sum(pieces), 0)::bigint AS pieces,
                coalesce(sum(total_paisa), 0)::bigint AS spent_paisa, min(created_at) AS first_at,
                max(created_at) AS last_at, count(*) FILTER (WHERE web) AS web_orders,
                count(*) FILTER (WHERE NOT web) AS counter_sales
         FROM bought GROUP BY phone ORDER BY max(created_at) DESC",
    )
    .bind(phone)
    .fetch_all(db)
    .await
}

/// A customer's newest orders: id, number, when, total, status, pieces.
pub async fn recent_orders(
    db: impl PgExecutor<'_>,
    phone: &str,
) -> sqlx::Result<Vec<(Uuid, i64, DateTime<Utc>, i64, String, i64)>> {
    sqlx::query_as(
        "SELECT o.id, o.number, o.created_at, o.total_paisa, o.status,
                coalesce((SELECT sum(i.quantity) FROM order_items i WHERE i.order_id = o.id), 0)::bigint
         FROM orders o WHERE o.phone = $1 ORDER BY o.created_at DESC LIMIT 10",
    )
    .bind(phone)
    .fetch_all(db)
    .await
}

/// Reminders in the last 90 days, and how many of those customers bought the product again within 30 days
/// (spec/06 M13).
pub async fn came_back(db: impl PgExecutor<'_>) -> sqlx::Result<(i64, i64)> {
    sqlx::query_as(
        "WITH first AS (
             SELECT DISTINCT ON (phone, product_id, order_id) phone, product_id, order_id, created_at
             FROM crm_contacts WHERE how IN ('sms', 'whatsapp', 'call') AND created_at > now() - interval '90 days'
             ORDER BY phone, product_id, order_id, created_at)
         SELECT count(*), count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM orders o JOIN order_items i ON i.order_id = o.id
             WHERE o.phone = f.phone AND i.product_id = f.product_id AND o.id <> f.order_id
               AND o.created_at > f.created_at AND o.created_at <= f.created_at + interval '30 days'
               AND o.status NOT IN ('cancelled', 'returned')))
         FROM first f",
    )
    .fetch_one(db)
    .await
}

/// A new row of the contact log. `false` when the key was used before (the same press twice).
#[derive(Debug, Clone)]
pub struct NewContact<'a> {
    pub key: Option<Uuid>,
    pub phone: &'a str,
    pub how: How,
    pub product_id: Option<Uuid>,
    pub order_id: Option<Uuid>,
    pub note: Option<&'a str>,
    pub due_on: Option<NaiveDate>,
    pub by: Option<Uuid>,
}

pub async fn add_contact(
    transaction: &mut PgConnection,
    new: &NewContact<'_>,
) -> sqlx::Result<bool> {
    let made = sqlx::query(
        "INSERT INTO crm_contacts (id, idempotency_key, phone, product_id, order_id, how, note, due_on, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(new.key)
    .bind(new.phone)
    .bind(new.product_id)
    .bind(new.order_id)
    .bind(new.how.as_str())
    .bind(new.note)
    .bind(new.due_on)
    .bind(new.by)
    .execute(transaction)
    .await?;
    Ok(made.rows_affected() == 1)
}

/// Was this key used already?
pub async fn key_used(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM crm_contacts WHERE idempotency_key = $1)")
        .bind(key)
        .fetch_one(db)
        .await
}

/// One customer at a time: two presses about the same number wait for each other.
pub async fn hold_customer(transaction: &mut PgConnection, phone: &str) -> sqlx::Result<()> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('crm:' || $1))")
        .bind(phone)
        .execute(transaction)
        .await?;
    Ok(())
}

const SETTINGS: &str = "crm";

pub async fn settings(db: impl PgExecutor<'_>) -> sqlx::Result<Settings> {
    let stored: Option<serde_json::Value> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key = $1")
            .bind(SETTINGS)
            .fetch_optional(db)
            .await?;
    let fallback = Settings::default();
    let Some(stored) = stored else {
        return Ok(fallback);
    };
    // a broken stored value reads as the default part by part
    Ok(Settings {
        auto: stored
            .get("auto")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(fallback.auto),
        days_before: stored
            .get("days_before")
            .and_then(serde_json::Value::as_i64)
            .and_then(|d| i32::try_from(d).ok())
            .filter(|d| (0_i32..=crm::MOST_DAYS_BEFORE).contains(d))
            .unwrap_or(fallback.days_before),
        counter_sms: stored
            .get("counter_sms")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(fallback.counter_sms),
    })
}

fn words(s: &Settings) -> String {
    format!(
        "{}, {} days before, counter customers {}",
        if s.auto { "automatic" } else { "by hand" },
        s.days_before,
        if s.counter_sms {
            "texted"
        } else {
            "not texted"
        }
    )
}

pub async fn save_settings(db: &PgPool, wanted: &Settings, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    sqlx::query("SELECT key FROM settings WHERE key = $1 FOR UPDATE")
        .bind(SETTINGS)
        .execute(&mut *transaction)
        .await?;
    let before = settings(&mut *transaction).await?;
    if &before == wanted {
        transaction.rollback().await?;
        return Ok(false);
    }
    sqlx::query(
        "INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
    )
    .bind(SETTINGS)
    .bind(serde_json::json!({
        "auto": wanted.auto, "days_before": wanted.days_before, "counter_sms": wanted.counter_sms,
    }))
    .bind(by)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::CrmSettings,
        "Reminder settings changed",
        Some(&format!("{} → {}", words(&before), words(wanted))),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// A published product with how much was sold and how long it lasts.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Lasts {
    pub id: Uuid,
    pub title: String,
    pub thumbnail: Option<String>,
    pub sold: i64,
    pub days: Option<i32>,
}

/// Best sellers first, 100 at most. Without `q`, only products not set yet; with `q`, all whose title has it.
pub async fn lasts(db: &PgPool, q: Option<&str>) -> sqlx::Result<(Vec<Lasts>, i64, i64)> {
    let items = sqlx::query_as(
        "SELECT p.id, p.title,
                (SELECT url FROM product_images m WHERE m.product_id = p.id ORDER BY position, id LIMIT 1) AS thumbnail,
                coalesce((SELECT sum(i.quantity) FROM order_items i JOIN orders o ON o.id = i.order_id
                          WHERE i.product_id = p.id AND o.status NOT IN ('cancelled', 'returned')), 0)::bigint AS sold,
                l.days
         FROM products p LEFT JOIN product_lasts l ON l.product_id = p.id
         WHERE p.status = 'published' AND p.deleted_at IS NULL
           AND (CASE WHEN $1::text IS NULL THEN l.days IS NULL
                     ELSE p.title ILIKE '%' || replace(replace(replace($1, '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' END)
         ORDER BY sold DESC, p.title LIMIT 100",
    )
    .bind(q)
    .fetch_all(db)
    .await?;
    let (missing, filled): (i64, i64) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE l.days IS NULL AND EXISTS (
                    SELECT 1 FROM order_items i JOIN orders o ON o.id = i.order_id
                    WHERE i.product_id = p.id AND o.status NOT IN ('cancelled', 'returned'))),
                count(*) FILTER (WHERE l.days IS NOT NULL)
         FROM products p LEFT JOIN product_lasts l ON l.product_id = p.id
         WHERE p.status = 'published' AND p.deleted_at IS NULL",
    )
    .fetch_one(db)
    .await?;
    Ok((items, missing, filled))
}

/// Sets (or clears, `None`) how long a product lasts, with History. `None` when the product is not there; else the
/// title and the value before.
pub async fn set_lasts(
    db: &PgPool,
    product: Uuid,
    days: Option<i32>,
    by: Uuid,
) -> sqlx::Result<Option<(String, Option<i32>)>> {
    let mut transaction = db.begin().await?;
    let title: Option<String> = sqlx::query_scalar(
        "SELECT title FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(product)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some(title) = title else {
        return Ok(None);
    };
    let before: Option<i32> =
        sqlx::query_scalar("SELECT days FROM product_lasts WHERE product_id = $1")
            .bind(product)
            .fetch_optional(&mut *transaction)
            .await?;
    if before == days {
        transaction.rollback().await?;
        return Ok(Some((title, before)));
    }
    match days {
        Some(days) => {
            sqlx::query(
                "INSERT INTO product_lasts (product_id, days, updated_by) VALUES ($1, $2, $3)
                 ON CONFLICT (product_id) DO UPDATE SET days = excluded.days, updated_by = excluded.updated_by,
                     updated_at = now()",
            )
            .bind(product)
            .bind(days)
            .bind(by)
            .execute(&mut *transaction)
            .await?;
        }
        None => {
            sqlx::query("DELETE FROM product_lasts WHERE product_id = $1")
                .bind(product)
                .execute(&mut *transaction)
                .await?;
        }
    }
    let shown = |d: Option<i32>| d.map_or_else(|| "not set".to_owned(), |d| format!("{d} days"));
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::ProductLasts,
        &title,
        Some(&format!("Lasts about {} → {}", shown(before), shown(days))),
    )
    .await?;
    transaction.commit().await?;
    Ok(Some((title, before)))
}

/// The day the automatic reminders last ran, held until the transaction ends so two workers do not both run them.
pub async fn hold_daily_run(transaction: &mut PgConnection) -> sqlx::Result<Option<NaiveDate>> {
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES ('crm.auto_ran_on', 'null'::jsonb) ON CONFLICT (key) DO NOTHING",
    )
    .execute(&mut *transaction)
    .await?;
    let day: Option<String> = sqlx::query_scalar(
        "SELECT value #>> '{}' FROM settings WHERE key = 'crm.auto_ran_on' FOR UPDATE",
    )
    .fetch_one(&mut *transaction)
    .await?;
    Ok(day.and_then(|d| NaiveDate::parse_from_str(&d, "%Y-%m-%d").ok()))
}

pub async fn daily_ran(transaction: &mut PgConnection, day: NaiveDate) -> sqlx::Result<()> {
    sqlx::query("UPDATE settings SET value = to_jsonb($1::text), updated_at = now() WHERE key = 'crm.auto_ran_on'")
        .bind(day.format("%Y-%m-%d").to_string())
        .execute(transaction)
        .await?;
    Ok(())
}

/// Today in Dhaka, and the hour.
pub async fn dhaka_now(db: impl PgExecutor<'_>) -> sqlx::Result<(NaiveDate, i32)> {
    sqlx::query_as(
        "SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date, extract(hour FROM now() AT TIME ZONE 'Asia/Dhaka')::int",
    )
    .fetch_one(db)
    .await
}
