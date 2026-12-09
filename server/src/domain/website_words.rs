//! The owner's words on every product page, and the shop window's switches (spec/07 §2.5 `kc_product_page` and
//! `kc_display`). Each text is an English box and a Bangla box; an empty box means "the website's own wording".

use serde::{Deserialize, Serialize};

/// The longest text in one box.
pub const LONGEST_TEXT: usize = 200;
/// The promise strip has exactly this many lines.
pub const STRIP_LINES: usize = 3;
pub const MOST_COMPARE_ROWS: usize = 6;
pub const MOST_PACKS: usize = 5;
/// A pack is 1 to this many pieces.
pub const BIGGEST_PACK: u8 = 10;
/// Shown when the owner chose none.
pub const STANDARD_PACKS: [u8; 3] = [1, 2, 3];
/// The longest picture path kept for the home banner.
pub const LONGEST_PICTURE: usize = 1000;

/// One text in two languages.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = WordsPair)]
pub struct Pair {
    #[serde(default)]
    pub en: String,
    #[serde(default)]
    pub bn: String,
}

impl Pair {
    fn cleaned(&self) -> Pair {
        Pair {
            en: self.en.trim().to_owned(),
            bn: self.bn.trim().to_owned(),
        }
    }

    fn is_empty(&self) -> bool {
        self.en.is_empty() && self.bn.is_empty()
    }

    fn fits(&self) -> bool {
        [&self.en, &self.bn]
            .iter()
            .all(|text| text.trim().chars().count() <= LONGEST_TEXT)
    }
}

const fn on() -> bool {
    true
}

/// The promise line at the top of the page: `{dhaka}` is filled in by the website.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = WordsStrip)]
pub struct Strip {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub lines: Vec<Pair>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = WordsCompareRow)]
pub struct CompareRow {
    /// The question.
    #[serde(default)]
    pub q: Pair,
    /// This shop's answer.
    #[serde(default)]
    pub us: Pair,
    /// Other online sellers' answer: a claim about others, so the owner must be able to stand by it.
    #[serde(default)]
    pub them: Pair,
}

/// The comparison table: `{request_days}` and `{return_days}` are filled in by the website.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = WordsCompare)]
pub struct Compare {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub title: Pair,
    /// Empty: the website's standard rows.
    #[serde(default)]
    pub rows: Vec<CompareRow>,
}

/// "Need help choosing?": `{hours}` is filled in by the website.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = WordsHelp)]
pub struct Help {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub title: Pair,
    #[serde(default)]
    pub text: Pair,
}

/// "Choose a pack": how many pieces the buttons offer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = WordsPacks)]
pub struct Packs {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub options: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
pub struct ProductPage {
    pub strip: Strip,
    pub compare: Compare,
    pub help: Help,
    pub packs: Packs,
}

impl Default for ProductPage {
    fn default() -> Self {
        ProductPage {
            strip: Strip {
                on: true,
                lines: Vec::new(),
            },
            compare: Compare {
                on: true,
                title: Pair::default(),
                rows: Vec::new(),
            },
            help: Help {
                on: true,
                title: Pair::default(),
                text: Pair::default(),
            },
            packs: Packs {
                on: true,
                options: Vec::new(),
            },
        }
        .normalized()
    }
}

/// Why words sent by the screen were refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Problem {
    TooLong,
    TooManyLines,
    TooManyRows,
    TooManyPacks,
    PackSize,
}

impl Problem {
    pub fn words(self) -> String {
        match self {
            Problem::TooLong => format!("A text can be at most {LONGEST_TEXT} letters"),
            Problem::TooManyLines => format!("The promise line has {STRIP_LINES} parts at most"),
            Problem::TooManyRows => format!("The comparison has {MOST_COMPARE_ROWS} rows at most"),
            Problem::TooManyPacks => format!("Offer {MOST_PACKS} packs at most"),
            Problem::PackSize => format!("A pack is 1 to {BIGGEST_PACK} pieces"),
        }
    }
}

impl Strip {
    /// Refuses what the screen could not have sent.
    pub fn check(&self) -> Result<(), Problem> {
        if self.lines.len() > STRIP_LINES {
            return Err(Problem::TooManyLines);
        }
        if self.lines.iter().all(Pair::fits) {
            Ok(())
        } else {
            Err(Problem::TooLong)
        }
    }

    /// Always exactly three lines.
    pub fn normalized(&self) -> Strip {
        let mut lines: Vec<Pair> = self
            .lines
            .iter()
            .take(STRIP_LINES)
            .map(Pair::cleaned)
            .collect();
        lines.resize(STRIP_LINES, Pair::default());
        Strip { on: self.on, lines }
    }
}

impl Compare {
    pub fn check(&self) -> Result<(), Problem> {
        if self.rows.len() > MOST_COMPARE_ROWS {
            return Err(Problem::TooManyRows);
        }
        let pairs = std::iter::once(&self.title)
            .chain(self.rows.iter().flat_map(|r| [&r.q, &r.us, &r.them]));
        if pairs.into_iter().all(Pair::fits) {
            Ok(())
        } else {
            Err(Problem::TooLong)
        }
    }

    /// A row is kept only when its question and both answers have some words.
    pub fn normalized(&self) -> Compare {
        Compare {
            on: self.on,
            title: self.title.cleaned(),
            rows: self
                .rows
                .iter()
                .map(|r| CompareRow {
                    q: r.q.cleaned(),
                    us: r.us.cleaned(),
                    them: r.them.cleaned(),
                })
                .filter(|r| !r.q.is_empty() && !r.us.is_empty() && !r.them.is_empty())
                .take(MOST_COMPARE_ROWS)
                .collect(),
        }
    }
}

impl Help {
    pub fn check(&self) -> Result<(), Problem> {
        if self.title.fits() && self.text.fits() {
            Ok(())
        } else {
            Err(Problem::TooLong)
        }
    }

    pub fn normalized(&self) -> Help {
        Help {
            on: self.on,
            title: self.title.cleaned(),
            text: self.text.cleaned(),
        }
    }
}

impl Packs {
    pub fn check(&self) -> Result<(), Problem> {
        if self.options.len() > MOST_PACKS {
            return Err(Problem::TooManyPacks);
        }
        if self.options.iter().all(|n| (1..=BIGGEST_PACK).contains(n)) {
            Ok(())
        } else {
            Err(Problem::PackSize)
        }
    }

    /// Sorted, each once; none chosen is 1, 2 and 3.
    pub fn normalized(&self) -> Packs {
        let mut options: Vec<u8> = self
            .options
            .iter()
            .copied()
            .filter(|n| (1..=BIGGEST_PACK).contains(n))
            .collect();
        options.sort_unstable();
        options.dedup();
        options.truncate(MOST_PACKS);
        if options.is_empty() {
            options = STANDARD_PACKS.to_vec();
        }
        Packs {
            on: self.on,
            options,
        }
    }
}

impl ProductPage {
    /// What is kept and shown: a stored value of an older or broken shape still reads as a complete one.
    pub fn normalized(&self) -> ProductPage {
        ProductPage {
            strip: self.strip.normalized(),
            compare: self.compare.normalized(),
            help: self.help.normalized(),
            packs: self.packs.normalized(),
        }
    }

    /// The blocks that differ, by the names the screen uses: `strip, packs`.
    pub fn changed_blocks(&self, after: &ProductPage) -> Vec<&'static str> {
        [
            (self.strip != after.strip, "promise line"),
            (self.compare != after.compare, "comparison"),
            (self.help != after.help, "help box"),
            (self.packs != after.packs, "packs"),
        ]
        .into_iter()
        .filter_map(|(changed, name)| changed.then_some(name))
        .collect()
    }
}

/// The shop window: the "% off" sticker over products, and the first picture of the home banner.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Display {
    pub discount_pill: bool,
    /// An uploaded picture's path.
    pub hero_image: Option<String>,
}

impl Display {
    /// `"% off" sticker shown → hidden; first slide picture added` for History.
    pub fn differences(&self, after: &Display) -> Vec<String> {
        let mut parts = Vec::new();
        let sticker = |on: bool| if on { "shown" } else { "hidden" };
        if self.discount_pill != after.discount_pill {
            parts.push(format!(
                "\"% off\" sticker {} → {}",
                sticker(self.discount_pill),
                sticker(after.discount_pill)
            ));
        }
        match (&self.hero_image, &after.hero_image) {
            (None, Some(_)) => parts.push("first slide picture added".to_owned()),
            (Some(_), None) => parts.push("first slide picture removed".to_owned()),
            (Some(was), Some(now)) if was != now => {
                parts.push("first slide picture changed".to_owned());
            }
            _ => {}
        }
        parts
    }
}

#[cfg(test)]
mod tests;
