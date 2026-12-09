//! Bangladeshi mobile numbers, stored as `01XXXXXXXXX` (spec/02, R1; the website reads them the same way).

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Phone(String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("not a valid Bangladeshi mobile number")]
pub struct InvalidPhone;

impl Phone {
    pub fn parse(typed: &str) -> Result<Phone, InvalidPhone> {
        // Bangla digits become ASCII digits first; everything that is then not a digit is dropped
        let digits: String = typed
            .chars()
            .map(ascii_digit)
            .filter(char::is_ascii_digit)
            .collect();

        // the country code, written 880 or 88
        let local = digits.strip_prefix("88").unwrap_or(&digits);
        let local = if local.len() == 10 && local.starts_with('1') {
            format!("0{local}")
        } else {
            local.to_owned()
        };

        if is_mobile(&local) {
            Ok(Phone(local))
        } else {
            Err(InvalidPhone)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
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

/// `^01[3-9][0-9]{8}$`, the same as the database check. The text holds ASCII digits only.
fn is_mobile(digits: &str) -> bool {
    digits.len() == 11
        && digits.starts_with("01")
        && matches!(digits.as_bytes().get(2), Some(b'3'..=b'9'))
}
