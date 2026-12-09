use super::{Money, MoneyError};

fn paisa(amount: i64) -> Money {
    Money::from_paisa(amount)
}

#[test]
fn taka_are_kept_as_paisa() {
    assert_eq!(Money::from_taka(60).unwrap().paisa(), 6_000);
    assert_eq!(paisa(54_405).paisa(), 54_405);
    assert_eq!(Money::ZERO.paisa(), 0);
}

#[test]
fn adds_subtracts_and_multiplies_by_a_quantity() {
    assert_eq!(paisa(10).checked_add(paisa(20)).unwrap(), paisa(30));
    assert_eq!(paisa(100).checked_sub(paisa(30)).unwrap(), paisa(70));
    assert_eq!(paisa(30).checked_sub(paisa(100)).unwrap(), paisa(-70));
    assert_eq!(paisa(19_950).checked_times(3).unwrap(), paisa(59_850));
}

#[test]
fn an_amount_too_large_is_an_error_and_never_wraps_around() {
    let most = paisa(i64::MAX);

    assert_eq!(most.checked_add(paisa(1)), Err(MoneyError::Overflow));
    assert_eq!(
        paisa(i64::MIN).checked_sub(paisa(1)),
        Err(MoneyError::Overflow)
    );
    assert_eq!(most.checked_times(2), Err(MoneyError::Overflow));
    assert_eq!(Money::from_taka(i64::MAX), Err(MoneyError::Overflow));
}

#[test]
fn knows_a_negative_amount() {
    assert!(paisa(-1).is_negative());
    assert!(!paisa(0).is_negative());
    assert!(!paisa(1).is_negative());
}

#[test]
fn a_share_is_rounded_to_the_nearest_paisa() {
    // 15% of 99.99 taka is 1499.85 paisa
    assert_eq!(paisa(9_999).rounded_share(15, 100).unwrap(), paisa(1_500));
    // a third of 1 paisa is 0.33, two thirds is 0.67
    assert_eq!(paisa(1).rounded_share(1, 3).unwrap(), paisa(0));
    assert_eq!(paisa(2).rounded_share(1, 3).unwrap(), paisa(1));
    // nothing to round
    assert_eq!(paisa(1_000).rounded_share(1, 4).unwrap(), paisa(250));
}

#[test]
fn exactly_half_a_paisa_rounds_upwards_also_below_zero() {
    // spec/05 4.1: half goes toward plus infinity, so 12.5 gives 13 and -12.5 gives -12
    assert_eq!(paisa(25).rounded_share(1, 2).unwrap(), paisa(13));
    assert_eq!(paisa(-25).rounded_share(1, 2).unwrap(), paisa(-12));
    assert_eq!(paisa(1).rounded_share(1, 2).unwrap(), paisa(1));
    assert_eq!(paisa(-1).rounded_share(1, 2).unwrap(), paisa(0));
    // not a tie: -0.67 goes to -1
    assert_eq!(paisa(-2).rounded_share(1, 3).unwrap(), paisa(-1));
}

#[test]
fn a_share_of_a_very_large_amount_does_not_overflow_on_the_way() {
    let most = paisa(i64::MAX);

    assert_eq!(most.rounded_share(1_000, 1_000).unwrap(), most);
    assert_eq!(most.rounded_share(2, 1), Err(MoneyError::Overflow));
}

#[test]
fn a_share_cannot_be_split_by_zero_or_less() {
    assert_eq!(paisa(10).rounded_share(1, 0), Err(MoneyError::BadDivisor));
    assert_eq!(paisa(10).rounded_share(1, -2), Err(MoneyError::BadDivisor));
}

#[test]
fn is_written_in_taka_without_any_floating_point() {
    for (amount, text) in [
        (54_405, "544.05"),
        (29_500, "295"),
        (29_550, "295.50"),
        (5, "0.05"),
        (0, "0"),
        (-5, "-0.05"),
        (-29_500, "-295"),
        (i64::MIN, "-92233720368547758.08"),
    ] {
        assert_eq!(paisa(amount).taka_text(), text, "{amount} paisa");
    }
}

#[test]
fn an_amount_in_a_sentence_has_the_taka_sign_and_lakh_grouping() {
    for (amount, text) in [
        (0, "৳0"),
        (12_000, "৳120"),
        (100_000, "৳1,000"),
        (10_264_000, "৳1,02,640"),
        (123_456_789, "৳12,34,567.89"),
        (-250_050, "-৳2,500.50"),
    ] {
        assert_eq!(paisa(amount).shown(), text);
    }
}

#[test]
fn a_file_gets_taka_with_two_decimals() {
    assert_eq!(paisa(54_405).taka_fixed(), "544.05");
    assert_eq!(paisa(29_500).taka_fixed(), "295.00");
    assert_eq!(paisa(5).taka_fixed(), "0.05");
    assert_eq!(paisa(0).taka_fixed(), "0.00");
    assert_eq!(paisa(-1_250).taka_fixed(), "-12.50");
    assert_eq!(paisa(-100).taka_fixed(), "-1.00");
}
