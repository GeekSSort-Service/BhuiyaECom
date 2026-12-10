//! Which advertisements brought orders (spec/05 4.10, 4.11): the channel an order came from, the figures per channel
//! and campaign, and Meta's spend in taka. No floats: Meta's decimal text is read as whole hundredths.

#[cfg(test)]
mod tests;

use crate::domain::money::Money;

/// What the website saved about the visit that led to an order (`kc_attr`, spec/05 2.6).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Attribution {
    pub utm_source: Option<String>,
    pub utm_medium: Option<String>,
    pub utm_campaign: Option<String>,
    pub fbclid: Option<String>,
    pub gclid: Option<String>,
    /// The site the shopper came from (`ref`), a host name.
    pub referrer: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Channel {
    Facebook,
    FacebookFree,
    GoogleAds,
    Search,
    Other,
    Direct,
}

impl Channel {
    pub const ALL: [Channel; 6] = [
        Channel::Facebook,
        Channel::FacebookFree,
        Channel::GoogleAds,
        Channel::Search,
        Channel::Other,
        Channel::Direct,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Facebook => "facebook",
            Channel::FacebookFree => "facebook_free",
            Channel::GoogleAds => "google_ads",
            Channel::Search => "search",
            Channel::Other => "other",
            Channel::Direct => "direct",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Channel::Facebook => "Facebook / Instagram ads",
            Channel::FacebookFree => "Facebook (free)",
            Channel::GoogleAds => "Google Ads",
            Channel::Search => "Search (free)",
            Channel::Other => "Other sites",
            Channel::Direct => "Direct / unknown",
        }
    }

    /// Paid for: compared with the ad spend.
    pub fn paid(self) -> bool {
        matches!(self, Channel::Facebook | Channel::GoogleAds)
    }
}

const PAID_WORDS: [&str; 5] = ["cpc", "ppc", "paid", "display", "ad"];
const FREE_WORDS: [&str; 6] = ["organic", "social", "post", "share", "page", "bio"];
const FACEBOOK_SOURCES: [&str; 5] = ["facebook", "fb", "ig", "instagram", "meta"];
const SEARCH_ENGINES: [&str; 4] = ["google", "bing", "duckduckgo", "yahoo"];

fn lower(value: Option<&String>) -> String {
    value.map(|v| v.trim().to_lowercase()).unwrap_or_default()
}

fn has_any(text: &str, words: &[&str]) -> bool {
    words.iter().any(|word| text.contains(word))
}

/// `google.com`, `www.google.co.uk`: one of the names followed by more of the host (spec: `(^|\.)(google|…)\.`).
fn is_search_engine(host: &str) -> bool {
    let mut labels = host.split('.').peekable();
    while let Some(label) = labels.next() {
        if SEARCH_ENGINES.contains(&label) && labels.peek().is_some() {
            return true;
        }
    }
    false
}

/// Where an order came from (spec/05 4.10 rule 24), in the spec's order.
pub fn channel_of(attr: Option<&Attribution>) -> Channel {
    let Some(attr) = attr else {
        return Channel::Direct;
    };
    let source = lower(attr.utm_source.as_ref());
    let medium = lower(attr.utm_medium.as_ref());
    let referrer = lower(attr.referrer.as_ref());
    let given = |value: Option<&String>| value.is_some_and(|v| !v.trim().is_empty());

    if given(attr.gclid.as_ref()) {
        return Channel::GoogleAds;
    }
    let from_facebook = given(attr.fbclid.as_ref())
        || FACEBOOK_SOURCES.iter().any(|s| source.starts_with(s))
        || referrer.contains("facebook.")
        || referrer.contains("instagram.");
    if from_facebook {
        // "ad" inside "paid_social" makes it paid, as the old shop did
        return if has_any(&medium, &FREE_WORDS) && !has_any(&medium, &PAID_WORDS) {
            Channel::FacebookFree
        } else {
            Channel::Facebook
        };
    }
    if source.starts_with("google") {
        return if has_any(&medium, &PAID_WORDS) || given(attr.utm_campaign.as_ref()) {
            Channel::GoogleAds
        } else {
            Channel::Search
        };
    }
    if is_search_engine(&referrer) {
        return Channel::Search;
    }
    if source.is_empty() && referrer.is_empty() {
        Channel::Direct
    } else {
        Channel::Other
    }
}

/// Campaigns are matched without regard to case or the spaces around them, so "Eid Sale" on the ad and "eid sale" in
/// the link are one campaign. An empty name is no campaign.
pub fn campaign_key(name: &str) -> Option<String> {
    let trimmed = name.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_lowercase())
}

/// A whole percent of `part` in `whole`, rounded; 0 when there is nothing.
pub fn percent(part: i64, whole: i64) -> i64 {
    Money::from_paisa(part)
        .rounded_share(100, whole)
        .map(Money::paisa)
        .unwrap_or(0)
}

/// Orders from one channel or campaign.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tally {
    pub orders: i64,
    /// Not cancelled or returned: they count as sales.
    pub kept: i64,
    pub cancelled: i64,
    pub sales: Money,
}

impl Default for Tally {
    fn default() -> Self {
        Tally {
            orders: 0,
            kept: 0,
            cancelled: 0,
            sales: Money::ZERO,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("the figures are too large")]
pub struct TooLarge;

impl Tally {
    pub fn add(&mut self, total: Money, counts: bool) -> Result<(), TooLarge> {
        self.orders = self.orders.checked_add(1).ok_or(TooLarge)?;
        if counts {
            self.kept = self.kept.checked_add(1).ok_or(TooLarge)?;
            self.sales = self.sales.checked_add(total).map_err(|_| TooLarge)?;
        } else {
            self.cancelled = self.cancelled.checked_add(1).ok_or(TooLarge)?;
        }
        Ok(())
    }

    pub fn join(&mut self, other: &Tally) -> Result<(), TooLarge> {
        self.orders = self.orders.checked_add(other.orders).ok_or(TooLarge)?;
        self.kept = self.kept.checked_add(other.kept).ok_or(TooLarge)?;
        self.cancelled = self
            .cancelled
            .checked_add(other.cancelled)
            .ok_or(TooLarge)?;
        self.sales = self.sales.checked_add(other.sales).map_err(|_| TooLarge)?;
        Ok(())
    }

    pub fn cancel_percent(&self) -> i64 {
        percent(self.cancelled, self.orders)
    }

    /// The average kept order; none when no order stayed.
    pub fn average(&self) -> Option<Money> {
        self.sales.rounded_share(1, self.kept).ok()
    }
}

/// Spend divided by the orders that stayed; none when none stayed.
pub fn cost_per_order(spend: Money, kept: i64) -> Option<Money> {
    spend.rounded_share(1, kept).ok()
}

/// Sales for each taka of ads, in tenths (`110` is 11.0 times); none with no spend.
pub fn return_tenths(sales: Money, spend: Money) -> Option<i64> {
    sales
        .rounded_share(10, spend.paisa())
        .ok()
        .map(Money::paisa)
}

/// Meta's money text (`"123.45"`) as whole hundredths of the account's currency, the third decimal rounded half up.
/// Anything else (a sign, an exponent, letters) is not read.
pub fn hundredths(text: &str) -> Option<i64> {
    let text = text.trim();
    let (whole, fraction) = text.split_once('.').unwrap_or((text, ""));
    let digits = |part: &str| part.chars().all(|c| c.is_ascii_digit());
    if whole.is_empty() || !digits(whole) || !digits(fraction) {
        return None;
    }
    let units: i64 = whole.parse().ok()?;
    let mut places = fraction.chars().filter_map(|c| c.to_digit(10));
    let first = i64::from(places.next().unwrap_or(0));
    let second = i64::from(places.next().unwrap_or(0));
    let up = i64::from(places.next().is_some_and(|third| third >= 5));
    units
        .checked_mul(100)?
        .checked_add(first.checked_mul(10)?)?
        .checked_add(second)?
        .checked_add(up)
}

/// Spend in paisa. An account in taka needs nothing; another currency needs the owner's rate (paisa for one unit of
/// that currency, ৳122.50 a dollar is `12250`); without one there is no figure.
pub fn in_paisa(spend_hundredths: i64, currency: &str, rate_paisa: Option<i64>) -> Option<Money> {
    let spend = Money::from_paisa(spend_hundredths);
    if currency.eq_ignore_ascii_case(crate::domain::locale::CURRENCY) {
        return Some(spend);
    }
    let rate = rate_paisa.filter(|r| *r > 0)?;
    spend.rounded_share(rate, 100).ok()
}

/// An ad account id is its digits (`act_123` is `123`).
pub fn account_id(text: &str) -> String {
    text.chars().filter(char::is_ascii_digit).collect()
}

/// The host name of an address or a bare host, lower case; nothing else of it is kept (no path, no query, no login).
pub fn short_host(text: &str) -> Option<String> {
    let text = text.trim();
    let rest = text.split_once("://").map_or(text, |(_, rest)| rest);
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority.rsplit('@').next().unwrap_or_default();
    let host = host.split(':').next().unwrap_or_default().to_lowercase();
    let fine = !host.is_empty()
        && host.chars().count() <= 200
        && host.contains('.')
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    fine.then_some(host)
}
