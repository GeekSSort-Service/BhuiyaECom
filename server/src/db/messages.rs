//! Messages: the owner's wording, the queue the worker sends from, and the send log.

use chrono::{DateTime, Utc};
use serde_json::Value;
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::email::{ButtonKind, Contacts, Design, Extras, Part, Style};
use crate::domain::messages::{Item, Look, STANDARD_COLOUR, Template, Values, is_colour};
use crate::domain::money::Money;
use crate::domain::shop_details::FIELDS;

/// A message's wording as it is now: the owner's, or the standard one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wording {
    pub subject: String,
    pub body: String,
    pub enabled: bool,
    /// The owner changed it.
    pub changed: bool,
    pub updated_at: Option<DateTime<Utc>>,
    /// An e-mail's heading and button.
    pub extras: Extras,
}

#[derive(sqlx::FromRow)]
struct StoredWording {
    subject: String,
    body: String,
    enabled: bool,
    updated_at: DateTime<Utc>,
    heading: String,
    button: String,
    button_label: String,
    button_url: String,
}

pub async fn wording(db: impl PgExecutor<'_>, template: &Template) -> sqlx::Result<Wording> {
    let stored: Option<StoredWording> = sqlx::query_as(
        "SELECT subject, body, enabled, updated_at, heading, button, button_label, button_url
         FROM message_templates WHERE key = $1",
    )
    .bind(template.key)
    .fetch_optional(db)
    .await?;
    Ok(match stored {
        Some(row) => Wording {
            subject: row.subject,
            body: row.body,
            enabled: row.enabled,
            changed: true,
            updated_at: Some(row.updated_at),
            extras: Extras {
                heading: row.heading,
                button: ButtonKind::parse(&row.button).unwrap_or_default(),
                label: row.button_label,
                url: row.button_url,
            },
        },
        None => Wording {
            subject: template.subject.to_owned(),
            body: template.body.to_owned(),
            enabled: crate::domain::messages::starts_on(template.key),
            changed: false,
            updated_at: None,
            extras: Extras::default(),
        },
    })
}

/// Saves the owner's wording (already checked), with History.
pub async fn save_wording(
    db: &PgPool,
    template: &Template,
    subject: &str,
    body: &str,
    enabled: bool,
    extras: &Extras,
    by: Uuid,
) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    let before = sqlx::query_scalar::<_, String>(
        "SELECT key FROM message_templates WHERE key = $1 FOR UPDATE",
    )
    .bind(template.key)
    .fetch_optional(&mut *transaction)
    .await?;
    let now = wording(&mut *transaction, template).await?;
    let words_same = now.subject == subject && now.body == body && now.extras == *extras;
    if words_same && now.enabled == enabled {
        transaction.rollback().await?;
        return Ok(false);
    }
    sqlx::query(
        "INSERT INTO message_templates (key, subject, body, enabled, updated_by, heading, button, button_label, button_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (key) DO UPDATE SET subject = excluded.subject, body = excluded.body, enabled = excluded.enabled,
             heading = excluded.heading, button = excluded.button, button_label = excluded.button_label,
             button_url = excluded.button_url, updated_by = excluded.updated_by, updated_at = now()",
    )
    .bind(template.key)
    .bind(subject)
    .bind(body)
    .bind(enabled)
    .bind(by)
    .bind(&extras.heading)
    .bind(extras.button.as_str())
    .bind(&extras.label)
    .bind(&extras.url)
    .execute(&mut *transaction)
    .await?;
    let what = if now.enabled != enabled && words_same {
        if enabled {
            "switched on"
        } else {
            "switched off"
        }
        .to_owned()
    } else if before.is_none() {
        "own wording".to_owned()
    } else {
        "wording changed".to_owned()
    };
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::MessageWording,
        &format!("Message wording: {}", label(template)),
        Some(&what),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

fn label(template: &Template) -> String {
    let channel = match template.channel {
        crate::domain::messages::Channel::Sms => "SMS",
        crate::domain::messages::Channel::Email => "E-mail",
        crate::domain::messages::Channel::Telegram => "Telegram",
        crate::domain::messages::Channel::Meta => "Meta",
    };
    format!("{channel} · {}", template.label)
}

/// Back to the standard wording. `false` when it already was.
pub async fn standard_wording(db: &PgPool, template: &Template, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    let gone = sqlx::query("DELETE FROM message_templates WHERE key = $1")
        .bind(template.key)
        .execute(&mut *transaction)
        .await?
        .rows_affected();
    if gone == 0 {
        transaction.rollback().await?;
        return Ok(false);
    }
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::MessageWording,
        &format!("Message wording: {}", label(template)),
        Some("back to the standard wording"),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

const COLOUR: &str = "messages.colour";
const DESIGN: &str = "messages.design";

/// The owner's design for every e-mail, as saved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chosen {
    pub style: Style,
    pub colour: String,
    /// The path of an uploaded picture, `/static/…`.
    pub logo: Option<String>,
    pub footer: Vec<Part>,
    pub note: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
struct StoredDesign {
    style: String,
    logo: Option<String>,
    footer: Vec<String>,
    note: String,
}

/// The design saved, or the one e-mails have always had. A saved word that means nothing is passed over.
pub async fn design(db: &mut PgConnection) -> sqlx::Result<Chosen> {
    let rows: Vec<(String, Value)> =
        sqlx::query_as("SELECT key, value FROM settings WHERE key IN ($1, $2)")
            .bind(COLOUR)
            .bind(DESIGN)
            .fetch_all(db)
            .await?;
    let found = |key: &str| rows.iter().find(|(k, _)| k == key).map(|(_, v)| v);
    let colour = found(COLOUR)
        .and_then(Value::as_str)
        .filter(|c| is_colour(c))
        .unwrap_or(STANDARD_COLOUR)
        .to_owned();
    let standard = Design::default();
    let stored = found(DESIGN).and_then(|v| serde_json::from_value::<StoredDesign>(v.clone()).ok());
    Ok(match stored {
        Some(stored) => Chosen {
            style: Style::parse(&stored.style).unwrap_or_default(),
            colour,
            logo: stored.logo,
            footer: stored
                .footer
                .iter()
                .filter_map(|p| Part::parse(p))
                .collect(),
            note: stored.note,
        },
        None => Chosen {
            style: standard.style,
            colour,
            logo: None,
            footer: standard.footer,
            note: standard.note,
        },
    })
}

/// The shop details e-mails can use.
pub async fn contacts(db: &mut PgConnection) -> sqlx::Result<(Option<String>, Contacts)> {
    let shop = db::settings::shop(db).await?;
    let detail = |part: Part| {
        FIELDS
            .iter()
            .find(|f| f.key == part.as_str())
            .and_then(|f| shop.detail(f))
            .unwrap_or_default()
            .to_owned()
    };
    Ok((
        shop.name.clone(),
        Contacts {
            phone: detail(Part::Phone),
            address: detail(Part::Address),
            whatsapp: detail(Part::Whatsapp),
            facebook: detail(Part::Facebook),
            instagram: detail(Part::Instagram),
            youtube: detail(Part::Youtube),
            tiktok: detail(Part::Tiktok),
        },
    ))
}

/// The look of a design, saved or still being chosen. `public_url`: where a mail app fetches the logo from.
pub async fn look_of(
    db: &mut PgConnection,
    chosen: Chosen,
    public_url: &str,
) -> sqlx::Result<Look> {
    let (name, contacts) = contacts(db).await?;
    Ok(Look {
        shop_name: name.unwrap_or_else(|| "Our shop".to_owned()),
        shop_phone: contacts.phone.clone(),
        colour: chosen.colour,
        design: Design {
            style: chosen.style,
            logo_url: chosen.logo.map(|path| format!("{public_url}{path}")),
            footer: chosen.footer,
            note: chosen.note,
        },
        contacts,
    })
}

/// The shop's name, details and design, for every message.
pub async fn look(db: &mut PgConnection, public_url: &str) -> sqlx::Result<Look> {
    let chosen = design(&mut *db).await?;
    look_of(db, chosen, public_url).await
}

/// Saves the design (already checked), with History. `false` when nothing changed.
pub async fn save_design(db: &PgPool, new: &Chosen, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    // held so that two saves at once write History in order
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('email_design'))")
        .execute(&mut *transaction)
        .await?;
    if design(&mut transaction).await? == *new {
        transaction.rollback().await?;
        return Ok(false);
    }
    let stored = StoredDesign {
        style: new.style.as_str().to_owned(),
        logo: new.logo.clone(),
        footer: new.footer.iter().map(|p| p.as_str().to_owned()).collect(),
        note: new.note.clone(),
    };
    let stored = serde_json::to_value(stored).map_err(|e| sqlx::Error::Encode(Box::new(e)))?;
    for (key, value) in [
        (COLOUR, Value::String(new.colour.clone())),
        (DESIGN, stored),
    ] {
        sqlx::query(
            "INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
        )
        .bind(key)
        .bind(value)
        .bind(by)
        .execute(&mut *transaction)
        .await?;
    }
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::MessageWording,
        "E-mail design changed",
        Some(&format!(
            "Style {}, colour {}, logo {}",
            new.style.as_str(),
            new.colour,
            if new.logo.is_some() { "set" } else { "none" }
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// Puts an event in the outbox inside the caller's transaction. With a key, the same press twice is one event:
/// `false` the second time.
pub async fn queue(
    transaction: &mut PgConnection,
    kind: &str,
    payload: Value,
    key: Option<Uuid>,
) -> sqlx::Result<bool> {
    let made = sqlx::query(
        "INSERT INTO outbox (id, kind, payload, idempotency_key) VALUES ($1, $2, $3, $4)
         ON CONFLICT (idempotency_key) DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(kind)
    .bind(payload)
    .bind(key)
    .execute(transaction)
    .await?;
    Ok(made.rows_affected() == 1)
}

/// An event waiting to be turned into messages.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Event {
    pub id: Uuid,
    pub kind: String,
    pub payload: Value,
    /// Waited longer than [`OLDEST_EVENT_HOURS`]: closed without sending.
    pub too_old: bool,
}

/// An event older than this is not sent any more (the worker's first start would otherwise send every old order's SMS).
pub const OLDEST_EVENT_HOURS: i64 = 48;

/// Writing an event failed for a reason outside it (the database): try it again in a minute.
pub async fn event_later(db: &PgPool, event: Uuid, why: &str) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE outbox SET run_at = now() + interval '1 minute', attempts = attempts + 1, last_error = left($2, 300)
         WHERE id = $1",
    )
    .bind(event)
    .bind(why)
    .execute(db)
    .await?;
    Ok(())
}

/// Takes the oldest waiting event, held until the transaction ends; another worker skips it.
pub async fn next_event(transaction: &mut PgConnection) -> sqlx::Result<Option<Event>> {
    sqlx::query_as(
        "SELECT id, kind, payload, created_at < now() - make_interval(hours => $1) AS too_old
         FROM outbox WHERE done_at IS NULL AND run_at <= now()
         ORDER BY run_at, id LIMIT 1 FOR UPDATE SKIP LOCKED",
    )
    .bind(i32::try_from(OLDEST_EVENT_HOURS).unwrap_or(i32::MAX))
    .fetch_optional(transaction)
    .await
}

/// A message to add for an event.
#[derive(Debug, Clone)]
pub struct NewMessage {
    pub template: String,
    pub channel: &'static str,
    pub recipient: String,
    pub subject: String,
    pub text: String,
    pub html: Option<String>,
}

pub async fn add_message(
    transaction: &mut PgConnection,
    event: Uuid,
    message: &NewMessage,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO messages (id, outbox_id, template, channel, recipient, subject, body_text, body_html)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT ON CONSTRAINT messages_once DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(event)
    .bind(&message.template)
    .bind(message.channel)
    .bind(&message.recipient)
    .bind(&message.subject)
    .bind(&message.text)
    .bind(&message.html)
    .execute(transaction)
    .await?;
    Ok(())
}

/// The event is dealt with; `problem` when nothing could be made of it.
pub async fn event_done(
    transaction: &mut PgConnection,
    event: Uuid,
    problem: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE outbox SET done_at = now(), attempts = attempts + 1, last_error = $2,
             failed_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
         WHERE id = $1",
    )
    .bind(event)
    .bind(problem)
    .execute(transaction)
    .await?;
    Ok(())
}

/// A message a worker has taken to send.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Taken {
    pub id: Uuid,
    pub channel: String,
    pub recipient: String,
    pub subject: String,
    pub body_text: String,
    pub body_html: Option<String>,
    pub attempts: i32,
}

/// How long a worker holds a message it took: longer than any timeout, so it is never sent by two at once. A worker
/// that dies holding one lets it go after this.
const HOLD_SECONDS: i64 = 180;

/// Takes up to `most` messages that are due, in one short statement that commits at once: the sending happens after
/// it, outside any transaction (CLAUDE.md rule 6). Rows another worker is taking are skipped, not waited for.
pub async fn take(db: &PgPool, most: i64) -> sqlx::Result<Vec<Taken>> {
    sqlx::query_as(
        "UPDATE messages SET locked_until = now() + make_interval(secs => $2), attempts = attempts + 1
         WHERE id IN (
             SELECT id FROM messages
             WHERE status = 'waiting' AND run_at <= now() AND (locked_until IS NULL OR locked_until < now())
             ORDER BY run_at, id LIMIT $1 FOR UPDATE SKIP LOCKED)
         RETURNING id, channel, recipient, subject, body_text, body_html, attempts",
    )
    .bind(most)
    .bind(HOLD_SECONDS)
    .fetch_all(db)
    .await
}

/// Sent, or recorded by the placeholder as not connected.
pub async fn sent(
    db: &PgPool,
    id: Uuid,
    via: &str,
    provider_id: Option<&str>,
    connected: bool,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE messages SET status = $2, sent_via = $3, provider_id = $4, sent_at = now(), locked_until = NULL,
             last_error = CASE WHEN $2 = 'not_connected' THEN 'Not connected: nothing was sent' ELSE NULL END
         WHERE id = $1",
    )
    .bind(id)
    .bind(if connected { "sent" } else { "not_connected" })
    .bind(via)
    .bind(provider_id)
    .execute(db)
    .await?;
    Ok(())
}

/// A try failed: wait `retry_in` seconds, or give up when `None`.
pub async fn failed(db: &PgPool, id: Uuid, why: &str, retry_in: Option<i64>) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE messages SET locked_until = NULL, last_error = left($2, 300),
             status = CASE WHEN $3::bigint IS NULL THEN 'failed' ELSE 'waiting' END,
             run_at = CASE WHEN $3::bigint IS NULL THEN run_at ELSE now() + make_interval(secs => $3::bigint) END
         WHERE id = $1",
    )
    .bind(id)
    .bind(why)
    .bind(retry_in)
    .execute(db)
    .await?;
    Ok(())
}

/// Not now (the day's SMS are used up): back in the queue until `at`, the try not counted.
pub async fn later(db: &PgPool, id: Uuid, at: DateTime<Utc>, why: &str) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE messages SET locked_until = NULL, run_at = $2, attempts = greatest(attempts - 1, 0), last_error = $3
         WHERE id = $1",
    )
    .bind(id)
    .bind(at)
    .bind(why)
    .execute(db)
    .await?;
    Ok(())
}

/// SMS that went out since the start of today in Dhaka, and when the next Dhaka day starts.
pub async fn sms_today(db: &PgPool) -> sqlx::Result<(i64, DateTime<Utc>)> {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM messages WHERE channel = 'sms' AND status = 'sent'
                   AND sent_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Dhaka') AT TIME ZONE 'Asia/Dhaka'),
                (date_trunc('day', now() AT TIME ZONE 'Asia/Dhaka') + interval '1 day') AT TIME ZONE 'Asia/Dhaka'",
    )
    .fetch_one(db)
    .await
}

/// One line of the send log.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Logged {
    pub id: Uuid,
    pub template: String,
    pub channel: String,
    pub recipient: String,
    pub subject: String,
    pub body_text: String,
    pub status: String,
    pub attempts: i32,
    pub last_error: Option<String>,
    pub sent_via: Option<String>,
    pub created_at: DateTime<Utc>,
    pub sent_at: Option<DateTime<Utc>>,
    pub run_at: DateTime<Utc>,
}

/// Newest first. `status` `None`: all.
pub async fn log(
    db: &PgPool,
    status: Option<&str>,
    channel: Option<&str>,
    offset: i64,
    limit: i64,
) -> sqlx::Result<(Vec<Logged>, i64)> {
    let rows = sqlx::query_as(
        "SELECT id, template, channel, recipient, subject, body_text, status, attempts, last_error, sent_via,
                created_at, sent_at, run_at
         FROM messages WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR channel = $2)
         ORDER BY created_at DESC, id DESC OFFSET $3 LIMIT $4",
    )
    .bind(status)
    .bind(channel)
    .bind(offset)
    .bind(limit)
    .fetch_all(db)
    .await?;
    let count = sqlx::query_scalar(
        "SELECT count(*) FROM messages WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR channel = $2)",
    )
    .bind(status)
    .bind(channel)
    .fetch_one(db)
    .await?;
    Ok((rows, count))
}

/// How many messages are in each state: waiting, sent, not connected, failed.
pub async fn counts(db: &PgPool) -> sqlx::Result<(i64, i64, i64, i64)> {
    sqlx::query_as(
        "SELECT count(*) FILTER (WHERE status = 'waiting'), count(*) FILTER (WHERE status = 'sent'),
                count(*) FILTER (WHERE status = 'not_connected'), count(*) FILTER (WHERE status = 'failed')
         FROM messages",
    )
    .fetch_one(db)
    .await
}

/// The whole message, to look at.
pub async fn one(db: &PgPool, id: Uuid) -> sqlx::Result<Option<(Logged, Option<String>)>> {
    let row: Option<Logged> = sqlx::query_as(
        "SELECT id, template, channel, recipient, subject, body_text, status, attempts, last_error, sent_via,
                created_at, sent_at, run_at FROM messages WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;
    let Some(row) = row else { return Ok(None) };
    let html: Option<String> = sqlx::query_scalar("SELECT body_html FROM messages WHERE id = $1")
        .bind(id)
        .fetch_one(db)
        .await?;
    Ok(Some((row, html)))
}

/// A message that failed or was not connected goes back in the queue, with its tries counted from zero. `None` when
/// it is not one of those; else its recipient and wording key.
pub async fn retry(
    transaction: &mut PgConnection,
    id: Uuid,
) -> sqlx::Result<Option<(String, String)>> {
    sqlx::query_as(
        "UPDATE messages SET status = 'waiting', attempts = 0, run_at = now(), locked_until = NULL, last_error = NULL,
             sent_via = NULL, sent_at = NULL
         WHERE id = $1 AND status IN ('failed', 'not_connected')
         RETURNING recipient, template",
    )
    .bind(id)
    .fetch_optional(transaction)
    .await
}

/// An order as its messages need it.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct OrderFacts {
    pub number: i64,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub email: Option<String>,
    pub address: String,
    pub area: String,
    pub district: String,
    pub total_paisa: i64,
    /// The cash to collect: the total, less an advance.
    pub due_paisa: i64,
    pub payment_method: String,
    /// `30 Nov 2026`, the Dhaka day.
    pub placed_on: String,
}

/// How the order is paid, as a message says it.
fn payment(facts: &OrderFacts) -> String {
    if facts.due_paisa >= facts.total_paisa {
        return "Cash on delivery".to_owned();
    }
    let paid = Money::from_paisa(facts.total_paisa.saturating_sub(facts.due_paisa));
    format!(
        "Cash on delivery; {} paid in advance, {} to pay",
        paid.shown(),
        Money::from_paisa(facts.due_paisa).shown()
    )
}

/// Puts an order's facts into `values`, as the order's messages say them; `courier` and `tracking` only when given.
/// Gives back the customer's name and the total as shown.
pub fn fill_order(
    values: &mut Values,
    facts: &OrderFacts,
    lines: &[(String, i32, i64)],
    courier: Option<String>,
    tracking: Option<String>,
) -> (String, String) {
    let name = format!("{} {}", facts.first_name, facts.last_name)
        .trim()
        .to_owned();
    let total = Money::from_paisa(facts.total_paisa).shown();
    let address = [&facts.address, &facts.area, &facts.district]
        .into_iter()
        .filter(|part| !part.is_empty())
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    values
        .text("customer_name", name.clone())
        .text("order_number", facts.number.to_string())
        .text("order_date", facts.placed_on.clone())
        .text("total", total.clone())
        .text("address", address)
        .text("payment", payment(facts))
        .items(
            lines
                .iter()
                .map(|(title, quantity, paisa)| Item {
                    title: title.clone(),
                    quantity: i64::from(*quantity),
                    line_total: Money::from_paisa(*paisa),
                })
                .collect(),
        );
    if let Some(courier) = courier {
        values.text("courier", courier);
    }
    if let Some(tracking) = tracking {
        values.text("tracking", tracking);
    }
    (name, total)
}

/// The shop's newest order, for previews.
pub async fn latest_order(db: &mut PgConnection) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM orders ORDER BY created_at DESC, id DESC LIMIT 1")
        .fetch_optional(db)
        .await
}

pub async fn order_facts(db: &mut PgConnection, order: Uuid) -> sqlx::Result<Option<OrderFacts>> {
    sqlx::query_as(
        "SELECT number, first_name, last_name, phone, email, address, area, district, total_paisa, due_paisa, payment_method,
                to_char(created_at AT TIME ZONE 'Asia/Dhaka', 'FMDD Mon YYYY') AS placed_on
         FROM orders WHERE id = $1",
    )
    .bind(order)
    .fetch_optional(db)
    .await
}

/// What to ask this order's customer to review: the first thing on it that is still on the website and that their number
/// has not reviewed, as (title, handle). `None` also when the parcel is no longer delivered, or the customer asked not
/// to be reminded.
pub async fn review_wanted(
    db: &mut PgConnection,
    order: Uuid,
) -> sqlx::Result<Option<(String, String)>> {
    sqlx::query_as(
        "SELECT i.title, p.handle
         FROM orders o
         JOIN order_items i ON i.order_id = o.id
         JOIN products p ON p.id = i.product_id AND p.status = 'published' AND p.deleted_at IS NULL
         WHERE o.id = $1 AND o.status = 'delivered'
           AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = p.id AND r.phone = o.phone)
           AND COALESCE((SELECT c.how FROM crm_contacts c WHERE c.phone = o.phone AND c.how IN ('stop', 'resume')
                         ORDER BY c.created_at DESC, c.id DESC LIMIT 1), '') <> 'stop'
         ORDER BY i.position, i.id LIMIT 1",
    )
    .bind(order)
    .fetch_optional(db)
    .await
}

/// What Meta's Purchase event needs of a website order: (number, placed at in seconds since 1970, phone, total).
pub async fn purchase_facts(
    db: &mut PgConnection,
    order: Uuid,
) -> sqlx::Result<Option<(i64, i64, String, i64)>> {
    sqlx::query_as(
        "SELECT number, floor(extract(epoch FROM created_at))::bigint, phone, total_paisa FROM orders
         WHERE id = $1 AND source IN ('web', 'app')",
    )
    .bind(order)
    .fetch_optional(db)
    .await
}

/// The order's lines for Meta: (product, pieces, price of one).
pub async fn purchase_lines(
    db: &mut PgConnection,
    order: Uuid,
) -> sqlx::Result<Vec<(Uuid, i32, i64)>> {
    sqlx::query_as(
        "SELECT product_id, quantity, unit_price_paisa FROM order_items WHERE order_id = $1 ORDER BY position, id",
    )
    .bind(order)
    .fetch_all(db)
    .await
}

/// The order's lines: title (with the variant when it says something), pieces, and what they cost.
pub async fn order_lines(
    db: &mut PgConnection,
    order: Uuid,
) -> sqlx::Result<Vec<(String, i32, i64)>> {
    sqlx::query_as(
        "SELECT CASE WHEN variant_title IN ('', 'Default', 'Default variant') OR variant_title = title THEN title
                     ELSE title || ' (' || variant_title || ')' END,
                quantity, unit_price_paisa * quantity - discount_paisa
         FROM order_items WHERE order_id = $1 ORDER BY position, id",
    )
    .bind(order)
    .fetch_all(db)
    .await
}

/// A contact-form message as its messages need it: number, name, phone, e-mail, topic, text.
pub async fn ticket_facts(
    db: &mut PgConnection,
    ticket: Uuid,
) -> sqlx::Result<Option<(String, String, String, Option<String>, String, String)>> {
    sqlx::query_as(
        "SELECT number, name, phone, email, topic, message FROM support_tickets WHERE id = $1",
    )
    .bind(ticket)
    .fetch_optional(db)
    .await
}

pub async fn reply_text(db: &mut PgConnection, reply: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("SELECT message FROM support_replies WHERE id = $1")
        .bind(reply)
        .fetch_optional(db)
        .await
}

/// A product's title and handle.
pub async fn product_facts(
    db: &mut PgConnection,
    product: Uuid,
) -> sqlx::Result<Option<(String, String)>> {
    sqlx::query_as("SELECT title, handle FROM products WHERE id = $1")
        .bind(product)
        .fetch_optional(db)
        .await
}

/// The name on the customer's newest order from this phone.
pub async fn customer_name(db: &mut PgConnection, phone: &str) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "SELECT trim(first_name || ' ' || last_name) FROM orders WHERE phone = $1 ORDER BY created_at DESC LIMIT 1",
    )
    .bind(phone)
    .fetch_optional(db)
    .await
}
