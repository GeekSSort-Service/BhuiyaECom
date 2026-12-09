//! Discount codes (spec/04 4.9 and 7.7). A code takes a percentage or a fixed amount off the items (never the delivery),
//! never more than the items cost. The discount is spread over the lines in proportion to what each costs, and each
//! line's tax is worked out on what is left of it (see `totals::priced`).

use crate::domain::money::{Money, MoneyError};
use crate::domain::tax;

/// More than this percentage is refused (the old screen allowed up to 90).
pub const MOST_PERCENT: u32 = 90;
pub const SHORTEST_CODE: usize = 3;
pub const LONGEST_CODE: usize = 30;

/// What a code takes off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Off {
    /// Whole percent, 1 to 90.
    Percent(u32),
    /// Whole taka, kept as paisa.
    Fixed(Money),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum CodeError {
    #[error("The code needs at least 3 letters or numbers")]
    TooShort,
    #[error("A code is at most 30 letters or numbers")]
    TooLong,
}

/// The code as it is kept: capitals, digits and `-` only, so `" summer 10 off! "` is `SUMMER10OFF`.
pub fn clean(typed: &str) -> Result<String, CodeError> {
    let code: String = typed
        .trim()
        .to_uppercase()
        .chars()
        .filter(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == '-')
        .collect();
    match code.chars().count() {
        n if n < SHORTEST_CODE => Err(CodeError::TooShort),
        n if n > LONGEST_CODE => Err(CodeError::TooLong),
        _ => Ok(code),
    }
}

/// The code a shopper typed, as it is looked up: trimmed and in capitals. Nothing else is removed, so that a code
/// with other marks simply is not found.
pub fn typed(code: &str) -> String {
    code.trim().to_uppercase()
}

/// What `off` takes from items costing `items` in all: never more than that, never less than nothing.
pub fn amount(off: Off, items: Money) -> Result<Money, MoneyError> {
    if items <= Money::ZERO {
        return Ok(Money::ZERO);
    }
    let wanted = match off {
        Off::Percent(percent) => items.rounded_share(i64::from(percent.min(100)), 100)?,
        Off::Fixed(amount) => amount.max(Money::ZERO),
    };
    Ok(wanted.min(items))
}

/// `discount` shared over lines costing `lines`, in proportion to each line, rounded to the paisa. The shares add up
/// to exactly the discount (cut to what the lines cost), and no share is more than its line.
pub fn spread(discount: Money, lines: &[Money]) -> Result<Vec<Money>, MoneyError> {
    let mut whole = Money::ZERO;
    for line in lines {
        whole = whole.checked_add((*line).max(Money::ZERO))?;
    }
    let give = discount.max(Money::ZERO).min(whole);
    if give == Money::ZERO {
        return Ok(vec![Money::ZERO; lines.len()]);
    }

    let mut shares = Vec::with_capacity(lines.len());
    let mut left = give;
    let last = lines.len().saturating_sub(1);
    for (place, line) in lines.iter().enumerate() {
        let line = (*line).max(Money::ZERO);
        // the last line takes what is left, like the till's spread (spec/03 R-D4)
        let share = if place == last {
            left
        } else {
            give.rounded_share(line.paisa(), whole.paisa())?
        }
        .min(line)
        .min(left);
        left = left.checked_sub(share)?;
        shares.push(share);
    }
    // rounding can leave a few paisa: they go to the first lines that still have room
    for (share, line) in shares.iter_mut().zip(lines) {
        if left == Money::ZERO {
            break;
        }
        let room = (*line).max(Money::ZERO).checked_sub(*share)?;
        let more = room.min(left);
        *share = share.checked_add(more)?;
        left = left.checked_sub(more)?;
    }
    Ok(shares)
}

/// A fixed amount when tax is added on top of the prices (spec/04 4.9.2: "৳100 off takes ৳100 off the shown price, not
/// ৳100 + VAT"): the shopper saves exactly `amount` (or everything, when the lines cost less), never more.
/// `lines` are (price × quantity, tax rate in hundredths of a percent). The amount is shared in proportion to what each
/// line costs the shopper (price + its tax); each share is turned into a discount before tax
/// (`share × 10000 ÷ (10000 + rate)`), and the line's tax is then charged on what is left. Rounding can leave a paisa;
/// each line is set so that its saving is exact where a paisa allows, and what one line could not take is carried to
/// the next. Returns each line's discount before tax.
pub fn spread_tax_on_top(amount: Money, lines: &[(Money, u32)]) -> Result<Vec<Money>, MoneyError> {
    let mut gross = Vec::with_capacity(lines.len());
    let mut before = Vec::with_capacity(lines.len());
    for (total, rate) in lines {
        let total = (*total).max(Money::ZERO);
        let line_tax = tax::line_tax(total, *rate, false)?;
        before.push(line_tax);
        gross.push(total.checked_add(line_tax)?);
    }
    let shares = spread(amount, &gross)?;

    let mut discounts = Vec::with_capacity(lines.len());
    let mut carried = Money::ZERO;
    for (((total, rate), share), tax_before) in lines.iter().zip(shares).zip(before) {
        let total = (*total).max(Money::ZERO);
        let target = share.checked_add(carried)?;
        let denominator = i64::from(10_000_u32.checked_add(*rate).ok_or(MoneyError::Overflow)?);
        let guess = target.rounded_share(10_000, denominator)?;
        // the saving of a discount `d` on this line: `d` and the tax no longer charged on it
        let saving = |d: Money| -> Result<Money, MoneyError> {
            let left = tax::line_tax(total.checked_sub(d)?, *rate, false)?;
            d.checked_add(tax_before.checked_sub(left)?)
        };
        let mut best = (Money::ZERO, Money::ZERO);
        for step in -3_i64..=3 {
            let d = guess.checked_add(Money::from_paisa(step))?;
            if d < Money::ZERO || d > total {
                continue;
            }
            let saved = saving(d)?;
            if saved <= target && saved >= best.1 {
                best = (d, saved);
            }
        }
        carried = target.checked_sub(best.1)?;
        discounts.push(best.0);
    }
    Ok(discounts)
}

/// "More options" (spec/08 §2.7): the items of the order (before delivery and the discount) must come to at least
/// `minimum`. No minimum: any order.
pub fn meets_minimum(minimum: Option<Money>, items: Money) -> bool {
    minimum.is_none_or(|minimum| items >= minimum)
}

/// How many uses a code has had, for a new limit: with a limit before, what it counted down; without one, the orders
/// placed with it (`used`).
pub fn uses_taken(limit_before: Option<i32>, left_before: Option<i32>, used: i64) -> i64 {
    match (limit_before, left_before) {
        (Some(limit), Some(left)) => i64::from(limit).saturating_sub(i64::from(left)).max(0),
        _ => used.max(0),
    }
}

/// What is left of a limit of `limit` uses after `taken`: never below none. No limit: `None`.
pub fn uses_left(limit: Option<i32>, taken: i64) -> Option<i32> {
    limit.map(|limit| {
        let left = i64::from(limit).saturating_sub(taken).max(0);
        i32::try_from(left).unwrap_or(limit)
    })
}

/// `10% off` or `৳100 off`.
pub fn words(off: Off) -> String {
    match off {
        Off::Percent(percent) => format!("{percent}% off"),
        Off::Fixed(amount) => format!("{} off", amount.shown()),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::default_numeric_fallback)]
mod tests {
    use super::*;

    fn taka(n: i64) -> Money {
        Money::from_taka(n).unwrap()
    }

    fn paisa(n: i64) -> Money {
        Money::from_paisa(n)
    }

    #[test]
    fn a_code_is_kept_in_capitals_without_other_marks() {
        assert_eq!(clean(" summer 10 off! "), Ok("SUMMER10OFF".to_owned()));
        assert_eq!(clean("eid-2026"), Ok("EID-2026".to_owned()));
        assert_eq!(clean("a!b"), Err(CodeError::TooShort));
        assert_eq!(clean("ঈদ১০"), Err(CodeError::TooShort));
        assert_eq!(clean(&"X".repeat(31)), Err(CodeError::TooLong));
        assert_eq!(clean(&"X".repeat(30)), Ok("X".repeat(30)));
        assert_eq!(typed("  eid-2026 "), "EID-2026");
    }

    #[test]
    fn a_percentage_is_of_the_items_rounded_once() {
        // 10% of ৳399 = ৳39.90
        assert_eq!(amount(Off::Percent(10), taka(399)), Ok(paisa(3_990)));
        // 7% of ৳585 = ৳40.95
        assert_eq!(amount(Off::Percent(7), taka(585)), Ok(paisa(4_095)));
        // 15% of 333 paisa = 49.95 → 50
        assert_eq!(amount(Off::Percent(15), paisa(333)), Ok(paisa(50)));
    }

    #[test]
    fn a_fixed_amount_is_never_more_than_the_items() {
        assert_eq!(amount(Off::Fixed(taka(100)), taka(30)), Ok(taka(30)));
        assert_eq!(amount(Off::Fixed(taka(40)), taka(120)), Ok(taka(40)));
        assert_eq!(amount(Off::Fixed(taka(40)), Money::ZERO), Ok(Money::ZERO));
        assert_eq!(amount(Off::Percent(90), Money::ZERO), Ok(Money::ZERO));
    }

    #[test]
    fn the_discount_is_shared_in_proportion() {
        assert_eq!(
            spread(taka(40), &[taka(30), taka(90)]),
            Ok(vec![taka(10), taka(30)])
        );
        assert_eq!(
            spread(taka(30), &[taka(100), taka(50)]),
            Ok(vec![taka(20), taka(10)])
        );
        assert_eq!(spread(taka(5), &[taka(80)]), Ok(vec![taka(5)]));
        assert_eq!(
            spread(Money::ZERO, &[taka(1), taka(2)]),
            Ok(vec![Money::ZERO; 2])
        );
        assert_eq!(spread(taka(5), &[]), Ok(vec![]));
    }

    #[test]
    fn the_shares_always_add_up_and_stay_within_their_lines() {
        // ৳1 over three equal lines: 33.33… each
        let shares = spread(taka(1), &[taka(1), taka(1), taka(1)]).unwrap();
        assert_eq!(shares, vec![paisa(33), paisa(33), paisa(34)]);

        let cases: [(i64, &[i64]); 6] = [
            (100, &[1, 1, 1]),
            (299, &[100, 100, 100]),
            (1, &[333, 333, 334]),
            (9_999, &[3_333, 3_333, 3_334]),
            (50_000, &[1, 2, 3]),
            (7, &[0, 5, 0, 5]),
        ];
        for (discount, lines) in cases {
            let lines: Vec<Money> = lines.iter().map(|l| paisa(*l)).collect();
            let shares = spread(paisa(discount), &lines).unwrap();
            let whole: i64 = lines.iter().map(|l| l.paisa()).sum();
            let given: i64 = shares.iter().map(|s| s.paisa()).sum();
            assert_eq!(given, discount.min(whole), "{discount} over {lines:?}");
            for (share, line) in shares.iter().zip(&lines) {
                assert!(
                    share <= line && *share >= Money::ZERO,
                    "{share:?} of {line:?}"
                );
            }
        }
    }

    #[test]
    fn with_tax_on_top_a_fixed_amount_saves_exactly_that() {
        // ৳30 over a ৳100 lamp at 15% (costs ৳115) and a ৳50 exempt bulb: ৳20.91 and ৳9.09 of saving; the lamp's
        // ৳20.91 is ৳18.18 off the price and ৳2.73 less VAT
        assert_eq!(
            spread_tax_on_top(taka(30), &[(taka(100), 1_500), (taka(50), 0)]),
            Ok(vec![paisa(1_818), paisa(909)])
        );
        // more than everything costs: everything
        assert_eq!(
            spread_tax_on_top(taka(500), &[(taka(100), 1_500)]),
            Ok(vec![taka(100)])
        );

        let cases: [(i64, &[(i64, u32)]); 6] = [
            (3_000, &[(10_000, 1_500), (5_000, 0)]),
            (100, &[(333, 750), (333, 1_500), (334, 0)]),
            (10_000, &[(19_950, 1_500), (3_333, 750), (4_900, 500)]),
            (1, &[(9_999, 1_500)]),
            (7_777, &[(1_234, 1_234), (5_678, 5_000), (91, 1)]),
            (99_999, &[(100, 1_500), (100, 1_500)]),
        ];
        for (amount, lines) in cases {
            let lines: Vec<(Money, u32)> = lines.iter().map(|(t, r)| (paisa(*t), *r)).collect();
            let off = spread_tax_on_top(paisa(amount), &lines).unwrap();
            let mut saved = 0_i64;
            let mut whole = 0_i64;
            for ((total, rate), d) in lines.iter().zip(&off) {
                assert!(*d >= Money::ZERO && d <= total);
                let full = tax::line_tax(*total, *rate, false).unwrap();
                let left = tax::line_tax(total.checked_sub(*d).unwrap(), *rate, false).unwrap();
                saved += d.paisa() + full.paisa() - left.paisa();
                whole += total.paisa() + full.paisa();
            }
            let wanted = amount.min(whole);
            assert!(saved <= wanted, "{amount} over {lines:?}: saved {saved}");
            assert!(
                wanted - saved <= 1,
                "{amount} over {lines:?}: saved {saved}"
            );
        }
    }

    #[test]
    fn a_minimum_counts_the_items() {
        assert!(meets_minimum(None, Money::ZERO));
        assert!(meets_minimum(Some(taka(500)), taka(500)));
        assert!(meets_minimum(Some(taka(500)), taka(501)));
        assert!(!meets_minimum(Some(taka(500)), paisa(49_999)));
    }

    #[test]
    fn a_new_limit_counts_the_uses_already_had() {
        // 10 of 30 used, the limit made 50: 40 left
        assert_eq!(
            uses_left(Some(50), uses_taken(Some(30), Some(20), 12)),
            Some(40)
        );
        // made smaller than what was used: none left, never below
        assert_eq!(
            uses_left(Some(5), uses_taken(Some(30), Some(20), 12)),
            Some(0)
        );
        // no limit before: the orders placed with it count
        assert_eq!(uses_left(Some(100), uses_taken(None, None, 37)), Some(63));
        // the limit taken away
        assert_eq!(uses_left(None, 7), None);
        assert_eq!(uses_taken(Some(3), Some(9), 0), 0);
    }

    #[test]
    fn an_amount_reads_as_people_say_it() {
        assert_eq!(words(Off::Percent(10)), "10% off");
        assert_eq!(words(Off::Fixed(taka(100))), "৳100 off");
    }
}
