//! Loyalty points (spec/06 L1-L11). A delivered order earns points for its phone number; the points are turned, all at
//! once, into a voucher: a discount code worth a fixed amount that can be used once.

use chrono::NaiveDate;

use crate::domain::money::{Money, MoneyError};

/// The owner's rules.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rules {
    pub on: bool,
    /// Taka spent for one point.
    pub earn_per_taka: u32,
    /// What one point is worth, in taka.
    pub point_taka: u32,
    /// Fewer points than this cannot be redeemed.
    pub min_redeem: u32,
    /// Orders placed before this Dhaka day earn nothing. `None`: every delivered order.
    pub since: Option<NaiveDate>,
}

impl Default for Rules {
    /// The old shop's numbers (spec/06 L1), switched off until the owner switches them on.
    fn default() -> Self {
        Rules {
            on: false,
            earn_per_taka: 100,
            point_taka: 1,
            min_redeem: 500,
            since: None,
        }
    }
}

pub const MOST_EARN_PER_TAKA: u32 = 100_000;
pub const MOST_POINT_TAKA: u32 = 1_000;
pub const MOST_MIN_REDEEM: u32 = 1_000_000;
/// A change by hand of more than this many points is refused.
pub const MOST_ADJUST: i64 = 1_000_000;

/// What an order counts for: its products after the discount, VAT in, delivery out (spec/06 L2). With tax inside the
/// prices the products already hold it; with tax on top it is added.
pub fn spend(
    items: Money,
    discount: Money,
    tax: Money,
    tax_included: bool,
) -> Result<Money, MoneyError> {
    let after = items.checked_sub(discount)?;
    let with_tax = if tax_included {
        after
    } else {
        after.checked_add(tax)?
    };
    Ok(with_tax.max(Money::ZERO))
}

/// One point for every whole `earn_per_taka` taka spent, rounded down (spec/06 L3).
pub fn points_for(spend: Money, earn_per_taka: u32) -> i64 {
    let per_point = i64::from(earn_per_taka).checked_mul(100);
    match per_point {
        Some(per_point) if per_point > 0 && spend > Money::ZERO => {
            spend.paisa().checked_div(per_point).unwrap_or(0)
        }
        _ => 0,
    }
}

/// What a balance is worth as a voucher, or `None` under the minimum (spec/06 L4).
pub fn voucher_value(balance: i64, rules: &Rules) -> Option<Money> {
    if balance <= 0 || balance < i64::from(rules.min_redeem) {
        return None;
    }
    balance
        .checked_mul(i64::from(rules.point_taka))
        .and_then(|taka| Money::from_taka(taka).ok())
        .filter(|value| *value > Money::ZERO)
}

/// Why points cannot be spent on a till sale.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TillPoints {
    /// The programme is switched off.
    Off,
    /// Asked for none, or fewer than none.
    Nothing,
    /// The number holds fewer points than the programme starts at.
    UnderMinimum { min: u32, balance: i64 },
    /// More than the number holds.
    TooMany { had: i64 },
    /// Worth more than the sale; `most` points would cover it.
    MoreThanSale { most: i64 },
}

/// What `points` take off a till sale that comes to `payable` (spec/06 L4, L6), checked against the phone's
/// `balance`. Unlike a voucher, a till sale may spend part of a balance: never more than the sale, so no point is
/// lost. The balance must have reached the minimum.
pub fn till_value(
    points: i64,
    balance: i64,
    rules: &Rules,
    payable: Money,
) -> Result<Money, TillPoints> {
    if !rules.on {
        return Err(TillPoints::Off);
    }
    if points <= 0 {
        return Err(TillPoints::Nothing);
    }
    if balance < i64::from(rules.min_redeem) {
        return Err(TillPoints::UnderMinimum {
            min: rules.min_redeem,
            balance,
        });
    }
    if points > balance {
        return Err(TillPoints::TooMany { had: balance });
    }
    let per_point = i64::from(rules.point_taka)
        .checked_mul(100)
        .filter(|p| *p > 0);
    let most = per_point
        .and_then(|per| payable.paisa().checked_div(per))
        .unwrap_or(0)
        .min(balance);
    let value = points
        .checked_mul(i64::from(rules.point_taka))
        .and_then(|taka| Money::from_taka(taka).ok())
        .filter(|value| *value > Money::ZERO && *value <= payable);
    value.ok_or(TillPoints::MoreThanSale { most })
}

/// Letters and digits that cannot be read as one another (no I, L, O, 0, 1).
const CODE_LETTERS: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
pub const CODE_PREFIX: &str = "KCL-";

/// A voucher code from six random bytes: `KCL-` and six letters or digits.
pub fn voucher_code(random: [u8; 6]) -> String {
    let mut code = String::from(CODE_PREFIX);
    for byte in random {
        let place = usize::from(byte)
            .checked_rem(CODE_LETTERS.len())
            .unwrap_or(0);
        if let Some(letter) = CODE_LETTERS.get(place) {
            code.push(char::from(*letter));
        }
    }
    code
}

/// `On · ৳100 = 1 point · 1 point = ৳1 · from 500 points`, for History.
pub fn words(rules: &Rules) -> String {
    let since = rules
        .since
        .map_or_else(String::new, |day| format!(" · orders from {day}"));
    format!(
        "{} · ৳{} = 1 point · 1 point = ৳{} · from {} points{since}",
        if rules.on { "On" } else { "Off" },
        rules.earn_per_taka,
        rules.point_taka,
        rules.min_redeem
    )
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn taka(n: i64) -> Money {
        Money::from_taka(n).unwrap()
    }

    #[test]
    fn the_spend_is_the_products_after_the_discount_with_vat() {
        // ৳5,100 of products, no delivery counted: 51 points, not 44 (spec/06 8.12)
        assert_eq!(
            spend(taka(5_100), Money::ZERO, taka(665), true),
            Ok(taka(5_100))
        );
        assert_eq!(
            spend(taka(1_000), taka(100), taka(135), false),
            Ok(taka(1_035))
        );
        assert_eq!(
            spend(taka(100), taka(100), Money::ZERO, true),
            Ok(Money::ZERO)
        );
    }

    #[test]
    fn a_point_per_whole_step_rounded_down() {
        assert_eq!(points_for(taka(5_100), 100), 51);
        assert_eq!(points_for(Money::from_paisa(9_999), 100), 0);
        assert_eq!(points_for(Money::from_paisa(10_000), 100), 1);
        assert_eq!(points_for(taka(250), 1), 250);
        assert_eq!(points_for(taka(250), 0), 0);
        assert_eq!(points_for(Money::from_paisa(-500), 1), 0);
    }

    #[test]
    fn a_voucher_starts_at_the_minimum_and_scales_with_the_point_worth() {
        let rules = Rules {
            min_redeem: 500,
            point_taka: 1,
            ..Rules::default()
        };
        assert_eq!(voucher_value(499, &rules), None);
        assert_eq!(voucher_value(500, &rules), Some(taka(500)));
        let richer = Rules {
            point_taka: 2,
            ..rules
        };
        assert_eq!(voucher_value(600, &richer), Some(taka(1_200)));
        let any = Rules {
            min_redeem: 0,
            ..rules
        };
        assert_eq!(voucher_value(0, &any), None);
        assert_eq!(voucher_value(3, &any), Some(taka(3)));
    }

    #[test]
    fn points_at_the_till_are_checked_against_the_balance_and_the_sale() {
        let rules = Rules {
            on: true,
            point_taka: 2,
            min_redeem: 500,
            ..Rules::default()
        };
        // 600 points of ৳2 off a ৳2,000 sale
        assert_eq!(till_value(600, 600, &rules, taka(2_000)), Ok(taka(1_200)));
        // part of a balance
        assert_eq!(till_value(100, 600, &rules, taka(2_000)), Ok(taka(200)));
        assert_eq!(
            till_value(601, 600, &rules, taka(2_000)),
            Err(TillPoints::TooMany { had: 600 })
        );
        assert_eq!(
            till_value(100, 499, &rules, taka(2_000)),
            Err(TillPoints::UnderMinimum {
                min: 500,
                balance: 499
            })
        );
        // a ৳1,001 sale takes at most 500 points of ৳2
        assert_eq!(
            till_value(600, 600, &rules, taka(1_001)),
            Err(TillPoints::MoreThanSale { most: 500 })
        );
        assert_eq!(till_value(500, 600, &rules, taka(1_001)), Ok(taka(1_000)));
        assert_eq!(
            till_value(0, 600, &rules, taka(2_000)),
            Err(TillPoints::Nothing)
        );
        let off = Rules { on: false, ..rules };
        assert_eq!(
            till_value(600, 600, &off, taka(2_000)),
            Err(TillPoints::Off)
        );
    }

    #[test]
    fn a_voucher_code_has_the_prefix_and_six_clear_letters() {
        let code = voucher_code([0, 1, 30, 31, 255, 100]);
        assert_eq!(code, "KCL-AB9AHH");
        assert!(code.chars().skip(4).all(|c| !"IL0O1".contains(c)));
        assert_eq!(code.chars().count(), 10);
    }

    #[test]
    fn the_rules_read_as_people_say_them() {
        let rules = Rules {
            on: true,
            since: NaiveDate::from_ymd_opt(2026, 12, 1),
            ..Rules::default()
        };
        assert_eq!(
            words(&rules),
            "On · ৳100 = 1 point · 1 point = ৳1 · from 500 points · orders from 2026-12-01"
        );
    }
}
