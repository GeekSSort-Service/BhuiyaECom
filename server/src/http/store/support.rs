//! The website's contact form (spec/01 X4; spec/06 3.7, rule T). Anyone with the publishable key, 5 messages per
//! address in 30 minutes. The message, and its receipt for the customer's phone, are saved in one transaction.

use std::sync::Arc;
use std::time::Instant;

use axum::Json;
use axum::extract::State;
use axum::extract::rejection::JsonRejection;
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::reviews::Limits;
use crate::db;
use crate::domain::phone::Phone;
use crate::domain::support::{self, Draft, REPLY_HOURS, ROBOT_NUMBER, Topic};
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;

/// A phone gets at most this many receipts in 24 hours: anyone can type anyone's number (spec/06 §8.21).
const RECEIPTS_A_DAY: i64 = 2;
/// Tries at a free number before giving up.
const NUMBER_TRIES: u32 = 4;

#[derive(Deserialize)]
pub struct Message {
    name: String,
    phone: String,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    order_number: Option<String>,
    #[serde(default)]
    topic: Option<String>,
    message: String,
    /// Hidden on the page: only a robot fills it in.
    #[serde(default)]
    website: Option<String>,
}

#[derive(Serialize)]
struct Received {
    number: String,
    reply_hours: i64,
}

fn received(number: String) -> Json<Received> {
    Json(Received {
        number,
        reply_hours: REPLY_HOURS,
    })
}

fn random() -> Result<u16, ApiError> {
    let mut bytes = [0_u8; 2];
    getrandom::fill(&mut bytes).map_err(|error| ApiError::internal(&error))?;
    Ok(u16::from_be_bytes(bytes))
}

/// `POST /store/support-tickets`: a message for the shop. The same message from the same phone while the first is
/// still open gets the first one's number.
pub async fn send(
    State(db): State<PgPool>,
    State(limits): State<Arc<Limits>>,
    ClientIp(address): ClientIp,
    body: Result<Json<Message>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    if !limits.tickets.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let Json(sent) = body.map_err(|refusal| {
        ApiError::invalid(format!("Invalid request: {}", refusal.body_text()))
    })?;
    if sent
        .website
        .as_deref()
        .is_some_and(|text| !text.trim().is_empty())
    {
        return Ok(received(ROBOT_NUMBER.to_owned()));
    }
    let name = sent.name.trim();
    let message = sent.message.trim();
    let email = sent
        .email
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
        .map(str::to_lowercase);
    let order_number = sent.order_number.as_deref().and_then(support::order_number);
    let topic = match sent
        .topic
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        Some(word) => Topic::parse(word)
            .ok_or_else(|| ApiError::invalid("Invalid request: choose a topic"))?,
        None => Topic::Other,
    };
    if let Some(problem) = support::problem(&Draft {
        name,
        email: email.as_deref(),
        order_number: order_number.as_deref(),
        message,
    }) {
        return Err(ApiError::invalid(problem));
    }
    let phone = Phone::parse(sent.phone.trim())
        .map_err(|_| ApiError::invalid("Please enter a valid Papua New Guinea mobile number"))?;
    let day = db::dashboard::today(&db).await?;

    for _ in 0..NUMBER_TRIES {
        let id = Uuid::now_v7();
        let number = support::ticket_number(day, random()?);
        let mut transaction = db.begin().await?;
        let made = db::support::insert(
            &mut transaction,
            &db::support::New {
                id,
                number: &number,
                name,
                phone: phone.as_str(),
                email: email.as_deref(),
                order_number: order_number.as_deref(),
                topic: topic.as_str(),
                message,
            },
        )
        .await?;
        if made {
            // for the outbox worker once there are SMS and e-mail providers: tell the shop, and text the customer a
            // receipt while this phone's daily budget allows
            let sms = db::support::receipts_today(&mut transaction, phone.as_str()).await?
                < RECEIPTS_A_DAY;
            db::support::queue(
                &mut transaction,
                "support_received",
                json!({ "ticket_id": id, "sms": sms }),
            )
            .await?;
            transaction.commit().await?;
            return Ok(received(number));
        }
        transaction.rollback().await?;
        if let Some(earlier) = db::support::open_same(&db, phone.as_str(), message).await? {
            return Ok(received(earlier));
        }
        // the number was taken: try another
    }
    Err(ApiError::internal(&"could not find a free ticket number"))
}
