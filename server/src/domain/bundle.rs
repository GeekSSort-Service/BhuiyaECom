//! Bundles (spec/04 4.12): several products sold together at one price. The price is worked out each time it is read,
//! from each part's regular price at that moment, never copied. For its own lines a bundle's price wins over any
//! automatic sale; a discount code then comes off what is left, and tax is worked out on that (`totals::priced`), as for
//! any line.
//!
//! How the price is shared over the lines: the bundle's total is shared in proportion to what each line costs at its
//! regular price (`discount::spread`, which rounds through `Money::rounded_share`), and each line's share becomes a
//! price for one piece. A share does not always divide by the line's quantity; the few paisa left are then moved
//! between lines so that the pieces add up to the total exactly whenever the quantities allow it (they always do when
//! one part is a single piece). When they cannot, the bundle costs a few paisa less than the price, never more.

use crate::domain::discount;
use crate::domain::money::{Money, MoneyError};

#[cfg(test)]
mod tests;

/// More than this percentage off is refused, like a sale.
pub const MOST_PERCENT: u32 = 90;
pub const FEWEST_PARTS: usize = 2;
pub const MOST_PARTS: usize = 8;
pub const MOST_OF_ONE_PART: i32 = 20;
pub const LONGEST_TITLE: usize = 120;
pub const SHORTEST_TITLE: usize = 2;

/// How far a piece's price may be moved to make the pieces add up exactly.
const LARGEST_NUDGE: i64 = 20;

/// What the bundle costs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Deal {
    /// A whole percent off the parts' regular prices, 1 to 90. The total is rounded to the whole taka.
    Percent(u32),
    /// The whole bundle's price.
    Price(Money),
}

/// One part as it is now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part {
    /// The variant's own price.
    pub regular: Money,
    /// What one piece costs bought on its own today: the regular price, or the lowest live sale's.
    pub today: Money,
    /// Pieces of it in one bundle.
    pub quantity: u32,
}

/// The bundle's prices, when it is offered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Priced {
    /// The price of one piece of each part, in the order of the parts given.
    pub units: Vec<Money>,
    /// The parts at their regular prices.
    pub original: Money,
    /// What the bundle costs: the sum of `units` × quantities.
    pub total: Money,
    /// `original - total`.
    pub saving: Money,
    /// The saving as a whole percent of the original, rounded.
    pub saving_percent: i64,
}

/// Why a bundle is not offered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotOffered {
    /// Fewer than two parts, a part with no price, or a quantity of zero.
    Incomplete,
    /// The bundle's price is not below the parts' regular prices.
    NoSaving,
    /// The parts bought separately at today's sale prices cost no more than the bundle.
    CheaperSeparately,
}

/// The bundle's prices, or why it is not offered.
pub fn price(deal: Deal, parts: &[Part]) -> Result<Result<Priced, NotOffered>, MoneyError> {
    if parts.len() < FEWEST_PARTS
        || parts
            .iter()
            .any(|part| part.quantity == 0 || part.regular <= Money::ZERO)
    {
        return Ok(Err(NotOffered::Incomplete));
    }
    let mut lines = Vec::with_capacity(parts.len());
    let mut original = Money::ZERO;
    let mut separately = Money::ZERO;
    for part in parts {
        let line = part.regular.checked_times(part.quantity)?;
        lines.push(line);
        original = original.checked_add(line)?;
        separately =
            separately.checked_add(part.today.min(part.regular).checked_times(part.quantity)?)?;
    }

    let target = match deal {
        Deal::Percent(percent) => {
            let keep = 100_u32.saturating_sub(percent.min(MOST_PERCENT));
            // in whole taka: original × keep ÷ 100, and ÷ 100 again from paisa to taka, rounded once (like a sale)
            Money::from_taka(original.rounded_share(i64::from(keep), 10_000)?.paisa())?
        }
        Deal::Price(price) => price,
    };
    if target <= Money::ZERO || target >= original {
        return Ok(Err(NotOffered::NoSaving));
    }

    let shares = discount::spread(target, &lines)?;
    let mut units = Vec::with_capacity(parts.len());
    for (share, part) in shares.iter().zip(parts) {
        units.push(share.rounded_share(1, i64::from(part.quantity))?);
    }
    let quantities: Vec<i64> = parts.iter().map(|part| i64::from(part.quantity)).collect();
    let short = target.checked_sub(sum(&units, &quantities)?)?.paisa();
    if short != 0
        && let Some(nudges) = nudges(short, &quantities)
    {
        for (unit, nudge) in units.iter_mut().zip(nudges) {
            let moved = unit.checked_add(Money::from_paisa(nudge))?;
            if moved >= Money::ZERO {
                *unit = moved;
            }
        }
    }
    // no exact split: never charge more than the owner's price, so the first line gives up the excess
    let over = sum(&units, &quantities)?.checked_sub(target)?.paisa();
    if over > 0
        && let (Some(unit), Some(quantity)) = (units.first_mut(), quantities.first())
    {
        let less = over
            .checked_add(quantity.checked_sub(1).ok_or(MoneyError::Overflow)?)
            .and_then(|top| top.checked_div(*quantity))
            .ok_or(MoneyError::Overflow)?;
        *unit = unit.checked_sub(Money::from_paisa(less))?.max(Money::ZERO);
    }
    let total = sum(&units, &quantities)?;
    if total >= separately {
        return Ok(Err(NotOffered::CheaperSeparately));
    }
    let saving = original.checked_sub(total)?;
    Ok(Ok(Priced {
        saving_percent: saving.rounded_share(100, original.paisa())?.paisa(),
        units,
        original,
        total,
        saving,
    }))
}

fn sum(units: &[Money], quantities: &[i64]) -> Result<Money, MoneyError> {
    let mut total = Money::ZERO;
    for (unit, quantity) in units.iter().zip(quantities) {
        let line = unit
            .paisa()
            .checked_mul(*quantity)
            .ok_or(MoneyError::Overflow)?;
        total = total.checked_add(Money::from_paisa(line))?;
    }
    Ok(total)
}

/// Paisa to add to (or take from) one piece of each line so that the lines gain exactly `short` paisa: one line, or two
/// lines, each by at most a few paisa, the smallest move first. `None` when no such small move exists (every
/// quantity shares a factor that `short` does not have).
fn nudges(short: i64, quantities: &[i64]) -> Option<Vec<i64>> {
    let place = |at: usize, by: i64, other: Option<(usize, i64)>| {
        let mut moves = vec![0_i64; quantities.len()];
        if let Some(slot) = moves.get_mut(at) {
            *slot = by;
        }
        if let Some((other, by)) = other
            && let Some(slot) = moves.get_mut(other)
        {
            *slot = by;
        }
        moves
    };
    // one line alone, the smallest move first
    for (at, quantity) in quantities.iter().enumerate() {
        if short.checked_rem(*quantity) == Some(0) {
            let by = short.checked_div(*quantity)?;
            if by.abs() <= LARGEST_NUDGE {
                return Some(place(at, by, None));
            }
        }
    }
    // two lines: `a × q1 + b × q2 = short`
    for step in 1..=LARGEST_NUDGE {
        for (at, quantity) in quantities.iter().enumerate() {
            for by in [step, step.checked_neg()?] {
                let left = short.checked_sub(by.checked_mul(*quantity)?)?;
                for (other, other_quantity) in quantities.iter().enumerate() {
                    if other == at || left.checked_rem(*other_quantity) != Some(0) {
                        continue;
                    }
                    let other_by = left.checked_div(*other_quantity)?;
                    if other_by.abs() <= LARGEST_NUDGE {
                        return Some(place(at, by, Some((other, other_by))));
                    }
                }
            }
        }
    }
    None
}

/// A shopper's words for why a bundle cannot be bought now, for the owner's list.
pub fn problem_words(not: NotOffered) -> &'static str {
    match not {
        NotOffered::Incomplete => "A product is missing",
        NotOffered::NoSaving => "Not cheaper than the products' normal prices",
        NotOffered::CheaperSeparately => "Cheaper bought separately now (a sale is on)",
    }
}

/// The address made from a title: lower case letters and digits joined by dashes (`domain::handle`), or `bundle` for a
/// title with none of those.
pub fn handle_of(title: &str) -> String {
    let made = crate::domain::handle::slug(title);
    if made == "item" {
        "bundle".to_owned()
    } else {
        made
    }
}
