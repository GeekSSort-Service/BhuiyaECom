//! Buyers' reviews (spec/06 2.5, rule V): what a review may hold, its states, and the stars shown for a product.

#[cfg(test)]
mod tests;

/// Up to four photos per review.
pub const MOST_PHOTOS: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// Waiting for the owner. Not on the website.
    Pending,
    Published,
    Hidden,
}

impl Status {
    pub const ALL: [Status; 3] = [Status::Pending, Status::Published, Status::Hidden];

    pub fn parse(word: &str) -> Option<Status> {
        Status::ALL
            .into_iter()
            .find(|status| status.as_str() == word)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Status::Pending => "pending",
            Status::Published => "published",
            Status::Hidden => "hidden",
        }
    }

    /// For History: "Published", "Hidden", "Back to waiting".
    pub fn shown(self) -> &'static str {
        match self {
            Status::Pending => "Back to waiting",
            Status::Published => "Published",
            Status::Hidden => "Hidden",
        }
    }
}

/// What a shopper typed, already without the spaces around it.
pub struct Draft<'a> {
    pub name: &'a str,
    pub rating: i64,
    pub title: Option<&'a str>,
    pub body: &'a str,
    pub photos: usize,
}

/// The first rule a review breaks, in words for the shopper; `None` when it is fine.
pub fn problem(draft: &Draft<'_>) -> Option<&'static str> {
    let length = |text: &str| text.chars().count();
    if !(2..=60).contains(&length(draft.name)) {
        return Some("Please write your name (2 to 60 letters)");
    }
    if !(1..=5).contains(&draft.rating) {
        return Some("Please choose 1 to 5 stars");
    }
    if draft.title.is_some_and(|title| length(title) > 120) {
        return Some("The title can be at most 120 letters");
    }
    if length(draft.body) < 10 {
        return Some("Please write at least a sentence");
    }
    if length(draft.body) > 2000 {
        return Some("A review can be at most 2000 letters");
    }
    if draft.photos > MOST_PHOTOS {
        return Some("Up to 4 photos");
    }
    None
}

/// The shop's public reply: up to 1000 letters; empty takes it away.
pub fn reply_problem(reply: &str) -> Option<&'static str> {
    (reply.chars().count() > 1000).then_some("A reply can be at most 1000 letters")
}

/// The average of `count` ratings adding up to `sum`, in tenths of a star, half a tenth going up: 4.25 is 43.
/// `None` when there are none (or the figures are impossible).
pub fn average_tenths(sum: i64, count: i64) -> Option<i64> {
    if count <= 0 || sum < 0 {
        return None;
    }
    // (sum × 10 + count ÷ 2) ÷ count, kept whole: (sum × 20 + count) ÷ (count × 2)
    let top = sum.checked_mul(20)?.checked_add(count)?;
    top.checked_div(count.checked_mul(2)?)
}

/// Tenths of a star as the website reads them: `4.3`, `5`, `0`.
pub fn tenths_text(tenths: i64) -> String {
    let whole = tenths.checked_div(10).unwrap_or(0);
    let tenth = tenths.checked_rem(10).unwrap_or(0).unsigned_abs();
    if tenth == 0 {
        whole.to_string()
    } else {
        format!("{whole}.{tenth}")
    }
}
