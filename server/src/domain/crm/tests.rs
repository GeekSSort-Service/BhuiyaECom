#![allow(clippy::unwrap_used, clippy::default_numeric_fallback)]

use chrono::NaiveDate;

use super::*;

fn day(text: &str) -> NaiveDate {
    NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
}

#[test]
fn days_left_counts_every_piece_bought() {
    let today = day("2026-11-30");
    assert_eq!(days_left(day("2026-11-01"), 30, 1, today), Some(1));
    assert_eq!(days_left(day("2026-11-01"), 30, 2, today), Some(31));
    assert_eq!(days_left(day("2026-10-01"), 30, 1, today), Some(-30));
    // a quantity of 0 counts as 1
    assert_eq!(days_left(day("2026-11-30"), 10, 0, today), Some(10));
}

#[test]
fn a_line_is_on_one_list() {
    assert_eq!(tab(5, false, false, 5), Some(Tab::Now));
    assert_eq!(tab(6, false, false, 5), Some(Tab::Later));
    assert_eq!(tab(-3, true, false, 5), Some(Tab::Reminded));
    assert_eq!(tab(-3, false, true, 5), None);
}

#[test]
fn only_a_customer_who_agreed_gets_a_reminder_sms() {
    assert!(can_sms(false, true, false, false));
    assert!(!can_sms(false, false, false, false));
    assert!(!can_sms(true, true, false, false));
    assert!(can_sms(false, false, true, true));
}

#[test]
fn the_daily_job_skips_what_ran_out_long_ago() {
    assert!(auto_reminds(5, 5));
    assert!(auto_reminds(-10, 5));
    assert!(!auto_reminds(-11, 5));
    assert!(!auto_reminds(6, 5));
}

#[test]
fn a_follow_up_stays_open_until_a_reminder_or_a_clear() {
    let set = Said {
        how: How::Followup,
        due_on: Some(day("2026-12-01")),
    };
    let note = Said {
        how: How::Note,
        due_on: None,
    };
    let call = Said {
        how: How::Call,
        due_on: None,
    };
    let clear = Said {
        how: How::Followup,
        due_on: None,
    };
    assert_eq!(open_follow_up(&[set, note]), Some(day("2026-12-01")));
    assert_eq!(open_follow_up(&[set, call]), None);
    assert_eq!(open_follow_up(&[set, clear]), None);
    assert_eq!(open_follow_up(&[call, set]), Some(day("2026-12-01")));
}

#[test]
fn the_newest_stop_or_resume_decides() {
    let stop = Said {
        how: How::Stop,
        due_on: None,
    };
    let resume = Said {
        how: How::Resume,
        due_on: None,
    };
    let note = Said {
        how: How::Note,
        due_on: None,
    };
    assert!(!stopped(&[]));
    assert!(stopped(&[stop, note]));
    assert!(!stopped(&[stop, resume, note]));
}

#[test]
fn a_customers_status() {
    let today = day("2026-11-30");
    assert_eq!(status(true, Some(today), None, today), Status::Stopped);
    assert_eq!(status(false, Some(today), None, today), Status::Due);
    assert_eq!(
        status(false, Some(day("2026-12-02")), None, today),
        Status::Planned
    );
    assert_eq!(status(false, None, None, today), Status::Quiet);
    assert_eq!(
        status(false, None, Some(day("2026-10-31")), today),
        Status::Active
    );
    assert_eq!(
        status(false, None, Some(day("2026-10-30")), today),
        Status::Quiet
    );
}

#[test]
fn every_how_has_its_word_and_history_title() {
    for how in How::ALL {
        assert_eq!(How::parse(how.as_str()), Some(how));
        assert!(!how.said(None).is_empty());
    }
    assert_eq!(
        How::Followup.said(Some(day("2026-12-01"))),
        "Follow-up set for 2026-12-01"
    );
}
