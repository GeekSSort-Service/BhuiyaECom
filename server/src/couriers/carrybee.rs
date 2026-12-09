//! CarryBee (spec/02 §6.3): three key headers on every call; a call is good when the HTTP status is 2xx and the reply
//! has no `error`.

use serde_json::{Value, json};

use super::{Booking, Checked, CourierError, Keys, Parcel, base, reply, success, text_of};
use crate::domain::courier::cut;

const WHO: &str = "CarryBee";

fn address(keys: &Keys, path: &str) -> String {
    let live = if keys.flag("CARRYBEE_SANDBOX") {
        "https://sandbox.carrybee.com"
    } else {
        "https://developers.carrybee.com"
    };
    format!("{}{path}", base(keys, "CARRYBEE_BASE_URL", live))
}

fn with_keys(request: reqwest::RequestBuilder, keys: &Keys) -> reqwest::RequestBuilder {
    request
        .header("Client-ID", keys.get("CARRYBEE_CLIENT_ID"))
        .header("Client-Secret", keys.get("CARRYBEE_CLIENT_SECRET"))
        .header("Client-Context", keys.get("CARRYBEE_CLIENT_CONTEXT"))
        .header("Accept", "application/json")
}

fn good(status: u16, json: Option<&Value>) -> bool {
    success(status)
        && json.is_some_and(|json| {
            json.get("error")
                .is_none_or(|error| error.is_null() || *error == Value::Bool(false))
        })
}

/// The courier's message and the fields it complained about (spec/02 `carrybeeProblem`).
fn problem(json: Option<&Value>, status: u16) -> String {
    let message = json
        .and_then(|json| json.get("message"))
        .and_then(Value::as_str)
        .map(|text| cut(text, 160))
        .unwrap_or_else(|| {
            if status == 401 || status == 403 {
                format!("the keys were not accepted (HTTP {status})")
            } else {
                format!("the request failed (HTTP {status})")
            }
        });
    let causes: Vec<String> = json
        .and_then(|json| json.get("causes"))
        .and_then(Value::as_object)
        .map(|causes| {
            causes
                .iter()
                .map(|(field, why)| {
                    let why: Vec<String> = match why {
                        Value::Array(list) => list.iter().filter_map(text_of).collect(),
                        other => text_of(other).into_iter().collect(),
                    };
                    format!("{field} ({})", why.join(", "))
                })
                .collect()
        })
        .unwrap_or_default();
    if causes.is_empty() {
        message
    } else {
        format!("{message}: {}", cut(&causes.join("; "), 200))
    }
}

pub async fn book(
    http: &reqwest::Client,
    keys: &Keys,
    parcel: &Parcel,
    store_id: &str,
) -> Result<Booking, CourierError> {
    if store_id.is_empty() {
        return Err(CourierError::Refused(
            "CarryBee needs the store ID (Courier settings)".to_owned(),
        ));
    }
    let mut body = json!({
        "store_id": store_id,
        "merchant_order_id": parcel.invoice,
        "delivery_type": 1_i32,
        "product_type": 1_i32,
        "recipient_name": cut(&parcel.name, 99),
        "recipient_phone": parcel.phone,
        "recipient_address": cut(&parcel.address, 200),
        // grams
        "item_weight": 500_i32,
        "item_quantity": parcel.pieces.clamp(1, 200),
        "collectable_amount": parcel.cash,
    });
    if let Some(fields) = body.as_object_mut() {
        if !parcel.note.is_empty() {
            fields.insert(
                "special_instruction".to_owned(),
                cut(&parcel.note, 254).into(),
            );
        }
        if !parcel.description.is_empty() {
            fields.insert(
                "product_description".to_owned(),
                cut(&parcel.description, 254).into(),
            );
        }
    }
    let sent = with_keys(http.post(address(keys, "/api/v2/orders")), keys)
        .json(&body)
        .send()
        .await;
    let (status, json) = reply(WHO, sent).await?;
    let id = json
        .as_ref()
        .filter(|json| good(status, Some(json)))
        .and_then(|json| json.get("data"))
        .and_then(|data| data.get("order"))
        .and_then(|order| order.get("consignment_id"))
        .and_then(text_of);
    match id {
        Some(id) => Ok(Booking {
            tracking_code: id.clone(),
            consignment_id: id,
            tracking_url: None,
            status: String::new(),
            placeholder: false,
        }),
        // a server error, an unreadable reply, or "success" without an id: the parcel may exist (spec/02 §8.7)
        None if status >= 500 || json.is_none() || success(status) => {
            Err(CourierError::Unclear(format!(
                "CarryBee gave no clear answer (HTTP {status}). Look for {} in CarryBee's panel before booking again",
                parcel.invoice
            )))
        }
        None => Err(CourierError::Refused(format!(
            "CarryBee: {}",
            problem(json.as_ref(), status)
        ))),
    }
}

pub async fn status(
    http: &reqwest::Client,
    keys: &Keys,
    consignment: &str,
) -> Result<String, CourierError> {
    let sent = with_keys(
        http.get(address(
            keys,
            &format!("/api/v2/orders/{consignment}/details"),
        )),
        keys,
    )
    .send()
    .await;
    let (code, json) = reply(WHO, sent).await?;
    json.as_ref()
        .filter(|json| good(code, Some(json)))
        .and_then(|json| json.get("data"))
        .and_then(|data| data.get("transfer_status"))
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| {
            CourierError::Unclear(format!(
                "CarryBee: no status in the reply ({})",
                cut(&problem(json.as_ref(), code), 80)
            ))
        })
}

pub async fn check(
    http: &reqwest::Client,
    keys: &Keys,
    store_id: &str,
) -> Result<Checked, CourierError> {
    let sent = with_keys(http.get(address(keys, "/api/v2/stores")), keys)
        .send()
        .await;
    let (code, json) = reply(WHO, sent).await?;
    let list = json
        .as_ref()
        .filter(|json| good(code, Some(json)))
        .and_then(|json| json.get("data"))
        .and_then(|data| data.get("stores"))
        .and_then(Value::as_array)
        .ok_or_else(|| {
            CourierError::Refused(format!("CarryBee: {}", problem(json.as_ref(), code)))
        })?;
    let stores: Vec<(String, String)> = list
        .iter()
        .take(20)
        .filter_map(|store| {
            Some((
                store.get("id").and_then(text_of)?,
                store.get("name").and_then(text_of).unwrap_or_default(),
            ))
        })
        .collect();
    let mut checked = Checked {
        stores,
        ..Checked::default()
    };
    if store_id.is_empty() {
        checked.no_store_id = true;
        return Ok(checked);
    }
    let found = list
        .iter()
        .find(|store| store.get("id").and_then(text_of).as_deref() == Some(store_id));
    checked.store_problem = match found {
        None => Some(format!("Store ID {store_id} is not one of your stores")),
        Some(store) => {
            let name = store.get("name").and_then(text_of).unwrap_or_default();
            if store.get("is_approved") == Some(&Value::Bool(false)) {
                Some(format!("Store {name} is not approved by CarryBee yet"))
            } else if store.get("is_active") == Some(&Value::Bool(false)) {
                Some(format!("Store {name} is switched off in CarryBee"))
            } else {
                None
            }
        }
    };
    Ok(checked)
}
