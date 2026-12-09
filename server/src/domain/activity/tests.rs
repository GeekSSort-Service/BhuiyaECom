use super::{AREAS, Kind};

#[test]
fn every_kind_has_its_own_word_and_a_known_area() {
    let mut words: Vec<&str> = Kind::ALL.into_iter().map(Kind::as_str).collect();
    let all = words.len();
    words.sort_unstable();
    words.dedup();
    assert_eq!(words.len(), all);
    for kind in Kind::ALL {
        assert!(AREAS.contains(&kind.area()), "{}", kind.as_str());
    }
}
