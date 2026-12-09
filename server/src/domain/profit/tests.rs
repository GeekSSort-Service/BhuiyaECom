#![allow(clippy::default_numeric_fallback)]

use super::{Line, gross};
use crate::domain::money::Money;

fn line(sales: i64, pieces: i64, cost: Option<i64>) -> Line {
    Line {
        sales: Money::from_paisa(sales),
        pieces,
        unit_cost: cost.map(Money::from_paisa),
    }
}

#[test]
fn profit_is_what_was_sold_less_what_those_pieces_cost() {
    let got = gross(&[line(20_000, 2, Some(6_000)), line(10_000, 1, Some(12_000))]).unwrap();
    assert_eq!(got.sales, Money::from_paisa(30_000));
    assert_eq!(got.cost, Money::from_paisa(24_000));
    assert_eq!(got.profit, Money::from_paisa(6_000));
    assert_eq!(got.unknown_pieces, 0);
}

#[test]
fn a_line_with_no_cost_price_is_left_out_and_said_so() {
    let got = gross(&[line(20_000, 2, Some(6_000)), line(9_000, 3, None)]).unwrap();
    assert_eq!(got.sales, Money::from_paisa(20_000));
    assert_eq!(got.profit, Money::from_paisa(8_000));
    assert_eq!(got.unknown_pieces, 3);
    assert_eq!(got.unknown_sales, Money::from_paisa(9_000));
}

#[test]
fn selling_below_cost_is_a_loss() {
    let got = gross(&[line(5_000, 1, Some(8_000))]).unwrap();
    assert_eq!(got.profit, Money::from_paisa(-3_000));
}
