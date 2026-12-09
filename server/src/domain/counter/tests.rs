#![allow(clippy::unwrap_used, clippy::arithmetic_side_effects)]

use super::*;

fn taka(n: i64) -> Money {
    Money::from_taka(n).unwrap()
}

fn line(price: i64, quantity: u32, rate: u32, off: i64) -> SaleLine {
    SaleLine {
        unit_price: taka(price),
        quantity,
        tax_rate: rate,
        off: taka(off),
    }
}

#[test]
fn a_plain_sale_is_price_times_quantity() {
    let sale = price(&[line(100, 2, 0, 0), line(50, 1, 0, 0)], Money::ZERO, true).unwrap();
    assert_eq!(sale.items, taka(250));
    assert_eq!(sale.discount, Money::ZERO);
    assert_eq!(sale.total, taka(250));
    assert_eq!(sale.saving, Money::ZERO);
}

#[test]
fn the_bill_discount_is_shared_by_value_and_adds_up_exactly() {
    let sale = price(&[line(100, 1, 0, 0), line(200, 1, 0, 0)], taka(10), true).unwrap();
    assert_eq!(sale.lines[0].discount, Money::from_paisa(333));
    assert_eq!(sale.lines[1].discount, Money::from_paisa(667));
    assert_eq!(sale.discount, taka(10));
    assert_eq!(sale.total, taka(290));
}

#[test]
fn a_line_discount_comes_first_then_the_bill_is_shared_over_what_is_left() {
    let sale = price(&[line(100, 1, 0, 50), line(50, 1, 0, 0)], taka(10), true).unwrap();
    // ৳50 and ৳50 left: the ৳10 splits evenly
    assert_eq!(sale.lines[0].discount, taka(55));
    assert_eq!(sale.lines[1].discount, taka(5));
    assert_eq!(sale.saving, taka(60));
    assert_eq!(sale.total, taka(90));
}

#[test]
fn with_tax_inside_the_prices_the_discount_is_inside_the_tax() {
    // ৳115 at 15%, ৳15 off: pays ৳100, of which ৳13.04 is tax
    let sale = price(&[line(115, 1, 1_500, 0)], taka(15), true).unwrap();
    assert_eq!(sale.total, taka(100));
    assert_eq!(sale.tax, Money::from_paisa(1_304));
}

#[test]
fn with_tax_on_top_the_customer_saves_exactly_the_discount() {
    // ৳100 + 15% = ৳115; ৳15 off must make it ৳100, not ৳97.75 (spec/03 §8 item 13)
    let sale = price(&[line(100, 1, 1_500, 0)], taka(15), false).unwrap();
    assert_eq!(sale.total, taka(100));
    assert_eq!(sale.saving, taka(15));
    let lined = price(&[line(100, 1, 1_500, 15)], Money::ZERO, false).unwrap();
    assert_eq!(lined.total, taka(100));
}

#[test]
fn a_discount_bigger_than_its_line_or_the_sale_is_refused() {
    assert_eq!(
        price(&[line(100, 1, 0, 101)], Money::ZERO, true),
        Err(CounterError::LineOffTooLarge)
    );
    assert_eq!(
        price(&[line(100, 1, 0, 0)], taka(101), true),
        Err(CounterError::OffTooLarge)
    );
    // all of it is allowed
    assert_eq!(
        price(&[line(100, 1, 0, 0)], taka(100), true).unwrap().total,
        Money::ZERO
    );
    assert_eq!(
        price(&[line(100, 1, 0, 0)], Money::from_paisa(50), true),
        Err(CounterError::NotWholeTaka)
    );
}

#[test]
fn the_cashier_limit_is_whole_taka_rounded_down() {
    assert_eq!(most_off(taka(999), 10).unwrap(), taka(99));
    assert_eq!(most_off(taka(1_000), 10).unwrap(), taka(100));
    assert_eq!(most_off(taka(1_000), 0).unwrap(), Money::ZERO);
    assert_eq!(most_off(taka(1_000), 250).unwrap(), taka(1_000));
}

#[test]
fn a_second_method_takes_its_part_and_the_first_the_rest() {
    let parts = split(taka(180), Method::Cash, Some((Method::Bkash, taka(50)))).unwrap();
    assert_eq!((parts.cash, parts.bkash), (taka(130), taka(50)));
    // the same method twice is one part
    let one = split(taka(180), Method::Cash, Some((Method::Cash, taka(50)))).unwrap();
    assert_eq!(one.cash, taka(180));
    // never more than the total
    let capped = split(taka(180), Method::Cash, Some((Method::Due, taka(500)))).unwrap();
    assert_eq!((capped.cash, capped.due), (Money::ZERO, taka(180)));
    assert_eq!(capped.used(), vec![(Method::Due, taka(180))]);
    let credit = split(taka(400), Method::Due, None).unwrap();
    assert_eq!(credit.due, taka(400));
}

#[test]
fn a_bkash_id_is_8_to_12_letters_and_digits() {
    assert_eq!(bkash_trx(" ab12cd34ef "), Some("AB12CD34EF".to_owned()));
    assert_eq!(bkash_trx("AB12CD3"), None);
    assert_eq!(bkash_trx("AB12CD34EF123"), None);
    assert_eq!(bkash_trx("AB12-CD34"), None);
}

#[test]
fn a_receipt_number_is_read_in_its_usual_spellings() {
    assert_eq!(receipt_number("KC-209"), Some(209));
    assert_eq!(receipt_number("kc209"), Some(209));
    assert_eq!(receipt_number("#581"), Some(581));
    assert_eq!(receipt_number("581"), Some(581));
    assert_eq!(receipt_number("KC-0"), None);
    assert_eq!(receipt_number("ORD12"), None);
    assert_eq!(receipt_number("1234567890"), None);
}

#[test]
fn partial_returns_add_up_to_exactly_what_was_paid() {
    // a line of 3 that came to ৳100 after its discount
    let paid = taka(100);
    let (first, _) = line_refund(paid, Money::ZERO, 1, 3).unwrap();
    assert_eq!(first, Money::from_paisa(3_333));
    let left = paid.checked_sub(first).unwrap();
    let (second, _) = line_refund(left, Money::ZERO, 1, 2).unwrap();
    assert_eq!(second, Money::from_paisa(3_334));
    let left = left.checked_sub(second).unwrap();
    let (last, _) = line_refund(left, Money::ZERO, 1, 1).unwrap();
    assert_eq!(last, Money::from_paisa(3_333));
    assert_eq!(line_refund(paid, Money::ZERO, 0, 3).unwrap().0, Money::ZERO);
}

#[test]
fn what_a_line_cost_counts_the_tax_only_when_it_was_added() {
    let money = LineMoney {
        total: taka(100),
        discount: taka(10),
        tax: taka(9),
    };
    assert_eq!(line_paid(money, true).unwrap(), taka(90));
    assert_eq!(line_paid(money, false).unwrap(), taka(99));
}

#[test]
fn what_is_owed_never_goes_below_nothing() {
    assert_eq!(
        due_left(taka(400), taka(150), taka(100)).unwrap(),
        taka(150)
    );
    assert_eq!(
        due_left(taka(400), taka(400), taka(100)).unwrap(),
        Money::ZERO
    );
}

#[test]
fn the_drawer_is_whole_taka() {
    assert_eq!(
        drawer(taka(500), Money::from_paisa(54_405), taka(150), taka(100)).unwrap(),
        taka(1_094)
    );
    assert_eq!(
        drawer(Money::ZERO, Money::from_paisa(50), Money::ZERO, Money::ZERO).unwrap(),
        taka(1)
    );
}

#[test]
fn a_search_in_the_earlier_sales_is_a_receipt_a_mobile_number_or_a_name() {
    use SalesSearch::{Name, Phone, Receipt};
    for (typed, looked) in [
        ("KC-12", Receipt(12)),
        ("kc12", Receipt(12)),
        ("#12", Receipt(12)),
        (" 12 ", Receipt(12)),
        ("১২", Receipt(12)),
        ("123456", Receipt(123_456)),
        ("1712000345", Phone("1712000345".into())),
        ("01712000345", Phone("01712000345".into())),
        ("+88 01712-000345", Phone("01712000345".into())),
        ("০১৭১২০০০৩৪৫", Phone("01712000345".into())),
        ("2000345", Phone("2000345".into())),
        (" Rahima ", Name("Rahima".into())),
        ("%", Name("%".into())),
    ] {
        assert_eq!(sales_search(typed), Some(looked), "{typed}");
    }
    assert_eq!(sales_search("   "), None);
}

#[test]
fn the_tills_screen_is_one_of_three_and_tiles_when_nothing_is_chosen() {
    for layout in TillLayout::ALL {
        assert_eq!(TillLayout::parse(layout.as_str()), Some(layout));
    }
    assert_eq!(TillLayout::default(), TillLayout::Tiles);
    assert_eq!(TillLayout::parse("grid"), None);
    assert_eq!(TillLayout::parse("Tiles"), None);
}
