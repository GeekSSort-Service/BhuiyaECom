#![allow(clippy::default_numeric_fallback)]

use super::{Draft, Status, average_tenths, problem, reply_problem, tenths_text};

fn draft<'a>(name: &'a str, rating: i64, body: &'a str) -> Draft<'a> {
    Draft {
        name,
        rating,
        title: None,
        body,
        photos: 0,
    }
}

#[test]
fn a_fair_review_passes() {
    assert_eq!(
        problem(&draft("Rina", 5, "Works well, will buy again")),
        None
    );
    assert_eq!(problem(&draft("Ab", 1, "Ten chars!")), None);
}

#[test]
fn each_rule_has_its_own_words() {
    assert_eq!(
        problem(&draft("R", 5, "Works well, will buy again")),
        Some("Please write your name (2 to 60 letters)")
    );
    assert_eq!(
        problem(&draft(&"R".repeat(61), 5, "Works well, will buy again")),
        Some("Please write your name (2 to 60 letters)")
    );
    for rating in [0, 6, -1] {
        assert_eq!(
            problem(&draft("Rina", rating, "Works well, will buy again")),
            Some("Please choose 1 to 5 stars")
        );
    }
    assert_eq!(
        problem(&draft("Rina", 5, "Too short")),
        Some("Please write at least a sentence")
    );
    let long = "x".repeat(2001);
    assert_eq!(
        problem(&draft("Rina", 5, &long)),
        Some("A review can be at most 2000 letters")
    );
    let title = "t".repeat(121);
    let titled = Draft {
        title: Some(&title),
        ..draft("Rina", 5, "Works well, will buy again")
    };
    assert_eq!(
        problem(&titled),
        Some("The title can be at most 120 letters")
    );
    let photos = Draft {
        photos: 5,
        ..draft("Rina", 5, "Works well, will buy again")
    };
    assert_eq!(problem(&photos), Some("Up to 4 photos"));
}

#[test]
fn letters_are_counted_not_bytes() {
    // ten Bangla letters are thirty bytes
    assert_eq!(problem(&draft("রিনা", 4, "ভালো পণ্য, আবার")), None);
}

#[test]
fn a_reply_is_at_most_a_thousand_letters() {
    assert_eq!(reply_problem(&"r".repeat(1000)), None);
    assert!(reply_problem(&"r".repeat(1001)).is_some());
}

#[test]
fn the_average_is_rounded_to_a_tenth_half_going_up() {
    assert_eq!(average_tenths(0, 0), None);
    assert_eq!(average_tenths(5, 1), Some(50));
    // 4 and 5: 4.5
    assert_eq!(average_tenths(9, 2), Some(45));
    // 5, 4, 4: 4.333…
    assert_eq!(average_tenths(13, 3), Some(43));
    // 5, 5, 4: 4.666…
    assert_eq!(average_tenths(14, 3), Some(47));
    // 4.25 goes up to 4.3
    assert_eq!(average_tenths(17, 4), Some(43));
    // 4.05 goes up to 4.1 (20 reviews adding up to 81)
    assert_eq!(average_tenths(81, 20), Some(41));
    assert_eq!(average_tenths(i64::MAX, 2), None);
}

#[test]
fn tenths_are_written_as_a_plain_number() {
    assert_eq!(tenths_text(43), "4.3");
    assert_eq!(tenths_text(50), "5");
    assert_eq!(tenths_text(0), "0");
    assert_eq!(tenths_text(7), "0.7");
}

#[test]
fn statuses_are_read_back_from_their_words() {
    for status in Status::ALL {
        assert_eq!(Status::parse(status.as_str()), Some(status));
    }
    assert_eq!(Status::parse("deleted"), None);
}
