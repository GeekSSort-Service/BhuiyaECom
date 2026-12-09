#![allow(clippy::default_numeric_fallback, clippy::unwrap_used)]

use chrono::{DateTime, TimeZone, Utc};

use super::{
    SLOTS, State, dates_in_order, has_button, is_link, popup_code, popup_name, popup_pages,
    slot_named, state,
};

fn at(hour: u32) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 11, 30, hour, 0, 0).unwrap()
}

#[test]
fn live_means_on_and_inside_its_dates_both_ends_counted() {
    let now = at(12);
    assert_eq!(state(true, None, None, now), State::Live);
    assert_eq!(state(true, Some(at(12)), Some(at(12)), now), State::Live);
    assert_eq!(state(true, Some(at(11)), Some(at(13)), now), State::Live);
    assert_eq!(state(true, Some(at(13)), None, now), State::Scheduled);
    assert_eq!(state(true, None, Some(at(11)), now), State::Ended);
    // off wins over the dates
    assert_eq!(state(false, None, None, now), State::Off);
    assert_eq!(state(false, Some(at(13)), None, now), State::Off);
    assert_eq!(State::Scheduled.as_str(), "scheduled");
}

#[test]
fn the_stop_comes_after_the_start() {
    assert!(dates_in_order(None, None));
    assert!(dates_in_order(Some(at(1)), None));
    assert!(dates_in_order(None, Some(at(1))));
    assert!(dates_in_order(Some(at(1)), Some(at(2))));
    assert!(!dates_in_order(Some(at(2)), Some(at(2))));
    assert!(!dates_in_order(Some(at(3)), Some(at(2))));
}

#[test]
fn every_place_once_and_what_each_takes() {
    let mut keys: Vec<&str> = SLOTS.iter().map(|slot| slot.key).collect();
    keys.sort_unstable();
    keys.dedup();
    assert_eq!(keys.len(), SLOTS.len());

    let pill = slot_named("pill").unwrap();
    assert!(!pill.picture);
    assert!(SLOTS.iter().filter(|slot| !slot.picture).count() == 1);
    assert!(slot_named("after_hero").unwrap().phone_picture);
    assert!(!slot_named("deals").unwrap().phone_picture);
    assert!(!slot_named("after_reviews").unwrap().shown);
    assert!(!slot_named("after_order_story").unwrap().shown);
    assert!(slot_named("sidebar").is_none());
    assert!(has_button(slot_named("slide").unwrap()));
    assert!(!has_button(slot_named("after_hero").unwrap()));
}

#[test]
fn a_link_is_a_page_of_the_shop_or_an_https_address() {
    for good in [
        "/",
        "/store",
        "/categories/winter",
        "/products/sample-tea?size=large",
        "https://example.test",
        "https://example.test/eid",
    ] {
        assert!(is_link(good), "{good}");
    }
    for bad in [
        "",
        "store",
        "//elsewhere.test",
        "http://elsewhere.test",
        "https://",
        "https:///path",
        "javascript:alert(1)",
        "JAVASCRIPT:alert(1)",
        "data:text/html,x",
        "/a b",
        "/\\elsewhere.test",
        "/\nx",
    ] {
        assert!(!is_link(bad), "{bad:?}");
    }
}

#[test]
fn popup_pages_are_kept_in_order_once_and_all_stands_alone() {
    assert_eq!(popup_pages(&[]), Some(vec!["all"]));
    assert_eq!(popup_pages(&["blog", "all"]), Some(vec!["all"]));
    assert_eq!(
        popup_pages(&["product", "home", "product"]),
        Some(vec!["home", "product"])
    );
    assert_eq!(popup_pages(&["checkout"]), None);
}

#[test]
fn a_popup_without_a_name_is_named_by_its_headline() {
    assert_eq!(popup_name(Some(" Eid "), "Sale"), "Eid");
    assert_eq!(popup_name(Some("  "), " Sale "), "Sale");
    assert_eq!(popup_name(None, &"অ".repeat(70)), "অ".repeat(60));
}

#[test]
fn a_code_is_shown_in_capitals() {
    assert_eq!(popup_code(" eid10 "), Some("EID10".to_owned()));
    assert_eq!(popup_code("  "), None);
}
