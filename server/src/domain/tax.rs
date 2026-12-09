//! VAT, GST or sales tax (spec/04 4.10). A rate is kept in hundredths of a percent: 15% is 1500, 7.5% is 750.

use crate::domain::money::{Money, MoneyError};

/// Fifty percent: more is refused.
pub const HIGHEST_RATE: u32 = 5_000;
const WHOLE: u32 = 10_000;

/// The tax in a line that costs `total`. Inside the price: the part of the total that is tax (৳115 at 15% holds ৳15).
/// On top: what is added (৳100 at 15% adds ৳15). Rounded to the paisa, once per line.
pub fn line_tax(total: Money, rate: u32, included: bool) -> Result<Money, MoneyError> {
    if rate == 0 {
        return Ok(Money::ZERO);
    }
    let denominator = if included {
        WHOLE.checked_add(rate).ok_or(MoneyError::Overflow)?
    } else {
        WHOLE
    };
    total.rounded_share(i64::from(rate), i64::from(denominator))
}

/// The rate a product is charged: nothing while the shop charges no tax; else its own rate, or the shop's.
pub fn rate_for(shop_on: bool, shop_rate: u32, own: Option<u32>) -> u32 {
    if shop_on { own.unwrap_or(shop_rate) } else { 0 }
}

/// What is owed to the tax office for a month: collected from customers less what was paid on purchases.
/// `(to pay, credit carried forward)`; one of them is zero.
pub fn due(collected: Money, paid: Money) -> Result<(Money, Money), MoneyError> {
    let net = collected.checked_sub(paid)?;
    Ok(if net.is_negative() {
        (Money::ZERO, Money::ZERO.checked_sub(net)?)
    } else {
        (net, Money::ZERO)
    })
}

/// `1500` → `"15"`, `750` → `"7.5"`, `1234` → `"12.34"`: the rate as a person writes it.
pub fn rate_text(rate: u32) -> String {
    let whole = rate.checked_div(100).unwrap_or_default();
    let part = rate.checked_rem(100).unwrap_or_default();
    match part {
        0 => whole.to_string(),
        p if p.checked_rem(10) == Some(0) => {
            format!("{whole}.{}", p.checked_div(10).unwrap_or_default())
        }
        p => format!("{whole}.{p:02}"),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn taka(n: i64) -> Money {
        Money::from_taka(n).unwrap()
    }

    #[test]
    fn inside_the_price_the_tax_is_the_part_of_it() {
        // ৳115 at 15% holds ৳15
        assert_eq!(line_tax(taka(115), 1_500, true), Ok(taka(15)));
        // ৳100 at 15%: 13.0434… rounds to ৳13.04
        assert_eq!(
            line_tax(taka(100), 1_500, true),
            Ok(Money::from_paisa(1_304))
        );
    }

    #[test]
    fn on_top_the_tax_is_added() {
        assert_eq!(line_tax(taka(100), 1_500, false), Ok(taka(15)));
        // 7.5% of ৳99.99 = 7.49925 → ৳7.50
        assert_eq!(
            line_tax(Money::from_paisa(9_999), 750, false),
            Ok(Money::from_paisa(750))
        );
    }

    #[test]
    fn no_rate_no_tax() {
        assert_eq!(line_tax(taka(500), 0, true), Ok(Money::ZERO));
        assert_eq!(line_tax(taka(500), 0, false), Ok(Money::ZERO));
    }

    #[test]
    fn a_product_rate_counts_only_while_the_shop_charges_tax() {
        assert_eq!(rate_for(true, 1_500, None), 1_500);
        assert_eq!(rate_for(true, 1_500, Some(0)), 0);
        assert_eq!(rate_for(true, 1_500, Some(500)), 500);
        assert_eq!(rate_for(false, 1_500, Some(500)), 0);
    }

    #[test]
    fn what_is_due_is_never_both_to_pay_and_credit() {
        assert_eq!(due(taka(150), taka(40)), Ok((taka(110), Money::ZERO)));
        assert_eq!(due(taka(40), taka(150)), Ok((Money::ZERO, taka(110))));
        assert_eq!(due(taka(40), taka(40)), Ok((Money::ZERO, Money::ZERO)));
    }

    #[test]
    fn a_rate_reads_as_people_write_it() {
        assert_eq!(rate_text(1_500), "15");
        assert_eq!(rate_text(750), "7.5");
        assert_eq!(rate_text(1_234), "12.34");
        assert_eq!(rate_text(5), "0.05");
        assert_eq!(rate_text(0), "0");
    }
}
