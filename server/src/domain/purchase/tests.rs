#![allow(clippy::default_numeric_fallback)]

use super::{allocate, average_cost, reorder_suggestion, total};
use crate::domain::money::Money;

fn taka(amount: i64) -> Money {
    Money::from_taka(amount).unwrap()
}

fn paisa(amount: i64) -> Money {
    Money::from_paisa(amount)
}

#[test]
fn the_new_cost_is_the_average_of_what_is_on_the_shelf_and_what_arrived() {
    // 10 pieces at ৳100 and 30 more at ৳200
    assert_eq!(
        average_cost(10, Some(taka(100)), 30, taka(200)).unwrap(),
        taka(175)
    );
    // to the nearest paisa, half going up: (1×100 + 2×101) ÷ 3 = 100.67 paisa; (1×1 + 1×2) ÷ 2 = 1.5
    assert_eq!(
        average_cost(1, Some(paisa(100)), 2, paisa(101)).unwrap(),
        paisa(101)
    );
    assert_eq!(
        average_cost(1, Some(paisa(1)), 1, paisa(2)).unwrap(),
        paisa(2)
    );
}

#[test]
fn an_empty_shelf_or_an_unknown_cost_takes_the_new_cost() {
    assert_eq!(
        average_cost(0, Some(taka(100)), 5, taka(200)).unwrap(),
        taka(200)
    );
    assert_eq!(
        average_cost(-3, Some(taka(100)), 5, taka(200)).unwrap(),
        taka(200)
    );
    assert_eq!(average_cost(10, None, 5, taka(200)).unwrap(), taka(200));
}

#[test]
fn a_purchase_totals_to_whole_taka() {
    assert_eq!(
        total(&[(2, taka(100)), (3, paisa(3_333))]).unwrap(),
        taka(300)
    );
    // ৳300.50 goes up to ৳301
    assert_eq!(total(&[(1, paisa(30_050))]).unwrap(), taka(301));
    assert_eq!(total(&[]).unwrap(), Money::ZERO);
    assert!(total(&[(1_000_000, paisa(i64::MAX / 2))]).is_err());
}

#[test]
fn reorder_at_least_six_or_as_many_as_sold_beyond_what_is_left() {
    assert_eq!(reorder_suggestion(0, 0), 6);
    assert_eq!(reorder_suggestion(20, 3), 17);
    assert_eq!(reorder_suggestion(8, 4), 6);
    // a shelf below zero counts as empty
    assert_eq!(reorder_suggestion(10, -4), 10);
}

#[test]
fn a_payment_goes_to_the_oldest_debts_first() {
    let owed = [taka(100), taka(50), taka(200)];
    assert_eq!(
        allocate(taka(120), &owed),
        Some(vec![taka(100), taka(20), Money::ZERO])
    );
    assert_eq!(allocate(taka(350), &owed), Some(owed.to_vec()));
    // more than is owed in all is refused
    assert_eq!(allocate(taka(351), &owed), None);
    assert_eq!(allocate(taka(1), &[]), None);
}
