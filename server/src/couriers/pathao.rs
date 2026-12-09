//! Pathao (spec/02 §6.2): a login token first, then the call. The token is asked for each time (no cache yet).

use serde::Serialize;
use serde_json::value::RawValue;
use serde_json::{Value, json};

use super::{
    Booking, Checked, CourierError, Keys, Parcel, base, message_of, reply, success, text_of,
};
use crate::domain::courier::cut;

const WHO: &str = "Pathao";

fn address(keys: &Keys, path: &str) -> String {
    let live = if keys.flag("PATHAO_SANDBOX") {
        "https://courier-api-sandbox.pathao.com"
    } else {
        "https://api-hermes.pathao.com"
    };
    format!(
        "{}/aladdin/api/v1{path}",
        base(keys, "PATHAO_BASE_URL", live)
    )
}

async fn token(http: &reqwest::Client, keys: &Keys) -> Result<String, CourierError> {
    let sent = http
        .post(address(keys, "/issue-token"))
        .header("Accept", "application/json")
        .json(&json!({
            "client_id": keys.get("PATHAO_CLIENT_ID"),
            "client_secret": keys.get("PATHAO_CLIENT_SECRET"),
            "username": keys.get("PATHAO_USERNAME"),
            "password": keys.get("PATHAO_PASSWORD"),
            "grant_type": "password",
        }))
        .send()
        .await;
    let (status, json) = reply(WHO, sent).await?;
    json.as_ref()
        .and_then(|json| json.get("access_token"))
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| {
            CourierError::Refused(format!(
                "Pathao login failed: {}",
                message_of(json.as_ref()).unwrap_or_else(|| format!("HTTP {status}"))
            ))
        })
}

/// The booking body. Written out as a type because the weight is a decimal (0.5 kg) and the shop has no fractions:
/// it goes out as the text `0.5`, never through a float.
#[derive(Serialize)]
struct Order<'a> {
    store_id: Value,
    merchant_order_id: &'a str,
    recipient_name: String,
    recipient_phone: &'a str,
    recipient_address: String,
    delivery_type: i64,
    item_type: i64,
    special_instruction: &'a str,
    item_quantity: i64,
    item_weight: &'a RawValue,
    amount_to_collect: i64,
    item_description: String,
}

pub async fn book(
    http: &reqwest::Client,
    keys: &Keys,
    parcel: &Parcel,
    store_id: &str,
) -> Result<Booking, CourierError> {
    if store_id.is_empty() {
        return Err(CourierError::Refused(
            "Pathao needs the store ID (Courier settings)".to_owned(),
        ));
    }
    let token = token(http, keys).await?;
    let weight = RawValue::from_string("0.5".to_owned()).map_err(|_| {
        CourierError::Refused("the parcel's weight could not be written".to_owned())
    })?;
    let body = Order {
        store_id: store_id
            .parse::<i64>()
            .map_or_else(|_| Value::from(store_id), Value::from),
        merchant_order_id: &parcel.invoice,
        recipient_name: cut(&parcel.name, 100),
        recipient_phone: &parcel.phone,
        recipient_address: cut(&parcel.address, 220),
        delivery_type: 48,
        item_type: 2,
        special_instruction: &parcel.note,
        item_quantity: parcel.pieces.max(1),
        item_weight: &weight,
        amount_to_collect: parcel.cash,
        item_description: cut(&parcel.description, 250),
    };
    let sent = http
        .post(address(keys, "/orders"))
        .bearer_auth(&token)
        .header("Accept", "application/json")
        .json(&body)
        .send()
        .await;
    let (status, json) = reply(WHO, sent).await?;
    let data = json.as_ref().and_then(|json| json.get("data"));
    match data.and_then(|d| d.get("consignment_id")).and_then(text_of) {
        Some(id) => Ok(Booking {
            tracking_url: Some(format!(
                "https://merchant.pathao.com/tracking?consignment_id={id}&phone={}",
                parcel.phone
            )),
            tracking_code: id.clone(),
            status: data
                .and_then(|d| d.get("order_status"))
                .and_then(text_of)
                .unwrap_or_default(),
            consignment_id: id,
            placeholder: false,
        }),
        None if status >= 500 || json.is_none() || success(status) => {
            Err(CourierError::Unclear(format!(
                "Pathao gave no clear answer (HTTP {status}). Look for {} in Pathao's panel before booking again",
                parcel.invoice
            )))
        }
        None => Err(CourierError::Refused(format!(
            "Pathao: {}",
            message_of(json.as_ref()).unwrap_or_else(|| "booking failed".to_owned())
        ))),
    }
}

pub async fn status(
    http: &reqwest::Client,
    keys: &Keys,
    consignment: &str,
) -> Result<String, CourierError> {
    let token = token(http, keys).await?;
    let sent = http
        .get(address(keys, &format!("/orders/{consignment}")))
        .bearer_auth(&token)
        .header("Accept", "application/json")
        .send()
        .await;
    let (_, json) = reply(WHO, sent).await?;
    json.as_ref()
        .and_then(|json| json.get("data"))
        .and_then(|data| data.get("order_status"))
        .and_then(text_of)
        .ok_or_else(|| {
            CourierError::Unclear(format!(
                "Pathao: no status in the reply ({})",
                message_of(json.as_ref()).unwrap_or_else(|| "empty reply".to_owned())
            ))
        })
}

pub async fn check(
    http: &reqwest::Client,
    keys: &Keys,
    store_id: &str,
) -> Result<Checked, CourierError> {
    token(http, keys).await?;
    Ok(Checked {
        no_store_id: store_id.is_empty(),
        ..Checked::default()
    })
}
