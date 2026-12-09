//! Steadfast (spec/02 §6.1): keys in the `Api-Key` and `Secret-Key` headers.

use serde_json::{Value, json};

use super::{
    Booking, Checked, CourierError, History, Keys, Parcel, base, message_of, reply, success,
    text_of,
};
use crate::domain::courier::cut;

const WHO: &str = "Steadfast";

fn address(keys: &Keys, path: &str) -> String {
    format!(
        "{}{path}",
        base(
            keys,
            "STEADFAST_BASE_URL",
            "https://portal.packzy.com/api/v1"
        )
    )
}

fn with_keys(request: reqwest::RequestBuilder, keys: &Keys) -> reqwest::RequestBuilder {
    request
        .header("Api-Key", keys.get("STEADFAST_API_KEY"))
        .header("Secret-Key", keys.get("STEADFAST_SECRET_KEY"))
        .header("Accept", "application/json")
}

pub async fn book(
    http: &reqwest::Client,
    keys: &Keys,
    parcel: &Parcel,
) -> Result<Booking, CourierError> {
    let body = json!({
        "invoice": parcel.invoice,
        "recipient_name": cut(&parcel.name, 100),
        "recipient_phone": parcel.phone,
        "recipient_address": cut(&parcel.address, 250),
        "cod_amount": parcel.cash,
        "note": parcel.note,
        "item_description": cut(&parcel.description, 250),
    });
    let sent = with_keys(http.post(address(keys, "/create_order")), keys)
        .json(&body)
        .send()
        .await;
    let (status, json) = reply(WHO, sent).await?;
    let consignment = json.as_ref().and_then(|json| json.get("consignment"));
    let id = consignment
        .and_then(|c| c.get("consignment_id"))
        .and_then(text_of);
    match id {
        Some(id) => {
            let code = consignment
                .and_then(|c| c.get("tracking_code"))
                .and_then(text_of)
                .unwrap_or_else(|| id.clone());
            Ok(Booking {
                tracking_url: Some(format!("https://steadfast.com.bd/t/{code}")),
                status: consignment
                    .and_then(|c| c.get("status"))
                    .and_then(text_of)
                    .unwrap_or_default(),
                consignment_id: id,
                tracking_code: code,
                placeholder: false,
            })
        }
        None if status >= 500 || json.is_none() || success(status) => {
            Err(CourierError::Unclear(format!(
                "Steadfast gave no clear answer (HTTP {status}). Look for {} in Steadfast's panel before booking again",
                parcel.invoice
            )))
        }
        None => Err(CourierError::Refused(format!(
            "Steadfast: {}",
            message_of(json.as_ref()).unwrap_or_else(|| "booking failed".to_owned())
        ))),
    }
}

pub async fn status(
    http: &reqwest::Client,
    keys: &Keys,
    consignment: &str,
) -> Result<String, CourierError> {
    let sent = with_keys(
        http.get(address(keys, &format!("/status_by_cid/{consignment}"))),
        keys,
    )
    .send()
    .await;
    let (_, json) = reply(WHO, sent).await?;
    json.as_ref()
        .and_then(|json| json.get("delivery_status"))
        .and_then(text_of)
        .ok_or_else(|| {
            CourierError::Unclear(format!(
                "Steadfast: no status in the reply ({})",
                message_of(json.as_ref()).unwrap_or_else(|| "empty reply".to_owned())
            ))
        })
}

/// `GET /fraud_check/score/{phone}`. Steadfast publishes no description of it: its shape is taken from an unofficial
/// kit (github.com/Sifat07/steadfast-merchant-sdk, read 3 Dec 2026), so anything unexpected is a failure, never a zero.
pub async fn history(
    http: &reqwest::Client,
    keys: &Keys,
    phone: &str,
) -> Result<History, CourierError> {
    let sent = with_keys(
        http.get(address(keys, &format!("/fraud_check/score/{phone}"))),
        keys,
    )
    .send()
    .await;
    let (status, json) = reply(WHO, sent).await?;
    let found = json.as_ref().filter(|_| success(status)).and_then(|json| {
        let volume = json.get("volume_band").and_then(Value::as_str)?;
        Some(History {
            delivered_percent: json.get("delivery_ratio").and_then(Value::as_i64),
            cancelled_percent: json.get("cancellation_ratio").and_then(Value::as_i64),
            volume: cut(volume, 20),
            reports: json
                .get("total_reports")
                .and_then(Value::as_i64)
                .unwrap_or_default(),
        })
    });
    found.ok_or_else(|| {
        CourierError::Refused(format!(
            "Steadfast gave no history (HTTP {status}{})",
            message_of(json.as_ref()).map_or_else(String::new, |said| format!(": {said}"))
        ))
    })
}

pub async fn check(http: &reqwest::Client, keys: &Keys) -> Result<Checked, CourierError> {
    let sent = with_keys(http.get(address(keys, "/get_balance")), keys)
        .send()
        .await;
    let (status, json) = reply(WHO, sent).await?;
    let said = json
        .as_ref()
        .and_then(|json| json.get("status"))
        .and_then(Value::as_i64);
    if !success(status) || said.is_some_and(|said| said != 200) {
        return Err(CourierError::Refused(format!(
            "Steadfast: {}",
            message_of(json.as_ref()).unwrap_or_else(|| "the keys were not accepted".to_owned())
        )));
    }
    Ok(Checked {
        balance: json
            .as_ref()
            .and_then(|json| json.get("current_balance"))
            .and_then(text_of),
        ..Checked::default()
    })
}
