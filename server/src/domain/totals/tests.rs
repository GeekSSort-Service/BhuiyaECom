use super::{
    DeliveryCharges, Line, LineSums, Totals, TotalsError, Zone, order_total, priced, totals,
    totals_with_tax,
};
use crate::domain::discount::Off;
use crate::domain::money::{Money, MoneyError};

fn taka(amount: i64) -> Money {
    Money::from_taka(amount).unwrap()
}

fn paisa(amount: i64) -> Money {
    Money::from_paisa(amount)
}

fn line(unit_price: Money, quantity: u32) -> Line {
    Line {
        unit_price,
        quantity,
        tax_rate: 0,
    }
}

fn taxed(unit_price: Money, quantity: u32, tax_rate: u32) -> Line {
    Line {
        unit_price,
        quantity,
        tax_rate,
    }
}

/// Made-up charges: 60 inside Dhaka, 120 outside.
fn charges(free_over: i64) -> DeliveryCharges {
    DeliveryCharges {
        inside: taka(60),
        outside: taka(120),
        free_over: taka(free_over),
    }
}

#[test]
fn only_the_district_dhaka_city_is_inside_dhaka() {
    assert_eq!(
        Zone::of_district("National Capital District"),
        Zone::InsideDhaka
    );
    for district in [
        "Dhaka (outside the city)",
        "Gazipur",
        "Chattogram",
        "Dhaka",
        "dhaka city",
        "",
    ] {
        assert_eq!(
            Zone::of_district(district),
            Zone::OutsideDhaka,
            "{district}"
        );
    }
}

#[test]
fn a_line_costs_its_price_times_its_quantity() {
    assert_eq!(line(paisa(19_950), 3).total().unwrap(), paisa(59_850));
}

#[test]
fn worked_example_inside_dhaka() {
    // 2 x 450 taka + 1 x 199.50 taka = 1099.50; delivery 60; total 1159.50
    let result = totals(
        &[line(taka(450), 2), line(paisa(19_950), 1)],
        Some(Zone::InsideDhaka),
        charges(0),
    );

    assert_eq!(
        result.unwrap(),
        Totals {
            items: paisa(109_950),
            discount: Money::ZERO,
            delivery: taka(60),
            tax: Money::ZERO,
            total: paisa(115_950),
        }
    );
}

#[test]
fn worked_example_outside_dhaka() {
    // 3 x 350 taka = 1050; delivery 120; total 1170
    let result = totals(
        &[line(taka(350), 3)],
        Some(Zone::OutsideDhaka),
        charges(2_000),
    )
    .unwrap();

    assert_eq!((result.delivery, result.total), (taka(120), taka(1_170)));
}

#[test]
fn delivery_is_free_from_the_chosen_amount_upwards() {
    for (items, delivery) in [(999, 60), (1_000, 0), (1_001, 0)] {
        let result = totals(
            &[line(taka(items), 1)],
            Some(Zone::InsideDhaka),
            charges(1_000),
        )
        .unwrap();

        assert_eq!(result.delivery, taka(delivery), "items {items}");
        assert_eq!(result.total, taka(items + delivery));
    }
}

#[test]
fn zero_as_the_free_delivery_amount_means_never_free() {
    let result = totals(
        &[line(taka(100_000), 1)],
        Some(Zone::OutsideDhaka),
        charges(0),
    )
    .unwrap();

    assert_eq!(result.delivery, taka(120));
}

#[test]
fn no_delivery_is_charged_before_one_is_chosen() {
    let result = totals(&[line(taka(500), 1)], None, charges(0)).unwrap();

    assert_eq!((result.delivery, result.total), (Money::ZERO, taka(500)));
}

#[test]
fn an_empty_cart_costs_nothing_not_even_delivery() {
    let result = totals(&[], Some(Zone::InsideDhaka), charges(0)).unwrap();

    assert_eq!(result.total, Money::ZERO);
    assert_eq!(result.delivery, Money::ZERO);
}

#[test]
fn the_total_is_items_less_discount_plus_delivery() {
    // the same sum the database checks (DATABASE.md, orders.total_paisa)
    assert_eq!(
        order_total(taka(1_000), taka(100), taka(60), Money::ZERO),
        Ok(taka(960))
    );
    assert_eq!(
        order_total(taka(100), taka(101), taka(60), Money::ZERO),
        Err(TotalsError::DiscountTooLarge)
    );
}

#[test]
fn refuses_a_zero_quantity_and_negative_money() {
    let inside = Some(Zone::InsideDhaka);

    assert_eq!(
        totals(&[line(taka(10), 0)], inside, charges(0)),
        Err(TotalsError::ZeroQuantity)
    );
    assert_eq!(
        totals(&[line(taka(-10), 1)], inside, charges(0)),
        Err(TotalsError::NegativeAmount)
    );
    let negative_charge = DeliveryCharges {
        inside: taka(-1),
        ..charges(0)
    };
    assert_eq!(
        totals(&[line(taka(10), 1)], inside, negative_charge),
        Err(TotalsError::NegativeAmount)
    );
    assert_eq!(
        order_total(taka(10), taka(-1), Money::ZERO, Money::ZERO),
        Err(TotalsError::NegativeAmount)
    );
}

#[test]
fn a_total_too_large_is_an_error() {
    let result = totals(
        &[line(paisa(i64::MAX), 1), line(paisa(1), 1)],
        None,
        charges(0),
    );

    assert_eq!(result, Err(TotalsError::Money(MoneyError::Overflow)));
}

#[test]
fn vat_inside_the_price_is_counted_but_not_added() {
    // ৳115 at 15% and ৳100 at 0% (exempt): ৳15 of tax inside; the customer pays the same
    let result = totals_with_tax(
        &[taxed(taka(115), 1, 1_500), taxed(taka(100), 1, 0)],
        Some(Zone::InsideDhaka),
        charges(0),
        true,
    )
    .unwrap();
    assert_eq!((result.tax, result.total), (taka(15), taka(275)));
}

#[test]
fn tax_on_top_is_added_to_the_total_line_by_line() {
    // 2 × ৳100 at 15% = ৳30, 1 × ৳99.99 at 7.5% = ৳7.50; delivery is not taxed
    let result = totals_with_tax(
        &[taxed(taka(100), 2, 1_500), taxed(paisa(9_999), 1, 750)],
        Some(Zone::OutsideDhaka),
        charges(0),
        false,
    )
    .unwrap();
    assert_eq!(result.tax, paisa(3_750));
    assert_eq!(result.total, paisa(29_999 + 12_000 + 3_750));
    assert_eq!(
        order_total(result.items, result.discount, result.delivery, result.tax),
        Ok(result.total)
    );
}

#[test]
fn a_percentage_comes_off_the_items_and_vat_inside_is_on_what_is_left() {
    // ৳115 with 15% inside, 10% off: ৳11.50 off, ৳103.50 left of which ৳13.50 is VAT
    let result = priced(
        &[taxed(taka(115), 1, 1_500)],
        Some(Zone::InsideDhaka),
        charges(0),
        true,
        Some(Off::Percent(10)),
    )
    .unwrap();
    assert_eq!(
        result.totals,
        Totals {
            items: taka(115),
            discount: paisa(1_150),
            delivery: taka(60),
            tax: paisa(1_350),
            total: paisa(16_350),
        }
    );
    assert_eq!(
        result.lines,
        [LineSums {
            total: taka(115),
            discount: paisa(1_150),
            tax: paisa(1_350)
        }]
    );
}

#[test]
fn with_vat_on_top_a_fixed_amount_is_what_the_shopper_saves() {
    // ৳30 over ৳100 (15% on top, costs ৳115) and ৳50 (exempt): ৳18.18 and ৳9.09 off the prices; VAT on ৳81.82 = ৳12.27;
    // ৳225 without the code, ৳195 with it
    let lines = [taxed(taka(100), 1, 1_500), taxed(taka(50), 1, 0)];
    let without = priced(&lines, Some(Zone::InsideDhaka), charges(0), false, None).unwrap();
    let result = priced(
        &lines,
        Some(Zone::InsideDhaka),
        charges(0),
        false,
        Some(Off::Fixed(taka(30))),
    )
    .unwrap();
    assert_eq!(without.totals.total, taka(225));
    assert_eq!(result.totals.discount, paisa(2_727));
    assert_eq!(result.totals.tax, paisa(1_227));
    assert_eq!(result.totals.total, taka(195));
    let shares: Vec<(Money, Money)> = result.lines.iter().map(|l| (l.discount, l.tax)).collect();
    assert_eq!(
        shares,
        [(paisa(1_818), paisa(1_227)), (paisa(909), Money::ZERO)]
    );
}

#[test]
fn with_vat_inside_a_fixed_amount_is_simply_taken_off() {
    let result = priced(
        &[taxed(taka(115), 1, 1_500)],
        Some(Zone::InsideDhaka),
        charges(0),
        true,
        Some(Off::Fixed(taka(30))),
    )
    .unwrap();
    assert_eq!(result.totals.discount, taka(30));
    assert_eq!(result.totals.total, taka(115 - 30 + 60));
}

#[test]
fn with_vat_on_top_a_percentage_cuts_price_and_tax_alike() {
    let lines = [taxed(taka(100), 1, 1_500)];
    let result = priced(&lines, None, charges(0), false, Some(Off::Percent(10))).unwrap();
    assert_eq!(result.totals.discount, taka(10));
    assert_eq!(result.totals.tax, paisa(1_350));
    assert_eq!(result.totals.total, paisa(10_350));
}

#[test]
fn a_discount_is_never_more_than_the_items_and_delivery_stays() {
    let result = priced(
        &[line(taka(30), 1)],
        Some(Zone::OutsideDhaka),
        charges(0),
        true,
        Some(Off::Fixed(taka(100))),
    )
    .unwrap();
    assert_eq!(result.totals.discount, taka(30));
    assert_eq!(result.totals.total, taka(120));
}

#[test]
fn free_delivery_counts_the_items_after_the_discount() {
    let with = |off| {
        priced(
            &[line(taka(520), 1)],
            Some(Zone::InsideDhaka),
            charges(500),
            true,
            off,
        )
        .unwrap()
        .totals
    };
    assert_eq!(with(None).delivery, Money::ZERO);
    // ৳520 less 10% = ৳468, under ৳500
    assert_eq!(with(Some(Off::Percent(10))).delivery, taka(60));
    assert_eq!(with(Some(Off::Fixed(taka(20)))).delivery, Money::ZERO);
}

#[test]
fn without_a_code_the_sums_are_those_without_a_discount() {
    let lines = [taxed(paisa(9_999), 3, 750), line(taka(450), 2)];
    let plain = totals_with_tax(&lines, Some(Zone::InsideDhaka), charges(0), false).unwrap();
    let none = priced(&lines, Some(Zone::InsideDhaka), charges(0), false, None).unwrap();
    assert_eq!(none.totals, plain);
    assert!(none.lines.iter().all(|l| l.discount == Money::ZERO));
}

#[test]
fn the_lines_add_up_to_the_order() {
    let lines = [
        taxed(paisa(19_950), 3, 1_500),
        taxed(paisa(3_333), 1, 750),
        line(taka(7), 7),
    ];
    for included in [true, false] {
        for off in [Off::Percent(7), Off::Percent(33), Off::Fixed(taka(101))] {
            let result = priced(
                &lines,
                Some(Zone::InsideDhaka),
                charges(0),
                included,
                Some(off),
            )
            .unwrap();
            let discount = result
                .lines
                .iter()
                .try_fold(Money::ZERO, |sum, l| sum.checked_add(l.discount))
                .unwrap();
            let tax = result
                .lines
                .iter()
                .try_fold(Money::ZERO, |sum, l| sum.checked_add(l.tax))
                .unwrap();
            assert_eq!(discount, result.totals.discount, "{off:?}");
            assert_eq!(tax, result.totals.tax, "{off:?}");
        }
    }
}
