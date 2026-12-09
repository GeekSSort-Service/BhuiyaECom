//! The part of a web address that names a product or category (spec/04, 4.1).

const LONGEST_MADE: usize = 60;
const LONGEST_TYPED: usize = 100;

/// Lower case letters and digits, joined by single dashes. A title with none of those (all Bangla, say) is `item`.
pub fn slug(title: &str) -> String {
    let words: Vec<String> = title
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_owned)
        .collect();
    let cut: String = words.join("-").chars().take(LONGEST_MADE).collect();
    let cut = cut.trim_end_matches('-');
    if cut.is_empty() {
        "item".to_owned()
    } else {
        cut.to_owned()
    }
}

/// The shape a handle typed by a person must have.
pub fn is_handle(text: &str) -> bool {
    text.len() <= LONGEST_TYPED
        && text.split('-').all(|part| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        })
}

#[cfg(test)]
mod tests {
    use super::{is_handle, slug};

    #[test]
    fn lower_case_letters_and_digits_joined_by_dashes() {
        assert_eq!(
            slug("  Sample Cream (50 g) -- NEW!  "),
            "sample-cream-50-g-new"
        );
        assert_eq!(slug("100% Pure"), "100-pure");
    }

    #[test]
    fn a_title_with_no_english_letters_gets_a_plain_name() {
        assert_eq!(slug("ক্রিম"), "item");
        assert_eq!(slug("!!!"), "item");
        assert_eq!(slug(""), "item");
    }

    #[test]
    fn long_titles_are_cut_and_never_end_in_a_dash() {
        let long = format!("{} tail", "a".repeat(59));

        assert_eq!(slug(&long), "a".repeat(59));
        assert!(is_handle(&slug(&long)));
    }

    #[test]
    fn a_typed_handle_has_the_same_shape() {
        for good in ["a", "sample-cream-50g", "2-in-1"] {
            assert!(is_handle(good), "{good}");
        }
        for bad in [
            "",
            "-a",
            "a-",
            "a--b",
            "A",
            "a b",
            "a/b",
            "ক",
            &"a".repeat(101),
        ] {
            assert!(!is_handle(bad), "{bad}");
        }
    }
}
