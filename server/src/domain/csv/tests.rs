use super::{BOM, Cell, file};

fn text(value: &str) -> String {
    Cell::Text(value.to_owned()).written()
}

#[test]
fn plain_words_are_left_as_they_are() {
    assert_eq!(text("Soap"), "Soap");
    assert_eq!(text("সাবান ১টি"), "সাবান ১টি");
    assert_eq!(text(""), "");
}

#[test]
fn a_comma_a_quote_or_a_line_break_is_quoted_and_quotes_are_doubled() {
    assert_eq!(text("Soap, large"), "\"Soap, large\"");
    assert_eq!(text("The \"best\" soap"), "\"The \"\"best\"\" soap\"");
    assert_eq!(text("two\nlines"), "\"two\nlines\"");
    assert_eq!(text("cr\ronly"), "\"cr\ronly\"");
}

#[test]
fn text_that_a_spreadsheet_would_run_as_a_formula_gets_an_apostrophe() {
    assert_eq!(text("=SUM(A1:A9)"), "'=SUM(A1:A9)");
    assert_eq!(text("+8801712345678"), "'+8801712345678");
    assert_eq!(text("-5 pieces"), "'-5 pieces");
    assert_eq!(text("@home"), "'@home");
    assert_eq!(text("\tpadded"), "'\tpadded");
    // guarded and quoted together
    assert_eq!(
        text("=HYPERLINK(\"http://x.test\",\"a\")"),
        "\"'=HYPERLINK(\"\"http://x.test\"\",\"\"a\"\")\""
    );
    // only at the start
    assert_eq!(text("a=b"), "a=b");
}

#[test]
fn numbers_the_program_wrote_are_not_guarded() {
    assert_eq!(Cell::Plain("-12.50".to_owned()).written(), "-12.50");
    assert_eq!(Cell::Plain("2026-10-05".to_owned()).written(), "2026-10-05");
}

#[test]
fn the_file_starts_with_the_byte_order_mark_and_ends_lines_with_cr_lf() {
    let rows = vec![
        vec![Cell::Text("Day".to_owned()), Cell::Text("Sales".to_owned())],
        vec![],
        vec![
            Cell::Plain("2026-10-05".to_owned()),
            Cell::Plain("1234.50".to_owned()),
        ],
    ];
    let made = file(&rows);
    assert!(made.starts_with(BOM));
    assert_eq!(made.as_bytes().get(..3), Some(&[0xEF_u8, 0xBB, 0xBF][..]));
    assert_eq!(
        made.trim_start_matches(BOM),
        "Day,Sales\r\n\r\n2026-10-05,1234.50\r\n"
    );
}
