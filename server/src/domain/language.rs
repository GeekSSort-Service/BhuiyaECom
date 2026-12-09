//! The language of the admin screens (spec/08 §1.7): one for the whole shop. English until the owner picks Bangla.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Language {
    #[default]
    English,
    Bangla,
}

impl Language {
    /// The code the screens use and the setting keeps: `en` or `bn`.
    pub fn code(self) -> &'static str {
        match self {
            Language::English => "en",
            Language::Bangla => "bn",
        }
    }

    /// For History.
    pub fn name(self) -> &'static str {
        match self {
            Language::English => "English",
            Language::Bangla => "Bangla",
        }
    }

    /// Only the two codes; anything else is not a language these screens have.
    pub fn from_code(code: &str) -> Option<Self> {
        match code {
            "en" => Some(Language::English),
            "bn" => Some(Language::Bangla),
            _ => None,
        }
    }

    /// What is stored, read leniently: a missing or broken value is English, never an error.
    pub fn stored(code: Option<&str>) -> Self {
        code.and_then(Self::from_code).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::Language;

    #[test]
    fn the_two_codes_go_there_and_back() {
        for language in [Language::English, Language::Bangla] {
            assert_eq!(Language::from_code(language.code()), Some(language));
        }
        assert_eq!(Language::Bangla.name(), "Bangla");
    }

    #[test]
    fn anything_else_is_refused_and_reads_as_english() {
        for wrong in ["", "fr", "BN", " bn", "bangla"] {
            assert_eq!(Language::from_code(wrong), None, "{wrong}");
            assert_eq!(Language::stored(Some(wrong)), Language::English);
        }
        assert_eq!(Language::stored(None), Language::English);
        assert_eq!(Language::stored(Some("bn")), Language::Bangla);
    }
}
