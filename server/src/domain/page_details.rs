//! What a product page says besides the name, price and description (spec/08 §3.3 "Product page details", §4.4
//! "Make the page complete"; spec/04 2 the `kc_*` product keys). The old price (MRP) and the expiry month are kept
//! elsewhere (the variant's old price, the product's expiry) and are not repeated here.

use serde::{Deserialize, Serialize};

/// A long text box: benefits, how to use, ingredients, warnings, who it is for.
pub const LONGEST_LONG: usize = 4_000;
/// A short fact: made in, pack size, batch.
pub const LONGEST_SHORT: usize = 120;
pub const LONGEST_IMPORTER: usize = 200;
pub const MOST_QUESTIONS: usize = 10;
pub const LONGEST_QUESTION: usize = 300;
pub const LONGEST_ANSWER: usize = 2_000;
pub const MOST_VIDEOS: usize = 6;
pub const LONGEST_VIDEO_ADDRESS: usize = 500;
pub const LONGEST_VIDEO_TITLE: usize = 120;
/// "Lasts about" is a number of days up to a year.
pub const LONGEST_REFILL: u16 = 365;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = PageQuestion)]
pub struct Question {
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub a: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = PageVideo)]
pub struct Video {
    /// `https://` only: YouTube, Facebook or a video file.
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub title: String,
}

/// Every text may be empty: the website leaves that part out.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = PageDetails)]
pub struct PageDetails {
    /// Key benefits, one per line; a line may be `Title | one sentence`.
    #[serde(default)]
    pub highlights: String,
    /// Who it is for.
    #[serde(default)]
    pub who: String,
    #[serde(default)]
    pub how_to_use: String,
    /// One per line; a line may be `Name: what it does`.
    #[serde(default)]
    pub ingredients: String,
    #[serde(default)]
    pub warnings: String,
    /// Made in.
    #[serde(default)]
    pub origin: String,
    #[serde(default)]
    pub importer: String,
    /// How much is in the pack: `180 capsules`.
    #[serde(default)]
    pub net_qty: String,
    #[serde(default)]
    pub batch: String,
    /// Lasts about this many days: for refill reminders.
    #[serde(default)]
    pub refill_days: Option<u16>,
    #[serde(default)]
    pub faq: Vec<Question>,
    #[serde(default)]
    pub videos: Vec<Video>,
}

/// Why details sent by the screen were refused, with the box's name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Problem {
    TooLong(&'static str),
    TooManyQuestions,
    TooManyVideos,
    VideoAddress,
    RefillDays,
}

impl Problem {
    pub fn words(&self) -> String {
        match self {
            Problem::TooLong(what) => format!("{what} is too long"),
            Problem::TooManyQuestions => format!("Write {MOST_QUESTIONS} questions at most"),
            Problem::TooManyVideos => format!("Add {MOST_VIDEOS} videos at most"),
            Problem::VideoAddress => "A video's address starts with https://".to_owned(),
            Problem::RefillDays => format!("\"Lasts about\" is 1 to {LONGEST_REFILL} days"),
        }
    }
}

fn fits(text: &str, longest: usize) -> bool {
    text.trim().chars().count() <= longest
}

/// The nine parts of a complete page (spec/08 §4.4), as the owner reads them.
pub const CHECKLIST: [&str; 9] = [
    "about this product",
    "why people buy it",
    "how to use it",
    "what is inside",
    "who it is for",
    "warnings",
    "made in",
    "how much is in the pack",
    "batch number",
];

impl PageDetails {
    fn texts(&self) -> [(&'static str, &String, usize); 9] {
        [
            ("Key benefits", &self.highlights, LONGEST_LONG),
            ("Who it is for", &self.who, LONGEST_LONG),
            ("How to use", &self.how_to_use, LONGEST_LONG),
            ("What is inside", &self.ingredients, LONGEST_LONG),
            ("Warnings", &self.warnings, LONGEST_LONG),
            ("Made in", &self.origin, LONGEST_SHORT),
            ("Importer", &self.importer, LONGEST_IMPORTER),
            ("Pack size", &self.net_qty, LONGEST_SHORT),
            ("Batch number", &self.batch, LONGEST_SHORT),
        ]
    }

    /// Refuses what the screen could not have sent.
    pub fn check(&self) -> Result<(), Problem> {
        if let Some((what, _, _)) = self
            .texts()
            .into_iter()
            .find(|(_, text, longest)| !fits(text, *longest))
        {
            return Err(Problem::TooLong(what));
        }
        if self.faq.len() > MOST_QUESTIONS {
            return Err(Problem::TooManyQuestions);
        }
        if self
            .faq
            .iter()
            .any(|f| !fits(&f.q, LONGEST_QUESTION) || !fits(&f.a, LONGEST_ANSWER))
        {
            return Err(Problem::TooLong("A question or answer"));
        }
        if self.videos.len() > MOST_VIDEOS {
            return Err(Problem::TooManyVideos);
        }
        for video in &self.videos {
            let url = video.url.trim();
            if url.is_empty() {
                continue;
            }
            if !url.to_ascii_lowercase().starts_with("https://")
                || url.contains(char::is_whitespace)
                || !fits(url, LONGEST_VIDEO_ADDRESS)
            {
                return Err(Problem::VideoAddress);
            }
            if !fits(&video.title, LONGEST_VIDEO_TITLE) {
                return Err(Problem::TooLong("A video's title"));
            }
        }
        if self
            .refill_days
            .is_some_and(|days| days == 0 || days > LONGEST_REFILL)
        {
            return Err(Problem::RefillDays);
        }
        Ok(())
    }

    /// Trimmed; a question without its answer (or the other way round) and a video without an address are dropped.
    pub fn normalized(&self) -> PageDetails {
        let text = |t: &String| t.trim().to_owned();
        PageDetails {
            highlights: text(&self.highlights),
            who: text(&self.who),
            how_to_use: text(&self.how_to_use),
            ingredients: text(&self.ingredients),
            warnings: text(&self.warnings),
            origin: text(&self.origin),
            importer: text(&self.importer),
            net_qty: text(&self.net_qty),
            batch: text(&self.batch),
            refill_days: self.refill_days,
            faq: self
                .faq
                .iter()
                .map(|f| Question {
                    q: text(&f.q),
                    a: text(&f.a),
                })
                .filter(|f| !f.q.is_empty() && !f.a.is_empty())
                .collect(),
            videos: self
                .videos
                .iter()
                .map(|v| Video {
                    url: text(&v.url),
                    title: text(&v.title),
                })
                .filter(|v| !v.url.is_empty())
                .collect(),
        }
    }

    /// The parts of [`CHECKLIST`] still empty. Benefits count from two lines.
    pub fn missing(&self, description: Option<&str>) -> Vec<&'static str> {
        let benefit_lines = self
            .highlights
            .lines()
            .filter(|line| !line.trim().is_empty())
            .count();
        let filled = [
            description.is_some_and(|d| !d.trim().is_empty()),
            benefit_lines >= 2,
            !self.how_to_use.trim().is_empty(),
            !self.ingredients.trim().is_empty(),
            !self.who.trim().is_empty(),
            !self.warnings.trim().is_empty(),
            !self.origin.trim().is_empty(),
            !self.net_qty.trim().is_empty(),
            !self.batch.trim().is_empty(),
        ];
        CHECKLIST
            .into_iter()
            .zip(filled)
            .filter_map(|(name, done)| (!done).then_some(name))
            .collect()
    }

    /// The parts that differ, for History: `benefits, questions`.
    pub fn differences(&self, after: &PageDetails) -> Vec<&'static str> {
        let mut parts: Vec<&'static str> = self
            .texts()
            .into_iter()
            .zip(after.texts())
            .filter_map(|((what, was, _), (_, now, _))| (was != now).then_some(what))
            .collect();
        if self.refill_days != after.refill_days {
            parts.push("Lasts about");
        }
        if self.faq != after.faq {
            parts.push("Questions");
        }
        if self.videos != after.videos {
            parts.push("Videos");
        }
        parts
    }
}

#[cfg(test)]
mod tests {
    use super::{PageDetails, Problem, Question, Video};

    #[test]
    fn half_written_questions_and_videos_without_an_address_are_dropped() {
        let details = PageDetails {
            highlights: "  Soft | Gentle on skin \n".to_owned(),
            faq: vec![
                Question {
                    q: "Safe?".to_owned(),
                    a: " Yes ".to_owned(),
                },
                Question {
                    q: "Only a question".to_owned(),
                    a: String::new(),
                },
            ],
            videos: vec![Video {
                url: " ".to_owned(),
                title: "None".to_owned(),
            }],
            ..PageDetails::default()
        };
        let kept = details.normalized();
        assert_eq!(kept.highlights, "Soft | Gentle on skin");
        assert_eq!(
            kept.faq,
            [Question {
                q: "Safe?".to_owned(),
                a: "Yes".to_owned()
            }]
        );
        assert!(kept.videos.is_empty());
    }

    #[test]
    fn what_the_screen_could_not_send_is_refused() {
        let long = PageDetails {
            origin: "x".repeat(121),
            ..PageDetails::default()
        };
        assert_eq!(long.check(), Err(Problem::TooLong("Made in")));
        let video = PageDetails {
            videos: vec![Video {
                url: "javascript:alert(1)".to_owned(),
                title: String::new(),
            }],
            ..PageDetails::default()
        };
        assert_eq!(video.check(), Err(Problem::VideoAddress));
        let days = PageDetails {
            refill_days: Some(0),
            ..PageDetails::default()
        };
        assert_eq!(days.check(), Err(Problem::RefillDays));
        let many = PageDetails {
            faq: vec![Question::default(); 11],
            ..PageDetails::default()
        };
        assert_eq!(many.check(), Err(Problem::TooManyQuestions));
        assert_eq!(PageDetails::default().check(), Ok(()));
    }

    #[test]
    fn the_checklist_counts_nine_parts_and_benefits_from_two_lines() {
        let empty = PageDetails::default();
        assert_eq!(empty.missing(None).len(), 9);
        let some = PageDetails {
            highlights: "One line".to_owned(),
            origin: "Bangladesh".to_owned(),
            ..PageDetails::default()
        };
        let missing = some.missing(Some("A good soap"));
        assert_eq!(missing.len(), 7);
        assert!(missing.contains(&"why people buy it"));
        let two = PageDetails {
            highlights: "One\nTwo".to_owned(),
            ..some
        };
        assert!(!two.missing(Some("x")).contains(&"why people buy it"));
    }

    #[test]
    fn history_names_what_changed() {
        let before = PageDetails::default();
        let after = PageDetails {
            who: "Adults".to_owned(),
            refill_days: Some(30),
            ..PageDetails::default()
        };
        assert_eq!(before.differences(&after), ["Who it is for", "Lasts about"]);
    }
}
