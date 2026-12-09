//! Money as whole paisa (CLAUDE.md rule 1). No floating point, and every sum is checked.
//! An amount may be negative (a difference, a loss); where it must not be, the rule using it says so.

#[cfg(test)]
mod tests;

const PAISA_PER_TAKA: i64 = 100;

/// `Default` is nothing: zero paisa.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Money(i64);

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum MoneyError {
    #[error("the amount is too large")]
    Overflow,
    #[error("an amount can only be split by a number above zero")]
    BadDivisor,
}

impl Money {
    pub const ZERO: Money = Money(0);

    pub fn from_paisa(paisa: i64) -> Money {
        Money(paisa)
    }

    pub fn from_taka(taka: i64) -> Result<Money, MoneyError> {
        taka.checked_mul(PAISA_PER_TAKA)
            .map(Money)
            .ok_or(MoneyError::Overflow)
    }

    pub fn paisa(self) -> i64 {
        self.0
    }

    pub fn is_negative(self) -> bool {
        self.0 < 0
    }

    pub fn checked_add(self, other: Money) -> Result<Money, MoneyError> {
        self.0
            .checked_add(other.0)
            .map(Money)
            .ok_or(MoneyError::Overflow)
    }

    pub fn checked_sub(self, other: Money) -> Result<Money, MoneyError> {
        self.0
            .checked_sub(other.0)
            .map(Money)
            .ok_or(MoneyError::Overflow)
    }

    pub fn checked_times(self, quantity: u32) -> Result<Money, MoneyError> {
        self.0
            .checked_mul(i64::from(quantity))
            .map(Money)
            .ok_or(MoneyError::Overflow)
    }

    /// `self × numerator ÷ denominator`, to the nearest paisa. **The one place money is rounded.**
    /// Exactly half goes toward plus infinity (spec/05 4.1): 12.5 → 13, -12.5 → -12.
    pub fn rounded_share(self, numerator: i64, denominator: i64) -> Result<Money, MoneyError> {
        if denominator <= 0 {
            return Err(MoneyError::BadDivisor);
        }
        // floor((2·amount·numerator + denominator) / (2·denominator)), in 128 bits so the way there cannot overflow
        let denominator = i128::from(denominator);
        let rounded = i128::from(self.0)
            .checked_mul(i128::from(numerator))
            .and_then(|exact| exact.checked_mul(2))
            .and_then(|twice| twice.checked_add(denominator))
            .zip(denominator.checked_mul(2))
            .and_then(|(top, bottom)| top.checked_div_euclid(bottom))
            .ok_or(MoneyError::Overflow)?;

        i64::try_from(rounded)
            .map(Money)
            .map_err(|_| MoneyError::Overflow)
    }

    /// The amount for a sentence a person reads: `৳1,02,640` (lakh grouping, as the old admin wrote it).
    pub fn shown(self) -> String {
        let plain = self.taka_text();
        let unsigned = plain.strip_prefix('-').unwrap_or(&plain);
        let (taka, paisa) = unsigned.split_once('.').unwrap_or((unsigned, ""));
        // the last three digits, then twos
        let digits = taka.chars().count();
        let mut marked = String::new();
        for (place, digit) in taka.chars().enumerate() {
            let left = digits.saturating_sub(place);
            if place > 0 && left >= 3 && left.checked_rem(2) == Some(1) {
                marked.push(',');
            }
            marked.push(digit);
        }
        let sign = if self.is_negative() { "-" } else { "" };
        let point = if paisa.is_empty() { "" } else { "." };
        format!("{sign}৳{marked}{point}{paisa}")
    }

    /// The amount in taka with always two decimals, e.g. `544.05` or `295.00`: what goes into a downloaded file.
    pub fn taka_fixed(self) -> String {
        let text = self.taka_text();
        if text.contains('.') {
            text
        } else {
            format!("{text}.00")
        }
    }

    /// The amount in taka as decimal text, e.g. `544.05` or `295`: what goes out as a JSON number.
    pub fn taka_text(self) -> String {
        let sign = if self.is_negative() { "-" } else { "" };
        let size = self.0.unsigned_abs();
        let per_taka = PAISA_PER_TAKA.unsigned_abs();
        // dividing by 100 cannot fail or overflow
        let (taka, paisa) = (
            size.checked_div(per_taka).unwrap_or_default(),
            size.checked_rem(per_taka).unwrap_or_default(),
        );

        if paisa == 0 {
            format!("{sign}{taka}")
        } else {
            format!("{sign}{taka}.{paisa:02}")
        }
    }
}
