use chrono::NaiveDate;

use super::{Batch, Expiry, StockStatus, batches, expiry_of, is_month};

#[test]
fn where_a_products_stock_stands() {
    assert_eq!(StockStatus::of(false, 0, 0), StockStatus::Uncounted);
    assert_eq!(StockStatus::of(true, 0, 0), StockStatus::Out);
    // every piece is held for an order: nothing can be sold
    assert_eq!(StockStatus::of(true, 4, 4), StockStatus::Out);
    assert_eq!(StockStatus::of(true, 1, 0), StockStatus::Low);
    assert_eq!(StockStatus::of(true, 7, 2), StockStatus::Low);
    assert_eq!(StockStatus::of(true, 6, 0), StockStatus::In);
}

#[test]
fn only_a_real_month_is_an_expiry() {
    assert!(is_month("2027-01"));
    assert!(is_month("2027-12"));
    for wrong in [
        "2027-13",
        "2027-00",
        "2027-1",
        "27-01",
        "2027/01",
        "2027-01-01",
        "",
        "২০২৭-০১",
    ] {
        assert!(!is_month(wrong), "{wrong}");
    }
}

fn day(year: i32, month: u32, day: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(year, month, day).unwrap()
}

#[test]
fn a_month_is_good_until_its_last_day() {
    let today = day(2026, 11, 29);
    // the days left, and what that means
    assert_eq!(
        expiry_of("2026-10", today),
        Some((-29_i64, Expiry::Expired))
    );
    assert_eq!(expiry_of("2026-11", today), Some((1_i64, Expiry::Soon)));
    assert_eq!(expiry_of("2027-02", today), Some((91_i64, Expiry::Ok)));
    assert_eq!(expiry_of("2027-01", today), Some((63_i64, Expiry::Soon)));
    assert_eq!(
        expiry_of("2026-12", day(2026, 12, 31)),
        Some((0_i64, Expiry::Soon))
    );
    assert_eq!(expiry_of("2027-13", today), None);
}

fn batch(expiry: &str, pieces: i32) -> Batch {
    Batch {
        expiry: expiry.to_owned(),
        pieces,
    }
}

#[test]
fn the_shelf_holds_the_newest_deliveries_soonest_month_first() {
    let newest_first = [
        ("2020-01".to_owned(), 4_i32),
        ("2035-03".to_owned(), 12_i32),
    ];
    assert_eq!(
        batches(16, &newest_first, None),
        [batch("2020-01", 4), batch("2035-03", 12)]
    );
    // ten went, from the oldest delivery
    assert_eq!(
        batches(6, &newest_first, None),
        [batch("2020-01", 4), batch("2035-03", 2)]
    );
    assert_eq!(batches(3, &newest_first, None), [batch("2020-01", 3)]);
    assert_eq!(batches(0, &newest_first, None), []);
    assert_eq!(batches(-2, &newest_first, None), []);
}

#[test]
fn pieces_beyond_the_deliveries_carry_the_typed_month_or_none() {
    let one = [("2030-05".to_owned(), 2_i32)];
    assert_eq!(
        batches(5, &one, Some("2029-01")),
        [batch("2029-01", 3), batch("2030-05", 2)]
    );
    assert_eq!(batches(5, &one, None), [batch("2030-05", 2)]);
    assert_eq!(batches(5, &[], Some("2029-01")), [batch("2029-01", 5)]);
    assert_eq!(batches(5, &[], None), []);
}

#[test]
fn deliveries_of_the_same_month_are_one_batch() {
    let twice = [("2030-05".to_owned(), 2_i32), ("2030-05".to_owned(), 3_i32)];
    assert_eq!(batches(9, &twice, Some("2030-05")), [batch("2030-05", 9)]);
}
