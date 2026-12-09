//! `POST /store/analytics` (spec/07 3.11, spec/01 X13): the website reports what visitors do, for the owner's live
//! view. Anyone with the publishable key; 120 reports a minute per address, at most 50 events and 64 KB each.
//!
//! Only what the live view needs is kept, and nothing personal: no IP address, no city or position, and no amount
//! (anyone can post here, so orders and money are read from the orders). Unknown events are skipped, not refused.

use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use axum::extract::rejection::JsonRejection;
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use serde_json::{Value, json};
use sqlx::PgPool;
use std::sync::Arc;

use crate::db;
use crate::db::ads::NewEvent;
use crate::domain::ads::short_host;
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;
use crate::http::limit::Limiter;

/// The largest report read.
pub const BIGGEST: usize = 64 * 1024;
/// Events past this many in one report are dropped (spec/07 3.11).
const MOST: usize = 50;
const KINDS: [&str; 5] = [
    "page_view",
    "product_view",
    "add_to_cart",
    "checkout_start",
    "order_complete",
];

/// 120 reports a minute per address (spec/06 B, row 16).
pub struct EventLimit(Limiter);

impl Default for EventLimit {
    fn default() -> Self {
        EventLimit(Limiter::new(120, Duration::from_secs(60)))
    }
}

fn session(value: Option<&Value>) -> Option<String> {
    let text = value?.as_str()?;
    let fine = (8..=64).contains(&text.len())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    fine.then(|| text.to_owned())
}

/// Short text, trimmed and cut; nothing when empty.
fn short(value: Option<&Value>, longest: usize) -> Option<String> {
    // control characters (a NUL would make the database refuse the whole report) are dropped
    let text: String = value?
        .as_str()?
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(longest)
        .collect();
    (!text.is_empty()).then_some(text)
}

/// The page without its query or anchor (where phone numbers and tokens end up), starting with `/`.
fn path(value: Option<&Value>) -> Option<String> {
    let text = value?.as_str()?.trim();
    let page = text.split(['?', '#']).next().unwrap_or_default();
    let fine = page.starts_with('/') && !page.chars().any(char::is_control);
    fine.then(|| page.chars().take(300).collect())
}

fn two_letters(text: &str) -> Option<String> {
    let text = text.trim().to_lowercase();
    let fine = text.len() == 2
        && text.chars().all(|c| c.is_ascii_lowercase())
        && text != "xx"
        && text != "t1";
    fine.then_some(text)
}

fn clean(event: &Value, country: Option<&String>) -> Option<NewEvent> {
    let kind = event.get("type").and_then(Value::as_str)?;
    let kind = KINDS.into_iter().find(|known| *known == kind)?;
    Some(NewEvent {
        session_id: session(event.get("session_id"))?,
        kind,
        path: path(event.get("path")),
        product_id: short(event.get("product_id"), 100),
        referrer: event
            .get("referrer")
            .and_then(Value::as_str)
            .and_then(short_host),
        utm_source: short(event.get("utm_source"), 200),
        utm_medium: short(event.get("utm_medium"), 200),
        utm_campaign: short(event.get("utm_campaign"), 200),
        country_code: event
            .get("country_code")
            .and_then(Value::as_str)
            .and_then(two_letters)
            .or_else(|| country.cloned()),
    })
}

pub async fn record(
    State(db): State<PgPool>,
    State(limit): State<Arc<EventLimit>>,
    ClientIp(address): ClientIp,
    headers: HeaderMap,
    body: Result<Json<Value>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    if !limit.0.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let Json(body) = body.map_err(|refusal| {
        ApiError::new(
            refusal.status(),
            "invalid_data",
            format!("Invalid request: {}", refusal.body_text()),
        )
    })?;
    let events = body
        .get("events")
        .and_then(Value::as_array)
        .filter(|events| !events.is_empty())
        .ok_or_else(|| ApiError::invalid("events array required"))?;
    // the country Cloudflare saw, when the event does not say
    let country = headers
        .get("cf-ipcountry")
        .and_then(|v| v.to_str().ok())
        .and_then(two_letters);
    let kept: Vec<NewEvent> = events
        .iter()
        .take(MOST)
        .filter_map(|event| clean(event, country.as_ref()))
        .collect();
    if !kept.is_empty() {
        db::ads::save_events(&db, &kept).await?;
    }
    Ok(Json(json!({ "success": true, "count": kept.len() })))
}
