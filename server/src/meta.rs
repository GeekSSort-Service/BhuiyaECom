//! Meta's ad figures (spec/05 4.11, 6.1): what each Facebook / Instagram campaign cost, from the Marketing API.
//!
//! Two kinds: the real client, used when `META_ADS_TOKEN` and `META_AD_ACCOUNT_ID` are set on the server, and a
//! placeholder that calls nothing and says which keys are missing. The token is only ever sent in the
//! `Authorization` header, never in an address, and is never printed. Every call has a time limit (rule 7).

use std::collections::HashMap;
use std::fmt;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use chrono::NaiveDate;
use serde_json::Value;

use crate::domain::ads::{account_id, hundredths};

pub const TOKEN_KEY: &str = "META_ADS_TOKEN";
pub const ACCOUNT_KEY: &str = "META_AD_ACCOUNT_ID";
pub const VERSION_KEY: &str = "META_GRAPH_VERSION";
const DEFAULT_VERSION: &str = "v25.0";
/// Per call (spec/05 6.1).
const TIME_LIMIT: Duration = Duration::from_secs(20);
/// A good answer is kept this long; a failure is not kept, so the next look tries again.
const KEEP: Duration = Duration::from_secs(15 * 60);
/// The first page and at most four more (spec/05 6.1): 1000 campaigns.
const MORE_PAGES: u32 = 4;

/// One campaign as Meta counts it, for the dates asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Campaign {
    pub name: String,
    /// Hundredths of the account's currency (cents for dollars).
    pub spend_hundredths: i64,
    pub impressions: i64,
    pub clicks: i64,
    pub reach: i64,
    /// What Meta's pixel says was bought.
    pub purchases: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Insights {
    pub account_name: String,
    /// `USD`, `BDT`.
    pub currency: String,
    pub campaigns: Vec<Campaign>,
    /// More campaigns than were read.
    pub cut_off: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Report {
    /// The keys named are not set on the server.
    NotConnected {
        missing: Vec<&'static str>,
    },
    /// Meta's own words, or "Could not reach Meta".
    Failed(String),
    Ready(Insights),
}

/// The server's connection to Meta.
pub struct Meta {
    kind: Kind,
    kept: Mutex<HashMap<(NaiveDate, NaiveDate), (Instant, Insights)>>,
}

enum Kind {
    Placeholder { missing: Vec<&'static str> },
    Real(Client),
}

struct Client {
    /// `https://graph.facebook.com/v25.0`, no slash at the end.
    base: String,
    token: String,
    account: String,
    http: reqwest::Client,
}

impl fmt::Debug for Meta {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.kind {
            Kind::Placeholder { missing } => f
                .debug_struct("Meta")
                .field("connected", &false)
                .field("missing", missing)
                .finish(),
            Kind::Real(client) => f
                .debug_struct("Meta")
                .field("base", &client.base)
                .field("account", &client.account)
                .field("token", &"(hidden)")
                .finish(),
        }
    }
}

/// Not connected: both keys missing.
impl Default for Meta {
    fn default() -> Self {
        Meta::placeholder(vec![TOKEN_KEY, ACCOUNT_KEY])
    }
}

impl Meta {
    fn with(kind: Kind) -> Meta {
        Meta {
            kind,
            kept: Mutex::default(),
        }
    }

    pub fn placeholder(missing: Vec<&'static str>) -> Meta {
        Meta::with(Kind::Placeholder { missing })
    }

    /// The real client. `base` is Meta's address with its version (`https://graph.facebook.com/v25.0`).
    pub fn real(
        base: &str,
        token: &str,
        account: &str,
        time_limit: Duration,
    ) -> Result<Meta, reqwest::Error> {
        let http = reqwest::Client::builder()
            .timeout(time_limit)
            .connect_timeout(time_limit)
            .build()?;
        Ok(Meta::with(Kind::Real(Client {
            base: base.trim_end_matches('/').to_owned(),
            token: token.trim().to_owned(),
            account: account_id(account),
            http,
        })))
    }

    /// From the server's environment: the real client when both keys are set, else the placeholder.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Meta {
        let set = |name: &str| lookup(name).filter(|value| !value.trim().is_empty());
        let token = set(TOKEN_KEY);
        let account = set(ACCOUNT_KEY).filter(|a| !account_id(a).is_empty());
        let (Some(token), Some(account)) = (token.as_ref(), account.as_ref()) else {
            let mut missing = Vec::new();
            if token.is_none() {
                missing.push(TOKEN_KEY);
            }
            if account.is_none() {
                missing.push(ACCOUNT_KEY);
            }
            return Meta::placeholder(missing);
        };
        let version = set(VERSION_KEY).unwrap_or_else(|| DEFAULT_VERSION.to_owned());
        let base = format!("https://graph.facebook.com/{}", version.trim());
        match Meta::real(&base, token, account, TIME_LIMIT) {
            Ok(meta) => meta,
            Err(error) => {
                tracing::error!(%error, "the Meta client could not be made");
                Meta::placeholder(Vec::new())
            }
        }
    }

    /// The ad account's digits when connected.
    pub fn account(&self) -> Option<&str> {
        match &self.kind {
            Kind::Real(client) => Some(&client.account),
            Kind::Placeholder { .. } => None,
        }
    }

    /// Spend per campaign from `since` to `until` (Dhaka days, both included). Never fails: a problem is a [`Report`].
    pub async fn report(&self, since: NaiveDate, until: NaiveDate) -> Report {
        let client = match &self.kind {
            Kind::Placeholder { missing } => {
                // what would have been asked, for whoever reads the server's log
                tracing::info!(%since, %until, "Meta is not connected: no ad spend asked for");
                return Report::NotConnected {
                    missing: missing.clone(),
                };
            }
            Kind::Real(client) => client,
        };
        let now = Instant::now();
        if let Some((at, insights)) = self.kept().get(&(since, until))
            && now.saturating_duration_since(*at) < KEEP
        {
            return Report::Ready(insights.clone());
        }
        match client.insights(since, until).await {
            Ok(insights) => {
                let mut kept = self.kept();
                // old answers go, so choosing many ranges does not keep them all
                kept.retain(|_, (at, _)| now.saturating_duration_since(*at) < KEEP);
                kept.insert((since, until), (now, insights.clone()));
                Report::Ready(insights)
            }
            Err(message) => Report::Failed(message),
        }
    }

    fn kept(
        &self,
    ) -> std::sync::MutexGuard<'_, HashMap<(NaiveDate, NaiveDate), (Instant, Insights)>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

const UNREACHABLE: &str = "Could not reach Meta";

fn number(value: &Value) -> i64 {
    match value {
        Value::String(text) => text.trim().parse().unwrap_or(0),
        Value::Number(n) => n.as_i64().unwrap_or(0),
        _ => 0,
    }
}

/// Meta's preferred count of purchases (spec/05 4.11 rule 28).
fn purchases(row: &Value) -> i64 {
    let actions = row.get("actions").and_then(Value::as_array);
    [
        "omni_purchase",
        "purchase",
        "offsite_conversion.fb_pixel_purchase",
    ]
    .iter()
    .find_map(|wanted| {
        actions?
            .iter()
            .find(|a| a.get("action_type").and_then(Value::as_str) == Some(wanted))
            .and_then(|a| a.get("value"))
            .map(number)
    })
    .unwrap_or(0)
}

/// A row; none when its spend cannot be read (a figure shown as ৳0 would look like a free advert).
fn campaign(row: &Value) -> Option<Campaign> {
    let text = |name: &str| row.get(name).and_then(Value::as_str).unwrap_or_default();
    let spend = match row.get("spend") {
        None | Some(Value::Null) => 0,
        Some(_) => hundredths(text("spend"))?,
    };
    Some(Campaign {
        name: text("campaign_name").trim().to_owned(),
        spend_hundredths: spend,
        impressions: row.get("impressions").map_or(0, number),
        clicks: row.get("clicks").map_or(0, number),
        reach: row.get("reach").map_or(0, number),
        purchases: purchases(row),
    })
}

impl Client {
    /// One call. The body is read even on a refusal, for Meta's own message; an unreadable body counts as `{}`.
    async fn ask(&self, address: &str, query: &[(&str, &str)]) -> Result<Value, String> {
        let answer = self
            .http
            .get(address)
            .bearer_auth(&self.token)
            .query(query)
            .send()
            .await
            .map_err(|_| UNREACHABLE.to_owned())?;
        let status = answer.status();
        let text = answer.text().await.map_err(|_| UNREACHABLE.to_owned())?;
        let body: Value =
            serde_json::from_str(&text).unwrap_or_else(|_| Value::Object(Default::default()));
        let error = body.get("error");
        if !status.is_success() || error.is_some() {
            let said = error
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .map(|m| m.chars().take(300).collect::<String>());
            return Err(said.unwrap_or_else(|| format!("Meta answered {}", status.as_u16())));
        }
        Ok(body)
    }

    async fn insights(&self, since: NaiveDate, until: NaiveDate) -> Result<Insights, String> {
        let account_address = format!("{}/act_{}", self.base, self.account);
        let account = self
            .ask(
                &account_address,
                &[("fields", "name,currency,account_status")],
            )
            .await?;
        let text = |name: &str| {
            account
                .get(name)
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned()
        };
        let range = serde_json::json!({ "since": since.to_string(), "until": until.to_string() })
            .to_string();
        let mut page = self
            .ask(
                &format!("{account_address}/insights"),
                &[
                    ("level", "campaign"),
                    (
                        "fields",
                        "campaign_name,spend,impressions,clicks,reach,actions",
                    ),
                    ("limit", "200"),
                    ("time_range", &range),
                ],
            )
            .await?;
        let mut campaigns = Vec::new();
        let mut more = 0_u32;
        loop {
            if let Some(rows) = page.get("data").and_then(Value::as_array) {
                for row in rows {
                    campaigns.push(
                        campaign(row).ok_or_else(|| {
                            "Meta sent a spend this shop could not read".to_owned()
                        })?,
                    );
                }
            }
            let next = page
                .get("paging")
                .and_then(|p| p.get("next"))
                .and_then(Value::as_str)
                .map(str::to_owned);
            let Some(next) = next else {
                break;
            };
            // only Meta's own address is followed, so the token never goes anywhere else
            if more >= MORE_PAGES || !next.starts_with(&format!("{}/", self.base)) {
                return Ok(Insights {
                    account_name: text("name"),
                    currency: text("currency"),
                    campaigns,
                    cut_off: true,
                });
            }
            more = more.saturating_add(1);
            page = self.ask(&next, &[]).await?;
        }
        Ok(Insights {
            account_name: text("name"),
            currency: text("currency"),
            campaigns,
            cut_off: false,
        })
    }
}

// ---- the Purchase event (Conversions API, spec/05 6.2) -----------------------------------------------------------

pub const PIXEL_KEY: &str = "META_PIXEL_ID";
pub const CAPI_TOKEN_KEY: &str = "META_CAPI_TOKEN";

/// Sends each website order's Purchase event to Meta: the real client when `META_PIXEL_ID` and `META_CAPI_TOKEN` are
/// set, else the placeholder, which calls nothing (the event is kept in the send log as "not connected", with what it
/// would have said). The token goes in the `Authorization` header, never in the address (the old shop put it in the
/// query string, spec/05 open question 9).
#[derive(Clone, PartialEq, Eq, Default)]
pub enum Conversions {
    #[default]
    Placeholder,
    Real {
        /// `https://graph.facebook.com/v25.0`, no slash at the end.
        base: String,
        /// The pixel (dataset) id: digits.
        pixel: String,
        token: String,
    },
}

impl fmt::Debug for Conversions {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Conversions::Placeholder => f.write_str("Conversions(not connected)"),
            Conversions::Real { base, pixel, .. } => f
                .debug_struct("Conversions")
                .field("base", base)
                .field("pixel", pixel)
                .field("token", &"(hidden)")
                .finish(),
        }
    }
}

impl Conversions {
    /// From the server's environment. A pixel id that is not digits is a mistake worth stopping for.
    pub fn from_lookup(
        lookup: impl Fn(&str) -> Option<String>,
    ) -> Result<Conversions, &'static str> {
        let set = |name: &str| {
            lookup(name)
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
        };
        let (Some(pixel), Some(token)) = (set(PIXEL_KEY), set(CAPI_TOKEN_KEY)) else {
            return Ok(Conversions::Placeholder);
        };
        if !pixel.chars().all(|c| c.is_ascii_digit()) {
            return Err(PIXEL_KEY);
        }
        let version = set(VERSION_KEY).unwrap_or_else(|| DEFAULT_VERSION.to_owned());
        Ok(Conversions::Real {
            base: format!("https://graph.facebook.com/{version}"),
            pixel,
            token,
        })
    }

    pub fn connected(&self) -> bool {
        matches!(self, Conversions::Real { .. })
    }

    /// `meta`, or `placeholder`.
    pub fn via(&self) -> &'static str {
        match self {
            Conversions::Placeholder => crate::jobs::send::PLACEHOLDER,
            Conversions::Real { .. } => "meta",
        }
    }

    /// Sends one event body (`{"data": [...]}`, made by `domain::conversions::event_body`). The client given has the
    /// time limit. No answer, Meta busy (429, 5xx): try again later. Any other refusal: Meta's own words, not retried
    /// (the send log's "Try again" can still send it).
    pub async fn send(
        &self,
        http: &reqwest::Client,
        body: &str,
    ) -> Result<crate::jobs::send::Sent, crate::jobs::send::SendError> {
        use crate::jobs::send::{SendError, Sent, network, short};
        let (base, pixel, token) = match self {
            Conversions::Placeholder => {
                return Ok(Sent {
                    via: crate::jobs::send::PLACEHOLDER,
                    provider_id: None,
                });
            }
            Conversions::Real { base, pixel, token } => (base, pixel, token),
        };
        let response = http
            .post(format!("{base}/{pixel}/events"))
            .bearer_auth(token)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(body.to_owned())
            .send()
            .await
            .map_err(network)?;
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        let answer: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if status.is_success() && answer.get("error").is_none() {
            return Ok(Sent {
                via: "meta",
                provider_id: answer
                    .get("fbtrace_id")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
            });
        }
        let said = answer
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
            .map(short)
            .unwrap_or_else(|| format!("Meta answered {}", status.as_u16()));
        if status.as_u16() == 429 || status.is_server_error() {
            Err(SendError::Again(said))
        } else {
            Err(SendError::Never(said))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{ACCOUNT_KEY, Meta, Report, TOKEN_KEY, campaign};
    use chrono::NaiveDate;
    use serde_json::json;

    #[test]
    fn a_row_is_read_without_floats_and_with_metas_preferred_purchase_count() {
        let row = json!({ "campaign_name": " Eid Sale ", "spend": "123.45", "impressions": "1000", "clicks": "20",
                          "reach": "900", "actions": [{ "action_type": "purchase", "value": "1" },
                                                      { "action_type": "omni_purchase", "value": "4" }] });
        let got = campaign(&row).unwrap();
        assert_eq!(
            (
                got.name.as_str(),
                got.spend_hundredths,
                got.impressions,
                got.clicks,
                got.reach,
                got.purchases
            ),
            ("Eid Sale", 12_345, 1_000, 20, 900, 4)
        );
        assert_eq!(
            campaign(&json!({ "campaign_name": "x" }))
                .unwrap()
                .purchases,
            0
        );
        // a spend that cannot be read is not taken as nothing spent
        assert_eq!(
            campaign(&json!({ "campaign_name": "x", "spend": "1,234.00" })),
            None
        );
        let number: serde_json::Value =
            serde_json::from_str(r#"{ "campaign_name": "x", "spend": 12.5 }"#).unwrap();
        assert_eq!(campaign(&number), None);
    }

    #[tokio::test]
    async fn without_both_keys_it_is_the_placeholder_and_says_which_are_missing() {
        let day = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let none = Meta::from_lookup(|_| None);
        assert_eq!(
            none.report(day, day).await,
            Report::NotConnected {
                missing: vec![TOKEN_KEY, ACCOUNT_KEY]
            }
        );
        let only_token = Meta::from_lookup(|name| (name == TOKEN_KEY).then(|| "t".to_owned()));
        assert_eq!(
            only_token.report(day, day).await,
            Report::NotConnected {
                missing: vec![ACCOUNT_KEY]
            }
        );
        // an account id with no digits is no account
        let letters = Meta::from_lookup(|name| {
            Some(if name == ACCOUNT_KEY { "act_" } else { "t" }.to_owned())
        });
        assert!(letters.account().is_none());
    }

    #[test]
    fn the_token_is_never_printed() {
        let meta = Meta::from_lookup(|name| {
            Some(
                if name == TOKEN_KEY {
                    "very-secret"
                } else {
                    "act_42"
                }
                .to_owned(),
            )
        });
        let shown = format!("{meta:?}");
        assert!(!shown.contains("very-secret"), "{shown}");
        assert!(shown.contains("42"));
        assert_eq!(meta.account(), Some("42"));
    }
}
