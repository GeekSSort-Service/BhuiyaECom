//! The till's rules (spec/03): what a sale costs with its discounts and tax, how it was paid, the cashier's discount
//! limit, what a return gives back, what is still owed, and what should be in the drawer. No input or output here.

use crate::domain::discount;
use crate::domain::money::{Money, MoneyError};
use crate::domain::phone::ascii_digit;
use crate::domain::tax;

#[cfg(test)]
mod tests;

/// How money was taken, or given back. `Due` is credit: no money now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Cash,
    Bkash,
    Card,
    Due,
}

impl Method {
    pub const ALL: [Method; 4] = [Method::Cash, Method::Bkash, Method::Card, Method::Due];

    pub fn as_str(self) -> &'static str {
        match self {
            Method::Cash => "cash",
            Method::Bkash => "bkash",
            Method::Card => "card",
            Method::Due => "due",
        }
    }

    pub fn parse(text: &str) -> Option<Method> {
        Method::ALL.into_iter().find(|m| m.as_str() == text)
    }

    /// As a receipt says it.
    pub fn label(self) -> &'static str {
        match self {
            Method::Cash => "Cash",
            Method::Bkash => "bKash",
            Method::Card => "Card",
            Method::Due => "On credit (due)",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum CounterError {
    #[error("A line's discount is more than the line")]
    LineOffTooLarge,
    #[error("The discount is more than the sale")]
    OffTooLarge,
    #[error("A discount is whole taka")]
    NotWholeTaka,
    #[error("A quantity must be at least 1")]
    ZeroQuantity,
    #[error(transparent)]
    Money(#[from] MoneyError),
}

/// One line as the till sends it, priced by the server.
#[derive(Debug, Clone, Copy)]
pub struct SaleLine {
    pub unit_price: Money,
    pub quantity: u32,
    /// Hundredths of a percent; 0 when no tax is charged on it.
    pub tax_rate: u32,
    /// Off this line, whole taka: what the customer pays less for it.
    pub off: Money,
}

/// One line's money once every discount is taken off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LineMoney {
    /// Price × quantity.
    pub total: Money,
    /// The line's own discount and its share of the bill's, before tax.
    pub discount: Money,
    /// The tax in what is left of the line.
    pub tax: Money,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sale {
    pub items: Money,
    /// Before tax; what the database keeps.
    pub discount: Money,
    pub tax: Money,
    pub total: Money,
    /// What the customer pays less than the shelf prices (and their tax, when it is added on top): the figure the
    /// cashier's limit is about.
    pub saving: Money,
    pub lines: Vec<LineMoney>,
}

fn whole_taka(amount: Money) -> bool {
    amount.paisa().checked_rem(100) == Some(0)
}

/// Turns an amount the customer saves into a discount before tax on a line costing `total` (spec/03 R-D5: the discount
/// is inside the tax: ৳15 off is ৳15 less to pay). With tax inside the prices the two are the same.
fn before_tax(saving: Money, total: Money, rate: u32, included: bool) -> Result<Money, MoneyError> {
    if included || rate == 0 {
        return Ok(saving);
    }
    Ok(discount::spread_tax_on_top(saving, &[(total, rate)])?
        .first()
        .copied()
        .unwrap_or(Money::ZERO))
}

/// The one rule for a till sale's money: each line's own discount first, then the bill's discount shared over what
/// is left of the lines in proportion (spec/03 R-D4), then each line's tax on what is left of it. Delivery is never
/// part of it. A discount bigger than its line, or than the sale, is refused, never cut quietly.
pub fn price(lines: &[SaleLine], bill_off: Money, included: bool) -> Result<Sale, CounterError> {
    if !whole_taka(bill_off) || bill_off.is_negative() {
        return Err(CounterError::NotWholeTaka);
    }
    let mut items = Money::ZERO;
    let mut own = Vec::with_capacity(lines.len());
    let mut saving = bill_off;
    for line in lines {
        if line.quantity == 0 {
            return Err(CounterError::ZeroQuantity);
        }
        if !whole_taka(line.off) || line.off.is_negative() {
            return Err(CounterError::NotWholeTaka);
        }
        let total = line.unit_price.checked_times(line.quantity)?;
        let gross = total.checked_add(tax::line_tax(total, line.tax_rate, included)?)?;
        let shown = if included { total } else { gross };
        if line.off > shown {
            return Err(CounterError::LineOffTooLarge);
        }
        items = items.checked_add(total)?;
        saving = saving.checked_add(line.off)?;
        own.push((total, before_tax(line.off, total, line.tax_rate, included)?));
    }

    // what is left of each line, and the bill's discount shared over it
    let mut left = Vec::with_capacity(lines.len());
    let mut worth = Money::ZERO;
    for ((total, off), line) in own.iter().zip(lines) {
        let rest = total.checked_sub(*off)?;
        let shown = if included {
            rest
        } else {
            rest.checked_add(tax::line_tax(rest, line.tax_rate, false)?)?
        };
        worth = worth.checked_add(shown)?;
        left.push((rest, line.tax_rate));
    }
    if bill_off > worth {
        return Err(CounterError::OffTooLarge);
    }
    let shares = if included {
        let rests: Vec<Money> = left.iter().map(|(rest, _)| *rest).collect();
        discount::spread(bill_off, &rests)?
    } else {
        discount::spread_tax_on_top(bill_off, &left)?
    };

    let mut sale = Sale {
        items,
        discount: Money::ZERO,
        tax: Money::ZERO,
        total: Money::ZERO,
        saving,
        lines: Vec::with_capacity(lines.len()),
    };
    for (((total, off), line), share) in own.into_iter().zip(lines).zip(shares) {
        let discount = off.checked_add(share)?;
        let tax = tax::line_tax(total.checked_sub(discount)?, line.tax_rate, included)?;
        sale.discount = sale.discount.checked_add(discount)?;
        sale.tax = sale.tax.checked_add(tax)?;
        sale.lines.push(LineMoney {
            total,
            discount,
            tax,
        });
    }
    let added = if included { Money::ZERO } else { sale.tax };
    sale.total = items.checked_sub(sale.discount)?.checked_add(added)?;
    Ok(sale)
}

/// The most a login with a limit of `percent` may take off a sale of `items`: whole taka, rounded down
/// (spec/03 R-D3: exactly the limit is allowed).
pub fn most_off(items: Money, percent: u32) -> Result<Money, MoneyError> {
    let taka = items
        .paisa()
        .max(0)
        .checked_mul(i64::from(percent.min(100)))
        .and_then(|p| p.checked_div(10_000))
        .ok_or(MoneyError::Overflow)?;
    Money::from_taka(taka)
}

/// How a total of `total` was paid: `main` takes what `also` did not (spec/03 R-S9). A second part with the same
/// method as the first, or of nothing, is no second part; it is never more than the total.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Parts {
    pub cash: Money,
    pub bkash: Money,
    pub card: Money,
    pub due: Money,
}

impl Parts {
    pub const NONE: Parts = Parts {
        cash: Money::ZERO,
        bkash: Money::ZERO,
        card: Money::ZERO,
        due: Money::ZERO,
    };

    pub fn get(&self, method: Method) -> Money {
        match method {
            Method::Cash => self.cash,
            Method::Bkash => self.bkash,
            Method::Card => self.card,
            Method::Due => self.due,
        }
    }

    fn slot(&mut self, method: Method) -> &mut Money {
        match method {
            Method::Cash => &mut self.cash,
            Method::Bkash => &mut self.bkash,
            Method::Card => &mut self.card,
            Method::Due => &mut self.due,
        }
    }

    /// The methods with money on them, in the order of [`Method::ALL`].
    pub fn used(&self) -> Vec<(Method, Money)> {
        Method::ALL
            .into_iter()
            .map(|m| (m, self.get(m)))
            .filter(|(_, amount)| *amount > Money::ZERO)
            .collect()
    }
}

pub fn split(
    total: Money,
    main: Method,
    also: Option<(Method, Money)>,
) -> Result<Parts, MoneyError> {
    let mut parts = Parts::NONE;
    let second = match also {
        Some((method, amount)) if method != main => {
            Some((method, amount.max(Money::ZERO).min(total)))
        }
        _ => None,
    };
    let taken = second.map_or(Money::ZERO, |(_, amount)| amount);
    *parts.slot(main) = total.checked_sub(taken)?;
    if let Some((method, amount)) = second {
        *parts.slot(method) = amount;
    }
    Ok(parts)
}

/// A bKash transaction ID as typed: trimmed, upper case, 8 to 12 letters and digits (spec/03 R-S5).
pub fn bkash_trx(typed: &str) -> Option<String> {
    let id = typed.trim().to_uppercase();
    let fits = (8..=12).contains(&id.chars().count())
        && id
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
    fits.then_some(id)
}

/// Which screen the till shows. The owner chooses it for the shop.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum TillLayout {
    /// Products as tiles to tap.
    #[default]
    Tiles,
    /// The sale as a list typed into, one product per row.
    List,
    /// The typed list with the payment always open beside it.
    OneScreen,
}

impl TillLayout {
    pub const ALL: [TillLayout; 3] = [TillLayout::Tiles, TillLayout::List, TillLayout::OneScreen];

    pub fn as_str(self) -> &'static str {
        match self {
            TillLayout::Tiles => "tiles",
            TillLayout::List => "list",
            TillLayout::OneScreen => "one_screen",
        }
    }

    pub fn parse(text: &str) -> Option<TillLayout> {
        TillLayout::ALL
            .into_iter()
            .find(|layout| layout.as_str() == text)
    }
}

/// What a search in the earlier sales is looking for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SalesSearch {
    Receipt(i64),
    /// All or part of a mobile number, in ASCII digits.
    Phone(String),
    /// Part of the customer's name.
    Name(String),
}

/// Seven digits or more (Bangla ones, spaces and `+88` too) are a mobile number; a shorter number, `KC-…` or `#…`
/// is a receipt; anything else is a name. `None` when nothing was typed.
pub fn sales_search(typed: &str) -> Option<SalesSearch> {
    let text: String = typed.trim().chars().map(ascii_digit).collect();
    if text.is_empty() {
        return None;
    }
    let digits: String = text
        .chars()
        .filter(|c| !matches!(c, ' ' | '-' | '+'))
        .collect();
    if digits.len() >= 7 && digits.chars().all(|c| c.is_ascii_digit()) {
        let local = digits
            .strip_prefix("88")
            .filter(|rest| rest.starts_with('0'))
            .unwrap_or(&digits);
        return Some(SalesSearch::Phone(local.to_owned()));
    }
    if let Some(number) = receipt_number(&text) {
        return Some(SalesSearch::Receipt(number));
    }
    Some(SalesSearch::Name(typed.trim().to_owned()))
}

/// `KC-209`, `kc209`, `#209` or `209` → 209 (spec/03 3.11). Anything else, or 0, is not a receipt number.
pub fn receipt_number(typed: &str) -> Option<i64> {
    let text = typed.trim().to_uppercase();
    let digits = text
        .strip_prefix("KC-")
        .or_else(|| text.strip_prefix("KC"))
        .or_else(|| text.strip_prefix('#'))
        .unwrap_or(&text);
    if digits.is_empty()
        || digits.chars().count() > 9
        || !digits.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    digits.parse::<i64>().ok().filter(|n| *n > 0)
}

/// What the customer paid for a line: its price less its discounts, with the tax when that was added on top.
pub fn line_paid(line: LineMoney, included: bool) -> Result<Money, MoneyError> {
    let net = line.total.checked_sub(line.discount)?;
    if included {
        Ok(net)
    } else {
        net.checked_add(line.tax)
    }
}

/// Given back for `quantity` of the `remaining` pieces of a line, of which `paid_left` (and `tax_left` inside it) has
/// not been given back yet: the same share of each, so that several returns add up to exactly what was paid
/// (spec/03 R-R3, open question 2 answered: a line is "what was paid for the pieces not yet returned").
/// `(refund, tax in it)`.
pub fn line_refund(
    paid_left: Money,
    tax_left: Money,
    quantity: u32,
    remaining: u32,
) -> Result<(Money, Money), MoneyError> {
    if quantity == 0 || remaining == 0 {
        return Ok((Money::ZERO, Money::ZERO));
    }
    if quantity >= remaining {
        return Ok((paid_left.max(Money::ZERO), tax_left.max(Money::ZERO)));
    }
    let (q, r) = (i64::from(quantity), i64::from(remaining));
    let refund = paid_left.max(Money::ZERO).rounded_share(q, r)?;
    let tax = tax_left.max(Money::ZERO).rounded_share(q, r)?.min(refund);
    Ok((refund, tax))
}

/// Still owed on a credit sale: what went on credit less what was collected and what came off it with returns, never
/// below nothing (spec/03 R-DU1).
pub fn due_left(due: Money, collected: Money, returned: Money) -> Result<Money, MoneyError> {
    Ok(due
        .checked_sub(collected)?
        .checked_sub(returned)?
        .max(Money::ZERO))
}

/// What should be in the drawer: what was left in it, cash from sales and from customers who owed, less cash given
/// back. Whole taka, half a taka up (spec/03 R-C2).
pub fn drawer(
    opening: Money,
    cash_sales: Money,
    collected: Money,
    refunds: Money,
) -> Result<Money, MoneyError> {
    let exact = opening
        .checked_add(cash_sales)?
        .checked_add(collected)?
        .checked_sub(refunds)?;
    Money::from_taka(exact.rounded_share(1, 100)?.paisa())
}
