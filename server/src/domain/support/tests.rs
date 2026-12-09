#![allow(clippy::default_numeric_fallback, clippy::unwrap_used)]

use chrono::NaiveDate;

use super::{
    Channel, Draft, Topic, is_email, note_problem, order_number, problem, reply_problem,
    ticket_number,
};

fn draft<'a>(name: &'a str, message: &'a str) -> Draft<'a> {
    Draft {
        name,
        email: None,
        order_number: None,
        message,
    }
}

#[test]
fn a_ticket_number_is_the_day_and_four_hex_digits() {
    let day = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
    assert_eq!(ticket_number(day, 0x0a1f), "T-261130-0A1F");
    assert_eq!(ticket_number(day, 0), "T-261130-0000");
    assert_eq!(ticket_number(day, u16::MAX), "T-261130-FFFF");
}

#[test]
fn an_order_number_loses_its_hash_and_spaces() {
    assert_eq!(order_number(" #1042 ").as_deref(), Some("1042"));
    assert_eq!(order_number("1042").as_deref(), Some("1042"));
    assert_eq!(order_number(" # ").as_deref(), None);
    assert_eq!(order_number("").as_deref(), None);
}

#[test]
fn each_rule_has_its_own_words() {
    assert_eq!(problem(&draft("Rina", "Where is my parcel?")), None);
    assert_eq!(
        problem(&draft("R", "Where is my parcel?")),
        Some("Please write your name (2 to 80 letters)")
    );
    assert_eq!(
        problem(&draft("Rina", "Hello?")),
        Some("Please tell us a little more")
    );
    let long = "x".repeat(3001);
    assert_eq!(
        problem(&draft("Rina", &long)),
        Some("A message can be at most 3000 letters")
    );
    let with_email = Draft {
        email: Some("not an email"),
        ..draft("Rina", "Where is my parcel?")
    };
    assert!(problem(&with_email).is_some());
    let number = "1".repeat(31);
    let with_number = Draft {
        order_number: Some(&number),
        ..draft("Rina", "Where is my parcel?")
    };
    assert_eq!(problem(&with_number), Some("The order number is too long"));
}

#[test]
fn an_email_address_looks_like_one() {
    for good in ["a@b.co", "rina.k+shop@example.test"] {
        assert!(is_email(good), "{good}");
    }
    for bad in [
        "", "a@b", "@b.co", "a@.co", "a b@c.co", "a@b@c.co", "a@b.co.",
    ] {
        assert!(!is_email(bad), "{bad}");
    }
}

#[test]
fn replies_and_notes_have_limits() {
    assert_eq!(reply_problem(""), Some("Write the reply"));
    assert_eq!(reply_problem("We sent it today."), None);
    assert!(reply_problem(&"r".repeat(1001)).is_some());
    assert_eq!(note_problem(&"n".repeat(3000)), None);
    assert!(note_problem(&"n".repeat(3001)).is_some());
}

#[test]
fn words_are_read_back() {
    for topic in Topic::ALL {
        assert_eq!(Topic::parse(topic.as_str()), Some(topic));
    }
    assert_eq!(Topic::parse("billing"), None);
    for channel in [Channel::Sms, Channel::Email] {
        assert_eq!(Channel::parse(channel.as_str()), Some(channel));
    }
    assert_eq!(Channel::parse("whatsapp"), None);
}
