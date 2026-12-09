//! Couriers: which ones the shop offers, their names, and what their status words mean (spec/02 R30, R31, R34).

#[cfg(test)]
mod tests;

use sha2::{Digest, Sha256};

use crate::domain::money::{Money, MoneyError};
use crate::domain::order::Status;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Courier {
    Steadfast,
    Pathao,
    Carrybee,
}

impl Courier {
    pub const ALL: [Courier; 3] = [Courier::Steadfast, Courier::Pathao, Courier::Carrybee];

    /// The word stored in the database and used in addresses.
    pub fn as_str(self) -> &'static str {
        match self {
            Courier::Steadfast => "steadfast",
            Courier::Pathao => "pathao",
            Courier::Carrybee => "carrybee",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Courier::Steadfast => "Steadfast",
            Courier::Pathao => "Pathao",
            Courier::Carrybee => "CarryBee",
        }
    }

    pub fn parse(text: &str) -> Option<Courier> {
        let text = text.trim();
        Courier::ALL
            .into_iter()
            .find(|courier| courier.as_str().eq_ignore_ascii_case(text))
    }

    /// The environment settings that must all be set before real parcels can be booked. Without them the courier is
    /// "not connected" and booking records a placeholder.
    pub fn needed_keys(self) -> &'static [&'static str] {
        match self {
            Courier::Steadfast => &["STEADFAST_API_KEY", "STEADFAST_SECRET_KEY"],
            Courier::Pathao => &[
                "PATHAO_CLIENT_ID",
                "PATHAO_CLIENT_SECRET",
                "PATHAO_USERNAME",
                "PATHAO_PASSWORD",
            ],
            Courier::Carrybee => &[
                "CARRYBEE_CLIENT_ID",
                "CARRYBEE_CLIENT_SECRET",
                "CARRYBEE_CLIENT_CONTEXT",
            ],
        }
    }

    /// Does booking also need the shop's store number at the courier?
    pub fn needs_store_id(self) -> bool {
        !matches!(self, Courier::Steadfast)
    }
}

/// The couriers the shop offers, from a comma-separated list (env `COURIERS`): known names only, each once, in the
/// order given. The first is the one booked by default. Nothing usable: CarryBee alone.
pub fn offered(list: Option<&str>) -> Vec<Courier> {
    let mut chosen: Vec<Courier> = Vec::new();
    for word in list.unwrap_or_default().split(',') {
        if let Some(courier) = Courier::parse(word)
            && !chosen.contains(&courier)
        {
            chosen.push(courier);
        }
    }
    if chosen.is_empty() {
        chosen.push(Courier::Carrybee);
    }
    chosen
}

/// The name a customer or a rider reads. A name typed by hand stays as typed; none, or `manual`, is "our courier".
/// Never another courier's name (spec/02 §8.8).
pub fn label(name: &str) -> String {
    if let Some(courier) = Courier::parse(name) {
        return courier.label().to_owned();
    }
    let name = name.trim();
    if name.is_empty() || name.eq_ignore_ascii_case("manual") {
        "our courier".to_owned()
    } else {
        name.to_owned()
    }
}

/// The order's number as couriers and printed papers carry it.
pub fn invoice(number: i64) -> String {
    format!("ORD{number}")
}

/// What a rider collects, in whole taka (couriers take no paisa).
pub fn cash_to_collect(total: Money) -> Result<i64, MoneyError> {
    total.rounded_share(1, 100).map(Money::paisa)
}

/// The courier's word, in the shop's terms. `None` is no news: the word is empty, unknown, or about something that
/// must not move the order (a part delivery never records the whole cash).
fn of_word(word: &str) -> Option<Status> {
    match word {
        "in_transit" => Some(Status::InTransit),
        "delivered" => Some(Status::Delivered),
        "returned" => Some(Status::Returned),
        _ => None,
    }
}

/// Steadfast's `delivery_status`. `partial_delivered` is no news here: the old shop took it as delivered and recorded
/// the whole cash (spec/02 open question 1); the owner decides.
pub fn steadfast(word: &str) -> Option<Status> {
    let word = word.trim();
    match word {
        "" | "unknown" | "partial_delivered" => None,
        // before pickup: still booked, nothing to change
        "pending" | "in_review" | "hold" => None,
        "delivered" | "delivered_approval_pending" => of_word("delivered"),
        "cancelled" | "cancelled_approval_pending" => of_word("returned"),
        _ => of_word("in_transit"),
    }
}

/// Pathao's `order_status`, any case.
pub fn pathao(word: &str) -> Option<Status> {
    let word = word.trim().to_lowercase();
    if word.is_empty() || word == "unknown" || word == "pending" {
        return None;
    }
    if word.contains("partial") {
        return None;
    }
    if word.contains("delivered") {
        return of_word("delivered");
    }
    if word.contains("return") || word.contains("cancel") {
        return of_word("returned");
    }
    of_word("in_transit")
}

/// CarryBee's word, from an event (`order.delivered`) or the status lookup (`Pickup requested`): case, spaces and
/// underscores do not matter (spec/02 R34 table). Unknown words are no news.
pub fn carrybee(word: &str) -> Option<Status> {
    let lower = word.trim().to_lowercase();
    let bare = lower.strip_prefix("order.").unwrap_or(&lower);
    let mut normal = String::new();
    for c in bare.chars() {
        let c = if c == ' ' || c == '_' { '-' } else { c };
        if !(c == '-' && normal.ends_with('-')) {
            normal.push(c);
        }
    }
    match normal.as_str() {
        "picked"
        | "at-the-sorting-hub"
        | "on-the-way-to-central-warehouse"
        | "at-central-warehouse"
        | "in-transit"
        | "received-at-last-mile-hub"
        | "assigned-for-delivery" => of_word("in_transit"),
        "delivered" => of_word("delivered"),
        "pickup-cancelled"
        | "returned"
        | "returned-at-sorting"
        | "returned-in-transit"
        | "returned-to-merchant" => of_word("returned"),
        // created, pickup-requested, assigned-for-pickup (still booked), and every word that must not move the
        // order: partial-delivery, paid-return, delivery-failed, delivery-on-hold, exchange, paid, …
        _ => None,
    }
}

/// What a courier's word means for this courier.
pub fn report(courier: Courier, word: &str) -> Option<Status> {
    match courier {
        Courier::Steadfast => steadfast(word),
        Courier::Pathao => pathao(word),
        Courier::Carrybee => carrybee(word),
    }
}

/// Text cut to at most `most` characters, for the couriers' length limits.
pub fn cut(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

// ---- the couriers' webhooks (spec/02 E12, E13, R37) ----------------------------------------------------------------

/// Is `given` the secret? Both are hashed first and every byte of the hashes is looked at, so the time taken says
/// nothing about how much of a guess was right. No secret set: never.
pub fn same_secret(given: &str, secret: &str) -> bool {
    if secret.is_empty() {
        return false;
    }
    let (a, b) = (
        Sha256::digest(given.as_bytes()),
        Sha256::digest(secret.as_bytes()),
    );
    a.iter()
        .zip(b.iter())
        .fold(0_u8, |diff, (x, y)| diff | (x ^ y))
        == 0
}

/// Steadfast sends its token in `Authorization`, with or without `Bearer ` in front (any case).
pub fn steadfast_signed(authorization: Option<&str>, token: &str) -> bool {
    let Some(given) = authorization.map(str::trim) else {
        return false;
    };
    let bare = match given.split_once(' ') {
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("bearer") => rest.trim(),
        _ => given,
    };
    same_secret(bare, token)
}

/// CarryBee puts the secret in a header, as it is or inside one pair of double quotes.
pub fn carrybee_signed(header: Option<&str>, secret: &str) -> bool {
    let Some(given) = header.filter(|value| !value.is_empty()) else {
        return false;
    };
    let unquoted = given
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .unwrap_or(given);
    same_secret(given, secret) || same_secret(unquoted, secret)
}

/// The header value CarryBee wants back: the reply set on the server without anything a header cannot carry, or the
/// secret when there is no reply.
pub fn carrybee_reply(reply: &str, secret: &str) -> String {
    let clean: String = reply.chars().filter(|c| (' '..='~').contains(c)).collect();
    let clean = clean.trim();
    if clean.is_empty() {
        secret
            .chars()
            .filter(|c| (' '..='~').contains(c))
            .collect::<String>()
            .trim()
            .to_owned()
    } else {
        clean.to_owned()
    }
}
