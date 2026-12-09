//! The month report (spec/05 4.8): one day's books, and the month's as the sum of its days. Profit after all costs is
//! the profit on the products less running costs and written-off goods (spec/05 4.2 `netProfit`). Sales count the
//! orders that are not cancelled or returned, on the Dhaka day they were placed, and the counter's sales on the day
//! they were made, less what was brought back (the dashboard's and the VAT page's rule).

use crate::domain::money::{Money, MoneyError};

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Books {
    /// Website orders that count as sales.
    pub orders: i64,
    /// What those orders and the counter's sales came to, delivery and any tax on top included.
    pub sales: Money,
    /// Sales made at the counter, and the part of `sales` that is theirs.
    pub counter_sales: i64,
    pub counter: Money,
    /// The delivery charges inside `sales`.
    pub delivery: Money,
    /// Parcels sent back: not in `sales`.
    pub returned_orders: i64,
    pub returned: Money,
    /// Cancelled or refused: not in `sales`.
    pub cancelled_orders: i64,
    /// Sales of products with a cost price, VAT inside the price left out.
    pub costed_sales: Money,
    /// What those products cost.
    pub cost: Money,
    /// Sales of products with no cost price: counted on neither side of the profit.
    pub unknown_sales: Money,
    /// Running costs.
    pub expenses: Money,
    /// Goods thrown away, at cost.
    pub written_off: Money,
    /// VAT in the orders that count.
    pub vat_collected: Money,
    /// Stock bought from suppliers, and how much of it is paid.
    pub purchases: Money,
    pub purchases_paid: Money,
    /// VAT on the suppliers' invoices.
    pub vat_paid: Money,
}

fn count(a: i64, b: i64) -> Result<i64, MoneyError> {
    a.checked_add(b).ok_or(MoneyError::Overflow)
}

impl Books {
    /// Two days' books together.
    pub fn plus(self, other: Books) -> Result<Books, MoneyError> {
        Ok(Books {
            orders: count(self.orders, other.orders)?,
            sales: self.sales.checked_add(other.sales)?,
            counter_sales: count(self.counter_sales, other.counter_sales)?,
            counter: self.counter.checked_add(other.counter)?,
            delivery: self.delivery.checked_add(other.delivery)?,
            returned_orders: count(self.returned_orders, other.returned_orders)?,
            returned: self.returned.checked_add(other.returned)?,
            cancelled_orders: count(self.cancelled_orders, other.cancelled_orders)?,
            costed_sales: self.costed_sales.checked_add(other.costed_sales)?,
            cost: self.cost.checked_add(other.cost)?,
            unknown_sales: self.unknown_sales.checked_add(other.unknown_sales)?,
            expenses: self.expenses.checked_add(other.expenses)?,
            written_off: self.written_off.checked_add(other.written_off)?,
            vat_collected: self.vat_collected.checked_add(other.vat_collected)?,
            purchases: self.purchases.checked_add(other.purchases)?,
            purchases_paid: self.purchases_paid.checked_add(other.purchases_paid)?,
            vat_paid: self.vat_paid.checked_add(other.vat_paid)?,
        })
    }

    /// Profit on the products: sales less what they cost.
    pub fn gross_profit(&self) -> Result<Money, MoneyError> {
        self.costed_sales.checked_sub(self.cost)
    }

    /// Profit after all costs: the profit on the products, less running costs, less goods thrown away.
    pub fn net_profit(&self) -> Result<Money, MoneyError> {
        self.gross_profit()?
            .checked_sub(self.expenses)?
            .checked_sub(self.written_off)
    }

    /// What is still owed for the stock bought in this period.
    pub fn purchases_owed(&self) -> Result<Money, MoneyError> {
        self.purchases.checked_sub(self.purchases_paid)
    }

    /// `(VAT to hand over, VAT credit carried forward)`; one of them is zero.
    pub fn vat_due(&self) -> Result<(Money, Money), MoneyError> {
        crate::domain::tax::due(self.vat_collected, self.vat_paid)
    }

    /// Whether anything at all happened.
    pub fn is_empty(&self) -> bool {
        *self == Books::default()
    }
}

/// The days added up.
pub fn total<'a>(days: impl IntoIterator<Item = &'a Books>) -> Result<Books, MoneyError> {
    days.into_iter()
        .try_fold(Books::default(), |sum, day| sum.plus(*day))
}
