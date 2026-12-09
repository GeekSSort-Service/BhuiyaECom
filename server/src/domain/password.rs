//! A password the shop hands to a new member of staff (spec/06, P1).

const ALPHABET: &[u8; 31] = b"abcdefghjkmnpqrstuvwxyz23456789";
const LENGTH: usize = 10;
/// The largest multiple of the alphabet's size that fits in a byte: higher bytes would favour some characters.
const EVEN: u8 = 248;

/// Makes a password out of secure random bytes. `None` if there were not enough usable ones.
pub fn given_password(random: &[u8]) -> Option<String> {
    let made: String = random
        .iter()
        .filter(|byte| **byte < EVEN)
        .filter_map(|byte| ALPHABET.get(usize::from(*byte).checked_rem(ALPHABET.len())?))
        .take(LENGTH)
        .map(|byte| char::from(*byte))
        .collect();
    (made.len() == LENGTH).then_some(made)
}

#[cfg(test)]
mod tests {
    use super::given_password;

    #[test]
    fn ten_characters_that_cannot_be_mistaken_for_one_another() {
        let made = given_password(&[0, 1, 2, 30, 31, 32, 247, 5, 6, 7]).unwrap();

        // no i, l, o, 0 or 1; byte 31 starts the alphabet again
        assert_eq!(made, "abc9ab9fgh");
    }

    #[test]
    fn bytes_that_would_favour_some_characters_are_thrown_away() {
        // 248..=255 do not divide evenly into the 31 characters
        let random = [255, 0, 248, 0, 0, 0, 0, 0, 0, 0, 0, 0];

        assert_eq!(given_password(&random).unwrap(), "aaaaaaaaaa");
    }

    #[test]
    fn too_few_usable_bytes_give_nothing_rather_than_a_short_password() {
        assert_eq!(given_password(&[0; 9]), None);
        assert_eq!(given_password(&[255; 64]), None);
    }
}
