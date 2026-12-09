use super::{Asked, read};

const PIECE: fn(u64, u64) -> Asked = |from, to| Asked::Piece { from, to };

#[test]
fn no_ask_or_one_that_cannot_be_read_gets_the_whole_file() {
    for header in [
        None,
        Some(""),
        Some("bytes=abc"),
        Some("bytes=-"),
        Some("items=1-2"),
        // several pieces at once: not offered, the whole file is
        Some("bytes=0-1,5-6"),
        // the end before the start is not a range
        Some("bytes=9-3"),
        Some("bytes=1-x"),
    ] {
        assert_eq!(read(header, 100), Asked::Whole, "{header:?}");
    }
    // an empty file has no pieces
    assert_eq!(read(Some("bytes=0-"), 0), Asked::Whole);
}

#[test]
fn a_piece_is_both_ends_included_and_never_past_the_file() {
    assert_eq!(read(Some("bytes=0-0"), 100), PIECE(0, 0));
    assert_eq!(read(Some("bytes=10-19"), 100), PIECE(10, 19));
    assert_eq!(read(Some("bytes=90-"), 100), PIECE(90, 99));
    assert_eq!(read(Some("bytes=90-5000"), 100), PIECE(90, 99));
    assert_eq!(read(Some(" bytes=5-6 "), 100), PIECE(5, 6));
}

#[test]
fn the_last_bytes_are_asked_for_with_a_minus() {
    assert_eq!(read(Some("bytes=-10"), 100), PIECE(90, 99));
    // more than the file has is the whole file as a piece
    assert_eq!(read(Some("bytes=-500"), 100), PIECE(0, 99));
    assert_eq!(read(Some("bytes=-0"), 100), Asked::Unsatisfiable);
}

#[test]
fn a_start_at_or_past_the_end_cannot_be_given() {
    assert_eq!(read(Some("bytes=100-"), 100), Asked::Unsatisfiable);
    assert_eq!(read(Some("bytes=500-600"), 100), Asked::Unsatisfiable);
    // the largest number a ask can hold does not overflow anything
    assert_eq!(
        read(Some("bytes=18446744073709551615-"), 100),
        Asked::Unsatisfiable
    );
    assert_eq!(
        read(Some("bytes=99-18446744073709551615"), 100),
        PIECE(99, 99)
    );
    assert_eq!(read(Some("bytes=-18446744073709551615"), 100), PIECE(0, 99));
}
