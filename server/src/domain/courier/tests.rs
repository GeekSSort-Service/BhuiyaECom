use super::*;
use crate::domain::order::Status::{Delivered, InTransit, Returned};

#[test]
fn carrybee_alone_unless_the_server_says_otherwise() {
    assert_eq!(offered(None), [Courier::Carrybee]);
    assert_eq!(offered(Some("")), [Courier::Carrybee]);
    assert_eq!(offered(Some("nobody, else")), [Courier::Carrybee]);
    assert_eq!(
        offered(Some(" Pathao, steadfast ,pathao,x")),
        [Courier::Pathao, Courier::Steadfast]
    );
}

#[test]
fn a_courier_is_never_called_by_another_couriers_name() {
    assert_eq!(label("carrybee"), "CarryBee");
    assert_eq!(label("STEADFAST"), "Steadfast");
    assert_eq!(label("pathao"), "Pathao");
    assert_eq!(label("Sample Express"), "Sample Express");
    assert_eq!(label("manual"), "our courier");
    assert_eq!(label("  "), "our courier");
}

#[test]
fn the_number_couriers_carry_and_the_cash_in_whole_taka() {
    assert_eq!(invoice(581), "ORD581");
    assert_eq!(cash_to_collect(Money::from_paisa(26_000)), Ok(260));
    // half a taka goes up, less goes down
    assert_eq!(cash_to_collect(Money::from_paisa(26_050)), Ok(261));
    assert_eq!(cash_to_collect(Money::from_paisa(26_049)), Ok(260));
    assert_eq!(cash_to_collect(Money::ZERO), Ok(0));
}

#[test]
fn steadfast_words() {
    for (word, meaning) in [
        ("", None),
        ("unknown", None),
        ("pending", None),
        ("in_review", None),
        ("partial_delivered", None),
        ("delivered", Some(Delivered)),
        ("delivered_approval_pending", Some(Delivered)),
        ("cancelled", Some(Returned)),
        ("cancelled_approval_pending", Some(Returned)),
        ("on the way", Some(InTransit)),
    ] {
        assert_eq!(steadfast(word), meaning, "{word}");
    }
}

#[test]
fn pathao_words() {
    for (word, meaning) in [
        ("", None),
        ("Unknown", None),
        ("Pending", None),
        ("Partial_Delivered", None),
        ("Delivered", Some(Delivered)),
        ("Return", Some(Returned)),
        ("Cancelled", Some(Returned)),
        ("Pickup_Cancelled", Some(Returned)),
        ("Picked", Some(InTransit)),
        ("In_Transit", Some(InTransit)),
    ] {
        assert_eq!(pathao(word), meaning, "{word}");
    }
}

#[test]
fn carrybee_words_whatever_the_spelling() {
    for (word, meaning) in [
        ("order.created", None),
        ("Pickup requested", None),
        ("assigned_for_pickup", None),
        ("order.picked", Some(InTransit)),
        ("At the sorting hub", Some(InTransit)),
        ("order.in-transit", Some(InTransit)),
        ("ORDER.DELIVERED", Some(Delivered)),
        ("Pickup cancelled", Some(Returned)),
        ("order.returned-to-merchant", Some(Returned)),
        ("returned  in__transit", Some(Returned)),
        // never the whole cash for a part
        ("order.partial-delivery", None),
        ("paid-return", None),
        ("delivery-failed", None),
        ("delivery on hold", None),
        ("exchange", None),
        ("something new", None),
        ("", None),
    ] {
        assert_eq!(carrybee(word), meaning, "{word}");
    }
}

#[test]
fn each_courier_reads_its_own_words() {
    assert_eq!(
        report(Courier::Carrybee, "order.delivered"),
        Some(Delivered)
    );
    assert_eq!(report(Courier::Steadfast, "delivered"), Some(Delivered));
    assert_eq!(report(Courier::Pathao, "Delivered"), Some(Delivered));
}

#[test]
fn names_and_keys() {
    for courier in Courier::ALL {
        assert_eq!(Courier::parse(courier.as_str()), Some(courier));
        assert!(!courier.needed_keys().is_empty());
    }
    assert_eq!(Courier::parse("hand"), None);
    assert!(!Courier::Steadfast.needs_store_id());
    assert!(Courier::Carrybee.needs_store_id());
    assert_eq!(cut("abcdef", 3), "abc");
    assert_eq!(cut("আমার", 2), "আম");
}

#[test]
fn a_webhook_secret_must_match_exactly_and_an_empty_one_opens_nothing() {
    assert!(same_secret("s3cret", "s3cret"));
    assert!(!same_secret("s3cre", "s3cret"));
    assert!(!same_secret("s3cret ", "s3cret"));
    assert!(!same_secret("", ""), "no secret set: refused");
}

#[test]
fn steadfast_takes_the_token_with_or_without_bearer() {
    assert!(steadfast_signed(Some("tok-1"), "tok-1"));
    assert!(steadfast_signed(Some("Bearer tok-1"), "tok-1"));
    assert!(steadfast_signed(Some("bearer   tok-1"), "tok-1"));
    assert!(!steadfast_signed(Some("Bearer tok-2"), "tok-1"));
    assert!(!steadfast_signed(Some("Basic tok-1"), "tok-1"));
    assert!(!steadfast_signed(None, "tok-1"));
    assert!(!steadfast_signed(Some("Bearer "), ""));
}

#[test]
fn carrybee_takes_the_secret_quoted_or_not() {
    assert!(carrybee_signed(Some("cb-secret"), "cb-secret"));
    assert!(carrybee_signed(Some("\"cb-secret\""), "cb-secret"));
    assert!(!carrybee_signed(Some("\"cb-secret"), "cb-secret"));
    assert!(!carrybee_signed(Some(""), "cb-secret"));
    assert!(!carrybee_signed(None, "cb-secret"));
    assert!(!carrybee_signed(Some("x"), ""));
}

#[test]
fn carrybees_reply_header_is_the_reply_cleaned_or_the_secret() {
    assert_eq!(carrybee_reply(" ok-reply\n", "s"), "ok-reply");
    assert_eq!(carrybee_reply("পরীক্ষা", "s"), "s");
    assert_eq!(carrybee_reply("", "cb-secret"), "cb-secret");
}
