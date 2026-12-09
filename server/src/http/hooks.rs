//! The couriers' own calls to the shop (webhooks, spec/02 E12, E13): a parcel's news as soon as the courier has it,
//! instead of waiting for the 30-minute check. Who may call: only the courier, proved by the secret set on the server
//! (`STEADFAST_WEBHOOK_TOKEN`; `CARRYBEE_WEBHOOK_SECRET`). With no secret set every call is refused with 401.
//!
//! The order moves exactly as the background check moves it (`shipping::apply_report`, through
//! `domain::order::transition`): the same report twice changes nothing, and nothing reopens a delivered or returned
//! order. An unknown parcel or a word that means nothing is answered as received, so the courier does not keep
//! sending it; a failure of this shop's database answers 500, so the courier tries again later.

use std::sync::Arc;

use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::domain::courier::{self, Courier};
use crate::http::Settings;
use crate::shipping;

/// A courier's report is a few hundred bytes.
pub const BIGGEST: usize = 64 * 1024;

const CARRYBEE_HEADERS: [&str; 2] = [
    "x-cb-webhook-integration-header",
    "x-carrybee-webhook-signature",
];
const CARRYBEE_REPLY_HEADER: &str = "x-cb-webhook-integration-header";

fn answer(status: StatusCode, body: Value) -> Response {
    (status, Json(body)).into_response()
}

fn unauthorized() -> Response {
    answer(
        StatusCode::UNAUTHORIZED,
        json!({ "status": "error", "message": "unauthorized" }),
    )
}

fn try_later(error: &sqlx::Error, which: Courier) -> Response {
    tracing::error!(%error, courier = which.as_str(), "a courier's report could not be recorded");
    answer(
        StatusCode::INTERNAL_SERVER_ERROR,
        json!({ "status": "error", "message": "Not recorded. Please send it again later." }),
    )
}

/// A field that may come as text or as a number (`"consignment_id": 1234`).
fn text(body: &Value, key: &str) -> Option<String> {
    match body.get(key)? {
        Value::String(text) => Some(text.trim().to_owned()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
    .filter(|text| !text.is_empty())
}

fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|value| value.to_str().ok())
}

/// `POST /hooks/steadfast`. Who may call: Steadfast, with the token in `Authorization`.
pub async fn steadfast(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let token = settings.couriers.steadfast_webhook_token();
    if !courier::steadfast_signed(header(&headers, "authorization"), token) {
        return unauthorized();
    }
    let Ok(body) = serde_json::from_slice::<Value>(&body) else {
        return answer(
            StatusCode::BAD_REQUEST,
            json!({ "status": "error", "message": "invalid JSON" }),
        );
    };
    // other notices (a price change, a message from the rider) carry no status
    if let Some(kind) = body.get("notification_type").and_then(Value::as_str)
        && kind != "delivery_status"
    {
        return answer(StatusCode::OK, json!({ "status": "success" }));
    }
    let consignment = text(&body, "consignment_id");
    let word = text(&body, "status").or_else(|| text(&body, "delivery_status"));
    let (Some(consignment), Some(word)) = (consignment, word) else {
        return answer(
            StatusCode::BAD_REQUEST,
            json!({ "status": "error", "message": "missing consignment_id/status" }),
        );
    };
    if let Err(error) = shipping::webhook_report(&db, Courier::Steadfast, &consignment, &word).await
    {
        return try_later(&error, Courier::Steadfast);
    }
    answer(
        StatusCode::OK,
        json!({ "status": "success", "message": "Webhook received successfully." }),
    )
}

/// `POST /hooks/carrybee`. Who may call: CarryBee, with the secret in one of its two headers. Its first call when
/// the webhook is registered (`webhook.integration`) may carry the reply value instead. CarryBee wants 202 and the
/// reply header back.
pub async fn carrybee(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let (secret, reply) = settings.couriers.carrybee_webhook();
    // read leniently: a body that is not JSON can still be a signed call, but never a registration
    let body = serde_json::from_slice::<Value>(&body).unwrap_or(Value::Null);
    let event = text(&body, "event").unwrap_or_default();
    let holds = |value: &str| {
        CARRYBEE_HEADERS
            .iter()
            .any(|name| courier::carrybee_signed(header(&headers, name), value))
    };
    let signed = holds(secret) || (event == "webhook.integration" && holds(reply));
    if secret.is_empty() || !signed {
        return unauthorized();
    }
    if let Some(word) = event.strip_prefix("order.")
        && let Some(consignment) = text(&body, "consignment_id")
        && let Err(error) =
            shipping::webhook_report(&db, Courier::Carrybee, &consignment, word).await
    {
        return try_later(&error, Courier::Carrybee);
    }
    let mut response = answer(StatusCode::ACCEPTED, json!({ "status": "success" }));
    if let Ok(value) = HeaderValue::from_str(&courier::carrybee_reply(reply, secret)) {
        response
            .headers_mut()
            .insert(HeaderName::from_static(CARRYBEE_REPLY_HEADER), value);
    }
    response
}
