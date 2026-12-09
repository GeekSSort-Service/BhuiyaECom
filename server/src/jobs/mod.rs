//! The outbox worker (CLAUDE.md: "the outbox table and a tokio loop").
//!
//! Two steps, again and again:
//! 1. **Write**: an event in the `outbox` ("order placed") becomes its messages (an SMS to the customer, an e-mail, a
//!    Telegram line to the owner), each in `messages`, in one transaction with the event marked done. No network.
//! 2. **Send**: due messages are taken in one short statement (`FOR UPDATE SKIP LOCKED`, held for a few minutes), then
//!    sent outside any transaction, then marked sent; a failure waits longer each time and is given up after
//!    [`MOST_ATTEMPTS`](crate::domain::messages::MOST_ATTEMPTS) tries, with the reason kept.
//!
//! Several workers may run at once (two servers): a message is taken by one of them only.
//! Once a day, after 11:00 in Dhaka, the automatic reminders are written (`reminders`).

pub mod reminders;
pub mod send;
pub mod stock_waits;

use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use crate::couriers::Couriers;
use crate::db;
use crate::db::messages::{Event, NewMessage, Taken};
use crate::domain::conversions::{Line as PurchaseLine, Purchase, event_body};
use crate::domain::messages::{
    Channel, Look, Values, escape, render, render_with, retry_after, short_title, template,
};
use crate::domain::money::Money;
use crate::http::wire;
use crate::shipping;
use send::{Messaging, Outgoing, SendError};

/// How often the worker looks for work when there was none.
const PAUSE: Duration = Duration::from_secs(5);
/// Events and messages handled in one round.
const BATCH: i64 = 20;

/// Runs for as long as the server does. A database that is down is waited for, never a reason to stop.
pub async fn run(db: PgPool, messaging: Arc<Messaging>) {
    let http = match send::client() {
        Ok(http) => http,
        Err(error) => {
            tracing::error!(error = %error.without_url(), "the message worker could not start");
            return;
        }
    };
    loop {
        let busy = match round(&db, &messaging, &http).await {
            Ok(work) => work > 0,
            Err(error) => {
                tracing::warn!(%error, "the message worker will try again");
                false
            }
        };
        if !busy {
            tokio::time::sleep(PAUSE).await;
        }
    }
}

/// One round: write messages for new events, send what is due, and the daily reminders. Returns the work done.
pub async fn round(
    db: &PgPool,
    messaging: &Messaging,
    http: &reqwest::Client,
) -> sqlx::Result<usize> {
    let written = write_waiting(db, messaging, BATCH).await?;
    let sent = send_waiting(db, messaging, http, BATCH).await?;
    let reminded = reminders::daily(db, messaging).await?;
    let told = stock_waits::tell(db, messaging).await?;
    Ok(written
        .saturating_add(sent)
        .saturating_add(reminded)
        .saturating_add(told))
}

/// Turns up to `most` waiting events into messages. Returns how many events were dealt with.
pub async fn write_waiting(db: &PgPool, messaging: &Messaging, most: i64) -> sqlx::Result<usize> {
    let mut done: usize = 0;
    while i64::try_from(done).unwrap_or(i64::MAX) < most {
        let mut transaction = db.begin().await?;
        let Some(event) = db::messages::next_event(&mut transaction).await? else {
            transaction.rollback().await?;
            break;
        };
        let made = if event.too_old {
            // the first start, or a long stop: an old "order received" is news to nobody
            Ok(Err(format!(
                "Too old to send: waited more than {} hours",
                db::messages::OLDEST_EVENT_HOURS
            )))
        } else {
            messages_for(&mut transaction, messaging, &event).await
        };
        let made = match made {
            Ok(made) => made,
            Err(error) => {
                // tried again in a minute, so one event that breaks does not hold up the others
                transaction.rollback().await?;
                db::messages::event_later(db, event.id, &error.to_string()).await?;
                return Err(error);
            }
        };
        match made {
            Ok(messages) => {
                for message in &messages {
                    db::messages::add_message(&mut transaction, event.id, message).await?;
                }
                db::messages::event_done(&mut transaction, event.id, None).await?;
            }
            Err(problem) => {
                tracing::warn!(kind = %event.kind, %problem, "an outbox event made no message");
                db::messages::event_done(&mut transaction, event.id, Some(&problem)).await?;
            }
        }
        transaction.commit().await?;
        done = done.saturating_add(1);
    }
    Ok(done)
}

fn id_in(payload: &Value, key: &str) -> Result<Uuid, String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .and_then(|text| Uuid::parse_str(text).ok())
        .ok_or_else(|| format!("The event has no {key}"))
}

fn text_in(payload: &Value, key: &str) -> Option<String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_owned)
}

/// One message in the shop's wording (or the standard one if the owner's no longer fits), or `None` when the owner
/// switched it off.
async fn message(
    db: &mut PgConnection,
    look: &Look,
    key: &str,
    values: &Values,
    recipient: &str,
) -> sqlx::Result<Option<NewMessage>> {
    let Some(template) = template(key) else {
        return Ok(None);
    };
    let wording = db::messages::wording(&mut *db, template).await?;
    if !wording.enabled {
        return Ok(None);
    }
    let rendered = match render_with(
        template,
        &wording.subject,
        &wording.body,
        &wording.extras,
        values,
        look,
    ) {
        Ok(done) => done,
        Err(problem) => {
            tracing::warn!(key, %problem, "a saved wording no longer fits: the standard one is used");
            match render(template, template.subject, template.body, values, look) {
                Ok(done) => done,
                Err(_) => return Ok(None),
            }
        }
    };
    Ok(Some(NewMessage {
        template: key.to_owned(),
        channel: template.channel.as_str(),
        recipient: recipient.to_owned(),
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
    }))
}

fn owner_alert(key: &str, text: String) -> NewMessage {
    NewMessage {
        template: key.to_owned(),
        channel: Channel::Telegram.as_str(),
        recipient: "owner".to_owned(),
        subject: String::new(),
        text,
        html: None,
    }
}

/// What the order's messages say, by the step it reached; `None` for steps that send nothing.
pub(crate) fn order_step(kind: &str) -> Option<&'static str> {
    match kind {
        "order_placed" => Some("order_placed"),
        "order_confirmed" => Some("order_confirmed"),
        "order_cancelled" => Some("order_cancelled"),
        // the courier has the parcel
        "order_booked" => Some("order_shipped"),
        "order_delivered" => Some("order_delivered"),
        _ => None,
    }
}

/// The messages an event makes, or why it makes none.
async fn messages_for(
    db: &mut PgConnection,
    messaging: &Messaging,
    event: &Event,
) -> sqlx::Result<Result<Vec<NewMessage>, String>> {
    let look = db::messages::look(&mut *db, &messaging.public_url).await?;
    let mut values = Values::default();
    values
        .text("shop_name", look.shop_name.clone())
        .text("shop_phone", look.shop_phone.clone());
    let payload = &event.payload;
    let mut out = Vec::new();
    let kind = event.kind.as_str();

    if let Some(step) = order_step(kind) {
        let order = match id_in(payload, "order_id") {
            Ok(id) => id,
            Err(problem) => return Ok(Err(problem)),
        };
        let Some(facts) = db::messages::order_facts(&mut *db, order).await? else {
            return Ok(Err("The order is not there".to_owned()));
        };
        let lines = db::messages::order_lines(&mut *db, order).await?;
        let (name, total) = db::messages::fill_order(
            &mut values,
            &facts,
            &lines,
            Some(text_in(payload, "courier").unwrap_or_else(|| "our courier".to_owned())),
            Some(text_in(payload, "tracking").unwrap_or_else(|| "—".to_owned())),
        );
        // "please keep {total} ready": what the rider will ask for
        if step == "order_shipped" {
            values.text("total", Money::from_paisa(facts.due_paisa).shown());
        }
        if let Some(m) = message(db, &look, &format!("sms.{step}"), &values, &facts.phone).await? {
            out.push(m);
        }
        if let Some(email) = facts
            .email
            .as_deref()
            .filter(|e| crate::domain::messages::is_real_email(e))
            && let Some(m) = message(db, &look, &format!("email.{step}"), &values, email).await?
        {
            out.push(m);
        }
        if kind == "order_placed" {
            if let Some(m) = purchase_event(db, messaging, order).await? {
                out.push(m);
            }
            let place = if facts.district.is_empty() {
                String::new()
            } else {
                format!(", {}", escape(&facts.district))
            };
            let count = lines.len();
            out.push(owner_alert(
                "telegram.order_placed",
                format!(
                    "🛒 <b>New order #{}</b>\n<b>{}</b>  ·  Cash on delivery\n\n{}{place}\n{count} {}",
                    facts.number,
                    escape(&total),
                    escape(&name),
                    if count == 1 { "item" } else { "items" }
                ),
            ));
        }
        return Ok(Ok(out));
    }

    match kind {
        // the other steps of an order tell nobody
        k if k.starts_with("order_") => Ok(Ok(out)),
        "back_in_stock" => {
            let wait = match id_in(payload, "wait_id") {
                Ok(id) => id,
                Err(problem) => return Ok(Err(problem)),
            };
            let Some((phone, title, variant, handle)) =
                db::stock_waits::facts(&mut *db, wait).await?
            else {
                return Ok(Err("The waiting number is not there".to_owned()));
            };
            let product = if variant == "Default" {
                short_title(&title)
            } else {
                format!("{} ({variant})", short_title(&title))
            };
            values
                .text("product", product)
                .text("link", product_link(messaging, &handle, &look));
            if let Some(m) = message(db, &look, "sms.back_in_stock", &values, &phone).await? {
                out.push(m);
            }
            Ok(Ok(out))
        }
        "review_request" => {
            let order = match id_in(payload, "order_id") {
                Ok(id) => id,
                Err(problem) => return Ok(Err(problem)),
            };
            // without the website's address there is nothing to link to
            if messaging.storefront_url.is_none() {
                return Ok(Ok(out));
            }
            let Some((title, handle)) = db::messages::review_wanted(&mut *db, order).await? else {
                return Ok(Ok(out));
            };
            let Some(facts) = db::messages::order_facts(&mut *db, order).await? else {
                return Ok(Err("The order is not there".to_owned()));
            };
            values
                .text(
                    "customer_name",
                    format!("{} {}", facts.first_name, facts.last_name)
                        .trim()
                        .to_owned(),
                )
                .text("order_number", facts.number.to_string())
                .text("product", title)
                .text("link", product_link(messaging, &handle, &look));
            if let Some(m) = message(db, &look, "sms.review_request", &values, &facts.phone).await?
            {
                out.push(m);
            }
            Ok(Ok(out))
        }
        // the day's figures for the owner: the number and the words were fixed when the day was closed
        "sms_day_closed" => match (text_in(payload, "to"), text_in(payload, "text")) {
            (Some(to), Some(text)) => {
                out.push(NewMessage {
                    template: "sms.day_closed".to_owned(),
                    channel: Channel::Sms.as_str(),
                    recipient: to,
                    subject: String::new(),
                    text,
                    html: None,
                });
                Ok(Ok(out))
            }
            _ => Ok(Err(
                "The day-closed message has no number or text".to_owned()
            )),
        },
        "support_received" | "support_reply" => {
            let ticket = match id_in(payload, "ticket_id") {
                Ok(id) => id,
                Err(problem) => return Ok(Err(problem)),
            };
            let Some((number, name, phone, email, topic, text)) =
                db::messages::ticket_facts(&mut *db, ticket).await?
            else {
                return Ok(Err("The support message is not there".to_owned()));
            };
            values
                .text("customer_name", name.clone())
                .text("ticket_number", number.clone());
            if kind == "support_received" {
                // at most three receipts a day per number (spec/06 rule T): the website decided
                if payload.get("sms").and_then(Value::as_bool) == Some(true)
                    && let Some(m) =
                        message(db, &look, "sms.support_received", &values, &phone).await?
                {
                    out.push(m);
                }
                let quote: String = text.chars().take(300).collect();
                out.push(owner_alert(
                    "telegram.support_received",
                    format!(
                        "💬 <b>Support ticket {}</b>\n{} · {} · {}\n<i>{}</i>",
                        escape(&number),
                        escape(&topic),
                        escape(&name),
                        escape(&phone),
                        escape(&quote)
                    ),
                ));
                return Ok(Ok(out));
            }
            let reply = match id_in(payload, "reply_id") {
                Ok(id) => db::messages::reply_text(&mut *db, id).await?,
                Err(problem) => return Ok(Err(problem)),
            };
            let Some(reply) = reply else {
                return Ok(Err("The reply is not there".to_owned()));
            };
            values.text("reply", reply);
            let (key, to) = match text_in(payload, "channel").as_deref() {
                Some("email") => {
                    match email.filter(|e| crate::domain::messages::is_real_email(e)) {
                        Some(address) => ("email.support_reply", address),
                        None => return Ok(Err("This customer gave no e-mail address".to_owned())),
                    }
                }
                _ => ("sms.support_reply", phone),
            };
            if let Some(m) = message(db, &look, key, &values, &to).await? {
                out.push(m);
            }
            Ok(Ok(out))
        }
        "crm_reminder" => {
            let (Some(phone), Ok(product)) =
                (text_in(payload, "phone"), id_in(payload, "product_id"))
            else {
                return Ok(Err("The reminder has no phone or product".to_owned()));
            };
            let Some((title, handle)) = db::messages::product_facts(&mut *db, product).await?
            else {
                return Ok(Err("The product is not there".to_owned()));
            };
            let name = db::messages::customer_name(&mut *db, &phone)
                .await?
                .unwrap_or_default();
            values
                .text("customer_name", name)
                .text("product", short_title(&title))
                .text("link", product_link(messaging, &handle, &look));
            if let Some(m) = message(db, &look, "sms.refill", &values, &phone).await? {
                out.push(m);
            }
            Ok(Ok(out))
        }
        "test_message" => {
            let (Some(key), Some(to)) = (text_in(payload, "template"), text_in(payload, "to"))
            else {
                return Ok(Err("The test has no message or recipient".to_owned()));
            };
            let values = Values::sample(&look.shop_name, &look.shop_phone);
            match message(db, &look, &key, &values, &to).await? {
                Some(mut m) => {
                    m.subject = format!("[Test] {}", m.subject).trim().to_owned();
                    out.push(m);
                    Ok(Ok(out))
                }
                None => Ok(Err("That message is switched off".to_owned())),
            }
        }
        _ => Ok(Err(format!("No message is written for `{kind}`"))),
    }
}

/// Meta's Purchase event for a website order (spec/05 6.2), queued like a message so that it is sent outside this
/// transaction, retried, and shown in the send log. Only for the website's own orders: one the shop typed in, or a
/// counter sale, never reaches Meta.
async fn purchase_event(
    db: &mut PgConnection,
    messaging: &Messaging,
    order: Uuid,
) -> sqlx::Result<Option<NewMessage>> {
    let Some((number, placed_at, phone, total)) =
        db::messages::purchase_facts(&mut *db, order).await?
    else {
        return Ok(None);
    };
    let lines = db::messages::purchase_lines(&mut *db, order).await?;
    let purchase = Purchase {
        event_id: wire::id(wire::ORDER, order),
        number,
        placed_at,
        phone,
        total: Money::from_paisa(total),
        lines: lines
            .into_iter()
            .map(|(product, quantity, unit)| PurchaseLine {
                product_id: wire::id(wire::PRODUCT, product),
                quantity,
                unit_price: Money::from_paisa(unit),
            })
            .collect(),
        source_url: messaging.storefront_url.clone(),
    };
    let body = match event_body(&purchase) {
        Ok(body) => body,
        Err(problem) => {
            tracing::error!(%problem, %order, "Meta's Purchase event could not be written");
            return Ok(None);
        }
    };
    Ok(Some(NewMessage {
        template: "meta.purchase".to_owned(),
        channel: Channel::Meta.as_str(),
        recipient: "meta".to_owned(),
        subject: format!("Purchase · order #{number}"),
        text: body,
        html: None,
    }))
}

/// The product's page on the website; without `STOREFRONT_URL`, the shop's phone instead.
pub fn product_link(messaging: &Messaging, handle: &str, look: &Look) -> String {
    match &messaging.storefront_url {
        Some(site) => format!("{site}/{}/products/{handle}", messaging.country),
        None => look.shop_phone.clone(),
    }
}

/// Sends up to `most` due messages. Returns how many were tried.
pub async fn send_waiting(
    db: &PgPool,
    messaging: &Messaging,
    http: &reqwest::Client,
    most: i64,
) -> sqlx::Result<usize> {
    // one at a time: a message is held only while it is being sent, never while others before it are
    let mut count: usize = 0;
    while i64::try_from(count).unwrap_or(i64::MAX) < most {
        let Some(message) = db::messages::take(db, 1).await?.into_iter().next() else {
            break;
        };
        send_one(db, messaging, http, &message).await?;
        count = count.saturating_add(1);
    }
    Ok(count)
}

async fn send_one(
    db: &PgPool,
    messaging: &Messaging,
    http: &reqwest::Client,
    message: &Taken,
) -> sqlx::Result<()> {
    let outgoing = Outgoing {
        id: message.id,
        to: &message.recipient,
        subject: &message.subject,
        text: &message.body_text,
        html: message.body_html.as_deref(),
    };
    let answer = match Channel::parse(&message.channel) {
        Some(Channel::Sms) => {
            if messaging.sms_connection().connected {
                let (today, tomorrow) = db::messages::sms_today(db).await?;
                if today >= messaging.sms_daily_cap {
                    tracing::warn!(cap = messaging.sms_daily_cap, "today's SMS are used up");
                    return db::messages::later(
                        db,
                        message.id,
                        tomorrow,
                        "Today's SMS are used up (SMS_DAILY_CAP): it goes tomorrow",
                    )
                    .await;
                }
            }
            messaging.sms.send(http, outgoing).await
        }
        Some(Channel::Email) => messaging.email.send(http, outgoing).await,
        Some(Channel::Telegram) => messaging.telegram.send(http, outgoing).await,
        Some(Channel::Meta) => messaging.meta.send(http, &message.body_text).await,
        None => Err(SendError::Never("Unknown channel".to_owned())),
    };
    match answer {
        Ok(sent) => {
            db::messages::sent(
                db,
                message.id,
                sent.via,
                sent.provider_id.as_deref(),
                !sent.is_placeholder(),
            )
            .await
        }
        Err(SendError::Again(why)) => {
            db::messages::failed(db, message.id, &why, retry_after(message.attempts)).await
        }
        Err(SendError::Never(why)) => db::messages::failed(db, message.id, &why, None).await,
    }
}

/// How often the couriers are asked about parcels on their way (spec/02 J1: every 30 minutes).
pub const COURIER_CHECK: Duration = Duration::from_secs(30 * 60);

/// Asks the couriers every `every`, for as long as the program runs. The first round is one period after starting.
/// Each round is its own work: a courier that does not answer only fails its own parcels (and each call has a time
/// limit); nothing is held in the database while a courier is asked.
pub fn courier_checks(
    db: PgPool,
    couriers: Arc<Couriers>,
    every: Duration,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut ticks = tokio::time::interval(every);
        // the first tick is at once; let the server start first
        ticks.tick().await;
        loop {
            ticks.tick().await;
            match shipping::sync(&db, &couriers).await {
                Ok(found) => tracing::info!(
                    tried = found.tried,
                    changed = found.changed,
                    failed = found.failed,
                    "courier status check"
                ),
                Err(error) => {
                    tracing::warn!(%error, "courier status check could not read the parcels")
                }
            }
        }
    })
}
