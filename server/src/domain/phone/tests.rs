use super::{InvalidPhone, Phone};

fn read(typed: &str) -> Result<String, InvalidPhone> {
    Phone::parse(typed).map(|phone| phone.as_str().to_owned())
}

#[test]
fn the_usual_ways_of_typing_a_number_all_become_eleven_digits() {
    for typed in [
        "01712345678",
        "+8801712345678",
        "8801712345678",
        "+88 01712-345678",
        "88 017 1234 5678",
        "(017) 1234-5678",
        "  01712345678  ",
        // the leading zero forgotten
        "1712345678",
        "881712345678",
    ] {
        assert_eq!(read(typed), Ok("01712345678".to_owned()), "{typed}");
    }
}

#[test]
fn bangla_digits_are_understood_also_mixed_with_english_ones() {
    for typed in ["০১৭১২৩৪৫৬৭৮", "০১৭১২345678", "+৮৮০১৭১২৩৪৫৬৭৮"]
    {
        assert_eq!(read(typed), Ok("01712345678".to_owned()), "{typed}");
    }
}

#[test]
fn every_mobile_operator_prefix_from_013_to_019_is_accepted() {
    for prefix in ["013", "014", "015", "016", "017", "018", "019"] {
        let typed = format!("{prefix}00000000");
        assert_eq!(read(&typed), Ok(typed.clone()));
    }
}

#[test]
fn anything_that_is_not_a_bangladeshi_mobile_number_is_refused() {
    for typed in [
        "",
        "abc",
        "0123",
        "0171234567",   // one digit short
        "017123456789", // one digit long
        "01212345678",  // 012 is not a mobile prefix
        "01012345678",
        "02712345678",   // a landline shape
        "+919812345678", // another country
        "٠١٧١٢٣٤٥٦٧٨",   // Arabic digits are not Bangla digits
    ] {
        assert_eq!(read(typed), Err(InvalidPhone), "{typed}");
    }
}

#[test]
fn other_characters_are_ignored_as_the_old_shop_does() {
    // spec/02 R1 drops everything that is not a digit; the website does the same
    assert_eq!(read("call 01712345678"), Ok("01712345678".to_owned()));
}
