//! What an order costs. Computed on the server only (CLAUDE.md rule 2).

use crate::domain::money::{Money, MoneyError};
use crate::domain::{discount, tax};

#[cfg(test)]
mod tests;

/// The one district name that means "inside" (Port Moresby), exactly as the website sends it. The enum keeps its old
/// variant names: they are internal (renaming them changes no behaviour).
pub const INSIDE_DHAKA_DISTRICT: &str = "National Capital District";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Zone {
    InsideDhaka,
    OutsideDhaka,
}

/// The owner's delivery settings.
#[derive(Debug, Clone, Copy)]
pub struct DeliveryCharges {
    pub inside: Money,
    pub outside: Money,
    /// Items worth at least this ship free. Zero = never free.
    pub free_over: Money,
}

#[derive(Debug, Clone, Copy)]
pub struct Line {
    pub unit_price: Money,
    pub quantity: u32,
    /// Hundredths of a percent; 0 when no tax is charged on it.
    pub tax_rate: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Totals {
    pub items: Money,
    pub discount: Money,
    pub delivery: Money,
    /// The tax in the items: inside the prices, or added on top (then it is part of `total`).
    pub tax: Money,
    pub total: Money,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum TotalsError {
    #[error("a quantity must be at least 1")]
    ZeroQuantity,
    #[error("a price or charge cannot be negative")]
    NegativeAmount,
    #[error("the discount is more than the items cost")]
    DiscountTooLarge,
    #[error(transparent)]
    Money(#[from] MoneyError),
}

impl Zone {
    pub fn of_district(district: &str) -> Zone {
        if district == INSIDE_DHAKA_DISTRICT {
            Zone::InsideDhaka
        } else {
            Zone::OutsideDhaka
        }
    }
}

impl Line {
    pub fn total(&self) -> Result<Money, TotalsError> {
        if self.quantity == 0 {
            return Err(TotalsError::ZeroQuantity);
        }
        refuse_negative(self.unit_price)?;
        Ok(self.unit_price.checked_times(self.quantity)?)
    }
}

/// `items - discount + delivery + tax added on top`, the same sum the database checks. `added_tax` is zero when the tax
/// is inside the prices.
pub fn order_total(
    items: Money,
    discount: Money,
    delivery: Money,
    added_tax: Money,
) -> Result<Money, TotalsError> {
    for amount in [items, discount, delivery, added_tax] {
        refuse_negative(amount)?;
    }
    if discount > items {
        return Err(TotalsError::DiscountTooLarge);
    }
    Ok(items
        .checked_sub(discount)?
        .checked_add(delivery)?
        .checked_add(added_tax)?)
}

/// `zone` is `None` while no delivery option has been chosen. No tax, no discount.
pub fn totals(
    lines: &[Line],
    zone: Option<Zone>,
    charges: DeliveryCharges,
) -> Result<Totals, TotalsError> {
    totals_with_tax(lines, zone, charges, true)
}

/// The same, with each line's tax: `included` when the shop's prices hold the tax, else it is added on top. Delivery
/// is not taxed. No discount.
pub fn totals_with_tax(
    lines: &[Line],
    zone: Option<Zone>,
    charges: DeliveryCharges,
    included: bool,
) -> Result<Totals, TotalsError> {
    Ok(priced(lines, zone, charges, included, None)?.totals)
}

/// One line's money once a discount is taken off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LineSums {
    /// Price × quantity, before the discount.
    pub total: Money,
    /// This line's share of the discount.
    pub discount: Money,
    /// The tax in what is left of the line (`total - discount`).
    pub tax: Money,
}

/// The order's sums and each line's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Priced {
    pub totals: Totals,
    /// In the order of the lines given.
    pub lines: Vec<LineSums>,
}

/// Everything an order costs, with a discount code's `off` when there is one. The one rule for how a discount and tax
/// go together, used by the cart, the delivery options and the order alike:
/// 1. the discount is worked out on the items (never the delivery) and is never more than they cost;
/// 2. it is shared over the lines in proportion to each line (`discount::spread`);
/// 3. each line's tax is on what is left of that line: the part of it that is tax when prices hold the tax, or added
///    on top. A percentage cuts price and tax alike. A fixed amount is what the shopper pays less, tax included: with
///    tax inside the prices that is simply the amount off; with tax on top it is shared by what each line costs with
///    its tax and turned into a discount before tax (`discount::spread_tax_on_top`), so `৳100 off` is ৳100 less to pay,
///    never ৳100 + VAT (spec/04 4.9.2);
/// 4. free delivery counts the items after the discount.
pub fn priced(
    lines: &[Line],
    zone: Option<Zone>,
    charges: DeliveryCharges,
    included: bool,
    off: Option<discount::Off>,
) -> Result<Priced, TotalsError> {
    for amount in [charges.inside, charges.outside, charges.free_over] {
        refuse_negative(amount)?;
    }

    let mut items = Money::ZERO;
    let mut line_totals = Vec::with_capacity(lines.len());
    for line in lines {
        let total = line.total()?;
        items = items.checked_add(total)?;
        line_totals.push(total);
    }
    let shares = match off {
        // with tax on top, a fixed amount is what the shopper saves, tax included (spec/04 4.9.2)
        Some(discount::Off::Fixed(amount)) if !included => {
            let taxed_lines: Vec<(Money, u32)> = line_totals
                .iter()
                .zip(lines)
                .map(|(total, line)| (*total, line.tax_rate))
                .collect();
            discount::spread_tax_on_top(amount.max(Money::ZERO), &taxed_lines)?
        }
        Some(off) => discount::spread(discount::amount(off, items)?, &line_totals)?,
        None => vec![Money::ZERO; lines.len()],
    };
    let mut discount = Money::ZERO;
    for share in &shares {
        discount = discount.checked_add(*share)?;
    }

    let mut taxed = Money::ZERO;
    let mut sums = Vec::with_capacity(lines.len());
    for ((line, total), share) in lines.iter().zip(line_totals).zip(shares) {
        let tax = tax::line_tax(total.checked_sub(share)?, line.tax_rate, included)?;
        taxed = taxed.checked_add(tax)?;
        sums.push(LineSums {
            total,
            discount: share,
            tax,
        });
    }

    let delivery = match zone {
        // nothing to send
        _ if lines.is_empty() => Money::ZERO,
        Some(zone) => delivery_fee(zone, items.checked_sub(discount)?, charges),
        None => Money::ZERO,
    };

    let added = if included { Money::ZERO } else { taxed };
    Ok(Priced {
        totals: Totals {
            items,
            discount,
            delivery,
            tax: taxed,
            total: order_total(items, discount, delivery, added)?,
        },
        lines: sums,
    })
}

/// What sending goods worth `items` (after any discount) to `zone` costs. The delivery options and the order use this same answer.
pub fn delivery_fee(zone: Zone, items: Money, charges: DeliveryCharges) -> Money {
    if charges.free_over > Money::ZERO && items >= charges.free_over {
        Money::ZERO
    } else {
        match zone {
            Zone::InsideDhaka => charges.inside,
            Zone::OutsideDhaka => charges.outside,
        }
    }
}

fn refuse_negative(amount: Money) -> Result<(), TotalsError> {
    if amount.is_negative() {
        Err(TotalsError::NegativeAmount)
    } else {
        Ok(())
    }
}
