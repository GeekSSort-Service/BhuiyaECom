//! How the shop's e-mails look: one design for all of them, and an optional heading and button on each. Pure: the
//! owner's words are escaped, and only web addresses and the shop's own phone ever become links.

#[cfg(test)]
mod tests;

use crate::domain::messages::{STANDARD_COLOUR, escape, is_colour};

/// The shape of the top of the e-mail.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Style {
    /// A band of the shop's colour (how e-mails have always looked).
    #[default]
    Band,
    /// White, with a line of the colour under the name.
    Plain,
    /// Rounded, on a pale background.
    Soft,
}

/// A shop detail the footer may show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Part {
    Phone,
    Address,
    Whatsapp,
    Facebook,
    Instagram,
    Youtube,
    Tiktok,
}

impl Style {
    pub fn as_str(self) -> &'static str {
        match self {
            Style::Band => "band",
            Style::Plain => "plain",
            Style::Soft => "soft",
        }
    }

    pub fn parse(text: &str) -> Option<Style> {
        [Style::Band, Style::Plain, Style::Soft]
            .into_iter()
            .find(|style| style.as_str() == text)
    }
}

impl Part {
    pub const ALL: [Part; 7] = [
        Part::Phone,
        Part::Address,
        Part::Whatsapp,
        Part::Facebook,
        Part::Instagram,
        Part::Youtube,
        Part::Tiktok,
    ];

    /// The same word as the detail's name in Shop settings.
    pub fn as_str(self) -> &'static str {
        match self {
            Part::Phone => "phone",
            Part::Address => "address",
            Part::Whatsapp => "whatsapp",
            Part::Facebook => "facebook",
            Part::Instagram => "instagram",
            Part::Youtube => "youtube",
            Part::Tiktok => "tiktok",
        }
    }

    pub fn parse(text: &str) -> Option<Part> {
        Part::ALL.into_iter().find(|part| part.as_str() == text)
    }
}

impl Contacts {
    pub fn of(&self, part: Part) -> &str {
        match part {
            Part::Phone => &self.phone,
            Part::Address => &self.address,
            Part::Whatsapp => &self.whatsapp,
            Part::Facebook => &self.facebook,
            Part::Instagram => &self.instagram,
            Part::Youtube => &self.youtube,
            Part::Tiktok => &self.tiktok,
        }
    }
}

/// The shop details e-mails can use, as typed in Shop settings. Empty: not set.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Contacts {
    pub phone: String,
    pub address: String,
    pub whatsapp: String,
    pub facebook: String,
    pub instagram: String,
    pub youtube: String,
    pub tiktok: String,
}

/// What the owner chose for every e-mail.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Design {
    pub style: Style,
    /// The whole web address of the logo.
    pub logo_url: Option<String>,
    pub footer: Vec<Part>,
    /// A line of the owner's own at the very bottom.
    pub note: String,
}

impl Default for Design {
    fn default() -> Self {
        Design {
            style: Style::Band,
            logo_url: None,
            footer: vec![Part::Phone],
            note: String::new(),
        }
    }
}

/// Where an e-mail's button goes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ButtonKind {
    #[default]
    None,
    Facebook,
    Whatsapp,
    Call,
    /// An address the owner typed.
    Link,
}

impl ButtonKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ButtonKind::None => "none",
            ButtonKind::Facebook => "facebook",
            ButtonKind::Whatsapp => "whatsapp",
            ButtonKind::Call => "call",
            ButtonKind::Link => "link",
        }
    }

    pub fn parse(text: &str) -> Option<ButtonKind> {
        [
            ButtonKind::None,
            ButtonKind::Facebook,
            ButtonKind::Whatsapp,
            ButtonKind::Call,
            ButtonKind::Link,
        ]
        .into_iter()
        .find(|kind| kind.as_str() == text)
    }
}

/// What one e-mail has besides its words.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Extras {
    pub heading: String,
    pub button: ButtonKind,
    /// Empty: the usual words for that button.
    pub label: String,
    /// For [`ButtonKind::Link`].
    pub url: String,
}

/// Everything one e-mail is drawn from.
#[derive(Debug, Clone, Copy)]
pub struct Frame<'a> {
    pub shop_name: &'a str,
    pub colour: &'a str,
    pub design: &'a Design,
    pub contacts: &'a Contacts,
    pub subject: &'a str,
    /// Already filled with this message's values; empty: none.
    pub heading: &'a str,
    /// Ready HTML: the message itself.
    pub body: &'a str,
    pub extras: &'a Extras,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page {
    pub html: String,
    /// The same footer and button for the plain-text version.
    pub text_footer: String,
    pub text_button: Option<String>,
}

/// A web address that may go inside a link: `http(s)`, with nothing that could end the attribute early.
pub fn is_web_address(url: &str) -> bool {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"));
    rest.is_some_and(|rest| !rest.is_empty())
        && !url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || "\"'<>\\".contains(c))
}

fn digits(text: &str) -> String {
    text.chars().filter(char::is_ascii_digit).collect()
}

/// Where a button of this kind goes; `None`: nowhere, so no button is drawn.
pub fn href(kind: ButtonKind, url: &str, contacts: &Contacts) -> Option<String> {
    let web = |address: &str| is_web_address(address).then(|| address.to_owned());
    match kind {
        ButtonKind::None => None,
        ButtonKind::Facebook => web(&contacts.facebook),
        ButtonKind::Whatsapp => {
            let number = digits(&contacts.whatsapp);
            // wa.me wants the country's number: a local 8-digit mobile (7XXXXXXX) is 675 7XXXXXXX
            let country = if number.len() == 8 && number.starts_with('7') {
                "675"
            } else {
                ""
            };
            (!number.is_empty()).then(|| format!("https://wa.me/{country}{number}"))
        }
        ButtonKind::Call => {
            let number = digits(&contacts.phone);
            // a local 8-digit mobile (7XXXXXXX) is dialled with the country: +675 7XXXXXXX
            let prefix = if contacts.phone.trim_start().starts_with('+') {
                "+"
            } else if number.len() == 8 && number.starts_with('7') {
                "+675"
            } else {
                ""
            };
            (!number.is_empty()).then(|| format!("tel:{prefix}{number}"))
        }
        ButtonKind::Link => web(url),
    }
}

fn usual_label(kind: ButtonKind) -> &'static str {
    match kind {
        ButtonKind::Facebook => "Visit our Facebook page",
        ButtonKind::Whatsapp => "Message us on WhatsApp",
        ButtonKind::Call => "Call us",
        ButtonKind::Link | ButtonKind::None => "Open",
    }
}

/// Is `#rrggbb` so light that white words on it, or the colour as words on white, could not be read?
fn is_light(colour: &str) -> bool {
    let channel = |from: usize, to: usize| {
        colour
            .get(from..to)
            .and_then(|hex| u8::from_str_radix(hex, 16).ok())
            .map_or(0_u32, u32::from)
    };
    // how bright an eye finds it, in thousandths
    channel(1, 3)
        .saturating_mul(299)
        .saturating_add(channel(3, 5).saturating_mul(587))
        .saturating_add(channel(5, 7).saturating_mul(114))
        > 150_000
}

const DARK: &str = "#111827";

/// The footer's lines, as `(html, text)`.
fn footer(frame: &Frame<'_>) -> (String, String) {
    let shown = |part: Part| frame.design.footer.contains(&part);
    let contacts = frame.contacts;
    let mut first = frame.shop_name.to_owned();
    if shown(Part::Phone) && !contacts.phone.is_empty() {
        first = format!("{first} · {}", contacts.phone);
    }
    let mut html = vec![escape(&first)];
    let mut text = vec![first];
    if shown(Part::Address) && !contacts.address.is_empty() {
        html.push(escape(&contacts.address));
        text.push(contacts.address.clone());
    }
    let places = [
        (
            Part::Whatsapp,
            "WhatsApp",
            href(ButtonKind::Whatsapp, "", contacts),
        ),
        (
            Part::Facebook,
            "Facebook",
            href(ButtonKind::Facebook, "", contacts),
        ),
        (
            Part::Instagram,
            "Instagram",
            href(ButtonKind::Link, &contacts.instagram, contacts),
        ),
        (
            Part::Youtube,
            "YouTube",
            href(ButtonKind::Link, &contacts.youtube, contacts),
        ),
        (
            Part::Tiktok,
            "TikTok",
            href(ButtonKind::Link, &contacts.tiktok, contacts),
        ),
    ];
    let mut links = Vec::new();
    for (part, name, address) in places {
        if let Some(address) = address.filter(|_| shown(part)) {
            links.push(format!(
                "<a href=\"{}\" style=\"color:#6b7280\">{name}</a>",
                escape(&address)
            ));
            text.push(format!("{name}: {address}"));
        }
    }
    if !links.is_empty() {
        html.push(links.join(" · "));
    }
    let note = frame.design.note.trim();
    if !note.is_empty() {
        html.push(escape(note));
        text.push(note.to_owned());
    }
    (html.join("<br>"), text.join("\n"))
}

/// The whole e-mail. Tables and inline styles, 600 px at most, full width on a phone. It cannot fail: a setting that
/// makes no sense is left out or replaced, and the message still goes.
pub fn draw(frame: &Frame<'_>) -> Page {
    let colour = if is_colour(frame.colour) {
        frame.colour
    } else {
        STANDARD_COLOUR
    };
    // words on the colour, and the colour as words on white
    let (on_colour, as_words) = if is_light(colour) {
        (DARK, DARK)
    } else {
        ("#ffffff", colour)
    };
    let name = escape(frame.shop_name);
    let brand = match frame
        .design
        .logo_url
        .as_deref()
        .filter(|url| is_web_address(url))
    {
        Some(url) => {
            let centre = if frame.design.style == Style::Soft {
                "margin:0 auto;"
            } else {
                ""
            };
            format!(
                "<img src=\"{}\" alt=\"{name}\" style=\"display:block;{centre}max-height:56px;max-width:240px;border:0\">",
                escape(url)
            )
        }
        None => name,
    };
    let words = "font-size:20px;font-weight:bold";
    let (page_colour, round, top) = match frame.design.style {
        Style::Band => (
            "#f3f4f6",
            "12px",
            format!("background:{colour};padding:20px 24px;color:{on_colour};{words}"),
        ),
        Style::Plain => (
            "#ffffff",
            "0",
            format!(
                "padding:20px 24px 14px;border-bottom:4px solid {colour};color:{as_words};{words}"
            ),
        ),
        Style::Soft => (
            "#f6f1ea",
            "24px",
            format!("padding:28px 24px 4px;text-align:center;color:{as_words};{words}"),
        ),
    };
    let heading = if frame.heading.trim().is_empty() {
        String::new()
    } else {
        format!(
            "<h1 style=\"margin:0 0 16px;font-size:22px;line-height:1.3\">{}</h1>",
            escape(frame.heading.trim())
        )
    };
    let link = href(frame.extras.button, &frame.extras.url, frame.contacts);
    let label = Some(frame.extras.label.trim())
        .filter(|label| !label.is_empty())
        .unwrap_or_else(|| usual_label(frame.extras.button));
    let button = link.as_deref().map_or_else(String::new, |to| {
        format!(
            "<p style=\"margin:8px 0 0;text-align:center\"><a href=\"{}\" style=\"display:inline-block;background:{colour};color:{on_colour};padding:12px 22px;border-radius:8px;font-size:15px;font-weight:bold;text-decoration:none\">{}</a></p>",
            escape(to),
            escape(label)
        )
    });
    let (footer_html, text_footer) = footer(frame);
    let html = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\
<title>{title}</title></head>\
<body style=\"margin:0;padding:0;background:{page_colour};font-family:Arial,Helvetica,sans-serif;color:{DARK}\">\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:{page_colour}\"><tr><td align=\"center\" style=\"padding:16px 8px\">\
<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:600px;background:#ffffff;border-radius:{round};overflow:hidden\">\
<tr><td style=\"{top}\">{brand}</td></tr>\
<tr><td style=\"padding:24px\">{heading}{body}{button}</td></tr>\
<tr><td style=\"padding:16px 24px;background:#f9fafb;color:#6b7280;font-size:13px;line-height:1.7\">{footer_html}</td></tr>\
</table></td></tr></table></body></html>",
        title = escape(frame.subject),
        body = frame.body,
    );
    Page {
        html,
        text_footer,
        text_button: link.map(|to| format!("{label}: {to}")),
    }
}
