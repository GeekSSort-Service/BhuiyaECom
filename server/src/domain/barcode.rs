//! The shop's own barcodes, for a product whose pack has none: printed on a label and stuck on it.
//!
//! A code is `20`, a number of ten digits, and the EAN-13 check digit: 13 digits in all. Codes that start with `20`
//! are kept by the barcode authority for a shop's own use, so they never clash with a maker's barcode.

/// The largest number that fits in the ten digits.
pub const LAST_NUMBER: i64 = 9_999_999_999;

/// The code for the shop's `number`th barcode; `None` when the number is not 1 to [`LAST_NUMBER`].
pub fn shop_code(number: i64) -> Option<String> {
    if !(1..=LAST_NUMBER).contains(&number) {
        return None;
    }
    let body = format!("20{number:010}");
    Some(format!("{body}{}", check_digit(&body)?))
}

/// The EAN check digit of twelve digits: from the left, weights 1 and 3 by turns.
fn check_digit(digits: &str) -> Option<u32> {
    let mut sum = 0_u32;
    for (i, c) in digits.chars().enumerate() {
        let weight = if i % 2 == 0 { 1 } else { 3 };
        sum = sum.checked_add(c.to_digit(10)?.checked_mul(weight)?)?;
    }
    10_u32.checked_sub(sum % 10).map(|d| d % 10)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_is_twenty_then_ten_digits_then_the_check_digit() {
        let code = shop_code(1).unwrap_or_default();
        assert_eq!(code.len(), 13);
        assert!(code.starts_with("200000000001"));
        assert_eq!(shop_code(LAST_NUMBER).unwrap_or_default().len(), 13);
    }

    #[test]
    fn the_check_digit_is_the_standard_one() {
        // a well-known valid EAN-13: 4006381333931
        assert_eq!(check_digit("400638133393"), Some(1));
        // 2000000000015: 2*1 + 1*3 = 5, so 5
        assert_eq!(shop_code(1).as_deref(), Some("2000000000015"));
        // 2*1 + 1*1 = 3, so 7
        assert_eq!(check_digit("200000000010"), Some(7));
        // a sum that ends in 0 has check digit 0, not 10
        assert_eq!(check_digit("000000000000"), Some(0));
    }

    #[test]
    fn numbers_outside_ten_digits_make_no_code() {
        assert_eq!(shop_code(0), None);
        assert_eq!(shop_code(-5), None);
        assert_eq!(shop_code(LAST_NUMBER.saturating_add(1)), None);
    }

    #[test]
    fn different_numbers_make_different_codes() {
        let codes: std::collections::BTreeSet<_> = (1..=500).filter_map(shop_code).collect();
        assert_eq!(codes.len(), 500);
    }
}
