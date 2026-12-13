use super::{InvalidPhone, Phone};

fn read(typed: &str) -> Result<String, InvalidPhone> {
    Phone::parse(typed).map(|phone| phone.as_str().to_owned())
}

#[test]
fn the_usual_ways_of_typing_a_number_all_become_the_one_stored_form() {
    for typed in [
        "71234567",
        "7123 4567",
        "7123-4567",
        "+67571234567",
        "+675 7123 4567",
        "675 7123 4567",
        "67571234567",
        "0067571234567",
        "(675) 7123-4567",
        "  71234567  ",
    ] {
        assert_eq!(read(typed), Ok("+67571234567".to_owned()), "{typed}");
    }
}

#[test]
fn the_stored_form_is_plus_the_country_code_and_eight_digits() {
    assert_eq!(read("70000000"), Ok("+67570000000".to_owned()));
    assert_eq!(read("79999999"), Ok("+67579999999".to_owned()));
}

#[test]
fn anything_that_is_not_a_papua_new_guinea_mobile_number_is_refused() {
    for typed in [
        "",
        "abc",
        "7123",        // far too short
        "7123456",     // one digit short
        "712345678",   // one digit long
        "61234567",    // a mobile starts with 7
        "32123456",    // a landline shape
        "01712345678", // a Bangladesh number
        "+8801712345678",
        "+6171234567", // another country's code
        "+919812345678",
        "+67561234567", // right country, not a mobile
        "٧١٢٣٤٥٦٧",     // other scripts' digits are not digits here
    ] {
        assert_eq!(read(typed), Err(InvalidPhone), "{typed}");
    }
}

#[test]
fn other_characters_are_ignored_like_the_website_does() {
    assert_eq!(read("call 7123 4567"), Ok("+67571234567".to_owned()));
}
