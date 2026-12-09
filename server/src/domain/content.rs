//! Banners and popups: what the website shows besides products (spec/07 §2.1, §2.2, rules 1-6).

#[cfg(test)]
mod tests;

use chrono::{DateTime, Utc};

/// A place on the website a banner can go.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Slot {
    /// The name in the API and the database.
    pub key: &'static str,
    /// Shown somewhere. Two old places are no longer on the home page: a banner there shows nowhere.
    pub shown: bool,
    /// Every place but the menu pill shows a picture.
    pub picture: bool,
    /// The place can show a different picture on phones.
    pub phone_picture: bool,
}

const fn slot(key: &'static str, shown: bool, picture: bool, phone_picture: bool) -> Slot {
    Slot {
        key,
        shown,
        picture,
        phone_picture,
    }
}

/// Every place, in the old server's order (spec/07 §2.1.1). The database's `banners_placement_known` has the same.
pub const SLOTS: [Slot; 19] = [
    slot("after_hero", true, true, true),
    slot("after_best_sellers", true, true, true),
    slot("after_why", true, true, true),
    slot("after_categories", true, true, true),
    slot("after_reviews", false, true, false),
    // `after_trending` and `after_new_arrivals` are other names of the `after_best_sellers` place
    slot("after_trending", true, true, true),
    slot("after_shelves", true, true, true),
    slot("after_order_story", false, true, false),
    slot("after_new_arrivals", true, true, true),
    slot("after_faq", true, true, true),
    slot("after_blog", true, true, true),
    slot("strip", true, true, false),
    slot("deals", true, true, false),
    slot("brands", true, true, true),
    slot("offers", true, true, false),
    slot("concerns", true, true, false),
    slot("app", true, true, false),
    slot("pill", true, false, false),
    slot("slide", true, true, false),
];

pub fn slot_named(key: &str) -> Option<Slot> {
    SLOTS.into_iter().find(|slot| slot.key == key)
}

/// Only a slide in the big slider has a button with its own words.
pub fn has_button(slot: Slot) -> bool {
    slot.key == "slide"
}

/// Where a banner or popup stands now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    /// Switched off.
    Off,
    /// On, but its start is still to come.
    Scheduled,
    Live,
    /// On, but its end has passed.
    Ended,
}

impl State {
    pub fn as_str(self) -> &'static str {
        match self {
            State::Off => "off",
            State::Scheduled => "scheduled",
            State::Live => "live",
            State::Ended => "ended",
        }
    }
}

/// Live when on and `now` is inside its dates, both ends counted (rule 1). No date: no limit on that side.
pub fn state(
    active: bool,
    starts_at: Option<DateTime<Utc>>,
    ends_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> State {
    if !active {
        State::Off
    } else if starts_at.is_some_and(|start| start > now) {
        State::Scheduled
    } else if ends_at.is_some_and(|end| end < now) {
        State::Ended
    } else {
        State::Live
    }
}

/// The stop must come after the start, when both are set.
pub fn dates_in_order(starts_at: Option<DateTime<Utc>>, ends_at: Option<DateTime<Utc>>) -> bool {
    match (starts_at, ends_at) {
        (Some(start), Some(end)) => end > start,
        _ => true,
    }
}

/// Where a tap may take the shopper: a page of this shop (`/categories/x`) or an `https://` address. Nothing else, as
/// it becomes a link on the website (no `javascript:`, no `//elsewhere`).
pub fn is_link(text: &str) -> bool {
    if text.is_empty()
        || text
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return false;
    }
    if let Some(rest) = text.strip_prefix("https://") {
        return rest.split('/').next().is_some_and(|host| !host.is_empty());
    }
    text.starts_with('/') && !text.starts_with("//")
}

/// The website's pages a popup can be limited to. `all` is every page.
pub const PAGES: [&str; 5] = ["all", "home", "product", "category", "blog"];

/// The pages as kept: in the order of [`PAGES`], each once; `all` alone when it is among them or nothing was chosen.
/// `None` when a name is not a page.
pub fn popup_pages(chosen: &[&str]) -> Option<Vec<&'static str>> {
    if chosen.iter().any(|page| !PAGES.contains(page)) {
        return None;
    }
    if chosen.is_empty() || chosen.contains(&"all") {
        return Some(vec!["all"]);
    }
    Some(
        PAGES
            .into_iter()
            .filter(|page| chosen.contains(page))
            .collect(),
    )
}

/// The owner's name for a popup: what was typed, else the start of the headline.
pub fn popup_name(typed: Option<&str>, headline: &str) -> String {
    match typed.map(str::trim).filter(|name| !name.is_empty()) {
        Some(name) => name.to_owned(),
        None => headline.trim().chars().take(60).collect(),
    }
}

/// A discount code is shown in capitals, without spaces around it; empty is none (rule 5).
pub fn popup_code(typed: &str) -> Option<String> {
    Some(typed.trim().to_uppercase()).filter(|code| !code.is_empty())
}
