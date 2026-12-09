use super::{Books, total};
use crate::domain::money::{Money, MoneyError};

fn paisa(amount: i64) -> Money {
    Money::from_paisa(amount)
}

fn day(costed: i64, cost: i64, expenses: i64, written_off: i64) -> Books {
    Books {
        orders: 1,
        sales: paisa(costed),
        costed_sales: paisa(costed),
        cost: paisa(cost),
        expenses: paisa(expenses),
        written_off: paisa(written_off),
        ..Books::default()
    }
}

#[test]
fn profit_after_all_costs_takes_off_running_costs_and_goods_thrown_away() {
    let books = day(100_000, 60_000, 15_000, 5_050);
    assert_eq!(books.gross_profit().unwrap(), paisa(40_000));
    assert_eq!(books.net_profit().unwrap(), paisa(19_950));
}

#[test]
fn a_loss_is_a_negative_amount() {
    let books = day(10_000, 8_000, 50_000, 0);
    assert_eq!(books.net_profit().unwrap(), paisa(-48_000));
}

#[test]
fn the_month_is_the_sum_of_its_days_to_the_paisa() {
    let days = [
        day(100_005, 60_000, 0, 0),
        day(0, 0, 20_000, 0),
        day(50_000, 49_999, 0, 1),
    ];
    let month = total(&days).unwrap();
    assert_eq!(month.orders, 3);
    assert_eq!(month.costed_sales, paisa(150_005));
    assert_eq!(month.cost, paisa(109_999));
    assert_eq!(
        month.net_profit().unwrap(),
        paisa(150_005 - 109_999 - 20_000 - 1)
    );
    let per_day: i64 = days.iter().map(|d| d.net_profit().unwrap().paisa()).sum();
    assert_eq!(month.net_profit().unwrap().paisa(), per_day);
}

#[test]
fn vat_and_supplier_dues_come_from_the_same_books() {
    let books = Books {
        vat_collected: paisa(15_000),
        vat_paid: paisa(20_000),
        purchases: paisa(500_000),
        purchases_paid: paisa(300_000),
        ..Books::default()
    };
    assert_eq!(books.vat_due().unwrap(), (Money::ZERO, paisa(5_000)));
    assert_eq!(books.purchases_owed().unwrap(), paisa(200_000));
}

#[test]
fn an_empty_day_is_empty_and_overflow_is_an_error() {
    assert!(Books::default().is_empty());
    assert!(!day(1, 0, 0, 0).is_empty());
    let huge = Books {
        sales: paisa(i64::MAX),
        ..Books::default()
    };
    assert_eq!(huge.plus(huge), Err(MoneyError::Overflow));
}

#[test]
fn counter_sales_are_added_up_beside_the_websites_orders() {
    let counter = |count: i64, amount: i64| Books {
        counter_sales: count,
        counter: paisa(amount),
        sales: paisa(amount),
        ..Books::default()
    };
    let month = total(&[counter(2, 70_000), day(100_000, 0, 0, 0), counter(1, 5)]).unwrap();
    assert_eq!(month.counter_sales, 3);
    assert_eq!(month.counter, paisa(70_005));
    assert_eq!(month.orders, 1);
    assert_eq!(month.sales, paisa(170_005));
    // a day with only a counter sale, all of it brought back, still happened
    assert!(!counter(1, 0).is_empty());
}
