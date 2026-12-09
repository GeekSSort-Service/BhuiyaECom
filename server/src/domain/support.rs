//! Messages from the website's contact form (spec/06 2.6, rule T): what one may hold, its number, and the reply time.

use chrono::NaiveDate;

#[cfg(test)]
mod tests;

/// The reply is promised within this many hours.
pub const REPLY_HOURS: i64 = 72;

/// The answer a robot gets when it fills in the hidden box: shaped like a real number, nothing stored.
pub const ROBOT_NUMBER: &str = "T-000000-0000";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Topic {
    Order,
    Delivery,
    Product,
    Refund,
    Other,
}

impl Topic {
    pub const ALL: [Topic; 5] = [
        Topic::Order,
        Topic::Delivery,
        Topic::Product,
        Topic::Refund,
        Topic::Other,
    ];

    pub fn parse(word: &str) -> Option<Topic> {
        Topic::ALL.into_iter().find(|topic| topic.as_str() == word)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Topic::Order => "order",
            Topic::Delivery => "delivery",
            Topic::Product => "product",
            Topic::Refund => "refund",
            Topic::Other => "other",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    Sms,
    Email,
}

impl Channel {
    pub fn parse(word: &str) -> Option<Channel> {
        match word {
            "sms" => Some(Channel::Sms),
            "email" => Some(Channel::Email),
            _ => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Sms => "sms",
            Channel::Email => "email",
        }
    }
}

/// `T-261130-0A1F`: the Dhaka day it came and four random hex digits.
pub fn ticket_number(day: NaiveDate, random: u16) -> String {
    format!("T-{}-{random:04X}", day.format("%y%m%d"))
}

/// An order number as typed: `#1042`, ` 1042 ` and `1042` are the same. `None` when nothing is left.
pub fn order_number(typed: &str) -> Option<String> {
    let number = typed.trim().trim_start_matches('#').trim();
    (!number.is_empty()).then(|| number.to_owned())
}

/// What a customer typed, already without the spaces around it.
pub struct Draft<'a> {
    pub name: &'a str,
    pub email: Option<&'a str>,
    pub order_number: Option<&'a str>,
    pub message: &'a str,
}

/// The first rule a message breaks, in words for the customer; `None` when it is fine.
pub fn problem(draft: &Draft<'_>) -> Option<&'static str> {
    let length = |text: &str| text.chars().count();
    if !(2..=80).contains(&length(draft.name)) {
        return Some("Please write your name (2 to 80 letters)");
    }
    if draft.email.is_some_and(|email| !is_email(email)) {
        return Some("Please enter a valid e-mail address, or leave it empty");
    }
    if draft.order_number.is_some_and(|number| length(number) > 30) {
        return Some("The order number is too long");
    }
    if length(draft.message) < 10 {
        return Some("Please tell us a little more");
    }
    if length(draft.message) > 3000 {
        return Some("A message can be at most 3000 letters");
    }
    None
}

/// Something, an `@`, and a domain with a dot; no spaces; up to 120 letters.
pub fn is_email(text: &str) -> bool {
    let Some((name, domain)) = text.split_once('@') else {
        return false;
    };
    text.chars().count() <= 120
        && !text.chars().any(char::is_whitespace)
        && !name.is_empty()
        && !domain.contains('@')
        && domain
            .split_once('.')
            .is_some_and(|(host, end)| !host.is_empty() && !end.is_empty() && !end.ends_with('.'))
}

/// The shop's answer: 1 to 1000 letters (an SMS of that length is several messages; the screen counts them).
pub fn reply_problem(reply: &str) -> Option<&'static str> {
    match reply.chars().count() {
        0 => Some("Write the reply"),
        1..=1000 => None,
        _ => Some("A reply can be at most 1000 letters"),
    }
}

/// The staff note: up to 3000 letters; empty takes it away.
pub fn note_problem(note: &str) -> Option<&'static str> {
    (note.chars().count() > 3000).then_some("A note can be at most 3000 letters")
}
