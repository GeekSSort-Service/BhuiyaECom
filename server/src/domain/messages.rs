//! What the shop sends (spec/02 R58, R61; spec/06 "SMS texts"): the standard wording of every message, the
//! placeholders each may use, turning a wording into the message (plain text, and HTML for e-mail with every value
//! escaped), how long an SMS is, and when a failed message is tried again.

use std::collections::BTreeMap;

use crate::domain::email::{Contacts, Design, Extras, Frame, draw};
use crate::domain::money::Money;

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    Sms,
    Email,
    Telegram,
    /// Meta's Purchase event for an order from the website (spec/05 6.2): no wording, no person reads it.
    Meta,
}

impl Channel {
    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Sms => "sms",
            Channel::Email => "email",
            Channel::Telegram => "telegram",
            Channel::Meta => "meta",
        }
    }

    pub fn parse(word: &str) -> Option<Channel> {
        [
            Channel::Sms,
            Channel::Email,
            Channel::Telegram,
            Channel::Meta,
        ]
        .into_iter()
        .find(|c| c.as_str() == word)
    }
}

/// A placeholder the owner may write as `{name}`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Placeholder {
    pub name: &'static str,
    /// In plain words, for the screen.
    pub about: &'static str,
    /// What the preview shows.
    pub sample: &'static str,
}

const fn ph(name: &'static str, about: &'static str, sample: &'static str) -> Placeholder {
    Placeholder {
        name,
        about,
        sample,
    }
}

pub const PLACEHOLDERS: [Placeholder; 15] = [
    ph(
        "shop_name",
        "The shop's name (Shop settings)",
        "Sample Shop",
    ),
    ph(
        "shop_phone",
        "The shop's phone (Shop settings)",
        "01700-000000",
    ),
    ph("customer_name", "The customer's name", "Sample Buyer"),
    ph("order_number", "The order number", "1042"),
    ph("order_date", "The day the order was placed", "30 Nov 2026"),
    ph("total", "What the customer pays", "৳1,250"),
    ph(
        "items",
        "The products ordered (a list)",
        "2 × Sample soap, ৳500",
    ),
    ph(
        "address",
        "The delivery address",
        "House 1, Road 2, Sample area, Dhaka",
    ),
    ph("payment", "How the customer pays", "Cash on delivery"),
    ph("courier", "The courier's name", "our courier"),
    ph("tracking", "The courier's tracking number", "SAMPLE123"),
    ph(
        "ticket_number",
        "The number of a support message",
        "T-261130-0A1F",
    ),
    ph(
        "reply",
        "What the shop answered",
        "Your parcel leaves today.",
    ),
    ph("product", "The product about to run out", "Sample soap"),
    ph(
        "link",
        "A link to order the product again",
        "https://shop.example/bd/products/sample-soap",
    ),
];

pub fn placeholder(name: &str) -> Option<&'static Placeholder> {
    PLACEHOLDERS.iter().find(|p| p.name == name)
}

/// One message the shop sends, with its standard wording.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Template {
    /// `sms.order_placed`, `email.order_placed`
    pub key: &'static str,
    pub channel: Channel,
    /// For the screen: "Order received".
    pub label: &'static str,
    /// When it goes out, in plain words.
    pub when: &'static str,
    /// E-mail only.
    pub subject: &'static str,
    pub body: &'static str,
    /// The placeholders it may use; any other is refused when the owner saves.
    pub names: &'static [&'static str],
}

const ORDER: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "order_number",
    "order_date",
    "total",
    "items",
    "address",
    "payment",
];
const SHIPPED: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "order_number",
    "order_date",
    "total",
    "items",
    "address",
    "payment",
    "courier",
    "tracking",
];
const SMS_ORDER: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "order_number",
    "total",
];
const SMS_SHIPPED: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "order_number",
    "total",
    "courier",
    "tracking",
];
const TICKET: &[&str] = &["shop_name", "shop_phone", "customer_name", "ticket_number"];
const REPLY: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "ticket_number",
    "reply",
];
const REFILL: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "product",
    "link",
];

const REVIEW: &[&str] = &[
    "shop_name",
    "shop_phone",
    "customer_name",
    "order_number",
    "product",
    "link",
];

const BACK_IN_STOCK: &[&str] = &["shop_name", "shop_phone", "product", "link"];

pub const TEMPLATES: [Template; 16] = [
    Template {
        key: "email.order_placed",
        channel: Channel::Email,
        label: "Order received",
        when: "A website order is placed and the customer gave an e-mail address",
        subject: "Order #{order_number} received. Thank you, {customer_name}!",
        body: "Hello {customer_name},\n\nThank you for your order. We have it, and we will call you soon to confirm it.\n\n{items}\n\nTotal: {total} ({payment})\n\nWe will deliver to:\n{address}\n\nQuestions? Call us on {shop_phone}.",
        names: ORDER,
    },
    Template {
        key: "email.order_confirmed",
        channel: Channel::Email,
        label: "Order confirmed",
        when: "The shop confirms an order",
        subject: "Order #{order_number} is confirmed",
        body: "Hello {customer_name},\n\nYour order #{order_number} is confirmed. We are packing it and will hand it to the courier soon.\n\n{items}\n\nTotal: {total} ({payment})",
        names: ORDER,
    },
    Template {
        key: "email.order_shipped",
        channel: Channel::Email,
        label: "Shipped",
        when: "The parcel is handed to the courier",
        subject: "Your {shop_name} order #{order_number} is on the way",
        body: "Hello {customer_name},\n\nYour order #{order_number} is on the way with {courier}.\nTracking number: {tracking}\n\nIf you pay on delivery, please keep {total} ready.\n\n{items}",
        names: SHIPPED,
    },
    Template {
        key: "email.order_delivered",
        channel: Channel::Email,
        label: "Delivered",
        when: "The parcel is delivered",
        subject: "Delivered! How was your {shop_name} order?",
        body: "Hello {customer_name},\n\nYour order #{order_number} has been delivered. Thank you for shopping with us.\n\nWe would love to hear what you think of:\n\n{items}",
        names: ORDER,
    },
    Template {
        key: "email.order_cancelled",
        channel: Channel::Email,
        label: "Order cancelled",
        when: "The shop cancels an order",
        subject: "Order #{order_number} is cancelled",
        body: "Hello {customer_name},\n\nYour order #{order_number} has been cancelled. If you did not ask for this, please call us on {shop_phone}.",
        names: ORDER,
    },
    Template {
        key: "email.support_reply",
        channel: Channel::Email,
        label: "Answer to a message",
        when: "The shop answers a contact-form message by e-mail",
        subject: "About your message {ticket_number}",
        body: "Hello {customer_name},\n\n{reply}\n\nIf you need anything else, call us on {shop_phone}.",
        names: REPLY,
    },
    Template {
        key: "sms.order_placed",
        channel: Channel::Sms,
        label: "Order received",
        when: "A website order is placed",
        subject: "",
        body: "{shop_name}: অর্ডার #{order_number} পেয়েছি, মোট {total}। শীঘ্রই কল করে নিশ্চিত করব।",
        names: SMS_ORDER,
    },
    Template {
        key: "sms.order_confirmed",
        channel: Channel::Sms,
        label: "Order confirmed",
        when: "The shop confirms an order",
        subject: "",
        body: "{shop_name}: অর্ডার #{order_number} নিশ্চিত হয়েছে। প্যাক করে কুরিয়ারে দেওয়া হবে।",
        names: SMS_ORDER,
    },
    Template {
        key: "sms.order_shipped",
        channel: Channel::Sms,
        label: "Shipped",
        when: "The parcel is handed to the courier",
        subject: "",
        body: "{shop_name}: অর্ডার #{order_number} {courier}-এ পাঠানো হয়েছে। ট্র্যাকিং: {tracking}",
        names: SMS_SHIPPED,
    },
    Template {
        key: "sms.order_delivered",
        channel: Channel::Sms,
        label: "Delivered",
        when: "The parcel is delivered",
        subject: "",
        body: "{shop_name}: অর্ডার #{order_number} ডেলিভারি হয়েছে। ধন্যবাদ!",
        names: SMS_ORDER,
    },
    Template {
        key: "sms.review_request",
        channel: Channel::Sms,
        label: "Ask for a review",
        when: "A day after a parcel is delivered, with a link to the product on your website. Off until you switch it on",
        subject: "",
        body: "{shop_name}: {product} কেমন লাগলো? আপনার মতামত দিন: {link}",
        names: REVIEW,
    },
    Template {
        key: "sms.back_in_stock",
        channel: Channel::Sms,
        label: "Back in stock",
        when: "A sold-out item someone is waiting for is on sale again",
        subject: "",
        body: "{shop_name}: \"{product}\" আবার পাওয়া যাচ্ছে। অর্ডার করুন: {link}",
        names: BACK_IN_STOCK,
    },
    Template {
        key: "sms.order_cancelled",
        channel: Channel::Sms,
        label: "Order cancelled",
        when: "The shop cancels an order",
        subject: "",
        body: "{shop_name}: অর্ডার #{order_number} বাতিল করা হয়েছে। প্রশ্ন থাকলে কল করুন।",
        names: SMS_ORDER,
    },
    Template {
        key: "sms.support_received",
        channel: Channel::Sms,
        label: "Message received",
        when: "A customer sends the contact form (at most 3 a day per number)",
        subject: "",
        body: "{shop_name}: অভিযোগ/প্রশ্ন #{ticket_number} পেয়েছি। ৭২ ঘণ্টার মধ্যে জানাবো।",
        names: TICKET,
    },
    Template {
        key: "sms.support_reply",
        channel: Channel::Sms,
        label: "Answer to a message",
        when: "The shop answers a contact-form message by SMS",
        subject: "",
        body: "{shop_name} (#{ticket_number}): {reply}",
        names: REPLY,
    },
    Template {
        key: "sms.refill",
        channel: Channel::Sms,
        label: "Reminder: about to run out",
        when: "Reminders: a customer is about to run out of a product",
        subject: "",
        body: "{shop_name}: \"{product}\" শেষের দিকে? আবার অর্ডার করুন: {link}",
        names: REFILL,
    },
];

/// Messages sent because someone in the shop asked for one (an answer, a reminder): they cannot be switched off, or
/// the person would be told it went when it did not.
pub fn always_on(key: &str) -> bool {
    matches!(
        key,
        "sms.refill" | "sms.support_reply" | "email.support_reply"
    )
}

/// Whether a message goes out before the owner has said anything. A review request costs an SMS and asks the customer
/// for something, so the owner switches it on.
pub fn starts_on(key: &str) -> bool {
    key != "sms.review_request"
}

pub fn template(key: &str) -> Option<&'static Template> {
    TEMPLATES.iter().find(|t| t.key == key)
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum WordingError {
    #[error("Write the message first")]
    Empty,
    #[error("A {{ has no }} after it. Placeholders look like {{shop_name}}")]
    Unclosed,
    #[error("{{{0}}} is not a placeholder this message can use. It can use: {1}")]
    Unknown(String, String),
    #[error("The subject is too long (200 letters at most)")]
    SubjectTooLong,
    #[error("The message is too long (5000 letters at most)")]
    BodyTooLong,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Piece<'a> {
    Text(&'a str),
    Field(&'a str),
}

/// Splits a wording into text and `{placeholders}`. A `{` must be closed by `}` on the same line.
fn pieces(text: &str) -> Result<Vec<Piece<'_>>, WordingError> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once('{') {
        if !before.is_empty() {
            out.push(Piece::Text(before));
        }
        let (name, tail) = after.split_once('}').ok_or(WordingError::Unclosed)?;
        if name.contains('\n') || name.contains('{') {
            return Err(WordingError::Unclosed);
        }
        out.push(Piece::Field(name.trim()));
        rest = tail;
    }
    if !rest.is_empty() {
        out.push(Piece::Text(rest));
    }
    Ok(out)
}

/// Refuses a wording that uses a placeholder its message cannot fill.
pub fn check(template: &Template, subject: &str, body: &str) -> Result<(), WordingError> {
    if body.trim().is_empty() {
        return Err(WordingError::Empty);
    }
    if subject.chars().count() > 200 {
        return Err(WordingError::SubjectTooLong);
    }
    if body.chars().count() > 5000 {
        return Err(WordingError::BodyTooLong);
    }
    check_names(template, subject)?;
    check_names(template, body)
}

/// Refuses a placeholder the message cannot fill.
pub fn check_names(template: &Template, text: &str) -> Result<(), WordingError> {
    for piece in pieces(text)? {
        if let Piece::Field(name) = piece
            && !template.names.contains(&name)
        {
            let allowed = template
                .names
                .iter()
                .map(|n| format!("{{{n}}}"))
                .collect::<Vec<_>>()
                .join(" ");
            return Err(WordingError::Unknown(name.to_owned(), allowed));
        }
    }
    Ok(())
}

/// One line of `{items}`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub title: String,
    pub quantity: i64,
    pub line_total: Money,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Value {
    Text(String),
    Items(Vec<Item>),
}

/// What fills the placeholders of one message. A placeholder with no value is left empty.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Values(BTreeMap<&'static str, Value>);

impl Values {
    pub fn text(&mut self, name: &'static str, value: impl Into<String>) -> &mut Self {
        self.0.insert(name, Value::Text(value.into()));
        self
    }

    pub fn items(&mut self, items: Vec<Item>) -> &mut Self {
        self.0.insert("items", Value::Items(items));
        self
    }

    pub fn get(&self, name: &str) -> Option<&Value> {
        self.0.get(name)
    }

    /// The preview's made-up values.
    pub fn sample(shop_name: &str, shop_phone: &str) -> Values {
        let mut values = Values::default();
        for p in PLACEHOLDERS {
            values.text(p.name, p.sample);
        }
        values.text("shop_name", shop_name);
        values.text("shop_phone", shop_phone);
        values.items(vec![
            Item {
                title: "Sample soap".to_owned(),
                quantity: 2,
                line_total: Money::from_paisa(50_000),
            },
            Item {
                title: "Sample towel".to_owned(),
                quantity: 1,
                line_total: Money::from_paisa(75_000),
            },
        ]);
        values
    }
}

/// `& < > " '` made safe to put inside HTML.
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn items_text(items: &[Item]) -> String {
    items
        .iter()
        .map(|i| format!("{} × {}, {}", i.quantity, i.title, i.line_total.shown()))
        .collect::<Vec<_>>()
        .join("\n")
}

fn items_html(items: &[Item]) -> String {
    let rows: String = items
        .iter()
        .map(|i| {
            format!(
                "<tr><td style=\"padding:8px 0;border-bottom:1px solid #e5e7eb\">{} × {}</td>\
                 <td style=\"padding:8px 0;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap\">{}</td></tr>",
                i.quantity,
                escape(&i.title),
                escape(&i.line_total.shown())
            )
        })
        .collect();
    format!(
        "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"border-collapse:collapse;font-size:15px\">{rows}</table>"
    )
}

/// The wording as plain text with the values put in.
pub fn fill_text(wording: &str, values: &Values) -> Result<String, WordingError> {
    let mut out = String::new();
    for piece in pieces(wording)? {
        match piece {
            Piece::Text(text) => out.push_str(text),
            Piece::Field(name) => match values.get(name) {
                Some(Value::Text(text)) => out.push_str(text),
                Some(Value::Items(items)) => out.push_str(&items_text(items)),
                None => {}
            },
        }
    }
    Ok(out)
}

/// The wording as HTML paragraphs: the owner's text and every value escaped; a blank line starts a paragraph and a
/// single line break stays a line break. `{items}` becomes a table, built from escaped values and not escaped again.
pub fn fill_html(wording: &str, values: &Values) -> Result<String, WordingError> {
    let normal = wording.replace("\r\n", "\n");
    let mut out = String::new();
    for paragraph in normal.split("\n\n") {
        let paragraph = paragraph.trim_matches('\n');
        if paragraph.trim().is_empty() {
            continue;
        }
        let mut inner = String::new();
        let mut has_table = false;
        for piece in pieces(paragraph)? {
            match piece {
                Piece::Text(text) => inner.push_str(&escape(text).replace('\n', "<br>")),
                Piece::Field(name) => match values.get(name) {
                    Some(Value::Text(text)) => inner.push_str(&escape(text).replace('\n', "<br>")),
                    Some(Value::Items(items)) => {
                        has_table = true;
                        inner.push_str(&items_html(items));
                    }
                    None => {}
                },
            }
        }
        // a table may not sit inside a <p>
        let tag = if has_table { "div" } else { "p" };
        out.push_str(&format!(
            "<{tag} style=\"margin:0 0 16px;font-size:15px;line-height:1.6\">{inner}</{tag}>"
        ));
    }
    Ok(out)
}

/// A subject is one line.
pub fn one_line(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// The header colour when the owner has not chosen one.
pub const STANDARD_COLOUR: &str = "#0f766e";

/// `#rrggbb` only: it goes inside a style attribute.
pub fn is_colour(text: &str) -> bool {
    text.strip_prefix('#')
        .is_some_and(|hex| hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()))
}

/// A message ready to go.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rendered {
    pub subject: String,
    pub text: String,
    /// E-mail only.
    pub html: Option<String>,
}

/// The shop's look for e-mails.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Look {
    pub shop_name: String,
    pub shop_phone: String,
    pub colour: String,
    pub design: Design,
    pub contacts: Contacts,
}

/// Turns a wording into the message, without a heading or button.
pub fn render(
    template: &Template,
    subject: &str,
    body: &str,
    values: &Values,
    look: &Look,
) -> Result<Rendered, WordingError> {
    render_with(template, subject, body, &Extras::default(), values, look)
}

/// Turns a wording into the message. An e-mail is drawn in the shop's design, with its heading and button; the plain
/// text is its text alternative. An SMS has neither.
pub fn render_with(
    template: &Template,
    subject: &str,
    body: &str,
    extras: &Extras,
    values: &Values,
    look: &Look,
) -> Result<Rendered, WordingError> {
    check(template, subject, body)?;
    let subject = one_line(&fill_text(subject, values)?);
    let text = fill_text(body, values)?;
    let (html, text) = match template.channel {
        Channel::Email => {
            check_names(template, &extras.heading)?;
            let heading = one_line(&fill_text(&extras.heading, values)?);
            let page = draw(&Frame {
                shop_name: &look.shop_name,
                colour: &look.colour,
                design: &look.design,
                contacts: &look.contacts,
                subject: &subject,
                heading: &heading,
                body: &fill_html(body, values)?,
                extras,
            });
            let whole = [
                Some(heading.as_str()).filter(|h| !h.is_empty()),
                Some(text.trim_end()),
                page.text_button.as_deref(),
                Some(page.text_footer.as_str()),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n\n");
            (Some(page.html), whole)
        }
        Channel::Sms | Channel::Telegram | Channel::Meta => (None, text.trim().to_owned()),
    };
    Ok(Rendered {
        subject,
        text,
        html,
    })
}

/// How long an SMS is: letters, and how many parts the gateway charges for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmsSize {
    pub letters: u32,
    pub parts: u32,
    /// Bangla (or any letter outside the basic set) makes the message Unicode: 70 letters a part, not 160.
    pub unicode: bool,
}

/// The GSM basic letters that are not plain ASCII letters, digits or common signs are rare in Bangladesh; anything
/// outside printable ASCII is counted as Unicode, and `^ { } \ [ ] ~ |` count twice (GSM extension letters).
pub fn sms_size(text: &str) -> SmsSize {
    let unicode = text
        .chars()
        .any(|c| !(c == '\n' || c == '\r' || (' '..='~').contains(&c)));
    let mut letters: u32 = 0;
    for c in text.chars() {
        let weight = if !unicode && "^{}\\[]~|".contains(c) {
            2
        } else {
            1
        };
        letters = letters.saturating_add(weight);
    }
    let (single, part) = if unicode { (70, 67) } else { (160, 153) };
    let parts = if letters == 0 {
        0
    } else if letters <= single {
        1
    } else {
        letters
            .saturating_add(part)
            .saturating_sub(1)
            .checked_div(part)
            .unwrap_or(1)
    };
    SmsSize {
        letters,
        parts,
        unicode,
    }
}

/// Tries before a message is given up on.
pub const MOST_ATTEMPTS: i32 = 5;

/// After `attempts` failed tries, how many seconds to wait before the next; `None`: give up.
pub fn retry_after(attempts: i32) -> Option<i64> {
    match attempts {
        ..=1 => Some(60),
        2 => Some(5 * 60),
        3 => Some(30 * 60),
        4 => Some(2 * 60 * 60),
        _ => None,
    }
}

/// The website gives phone-only customers a made-up address; nothing can be sent to it.
pub fn is_real_email(address: &str) -> bool {
    let address = address.trim();
    let Some((name, host)) = address.split_once('@') else {
        return false;
    };
    !name.is_empty()
        && host.contains('.')
        && !host.contains('@')
        && !address.chars().any(char::is_whitespace)
        && !address.to_lowercase().ends_with("@phone.invalid")
}

/// A product title in an SMS is cut to 40 letters (spec/06 `refill`).
pub fn short_title(title: &str) -> String {
    title.chars().take(40).collect()
}
