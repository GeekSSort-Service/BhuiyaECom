//! The outside services that carry messages (spec/07 §6.3 SMS gateways, §6.5 Telegram; e-mail through an HTTP API).
//!
//! Each channel is a real client or a **placeholder**. The placeholder is chosen when the channel's key is not set in
//! the environment: it calls nothing and the message is recorded as "not connected", with what it would have said.
//! Every request has a timeout (CLAUDE.md rule 7). Keys come only from the environment and never reach a log or an
//! error text.

use std::fmt;
use std::time::Duration;

use serde_json::Value;

use crate::config::ConfigError;

/// SMS and e-mail: 20 s in all, 10 s to connect (spec/07 rule 53).
pub const PROVIDER_TIMEOUT: Duration = Duration::from_secs(20);
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Telegram: 8 s (spec/07 §6.5).
pub const TELEGRAM_TIMEOUT: Duration = Duration::from_secs(8);

/// One message on its way out.
#[derive(Debug, Clone, Copy)]
pub struct Outgoing<'a> {
    /// The message's own id: sent as the e-mail API's idempotency key, so a retry after a lost answer is not a
    /// second e-mail.
    pub id: uuid::Uuid,
    /// `01XXXXXXXXX` for SMS, an address for e-mail; unused for Telegram (the owner's chats).
    pub to: &'a str,
    pub subject: &'a str,
    pub text: &'a str,
    pub html: Option<&'a str>,
}

/// What happened.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sent {
    /// `bulksmsbd`, `alpha`, `resend`, `telegram`, or `placeholder`.
    pub via: &'static str,
    pub provider_id: Option<String>,
}

impl Sent {
    pub fn is_placeholder(&self) -> bool {
        self.via == PLACEHOLDER
    }
}

pub const PLACEHOLDER: &str = "placeholder";

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SendError {
    /// Worth trying again later: no answer, a timeout, the service busy.
    #[error("{0}")]
    Again(String),
    /// Trying again cannot help: the service refused this message.
    #[error("{0}")]
    Never(String),
}

/// An answer's text, short, for the log and the screen.
pub(crate) fn short(text: &str) -> String {
    text.chars().take(200).collect()
}

/// A failed request without its address (Telegram's carries the token).
pub(crate) fn network(error: reqwest::Error) -> SendError {
    let timeout = error.is_timeout();
    let error = error.without_url();
    if timeout {
        SendError::Again("No answer in time".to_owned())
    } else {
        SendError::Again(short(&format!("Could not reach the service: {error}")))
    }
}

#[derive(Clone, PartialEq, Eq)]
pub enum Sms {
    Placeholder,
    /// BulkSMSBD (`SMS_PROVIDER` unset or `bulksmsbd`).
    BulkSmsBd {
        base: String,
        api_key: String,
        sender_id: String,
    },
    /// Alpha SMS (`SMS_PROVIDER=alpha`).
    Alpha {
        base: String,
        api_key: String,
        sender_id: Option<String>,
    },
}

#[derive(Clone, PartialEq, Eq)]
pub enum Email {
    Placeholder,
    /// Resend's HTTP API (`POST /emails`, bearer key). Chosen over SMTP: no new crate (reqwest is already here, with
    /// its timeouts), and many hosts block the SMTP ports.
    Resend {
        url: String,
        api_key: String,
        from: String,
        reply_to: Option<String>,
    },
}

#[derive(Clone, PartialEq, Eq)]
pub enum Telegram {
    Placeholder,
    Bot {
        base: String,
        token: String,
        chats: Vec<String>,
    },
}

/// The senders and what goes with them, from the environment.
#[derive(Clone, PartialEq, Eq)]
pub struct Messaging {
    pub sms: Sms,
    pub email: Email,
    pub telegram: Telegram,
    /// SMS a Dhaka day, at most (`SMS_DAILY_CAP`, default 1000). Past it, SMS wait for the next day.
    pub sms_daily_cap: i64,
    /// The website's address, for links in messages (`STOREFRONT_URL`), and its country path (`STORE_COUNTRY`).
    pub storefront_url: Option<String>,
    pub country: String,
    /// This server's address as a browser sees it (`PUBLIC_URL`): where an e-mail finds the shop's logo.
    pub public_url: String,
    /// Meta's Purchase event for each website order (`META_PIXEL_ID`, `META_CAPI_TOKEN`).
    pub meta: crate::meta::Conversions,
}

impl Default for Messaging {
    fn default() -> Self {
        Messaging {
            sms: Sms::Placeholder,
            email: Email::Placeholder,
            telegram: Telegram::Placeholder,
            sms_daily_cap: 1000,
            storefront_url: None,
            country: "bd".to_owned(),
            public_url: "http://localhost:9000".to_owned(),
            meta: crate::meta::Conversions::Placeholder,
        }
    }
}

/// Never prints a key.
impl fmt::Debug for Messaging {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Messaging")
            .field("sms", &self.sms_via())
            .field("email", &self.email_via())
            .field("telegram", &self.telegram_via())
            .field("sms_daily_cap", &self.sms_daily_cap)
            .field("storefront_url", &self.storefront_url)
            .field("meta", &self.meta.via())
            .finish()
    }
}

/// A channel as the screen shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Connection {
    pub connected: bool,
    pub via: &'static str,
    /// What to add on the server when it is not connected.
    pub needs: &'static str,
}

impl Messaging {
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let set = |name: &str| {
            lookup(name)
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
        };
        let base = |name: &'static str, or: &str| -> Result<String, ConfigError> {
            let url = set(name).unwrap_or_else(|| or.to_owned());
            if url.starts_with("https://") || url.starts_with("http://") {
                Ok(url.trim_end_matches('/').to_owned())
            } else {
                Err(ConfigError::Invalid(name))
            }
        };

        let sms = match set("SMS_API_KEY") {
            None => Sms::Placeholder,
            Some(api_key) => match set("SMS_PROVIDER").as_deref() {
                None | Some("bulksmsbd") => Sms::BulkSmsBd {
                    base: base("SMS_BASE_URL", "https://bulksmsbd.net")?,
                    api_key,
                    sender_id: set("SMS_SENDER_ID").unwrap_or_default(),
                },
                Some("alpha") => Sms::Alpha {
                    base: base("SMS_BASE_URL", "https://api.sms.net.bd")?,
                    api_key,
                    sender_id: set("SMS_SENDER_ID"),
                },
                Some(_) => return Err(ConfigError::Invalid("SMS_PROVIDER")),
            },
        };
        let email = match (set("EMAIL_API_KEY"), set("EMAIL_FROM")) {
            (Some(api_key), Some(from)) => Email::Resend {
                url: base("EMAIL_API_URL", "https://api.resend.com/emails")?,
                api_key,
                from,
                reply_to: set("EMAIL_REPLY_TO"),
            },
            (Some(_), None) => return Err(ConfigError::Missing("EMAIL_FROM")),
            (None, _) => Email::Placeholder,
        };
        let telegram = match (set("TELEGRAM_BOT_TOKEN"), set("TELEGRAM_CHAT_ID")) {
            (Some(token), Some(chats)) => Telegram::Bot {
                base: base("TELEGRAM_BASE_URL", "https://api.telegram.org")?,
                token,
                chats: chats
                    .split(',')
                    .map(|c| c.trim().to_owned())
                    .filter(|c| !c.is_empty())
                    .collect(),
            },
            _ => Telegram::Placeholder,
        };
        let sms_daily_cap = match set("SMS_DAILY_CAP") {
            Some(cap) => cap
                .parse::<i64>()
                .ok()
                .filter(|cap| *cap > 0)
                .ok_or(ConfigError::Invalid("SMS_DAILY_CAP"))?,
            None => 1000,
        };
        let storefront_url = match set("STOREFRONT_URL") {
            Some(_) => Some(base("STOREFRONT_URL", "")?),
            None => None,
        };
        Ok(Messaging {
            sms,
            email,
            telegram,
            sms_daily_cap,
            storefront_url,
            country: set("STORE_COUNTRY").unwrap_or_else(|| "bd".to_owned()),
            // checked by the server's own settings (config.rs), which refuses a wrong one at start
            public_url: base("PUBLIC_URL", "http://localhost:9000")?,
            meta: crate::meta::Conversions::from_lookup(&lookup).map_err(ConfigError::Invalid)?,
        })
    }

    fn sms_via(&self) -> &'static str {
        match self.sms {
            Sms::Placeholder => PLACEHOLDER,
            Sms::BulkSmsBd { .. } => "bulksmsbd",
            Sms::Alpha { .. } => "alpha",
        }
    }

    fn email_via(&self) -> &'static str {
        match self.email {
            Email::Placeholder => PLACEHOLDER,
            Email::Resend { .. } => "resend",
        }
    }

    fn telegram_via(&self) -> &'static str {
        match self.telegram {
            Telegram::Placeholder => PLACEHOLDER,
            Telegram::Bot { .. } => "telegram",
        }
    }

    pub fn sms_connection(&self) -> Connection {
        Connection {
            connected: self.sms != Sms::Placeholder,
            via: self.sms_via(),
            needs: "SMS_API_KEY",
        }
    }

    pub fn email_connection(&self) -> Connection {
        Connection {
            connected: self.email != Email::Placeholder,
            via: self.email_via(),
            needs: "EMAIL_API_KEY and EMAIL_FROM",
        }
    }

    pub fn meta_connection(&self) -> Connection {
        Connection {
            connected: self.meta.connected(),
            via: self.meta.via(),
            needs: "META_PIXEL_ID and META_CAPI_TOKEN",
        }
    }

    pub fn telegram_connection(&self) -> Connection {
        Connection {
            connected: self.telegram != Telegram::Placeholder,
            via: self.telegram_via(),
            needs: "TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID",
        }
    }
}

/// The one HTTP client: every request through it gives up after [`PROVIDER_TIMEOUT`].
pub fn client() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        .timeout(PROVIDER_TIMEOUT)
        .connect_timeout(CONNECT_TIMEOUT)
        .build()
}

/// `+675XXXXXXXX` → `675XXXXXXXX`, as both gateways want it.
fn international(phone: &str) -> String {
    phone.trim_start_matches('+').to_owned()
}

async fn json(response: reqwest::Response) -> (reqwest::StatusCode, Value) {
    let status = response.status();
    let body = response.json::<Value>().await.unwrap_or(Value::Null);
    (status, body)
}

fn text_of(body: &Value, key: &str) -> Option<String> {
    match body.get(key)? {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

impl Sms {
    pub async fn send(
        &self,
        http: &reqwest::Client,
        message: Outgoing<'_>,
    ) -> Result<Sent, SendError> {
        match self {
            Sms::Placeholder => Ok(Sent {
                via: PLACEHOLDER,
                provider_id: None,
            }),
            Sms::BulkSmsBd {
                base,
                api_key,
                sender_id,
            } => {
                let number = international(message.to);
                let form = [
                    ("api_key", api_key.as_str()),
                    ("senderid", sender_id.as_str()),
                    ("number", number.as_str()),
                    ("message", message.text),
                    ("type", "text"),
                ];
                let response = http
                    .post(format!("{base}/api/smsapi"))
                    .form(&form)
                    .send()
                    .await
                    .map_err(network)?;
                let (status, body) = json(response).await;
                // success is `response_code` 202, whatever the HTTP status
                if body.get("response_code").and_then(Value::as_i64) == Some(202) {
                    return Ok(Sent {
                        via: "bulksmsbd",
                        provider_id: text_of(&body, "message_id"),
                    });
                }
                let why = text_of(&body, "error_message")
                    .or_else(|| text_of(&body, "success_message"))
                    .unwrap_or_else(|| "SMS failed".to_owned());
                let code =
                    text_of(&body, "response_code").unwrap_or_else(|| status.as_u16().to_string());
                Err(SendError::Again(short(&format!("{why} ({code})"))))
            }
            Sms::Alpha {
                base,
                api_key,
                sender_id,
            } => {
                let number = international(message.to);
                let mut form = vec![
                    ("api_key", api_key.as_str()),
                    ("msg", message.text),
                    ("to", number.as_str()),
                ];
                if let Some(sender) = sender_id {
                    form.push(("sender_id", sender.as_str()));
                }
                let response = http
                    .post(format!("{base}/sendsms"))
                    .form(&form)
                    .send()
                    .await
                    .map_err(network)?;
                let (status, body) = json(response).await;
                if body.get("error").and_then(Value::as_i64) == Some(0) {
                    return Ok(Sent {
                        via: "alpha",
                        provider_id: body.get("data").and_then(|d| text_of(d, "request_id")),
                    });
                }
                let why = text_of(&body, "msg").unwrap_or_else(|| "SMS failed".to_owned());
                let code = text_of(&body, "error").unwrap_or_else(|| status.as_u16().to_string());
                Err(SendError::Again(short(&format!("{why} ({code})"))))
            }
        }
    }
}

impl Email {
    pub async fn send(
        &self,
        http: &reqwest::Client,
        message: Outgoing<'_>,
    ) -> Result<Sent, SendError> {
        match self {
            Email::Placeholder => Ok(Sent {
                via: PLACEHOLDER,
                provider_id: None,
            }),
            Email::Resend {
                url,
                api_key,
                from,
                reply_to,
            } => {
                let mut body = serde_json::json!({
                    "from": from,
                    "to": [message.to],
                    "subject": message.subject,
                    "text": message.text,
                });
                if let Some(map) = body.as_object_mut() {
                    if let Some(html) = message.html {
                        map.insert("html".to_owned(), Value::String(html.to_owned()));
                    }
                    if let Some(reply_to) = reply_to {
                        map.insert("reply_to".to_owned(), Value::String(reply_to.clone()));
                    }
                }
                let response = http
                    .post(url)
                    .bearer_auth(api_key)
                    .header("Idempotency-Key", message.id.to_string())
                    .json(&body)
                    .send()
                    .await
                    .map_err(network)?;
                let (status, answer) = json(response).await;
                if status.is_success() {
                    return Ok(Sent {
                        via: "resend",
                        provider_id: text_of(&answer, "id"),
                    });
                }
                let why = short(&format!(
                    "{} ({})",
                    text_of(&answer, "message").unwrap_or_else(|| "E-mail refused".to_owned()),
                    status.as_u16()
                ));
                // a busy or broken service may work later; a refusal of this message will not
                if status.as_u16() == 429 || status.is_server_error() {
                    Err(SendError::Again(why))
                } else {
                    Err(SendError::Never(why))
                }
            }
        }
    }
}

impl Telegram {
    /// To every chat of the owner's; sent when any of them took it.
    pub async fn send(
        &self,
        http: &reqwest::Client,
        message: Outgoing<'_>,
    ) -> Result<Sent, SendError> {
        match self {
            Telegram::Placeholder => Ok(Sent {
                via: PLACEHOLDER,
                provider_id: None,
            }),
            Telegram::Bot { base, token, chats } => {
                let mut last = SendError::Never("No chat to send to".to_owned());
                let mut any = false;
                for chat in chats {
                    let answer = http
                        .post(format!("{base}/bot{token}/sendMessage"))
                        .timeout(TELEGRAM_TIMEOUT)
                        .json(&serde_json::json!({
                            "chat_id": chat, "text": message.text, "parse_mode": "HTML",
                            "link_preview_options": { "is_disabled": true },
                        }))
                        .send()
                        .await;
                    match answer {
                        Ok(response) => {
                            let (status, body) = json(response).await;
                            if status.is_success() {
                                any = true;
                            } else {
                                last = SendError::Again(short(&format!(
                                    "{} ({})",
                                    text_of(&body, "description").unwrap_or_default(),
                                    status.as_u16()
                                )));
                            }
                        }
                        Err(error) => last = network(error),
                    }
                }
                if any {
                    Ok(Sent {
                        via: "telegram",
                        provider_id: None,
                    })
                } else {
                    Err(last)
                }
            }
        }
    }
}
