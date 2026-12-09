//! Automatic sales (spec/04 4.8): a percentage or an amount off the regular price of the whole shop, of the products
//! in a category or of chosen products, while the sale is on and inside its dates. The price is worked out each time it
//! is read, from the variant's price as it is now, never copied. Where several sales cover a product, the lowest price
//! wins (spec/04 4.8.11). A discount code then comes off what is left, and tax is worked out on that
//! (`totals::priced`).

use chrono::{DateTime, Utc};

use crate::domain::discount::Off;
use crate::domain::money::{Money, MoneyError};

/// More than this percentage is refused, like a discount code.
pub const MOST_PERCENT: u32 = 90;
pub const LONGEST_NAME: usize = 80;

/// The lowest price a sale can bring anything to: ৳1 (spec/04 4.8.5).
const LOWEST_PAISA: i64 = 100;
const PAISA_PER_TAKA: i64 = 100;

/// What a product costs during a sale, or `None` when the sale does not make it cheaper (the old system left such a
/// product out of the sale).
/// - a percentage: the regular price less the percentage, rounded to the whole taka (half a taka goes up);
/// - an amount: the regular price less the amount;
/// - never below ৳1, never above the regular price.
pub fn sale_price(regular: Money, off: Off) -> Result<Option<Money>, MoneyError> {
    if regular <= Money::ZERO {
        return Ok(None);
    }
    let raw = match off {
        Off::Percent(percent) => {
            let keep = 100_u32.saturating_sub(percent.min(100));
            // in whole taka: price × keep ÷ 100, and ÷ 100 again from paisa to taka, rounded once
            let taka = regular.rounded_share(i64::from(keep), 10_000)?;
            Money::from_taka(taka.paisa())?
        }
        Off::Fixed(amount) => regular.checked_sub(amount.max(Money::ZERO))?,
    };
    let price = raw.max(Money::from_paisa(LOWEST_PAISA)).min(regular);
    Ok((price < regular).then_some(price))
}

/// The lowest price among the sales that cover a product, and which sale gave it. With two sales at the same price, the
/// first one given wins. `None` when no sale makes it cheaper.
pub fn best<Id: Copy>(
    regular: Money,
    sales: impl IntoIterator<Item = (Id, Off)>,
) -> Result<Option<(Id, Money)>, MoneyError> {
    let mut found: Option<(Id, Money)> = None;
    for (id, off) in sales {
        if let Some(price) = sale_price(regular, off)?
            && found.is_none_or(|(_, lowest)| price < lowest)
        {
            found = Some((id, price));
        }
    }
    Ok(found)
}

/// Where a sale stands now (spec/04 4.8.10).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// Switched off by the owner.
    Off,
    /// On, but its start is still to come.
    Scheduled,
    /// Customers get the sale price now.
    Live,
    /// Its end has passed.
    Ended,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Off => "off",
            Status::Scheduled => "scheduled",
            Status::Live => "live",
            Status::Ended => "ended",
        }
    }
}

/// A sale is live from `starts` (included) until `ends` (not included). No start: from now; no end: never ends.
pub fn status(
    on: bool,
    starts: Option<DateTime<Utc>>,
    ends: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Status {
    if !on {
        Status::Off
    } else if ends.is_some_and(|ends| ends <= now) {
        Status::Ended
    } else if starts.is_some_and(|starts| starts > now) {
        Status::Scheduled
    } else {
        Status::Live
    }
}

/// Whole taka, as the screen and History show the amount of a fixed sale.
pub fn whole_taka(amount: Money) -> bool {
    amount.paisa().checked_rem(PAISA_PER_TAKA) == Some(0)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use chrono::TimeZone;

    use super::*;

    fn taka(n: i64) -> Money {
        Money::from_taka(n).unwrap()
    }

    #[test]
    fn a_percentage_comes_off_and_is_rounded_to_the_taka() {
        // 10% off ৳399 = ৳359.10 → ৳359
        assert_eq!(sale_price(taka(399), Off::Percent(10)), Ok(Some(taka(359))));
        // 15% off ৳250 = ৳212.50 → ৳213 (half goes up)
        assert_eq!(sale_price(taka(250), Off::Percent(15)), Ok(Some(taka(213))));
        // 25% off ৳99.50 = ৳74.625 → ৳75
        assert_eq!(
            sale_price(Money::from_paisa(9_950), Off::Percent(25)),
            Ok(Some(taka(75)))
        );
    }

    #[test]
    fn an_amount_comes_off_but_never_below_one_taka() {
        assert_eq!(
            sale_price(taka(500), Off::Fixed(taka(50))),
            Ok(Some(taka(450)))
        );
        assert_eq!(
            sale_price(taka(30), Off::Fixed(taka(50))),
            Ok(Some(taka(1)))
        );
        // paisa in the regular price stay
        assert_eq!(
            sale_price(Money::from_paisa(10_050), Off::Fixed(taka(10))),
            Ok(Some(Money::from_paisa(9_050)))
        );
    }

    #[test]
    fn a_sale_that_does_not_make_it_cheaper_gives_no_sale_price() {
        // 1% off ৳20 = ৳19.80 → ৳20: no cheaper
        assert_eq!(sale_price(taka(20), Off::Percent(1)), Ok(None));
        // already at ৳1
        assert_eq!(sale_price(taka(1), Off::Fixed(taka(5))), Ok(None));
        assert_eq!(sale_price(Money::ZERO, Off::Percent(50)), Ok(None));
        // 2% off ৳1 rounds back to ৳1
        assert_eq!(sale_price(taka(1), Off::Percent(2)), Ok(None));
    }

    #[test]
    fn overlapping_sales_give_the_lowest_price() {
        let sales = [
            ("ten", Off::Percent(10)),
            ("fifty", Off::Fixed(taka(50))),
            ("five", Off::Percent(5)),
        ];
        // ৳400: 10% → ৳360, ৳50 → ৳350, 5% → ৳380
        assert_eq!(best(taka(400), sales), Ok(Some(("fifty", taka(350)))));
        // ৳1000: 10% → ৳900, ৳50 → ৳950
        assert_eq!(best(taka(1_000), sales), Ok(Some(("ten", taka(900)))));
        // the same price: the first
        assert_eq!(
            best(
                taka(100),
                [("a", Off::Fixed(taka(10))), ("b", Off::Percent(10))]
            ),
            Ok(Some(("a", taka(90))))
        );
        assert_eq!(best::<&str>(taka(100), []), Ok(None));
        assert_eq!(best(taka(20), [("x", Off::Percent(1))]), Ok(None));
    }

    #[test]
    fn the_status_follows_the_switch_and_the_dates() {
        let at = |day: u32| Utc.with_ymd_and_hms(2026, 12, day, 6, 0, 0).unwrap();
        let now = at(10);
        assert_eq!(status(true, None, None, now), Status::Live);
        assert_eq!(status(false, None, None, now), Status::Off);
        assert_eq!(status(false, Some(at(1)), Some(at(2)), now), Status::Off);
        assert_eq!(status(true, Some(at(11)), None, now), Status::Scheduled);
        assert_eq!(status(true, None, Some(at(9)), now), Status::Ended);
        // the end itself is no longer in the sale, the start is
        assert_eq!(status(true, None, Some(now), now), Status::Ended);
        assert_eq!(status(true, Some(now), Some(at(11)), now), Status::Live);
        assert_eq!(Status::Scheduled.as_str(), "scheduled");
    }

    #[test]
    fn whole_taka_amounts() {
        assert!(whole_taka(taka(50)));
        assert!(!whole_taka(Money::from_paisa(5_050)));
    }
}
