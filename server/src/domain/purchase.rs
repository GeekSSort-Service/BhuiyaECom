//! Buying stock: the average cost, the total, what to reorder and how a payment is shared (spec/04 4.5 and 4.6).

use crate::domain::money::{Money, MoneyError};

#[cfg(test)]
mod tests;

/// At least this many are suggested when something has run low.
const FEWEST: i64 = 6;

/// The cost of one piece after `bought` more arrive at `new`. An unknown old cost, or an empty shelf, gives the new one.
pub fn average_cost(
    on_shelf: i32,
    old: Option<Money>,
    bought: i32,
    new: Money,
) -> Result<Money, MoneyError> {
    let (Some(old), Ok(on_shelf @ 1..), Ok(bought)) =
        (old, u32::try_from(on_shelf), u32::try_from(bought))
    else {
        return Ok(new);
    };
    let pieces = on_shelf.checked_add(bought).ok_or(MoneyError::Overflow)?;
    old.checked_times(on_shelf)?
        .checked_add(new.checked_times(bought)?)?
        .rounded_share(1, i64::from(pieces))
}

/// What the supplier's goods come to, in whole taka as the old admin kept it: half a taka goes up.
pub fn total(lines: &[(i32, Money)]) -> Result<Money, MoneyError> {
    let mut exact = Money::ZERO;
    for (quantity, cost) in lines {
        let quantity = u32::try_from(*quantity).map_err(|_| MoneyError::Overflow)?;
        exact = exact.checked_add(cost.checked_times(quantity)?)?;
    }
    Money::from_taka(exact.rounded_share(1, 100)?.paisa())
}

/// How many to buy of something running low: what sold in 30 days beyond what is left, never fewer than six.
pub fn reorder_suggestion(sold_30: i64, available: i64) -> i64 {
    sold_30.saturating_sub(available.max(0)).max(FEWEST)
}

/// How much of `amount` goes to each debt, oldest first. `None` when it is more than all of them together.
pub fn allocate(amount: Money, owed: &[Money]) -> Option<Vec<Money>> {
    let mut left = amount;
    let mut shares = Vec::with_capacity(owed.len());
    for debt in owed {
        let share = left.min(*debt);
        left = left.checked_sub(share).ok()?;
        shares.push(share);
    }
    (left == Money::ZERO).then_some(shares)
}
