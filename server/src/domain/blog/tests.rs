use std::collections::HashSet;

use super::{clean_html, free_slug, reading_minutes, slug, words};

#[test]
fn a_slug_keeps_letters_and_digits_and_joins_words_with_one_dash() {
    assert_eq!(
        slug("  How to Store Rice (5 kg)  "),
        "how-to-store-rice-5-kg"
    );
    assert_eq!(slug("Tips__and -- tricks!"), "tips-and-tricks");
    assert_eq!(slug("100% Pure"), "100-pure");
    assert_eq!(slug("!!!"), "post");
    assert_eq!(slug(""), "post");
}

#[test]
fn a_bangla_title_keeps_its_vowel_signs_and_hasanta() {
    // ক্রিম: ক, hasanta, র, the i sign, ম
    assert_eq!(slug("ক্রিম"), "ক্রিম");
    assert_eq!(slug("শীতের ত্বকের যত্ন"), "শীতের-ত্বকের-যত্ন");
    assert_eq!(slug("চাঁদ।"), "চাঁদ");
    assert_eq!(slug("Rice ২০২৬"), "rice-২০২৬");
}

#[test]
fn a_slug_is_at_most_90_letters_and_does_not_end_with_a_dash() {
    let long = "word ".repeat(40);
    let made = slug(&long);
    assert!(made.chars().count() <= 90);
    assert!(!made.ends_with('-'));
}

#[test]
fn a_taken_slug_gets_the_first_free_number() {
    let taken: HashSet<String> = ["rice", "rice-2", "rice-3"]
        .into_iter()
        .map(str::to_owned)
        .collect();
    assert_eq!(free_slug("oil", &taken).as_deref(), Some("oil"));
    assert_eq!(free_slug("rice", &taken).as_deref(), Some("rice-4"));
    let all: HashSet<String> = std::iter::once("tea".to_owned())
        .chain((2_u32..=199).map(|n| format!("tea-{n}")))
        .collect();
    assert_eq!(free_slug("tea", &all), None);
}

#[test]
fn reading_time_is_words_over_200_rounded_and_at_least_a_minute() {
    assert_eq!(reading_minutes(0), 1);
    assert_eq!(reading_minutes(299), 1);
    assert_eq!(reading_minutes(300), 2);
    assert_eq!(reading_minutes(1_000), 5);
    assert_eq!(reading_minutes(usize::MAX), usize::MAX);
}

#[test]
fn words_are_counted_between_the_tags() {
    assert_eq!(
        words("<h2>Two words</h2><p>and <strong>three</strong> more</p>"),
        5
    );
    assert_eq!(words(""), 0);
}

#[test]
fn scripts_event_handlers_and_bad_links_are_taken_out() {
    let dirty = concat!(
        "<p onclick=\"steal()\" style=\"color:red\" class=\"x\">Hello <script>alert(1)</script>",
        "<a href=\"javascript:alert(1)\">bad</a> <a href=\"https://example.com/a\" target=\"_blank\">good</a>",
        "<a href=\"/products/sample-soap\">soap</a> <a href=\"mailto:shop@example.com\">mail</a></p>",
        "<img src=\"data:image/png;base64,AAAA\" onerror=\"steal()\"><img src=\"https://example.com/p.jpg\" alt=\"A\">",
        "<iframe src=\"https://example.com\"></iframe><style>p{}</style><!-- note -->",
        "<svg><g onload=\"steal()\"></g></svg><form><input value=\"x\"></form><h1>Big</h1>"
    );
    let clean = clean_html(dirty);
    assert_eq!(
        clean,
        concat!(
            "<p>Hello <a rel=\"noopener noreferrer\">bad</a> ",
            "<a href=\"https://example.com/a\" rel=\"noopener noreferrer\">good</a>",
            "<a href=\"/products/sample-soap\" rel=\"noopener noreferrer\">soap</a> ",
            "<a href=\"mailto:shop@example.com\" rel=\"noopener noreferrer\">mail</a></p>",
            "<img><img src=\"https://example.com/p.jpg\" alt=\"A\">Big"
        )
    );
}

#[test]
fn the_editors_own_tags_stay_as_they_are() {
    let html = concat!(
        "<h2>Section</h2><p><strong>Bold</strong>, <em>italic</em> and <u>under</u>.</p>",
        "<ul><li>One</li></ul><ol><li>Two</li></ol><blockquote>Said</blockquote><hr>",
        "<h3>Smaller</h3><p>শীতের যত্ন<br>next line</p>"
    );
    assert_eq!(clean_html(html), html);
    // cleaning twice changes nothing
    assert_eq!(clean_html(&clean_html(html)), html);
}

#[test]
fn lines_an_editor_wrote_as_divs_stay_apart() {
    assert_eq!(
        clean_html("one<div>two</div><div class=\"x\" onclick=\"steal()\">three</div>"),
        "one<div>two</div><div>three</div>"
    );
}
