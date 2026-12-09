//! Gross profit (spec/05 4.2): sales less what the pieces cost. A line whose cost nobody knows counts on neither side,
//! and is reported instead of being taken as free.

use crate::domain::money::{Money, MoneyError};

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy)]
pub struct Line {
    /// The items after discounts, without delivery.
    pub sales: Money,
    pub pieces: i64,
    pub unit_cost: Option<Money>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Profit {
    pub sales: Money,
    pub cost: Money,
    pub profit: Money,
    pub unknown_pieces: i64,
    pub unknown_sales: Money,
}

pub fn gross(lines: &[Line]) -> Result<Profit, MoneyError> {
    let mut sales = Money::ZERO;
    let mut cost = Money::ZERO;
    let mut unknown_sales = Money::ZERO;
    let mut unknown_pieces = 0_i64;
    for line in lines {
        let Some(unit) = line.unit_cost else {
            unknown_sales = unknown_sales.checked_add(line.sales)?;
            unknown_pieces = unknown_pieces
                .checked_add(line.pieces)
                .ok_or(MoneyError::Overflow)?;
            continue;
        };
        let pieces = u32::try_from(line.pieces).map_err(|_| MoneyError::Overflow)?;
        sales = sales.checked_add(line.sales)?;
        cost = cost.checked_add(unit.checked_times(pieces)?)?;
    }
    Ok(Profit {
        sales,
        cost,
        profit: sales.checked_sub(cost)?,
        unknown_pieces,
        unknown_sales,
    })
}
