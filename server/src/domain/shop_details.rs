//! The shop's contact details, as the owner types them and as invoices, labels and the website show them (spec/07 §2.5
//! `kc_shop_details`, rule 42). Every field is optional; an empty box means "not set".

use crate::domain::phone::ascii_digit;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Rule {
    Text,
    /// A landline is fine too, so not only `01XXXXXXXXX`: `^\+?[0-9][0-9 ()-]{5,19}$` after Bangla digits are converted.
    Phone,
    Email,
    /// Always `https://`: these become links on the website, so nothing else may get through.
    Link,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Field {
    /// The name in the API and the settings key (`shop.<key>`).
    pub key: &'static str,
    /// The name in a History line and in an error.
    pub label: &'static str,
    pub longest: usize,
    rule: Rule,
}

const fn field(key: &'static str, label: &'static str, longest: usize, rule: Rule) -> Field {
    Field {
        key,
        label,
        longest,
        rule,
    }
}

/// Every detail, in the order the screen shows them. The shop's name is kept apart: it has its own History line.
pub const FIELDS: [Field; 18] = [
    field("phone", "phone", 20, Rule::Phone),
    field("alt_phone", "second phone", 20, Rule::Phone),
    field("whatsapp", "WhatsApp", 20, Rule::Phone),
    field("email", "e-mail", 100, Rule::Email),
    field("address", "address", 200, Rule::Text),
    field("area_en", "area", 60, Rule::Text),
    field("area_bn", "area in Bangla", 60, Rule::Text),
    field("map_url", "map link", 300, Rule::Link),
    field("hours_en", "opening hours", 80, Rule::Text),
    field("hours_bn", "opening hours in Bangla", 80, Rule::Text),
    field("facebook", "Facebook", 300, Rule::Link),
    field("instagram", "Instagram", 300, Rule::Link),
    field("youtube", "YouTube", 300, Rule::Link),
    field("tiktok", "TikTok", 300, Rule::Link),
    field("tagline_en", "tagline", 80, Rule::Text),
    field("tagline_bn", "tagline in Bangla", 80, Rule::Text),
    field("about_en", "about the shop", 300, Rule::Text),
    field("about_bn", "about the shop in Bangla", 300, Rule::Text),
];

/// Why a typed value was refused, in words for the owner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Problem {
    TooLong,
    NotPhone,
    NotEmail,
    NotLink,
}

impl Problem {
    pub fn words(self) -> &'static str {
        match self {
            Problem::TooLong => "too long",
            Problem::NotPhone => "digits only, like 01700-000000",
            Problem::NotEmail => "not an e-mail address",
            Problem::NotLink => "a web address, like facebook.com/yourpage",
        }
    }
}

impl Field {
    /// What is kept: spaces squeezed, phones in ASCII digits, e-mail in small letters, links starting `https://`.
    /// `Ok(None)`: empty, which takes the detail away.
    pub fn clean(&self, typed: &str) -> Result<Option<String>, Problem> {
        let text = typed.split_whitespace().collect::<Vec<_>>().join(" ");
        if text.is_empty() {
            return Ok(None);
        }
        let text = match self.rule {
            Rule::Text => text,
            Rule::Phone => phone(&text)?,
            Rule::Email => email(&text)?,
            Rule::Link => link(&text)?,
        };
        if text.chars().count() > self.longest {
            return Err(Problem::TooLong);
        }
        Ok(Some(text))
    }
}

pub fn find(key: &str) -> Option<&'static Field> {
    FIELDS.iter().find(|field| field.key == key)
}

fn phone(text: &str) -> Result<String, Problem> {
    let text: String = text.chars().map(ascii_digit).collect();
    let rest = text.strip_prefix('+').unwrap_or(&text);
    let mut chars = rest.chars();
    let starts_with_digit = chars.next().is_some_and(|c| c.is_ascii_digit());
    let others = chars.clone().count();
    let allowed = chars.all(|c| c.is_ascii_digit() || matches!(c, ' ' | '(' | ')' | '-'));
    if starts_with_digit && allowed && (5..=19).contains(&others) {
        Ok(text)
    } else {
        Err(Problem::NotPhone)
    }
}

fn email(text: &str) -> Result<String, Problem> {
    let text = text.to_lowercase();
    if validator::ValidateEmail::validate_email(&text) {
        Ok(text)
    } else {
        Err(Problem::NotEmail)
    }
}

fn link(text: &str) -> Result<String, Problem> {
    let lower = text.to_lowercase();
    let rest = ["https://", "http://"]
        .iter()
        .find_map(|scheme| lower.starts_with(scheme).then(|| text.get(scheme.len()..)))
        .flatten()
        .unwrap_or(text);
    let bad = |c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>');
    // a dot with something on each side: `facebook.com`, not `.com` or `localhost`
    let inner: Vec<char> = rest.chars().skip(1).collect();
    let has_dot = inner
        .split_last()
        .is_some_and(|(_, middle)| middle.contains(&'.'));
    if rest.is_empty() || rest.chars().any(bad) || !has_dot {
        return Err(Problem::NotLink);
    }
    Ok(format!("https://{rest}"))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn clean(key: &str, typed: &str) -> Result<Option<String>, Problem> {
        find(key).expect("a known field").clean(typed)
    }

    #[test]
    fn every_key_is_different() {
        let mut keys: Vec<_> = FIELDS.iter().map(|f| f.key).collect();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), FIELDS.len());
        assert!(find("shop_name").is_none());
    }

    #[test]
    fn empty_takes_a_detail_away_and_spaces_are_squeezed() {
        assert_eq!(clean("address", "   "), Ok(None));
        assert_eq!(
            clean("address", "  House 1,\n  Road 2  "),
            Ok(Some("House 1, Road 2".into()))
        );
        assert_eq!(
            clean("tagline_bn", "ভালো জিনিস"),
            Ok(Some("ভালো জিনিস".into()))
        );
    }

    #[test]
    fn too_long_is_refused_not_cut() {
        assert_eq!(
            clean("hours_en", &"x".repeat(80)).map(|t| t.map(|t| t.len())),
            Ok(Some(80))
        );
        assert_eq!(clean("hours_en", &"x".repeat(81)), Err(Problem::TooLong));
        // counted in letters, not bytes: 80 Bangla letters fit
        assert!(clean("hours_bn", &"ক".repeat(80)).is_ok());
    }

    #[test]
    fn phones_take_bangla_digits_landlines_and_a_country_code() {
        assert_eq!(
            clean("phone", "০১৭০০-০০০০০০"),
            Ok(Some("01700-000000".into()))
        );
        assert_eq!(
            clean("alt_phone", "+880 2 9000000"),
            Ok(Some("+880 2 9000000".into()))
        );
        assert_eq!(clean("whatsapp", "(02) 900-0000"), Err(Problem::NotPhone));
        for wrong in [
            "call me",
            "0170",
            "01700a000000",
            "+",
            "1234567890123456789012",
        ] {
            assert!(clean("phone", wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn email_is_checked_and_kept_in_small_letters() {
        assert_eq!(
            clean("email", "Shop@Example.TEST"),
            Ok(Some("shop@example.test".into()))
        );
        assert_eq!(clean("email", "not an address"), Err(Problem::NotEmail));
    }

    #[test]
    fn links_always_start_https() {
        assert_eq!(
            clean("facebook", "facebook.com/sample"),
            Ok(Some("https://facebook.com/sample".into()))
        );
        assert_eq!(
            clean("facebook", "HTTP://facebook.com/sample"),
            Ok(Some("https://facebook.com/sample".into()))
        );
        assert_eq!(
            clean("map_url", "https://maps.example.test/?q=1"),
            Ok(Some("https://maps.example.test/?q=1".into()))
        );
        // nothing that would run in a browser, and nothing that is not a web address
        for wrong in [
            "javascript:alert(1)",
            "facebook",
            ".com",
            "com.",
            "a b.com",
            "https://",
            "x.com/\"<script>",
        ] {
            assert_eq!(clean("facebook", wrong), Err(Problem::NotLink), "{wrong}");
        }
        // what does pass is plain https
        for odd in ["javascript:alert(1).com", "data:text/html.x"] {
            assert!(
                clean("facebook", odd)
                    .unwrap()
                    .unwrap()
                    .starts_with("https://"),
                "{odd}"
            );
        }
    }
}
