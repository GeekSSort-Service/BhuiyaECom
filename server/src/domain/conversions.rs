//! Meta's Purchase event for an order from the website (Conversions API, spec/05 6.2): what is sent, built here
//! without any input or output. The phone goes out only as its SHA-256, the way Meta asks: digits with the country
//! code and no `+` (`67571234567`), then hashed and written as lower-case hex. Money goes out as a JSON number made
//! from the paisa as text, so no float is involved (rule 1).

#[cfg(test)]
mod tests;

use serde::Serialize;
use serde_json::value::RawValue;
use sha2::{Digest, Sha256};

use crate::domain::money::Money;

/// One line of the order: the website's product id, the pieces, and the price of one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Line {
    pub product_id: String,
    pub quantity: i32,
    pub unit_price: Money,
}

/// What the event says about one order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Purchase {
    /// The order's id as the website sees it (`order_0198…`). The website's pixel sends the same id, so Meta counts
    /// the purchase once.
    pub event_id: String,
    /// The number the customer sees.
    pub number: i64,
    /// When the order was placed, in seconds since 1970 (UTC).
    pub placed_at: i64,
    /// `01XXXXXXXXX`.
    pub phone: String,
    /// What the customer pays: goods, delivery and tax.
    pub total: Money,
    pub lines: Vec<Line>,
    /// The website's address (`STOREFRONT_URL`), when it is set.
    pub source_url: Option<String>,
}

/// SHA-256 of the text, as lower-case hex.
pub fn sha256_hex(text: &str) -> String {
    let digest = Sha256::digest(text.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A stored mobile number (`+675XXXXXXXX`) the way Meta hashes it: the country code and the digits, no plus.
pub fn hashed_phone(phone: &str) -> String {
    let digits: String = phone.chars().filter(char::is_ascii_digit).collect();
    // the stored form already starts with the country code (+675...)
    sha256_hex(&digits)
}

#[derive(Serialize)]
struct Body<'a> {
    data: [Event<'a>; 1],
}

#[derive(Serialize)]
struct Event<'a> {
    event_name: &'static str,
    event_time: i64,
    event_id: &'a str,
    action_source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    event_source_url: Option<&'a str>,
    user_data: UserData,
    custom_data: CustomData<'a>,
}

#[derive(Serialize)]
struct UserData {
    ph: [String; 1],
    country: [String; 1],
}

#[derive(Serialize)]
struct CustomData<'a> {
    currency: &'static str,
    value: Box<RawValue>,
    order_id: String,
    contents: Vec<Content<'a>>,
}

#[derive(Serialize)]
struct Content<'a> {
    id: &'a str,
    quantity: i32,
    item_price: Box<RawValue>,
}

fn number(money: Money) -> Result<Box<RawValue>, serde_json::Error> {
    RawValue::from_string(money.taka_text())
}

/// The request body Meta's `/{pixel}/events` takes: `{"data": [one Purchase event]}`.
pub fn event_body(purchase: &Purchase) -> Result<String, serde_json::Error> {
    let contents = purchase
        .lines
        .iter()
        .map(|line| {
            Ok(Content {
                id: &line.product_id,
                quantity: line.quantity,
                item_price: number(line.unit_price)?,
            })
        })
        .collect::<Result<Vec<_>, serde_json::Error>>()?;
    let body = Body {
        data: [Event {
            event_name: "Purchase",
            event_time: purchase.placed_at,
            event_id: &purchase.event_id,
            action_source: "website",
            event_source_url: purchase.source_url.as_deref(),
            user_data: UserData {
                ph: [hashed_phone(&purchase.phone)],
                country: [sha256_hex(crate::domain::locale::COUNTRY_ISO2)],
            },
            custom_data: CustomData {
                currency: crate::domain::locale::CURRENCY,
                value: number(purchase.total)?,
                order_id: purchase.number.to_string(),
                contents,
            },
        }],
    };
    serde_json::to_string(&body)
}
