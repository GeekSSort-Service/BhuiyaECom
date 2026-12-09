//! Blog posts (spec/07 2.3): the web address made from a title, reading time, and what a post's HTML may contain.

use std::collections::{HashMap, HashSet};

#[cfg(test)]
mod tests;

/// The longest web address made from a title or typed (spec/07 2.3.1).
const LONGEST_SLUG: usize = 90;
/// `base`, then `base-2` up to `base-199`; after that the time is added.
const LAST_SUFFIX: u32 = 199;
const WORDS_A_MINUTE: usize = 200;

/// A mark joined to the letter before it (a vowel sign, the hasanta, an accent). Rust has no test for these, so the
/// blocks of the scripts a shop here writes in are listed: Bangla, Devanagari, Arabic and the combining accents.
fn is_mark(c: char) -> bool {
    matches!(c,
        '\u{0300}'..='\u{036F}'
        | '\u{0610}'..='\u{061A}'
        | '\u{064B}'..='\u{065F}'
        | '\u{0670}'
        | '\u{06D6}'..='\u{06ED}'
        | '\u{0900}'..='\u{0903}'
        | '\u{093A}'..='\u{094F}'
        | '\u{0951}'..='\u{0957}'
        | '\u{0962}'..='\u{0963}'
        | '\u{0981}'..='\u{0983}'
        | '\u{09BC}'
        | '\u{09BE}'..='\u{09C4}'
        | '\u{09C7}'..='\u{09C8}'
        | '\u{09CB}'..='\u{09CD}'
        | '\u{09D7}'
        | '\u{09E2}'..='\u{09E3}'
        | '\u{09FE}'
        | '\u{1AB0}'..='\u{1AFF}'
        | '\u{1DC0}'..='\u{1DFF}'
        | '\u{20D0}'..='\u{20FF}'
        | '\u{FE20}'..='\u{FE2F}')
}

/// The web address of a post, from its title or what was typed: lower case; letters (Bangla too), their marks and
/// digits kept; spaces and underscores become one dash; everything else dropped; at most 90 letters. Nothing left is
/// `post`.
pub fn slug(text: &str) -> String {
    let mut made = String::new();
    let mut dash = false;
    for c in text.to_lowercase().chars() {
        if c.is_alphanumeric() || is_mark(c) {
            if dash && !made.is_empty() {
                made.push('-');
            }
            dash = false;
            made.push(c);
        } else if c.is_whitespace() || c == '_' || c == '-' {
            dash = true;
        }
    }
    let cut: String = made.chars().take(LONGEST_SLUG).collect();
    let cut = cut.trim_end_matches('-');
    if cut.is_empty() {
        "post".to_owned()
    } else {
        cut.to_owned()
    }
}

/// The first of `base`, `base-2` … `base-199` that no other post has. `None`: all are taken, add the time instead.
pub fn free_slug(base: &str, taken: &HashSet<String>) -> Option<String> {
    if !taken.contains(base) {
        return Some(base.to_owned());
    }
    (2..=LAST_SUFFIX)
        .map(|n| format!("{base}-{n}"))
        .find(|wanted| !taken.contains(wanted))
}

/// The words a reader reads: the text between the tags.
pub fn words(html: &str) -> usize {
    let mut text = String::with_capacity(html.len());
    let mut inside = false;
    for c in html.chars() {
        match c {
            '<' => {
                inside = true;
                text.push(' ');
            }
            '>' if inside => inside = false,
            _ if !inside => text.push(c),
            _ => {}
        }
    }
    text.split_whitespace()
        .filter(|word| *word != "&nbsp;")
        .count()
}

/// Minutes to read, at 200 words a minute, rounded, at least 1.
pub fn reading_minutes(words: usize) -> usize {
    words
        .checked_add(WORDS_A_MINUTE / 2)
        .and_then(|w| w.checked_div(WORDS_A_MINUTE))
        .unwrap_or(usize::MAX)
        .max(1)
}

/// What a post's text may contain. Everything else is taken out: scripts and styles with what is inside them, every
/// other tag leaving its text, every attribute not listed (so no `onclick`, `style` or `class`), and links or pictures
/// whose address is not `http`, `https` or `mailto` (`javascript:`, `data:`). An address inside the shop (`/products/x`)
/// is kept. Links get `rel="noopener noreferrer"`.
pub fn clean_html(html: &str) -> String {
    let tags: HashSet<&str> = [
        "p",
        // some browsers' editors make a <div> for each line; taken out, the lines would run together
        "div",
        "br",
        "h2",
        "h3",
        "h4",
        "strong",
        "b",
        "em",
        "i",
        "u",
        "s",
        "a",
        "ul",
        "ol",
        "li",
        "blockquote",
        "hr",
        "img",
        "figure",
        "figcaption",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
        "code",
        "pre",
    ]
    .into_iter()
    .collect();
    let attributes: HashMap<&str, HashSet<&str>> = [
        ("a", ["href", "title"].into_iter().collect()),
        (
            "img",
            ["src", "alt", "title", "width", "height"]
                .into_iter()
                .collect(),
        ),
        ("th", ["colspan", "rowspan"].into_iter().collect()),
        ("td", ["colspan", "rowspan"].into_iter().collect()),
    ]
    .into_iter()
    .collect();
    ammonia::Builder::empty()
        .tags(tags)
        .tag_attributes(attributes)
        .generic_attributes(HashSet::new())
        .url_schemes(["http", "https", "mailto"].into_iter().collect())
        .url_relative(ammonia::UrlRelative::PassThrough)
        .link_rel(Some("noopener noreferrer"))
        .strip_comments(true)
        .clean(html)
        .to_string()
}
