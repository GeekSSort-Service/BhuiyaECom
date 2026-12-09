//! Talking to the couriers (spec/02 §6). One interface, [`Couriers`], with a real client per courier and a
//! **placeholder** used while a courier's keys are not set on the server: it calls nobody and records a made-up
//! consignment, so the rest of the shop can be tried. Keys come only from the environment (CLAUDE.md rule 10) and are
//! never logged or shown. Every call has a time limit (rule 7).

mod carrybee;
mod pathao;
mod steadfast;

use std::collections::BTreeMap;
use std::fmt;
use std::time::Duration;

use serde_json::Value;

use crate::domain::courier::{self, Courier};

/// How long a courier may take to answer (spec/02 §6: 20 s).
pub const TIME_LIMIT: Duration = Duration::from_secs(20);

/// Every setting the couriers read from the environment. Names only; the values are kept in [`Keys`].
pub const SETTINGS: [&str; 20] = [
    "COURIERS",
    "STEADFAST_API_KEY",
    "STEADFAST_SECRET_KEY",
    "STEADFAST_BASE_URL",
    "PATHAO_CLIENT_ID",
    "PATHAO_CLIENT_SECRET",
    "PATHAO_USERNAME",
    "PATHAO_PASSWORD",
    "PATHAO_STORE_ID",
    "PATHAO_SANDBOX",
    "PATHAO_BASE_URL",
    "CARRYBEE_CLIENT_ID",
    "CARRYBEE_CLIENT_SECRET",
    "CARRYBEE_CLIENT_CONTEXT",
    "CARRYBEE_STORE_ID",
    "CARRYBEE_SANDBOX",
    "CARRYBEE_BASE_URL",
    // the couriers' own calls to this shop (webhooks): without them, those calls are refused
    "STEADFAST_WEBHOOK_TOKEN",
    "CARRYBEE_WEBHOOK_SECRET",
    "CARRYBEE_WEBHOOK_REPLY",
];

/// The couriers' settings from the environment. Printing it shows which are set, never a value.
#[derive(Clone, Default)]
pub struct Keys {
    values: BTreeMap<&'static str, String>,
}

impl fmt::Debug for Keys {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_list().entries(self.values.keys()).finish()
    }
}

impl Keys {
    /// Reads the known settings; blank ones count as not set.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Keys {
        let values = SETTINGS
            .into_iter()
            .filter_map(|name| {
                lookup(name)
                    .map(|value| value.trim().to_owned())
                    .filter(|value| !value.is_empty())
                    .map(|value| (name, value))
            })
            .collect();
        Keys { values }
    }

    /// For tests and tools: the given pairs, as if they were the environment.
    pub fn from_pairs(pairs: &[(&str, &str)]) -> Keys {
        Keys::from_lookup(|name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| (*value).to_owned())
        })
    }

    fn get(&self, name: &str) -> &str {
        self.values.get(name).map_or("", String::as_str)
    }

    /// Steadfast's webhook token (`STEADFAST_WEBHOOK_TOKEN`); empty when not set.
    pub fn steadfast_webhook_token(&self) -> &str {
        self.get("STEADFAST_WEBHOOK_TOKEN")
    }

    /// CarryBee's webhook secret and the reply it wants back (`CARRYBEE_WEBHOOK_SECRET`, `CARRYBEE_WEBHOOK_REPLY`).
    pub fn carrybee_webhook(&self) -> (&str, &str) {
        (
            self.get("CARRYBEE_WEBHOOK_SECRET"),
            self.get("CARRYBEE_WEBHOOK_REPLY"),
        )
    }

    fn flag(&self, name: &str) -> bool {
        matches!(
            self.get(name).to_lowercase().as_str(),
            "true" | "1" | "yes" | "on"
        )
    }
}

/// What a courier is asked to carry. `cash` is whole taka.
#[derive(Debug, Clone)]
pub struct Parcel {
    pub invoice: String,
    pub name: String,
    pub phone: String,
    pub address: String,
    pub cash: i64,
    pub note: String,
    pub pieces: i64,
    pub description: String,
}

/// The courier's answer to a booking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Booking {
    pub consignment_id: String,
    pub tracking_code: String,
    pub tracking_url: Option<String>,
    /// The courier's own first word about it, if it gave one.
    pub status: String,
    /// Made up here: the courier was not asked.
    pub placeholder: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum CourierError {
    /// The courier clearly said no. Nothing was booked; it is safe to try again.
    #[error("{0}")]
    Refused(String),
    /// No clear answer (no reply in time, a server error, an unreadable reply): the parcel may exist at the courier.
    #[error("{0}")]
    Unclear(String),
    /// The keys are not set on the server.
    #[error("Not connected: add {0} on the server")]
    NotConnected(String),
}

/// What a connection test found.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Checked {
    /// Steadfast: the money held there, as the courier wrote it.
    pub balance: Option<String>,
    /// Pathao, CarryBee: the store number is not set.
    pub no_store_id: bool,
    /// CarryBee: the store number is not one of the shop's stores there, or not usable yet.
    pub store_problem: Option<String>,
    /// CarryBee: the shop's stores there (id, name), at most 20.
    pub stores: Vec<(String, String)>,
}

/// What a courier knows of a mobile number from parcels it carried for all its shops.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct History {
    /// Whole percent of finished parcels; `None` when none has finished.
    pub delivered_percent: Option<i64>,
    pub cancelled_percent: Option<i64>,
    /// How many parcels, as a band: `none`, `low` (1 to 5), `medium` (6 to 20), `high` (21 to 200), `very_high`.
    pub volume: String,
    /// Reports of fraud against the number.
    pub reports: i64,
}

/// The couriers, with one web client (and its time limit) shared by all calls.
pub struct Couriers {
    keys: Keys,
    http: Option<reqwest::Client>,
}

impl Couriers {
    pub fn new(keys: Keys) -> Couriers {
        let http = reqwest::Client::builder()
            .timeout(TIME_LIMIT)
            .connect_timeout(Duration::from_secs(10))
            .build()
            .map_err(
                |error| tracing::error!(%error, "the web client for the couriers could not start"),
            )
            .ok();
        Couriers { keys, http }
    }

    /// The couriers the shop offers, the default first (env `COURIERS`).
    pub fn offered(&self) -> Vec<Courier> {
        courier::offered(Some(self.keys.get("COURIERS")))
    }

    /// The settings still missing before real parcels can be booked.
    pub fn missing(&self, which: Courier) -> Vec<&'static str> {
        which
            .needed_keys()
            .iter()
            .copied()
            .filter(|name| self.keys.get(name).is_empty())
            .collect()
    }

    pub fn connected(&self, which: Courier) -> bool {
        self.missing(which).is_empty()
    }

    /// The store number set on the server, used when the owner saved none.
    pub fn server_store_id(&self, which: Courier) -> &str {
        match which {
            Courier::Steadfast => "",
            Courier::Pathao => self.keys.get("PATHAO_STORE_ID"),
            Courier::Carrybee => self.keys.get("CARRYBEE_STORE_ID"),
        }
    }

    /// Pathao and CarryBee: their test system instead of real parcels.
    pub fn sandbox(&self, which: Courier) -> bool {
        match which {
            Courier::Steadfast => false,
            Courier::Pathao => self.keys.flag("PATHAO_SANDBOX"),
            Courier::Carrybee => self.keys.flag("CARRYBEE_SANDBOX"),
        }
    }

    fn not_connected(&self, which: Courier) -> CourierError {
        CourierError::NotConnected(self.missing(which).join(", "))
    }

    fn http(&self) -> Result<&reqwest::Client, CourierError> {
        self.http.as_ref().ok_or_else(|| {
            CourierError::Unclear("The server could not start its web client".to_owned())
        })
    }

    /// Books the parcel. Not connected: a placeholder, made here without calling anyone.
    pub async fn book(
        &self,
        which: Courier,
        parcel: &Parcel,
        store_id: &str,
    ) -> Result<Booking, CourierError> {
        if !self.connected(which) {
            let made_up = format!("TEST-{}", parcel.invoice);
            return Ok(Booking {
                consignment_id: made_up.clone(),
                tracking_code: made_up,
                tracking_url: None,
                status: String::new(),
                placeholder: true,
            });
        }
        let http = self.http()?;
        match which {
            Courier::Steadfast => steadfast::book(http, &self.keys, parcel).await,
            Courier::Pathao => pathao::book(http, &self.keys, parcel, store_id).await,
            Courier::Carrybee => carrybee::book(http, &self.keys, parcel, store_id).await,
        }
    }

    /// The courier's own word about a parcel now. An error means the courier could not be asked or gave no status:
    /// a failure, never "in transit" (spec/02 §8.5).
    pub async fn status(&self, which: Courier, consignment: &str) -> Result<String, CourierError> {
        if !self.connected(which) {
            return Err(self.not_connected(which));
        }
        let http = self.http()?;
        match which {
            Courier::Steadfast => steadfast::status(http, &self.keys, consignment).await,
            Courier::Pathao => pathao::status(http, &self.keys, consignment).await,
            Courier::Carrybee => carrybee::status(http, &self.keys, consignment).await,
        }
    }

    /// What Steadfast knows of this number. Only Steadfast offers it.
    pub async fn history(&self, phone: &str) -> Result<History, CourierError> {
        if !self.connected(Courier::Steadfast) {
            return Err(self.not_connected(Courier::Steadfast));
        }
        steadfast::history(self.http()?, &self.keys, phone).await
    }

    /// Tries the keys in force.
    pub async fn check(&self, which: Courier, store_id: &str) -> Result<Checked, CourierError> {
        if !self.connected(which) {
            return Err(self.not_connected(which));
        }
        let http = self.http()?;
        match which {
            Courier::Steadfast => steadfast::check(http, &self.keys).await,
            Courier::Pathao => pathao::check(http, &self.keys, store_id).await,
            Courier::Carrybee => carrybee::check(http, &self.keys, store_id).await,
        }
    }
}

/// The courier's base address: the server's override, else the live (or test) one.
fn base(keys: &Keys, setting: &str, live: &str) -> String {
    let given = keys.get(setting);
    let chosen = if given.is_empty() { live } else { given };
    chosen.trim_end_matches('/').to_owned()
}

/// A reply read as JSON. A transport failure (no answer, time limit) is unclear: the courier may have acted.
async fn reply(
    who: &str,
    sent: Result<reqwest::Response, reqwest::Error>,
) -> Result<(u16, Option<Value>), CourierError> {
    let response = sent.map_err(|error| {
        if error.is_timeout() {
            CourierError::Unclear(format!(
                "{who} did not answer in time. If you were booking a parcel, check {who}'s panel before booking again"
            ))
        } else {
            CourierError::Unclear(format!("Could not reach {who}"))
        }
    })?;
    let status = response.status().as_u16();
    let body = response.text().await.unwrap_or_default();
    Ok((status, serde_json::from_str(&body).ok()))
}

/// A number or a text in a reply, as text (couriers send ids either way).
fn text_of(value: &Value) -> Option<String> {
    match value {
        Value::String(text) if !text.trim().is_empty() => Some(text.trim().to_owned()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

/// A courier's message, short.
fn message_of(json: Option<&Value>) -> Option<String> {
    let json = json?;
    ["message", "error", "msg"]
        .into_iter()
        .find_map(|key| json.get(key).and_then(Value::as_str))
        .map(|text| courier::cut(text.trim(), 160))
        .filter(|text| !text.is_empty())
}

fn success(status: u16) -> bool {
    (200..300).contains(&status)
}
