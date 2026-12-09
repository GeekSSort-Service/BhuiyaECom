#![allow(clippy::unwrap_used)]

use super::{Deal, NotOffered, Part, handle_of, price};
use crate::domain::money::Money;

fn part(regular: i64, quantity: u32) -> Part {
    Part {
        regular: Money::from_paisa(regular),
        today: Money::from_paisa(regular),
        quantity,
    }
}

fn paisa(units: &[Money]) -> Vec<i64> {
    units.iter().map(|unit| unit.paisa()).collect()
}

#[test]
fn a_fixed_price_is_shared_by_what_each_part_costs() {
    let priced = price(
        Deal::Price(Money::from_paisa(40_000)),
        &[part(30_000, 1), part(20_000, 1)],
    )
    .unwrap()
    .unwrap();

    assert_eq!(paisa(&priced.units), [24_000, 16_000]);
    assert_eq!(priced.original, Money::from_paisa(50_000));
    assert_eq!(priced.total, Money::from_paisa(40_000));
    assert_eq!(priced.saving, Money::from_paisa(10_000));
    assert_eq!(priced.saving_percent, 20);
}

#[test]
fn a_percentage_comes_off_the_regular_total_rounded_to_the_taka() {
    let priced = price(Deal::Percent(20), &[part(30_000, 1), part(20_000, 1)])
        .unwrap()
        .unwrap();
    assert_eq!(priced.total, Money::from_paisa(40_000));

    // 10% off ৳33.33 × 3 = ৳99.99 is ৳89.991, so ৳90
    let rounded = price(Deal::Percent(10), &[part(3_333, 2), part(3_333, 1)])
        .unwrap()
        .unwrap();
    assert_eq!(rounded.total, Money::from_paisa(9_000));
}

#[test]
fn pieces_that_do_not_divide_evenly_still_add_up_to_the_price() {
    // ৳35 for 3 pens at ৳10 and 2 pads at ৳7
    let priced = price(
        Deal::Price(Money::from_paisa(3_500)),
        &[part(1_000, 3), part(700, 2)],
    )
    .unwrap()
    .unwrap();

    assert_eq!(priced.total, Money::from_paisa(3_500));
    assert_eq!(paisa(&priced.units), [796, 556]);
}

#[test]
fn when_every_quantity_shares_a_factor_the_total_is_a_few_paisa_less_never_more() {
    // 3 + 3 pieces cannot make ৳40.00: ৳6.67 a piece would be ৳40.02
    let priced = price(
        Deal::Price(Money::from_paisa(4_000)),
        &[part(1_000, 3), part(1_000, 3)],
    )
    .unwrap()
    .unwrap();

    assert_eq!(priced.total, Money::from_paisa(3_999));
    assert_eq!(paisa(&priced.units), [666, 667]);
}

#[test]
fn a_bundle_that_saves_nothing_is_not_offered() {
    let parts = [part(30_000, 1), part(20_000, 1)];
    assert_eq!(
        price(Deal::Price(Money::from_paisa(50_000)), &parts).unwrap(),
        Err(NotOffered::NoSaving)
    );
    assert_eq!(
        price(Deal::Price(Money::from_paisa(70_000)), &parts).unwrap(),
        Err(NotOffered::NoSaving)
    );
}

#[test]
fn a_bundle_needs_two_priced_parts() {
    assert_eq!(
        price(Deal::Percent(10), &[part(30_000, 1)]).unwrap(),
        Err(NotOffered::Incomplete)
    );
    assert_eq!(
        price(Deal::Percent(10), &[part(30_000, 1), part(0, 1)]).unwrap(),
        Err(NotOffered::Incomplete)
    );
    assert_eq!(
        price(Deal::Percent(10), &[part(30_000, 1), part(100, 0)]).unwrap(),
        Err(NotOffered::Incomplete)
    );
}

#[test]
fn a_bundle_dearer_than_its_parts_at_todays_sale_prices_is_not_offered() {
    let on_sale = |regular: i64, today: i64| Part {
        regular: Money::from_paisa(regular),
        today: Money::from_paisa(today),
        quantity: 1,
    };
    assert_eq!(
        price(
            Deal::Percent(10),
            &[on_sale(30_000, 15_000), on_sale(20_000, 10_000)]
        )
        .unwrap(),
        Err(NotOffered::CheaperSeparately)
    );
    // a sale that leaves the bundle cheaper keeps it, at the bundle's own price
    let kept = price(
        Deal::Percent(20),
        &[on_sale(30_000, 27_000), on_sale(20_000, 18_000)],
    )
    .unwrap()
    .unwrap();
    assert_eq!(kept.total, Money::from_paisa(40_000));
    assert_eq!(kept.original, Money::from_paisa(50_000));
}

#[test]
fn more_than_ninety_percent_counts_as_ninety() {
    let priced = price(Deal::Percent(99), &[part(30_000, 1), part(20_000, 1)])
        .unwrap()
        .unwrap();
    assert_eq!(priced.total, Money::from_paisa(5_000));
}

#[test]
fn the_address_comes_from_the_title() {
    assert_eq!(handle_of(" Tea set! "), "tea-set");
    assert_eq!(handle_of("চা সেট"), "bundle");
}
