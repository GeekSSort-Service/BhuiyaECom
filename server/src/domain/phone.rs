//! Papua New Guinea mobile numbers, stored as `+675XXXXXXXX` (E.164: a plus, the country code, 8 digits).
//! A mobile number is 8 digits starting with 7. That comes from general knowledge, not from the regulator's numbering plan
//! (docs/png-conversion-plan.md, risk 2): change `is_mobile` only, and the storefront's `pngPhoneRules`, nothing else knows it.

#[cfg(test)]
mod tests;

/// The country code, digits only.
pub const COUNTRY_CODE: &str = "675";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Phone(String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("not a valid Papua New Guinea mobile number")]
pub struct InvalidPhone;

impl Phone {
    pub fn parse(typed: &str) -> Result<Phone, InvalidPhone> {
        // everything that is not a digit is dropped: spaces, dashes, brackets, the plus, and any words around the number
        let digits: String = typed.chars().filter(char::is_ascii_digit).collect();

        // with the country code (675, or 00675 when dialled from abroad) or without it
        let local = digits
            .strip_prefix("00")
            .unwrap_or(&digits)
            .strip_prefix(COUNTRY_CODE)
            .filter(|rest| rest.len() == 8)
            .unwrap_or(digits.as_str());

        if is_mobile(local) {
            Ok(Phone(format!("+{COUNTRY_CODE}{local}")))
        } else {
            Err(InvalidPhone)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The digits a gateway or ad platform wants: the country code and the number, without the plus.
    pub fn international(&self) -> &str {
        self.0.trim_start_matches('+')
    }
}

/// A Bangla digit as its ASCII twin; any other character as it is.
pub fn ascii_digit(typed: char) -> char {
    match typed {
        '০' => '0',
        '১' => '1',
        '২' => '2',
        '৩' => '3',
        '৪' => '4',
        '৫' => '5',
        '৬' => '6',
        '৭' => '7',
        '৮' => '8',
        '৯' => '9',
        other => other,
    }
}

/// `^7[0-9]{7}$`, the same as the storefront's rule. The text holds ASCII digits only.
fn is_mobile(digits: &str) -> bool {
    digits.len() == 8 && digits.starts_with('7') && digits.bytes().all(|b| b.is_ascii_digit())
}
