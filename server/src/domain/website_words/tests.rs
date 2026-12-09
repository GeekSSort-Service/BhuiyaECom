use super::{Compare, CompareRow, Display, Packs, Pair, Problem, ProductPage, Strip};

fn pair(en: &str, bn: &str) -> Pair {
    Pair {
        en: en.to_owned(),
        bn: bn.to_owned(),
    }
}

#[test]
fn nothing_saved_means_every_block_on_with_the_websites_own_words() {
    let page = ProductPage::default();
    assert!(page.strip.on && page.compare.on && page.help.on && page.packs.on);
    assert_eq!(page.strip.lines, vec![Pair::default(); 3]);
    assert!(page.compare.rows.is_empty());
    assert_eq!(page.packs.options, [1, 2, 3]);
}

#[test]
fn the_promise_line_always_has_three_parts_trimmed() {
    let strip = Strip {
        on: false,
        lines: vec![pair("  Fast delivery ", "")],
    };
    assert_eq!(
        strip.normalized().lines,
        [pair("Fast delivery", ""), Pair::default(), Pair::default()]
    );
    assert!(!strip.normalized().on);
    let four = Strip {
        on: true,
        lines: vec![Pair::default(); 4],
    };
    assert_eq!(four.check(), Err(Problem::TooManyLines));
}

#[test]
fn a_comparison_row_needs_a_question_and_both_answers() {
    let row = |q: &str, us: &str, them: &str| CompareRow {
        q: pair(q, ""),
        us: pair("", us),
        them: pair(them, ""),
    };
    let compare = Compare {
        on: true,
        title: pair(" Why us ", ""),
        rows: vec![row("Returns?", "হ্যাঁ", "No"), row("Delivery?", "", "Slow")],
    };
    let kept = compare.normalized();
    assert_eq!(kept.title, pair("Why us", ""));
    assert_eq!(kept.rows, vec![row("Returns?", "হ্যাঁ", "No")]);
    let seven = Compare {
        rows: vec![row("a", "b", "c"); 7],
        ..compare
    };
    assert_eq!(seven.check(), Err(Problem::TooManyRows));
}

#[test]
fn a_text_is_200_letters_at_most_counting_bangla_letters_not_bytes() {
    // a Bangla letter is three bytes
    let long_bangla = "ক".repeat(200);
    let strip = Strip {
        on: true,
        lines: vec![pair("", &long_bangla)],
    };
    assert_eq!(strip.check(), Ok(()));
    let too_long = Strip {
        on: true,
        lines: vec![pair(&"a".repeat(201), "")],
    };
    assert_eq!(too_long.check(), Err(Problem::TooLong));
}

#[test]
fn packs_are_sorted_each_once_and_one_to_ten() {
    let packs = Packs {
        on: true,
        options: vec![3, 1, 3, 2],
    };
    assert_eq!(packs.check(), Ok(()));
    assert_eq!(packs.normalized().options, [1, 2, 3]);
    let none = Packs {
        on: true,
        options: vec![],
    };
    assert_eq!(none.normalized().options, [1, 2, 3]);
    let big = Packs {
        on: true,
        options: vec![11],
    };
    assert_eq!(big.check(), Err(Problem::PackSize));
    let zero = Packs {
        on: true,
        options: vec![0],
    };
    assert_eq!(zero.check(), Err(Problem::PackSize));
    let six = Packs {
        on: true,
        options: vec![1, 2, 3, 4, 5, 6],
    };
    assert_eq!(six.check(), Err(Problem::TooManyPacks));
}

#[test]
fn history_names_only_the_blocks_that_changed() {
    let before = ProductPage::default();
    let mut after = before.clone();
    after.packs.options = vec![1, 5];
    after.help.on = false;
    assert_eq!(before.changed_blocks(&after), ["help box", "packs"]);
    assert!(before.changed_blocks(&before).is_empty());
}

#[test]
fn the_window_says_what_changed() {
    let off = Display::default();
    let on = Display {
        discount_pill: true,
        hero_image: Some("/static/a.jpg".to_owned()),
    };
    assert_eq!(
        off.differences(&on),
        [
            "\"% off\" sticker hidden → shown",
            "first slide picture added"
        ]
    );
    let other = Display {
        hero_image: Some("/static/b.jpg".to_owned()),
        ..on.clone()
    };
    assert_eq!(on.differences(&other), ["first slide picture changed"]);
    assert_eq!(on.differences(&on), Vec::<String>::new());
}
