#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::default_numeric_fallback,
    clippy::indexing_slicing,
    clippy::arithmetic_side_effects
)]

use super::*;

fn look() -> Look {
    Look {
        shop_name: "Sample Shop".to_owned(),
        shop_phone: "01700-000000".to_owned(),
        colour: STANDARD_COLOUR.to_owned(),
        design: Default::default(),
        contacts: crate::domain::email::Contacts {
            phone: "01700-000000".to_owned(),
            ..Default::default()
        },
    }
}

fn values() -> Values {
    let mut v = Values::default();
    v.text("shop_name", "Sample Shop")
        .text("shop_phone", "01700-000000")
        .text("customer_name", "Rina <b>")
        .text("order_number", "1042")
        .text("total", "৳1,250")
        .text("payment", "Cash on delivery")
        .text("address", "House 1\nDhaka")
        .items(vec![Item {
            title: "Soap & <script>".to_owned(),
            quantity: 2,
            line_total: Money::from_paisa(50_000),
        }]);
    v
}

#[test]
fn every_message_has_its_own_key_and_its_standard_wording_is_valid() {
    let mut keys: Vec<&str> = TEMPLATES.iter().map(|t| t.key).collect();
    keys.sort_unstable();
    keys.dedup();
    assert_eq!(keys.len(), TEMPLATES.len());
    for t in TEMPLATES {
        check(&t, t.subject, t.body).expect(t.key);
        assert!(t.key.starts_with(t.channel.as_str()), "{}", t.key);
        for name in t.names {
            assert!(placeholder(name).is_some(), "{name}");
        }
        // e-mails have a subject; SMS do not
        assert_eq!(
            t.channel == Channel::Email,
            !t.subject.is_empty(),
            "{}",
            t.key
        );
    }
}

#[test]
fn a_wording_is_filled_with_the_values() {
    let t = template("sms.order_placed").unwrap();
    let done = render(t, t.subject, t.body, &values(), &look()).unwrap();
    assert_eq!(
        done.text,
        "Sample Shop: অর্ডার #1042 পেয়েছি, মোট ৳1,250। শীঘ্রই কল করে নিশ্চিত করব।"
    );
    assert_eq!(done.html, None);
}

#[test]
fn an_email_escapes_every_value_and_has_a_text_alternative() {
    let t = template("email.order_placed").unwrap();
    let done = render(t, t.subject, t.body, &values(), &look()).unwrap();
    let html = done.html.unwrap();
    assert!(html.contains("Hello Rina &lt;b&gt;,"), "{html}");
    assert!(html.contains("Soap &amp; &lt;script&gt;"), "{html}");
    assert!(!html.contains("<script>"));
    assert!(!html.contains("<b>"));
    // the items are a table, not escaped twice
    assert!(html.contains("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"border-collapse"));
    assert!(!html.contains("&amp;lt;"));
    // a line break inside a value stays a line break
    assert!(html.contains("House 1<br>Dhaka"));
    assert!(html.contains("Sample Shop"));
    assert_eq!(done.subject, "Order #1042 received. Thank you, Rina <b>!");
    assert!(
        done.text.contains("2 × Soap & <script>, ৳500"),
        "{}",
        done.text
    );
    assert!(done.text.ends_with("Sample Shop · 01700-000000"));
}

#[test]
fn the_owners_own_text_is_escaped_too() {
    let t = template("email.order_cancelled").unwrap();
    let done = render(
        t,
        "Hi\r\nthere {order_number}",
        "<img src=x onerror=alert(1)> {order_number}",
        &values(),
        &look(),
    )
    .unwrap();
    let html = done.html.unwrap();
    assert!(html.contains("&lt;img src=x onerror=alert(1)&gt; 1042"));
    // a subject is one line, whatever is typed
    assert_eq!(done.subject, "Hi there 1042");
}

#[test]
fn a_placeholder_the_message_cannot_fill_is_refused() {
    let t = template("sms.order_confirmed").unwrap();
    assert_eq!(
        check(t, "", "{shop_name} {tracking}"),
        Err(WordingError::Unknown(
            "tracking".to_owned(),
            "{shop_name} {shop_phone} {customer_name} {order_number} {total}".to_owned()
        ))
    );
    assert!(
        check(t, "", "{nonsense}")
            .unwrap_err()
            .to_string()
            .starts_with("{nonsense} is not")
    );
    assert_eq!(check(t, "", "Price {total"), Err(WordingError::Unclosed));
    assert_eq!(check(t, "", "  "), Err(WordingError::Empty));
    assert_eq!(check(t, "", "{ shop_name } ok"), Ok(()));
    let e = template("email.order_placed").unwrap();
    assert_eq!(
        check(e, "{reply}", "Hello"),
        Err(WordingError::Unknown(
            "reply".to_owned(),
            e.names
                .iter()
                .map(|n| format!("{{{n}}}"))
                .collect::<Vec<_>>()
                .join(" ")
        ))
    );
}

#[test]
fn a_bad_header_colour_falls_back_to_the_standard_one() {
    assert!(is_colour("#0f766e"));
    assert!(!is_colour("red"));
    assert!(!is_colour("#12345\"><script>"));
    let order = TEMPLATES
        .iter()
        .find(|t| t.channel == Channel::Email)
        .unwrap();
    let mut odd = look();
    odd.colour = "#fff\" onload=\"x".to_owned();
    let page = render(order, "S", "B", &Values::default(), &odd)
        .unwrap()
        .html
        .unwrap();
    assert!(page.contains(STANDARD_COLOUR));
    assert!(!page.contains("onload"));
}

#[test]
fn sms_length_is_counted_in_parts() {
    assert_eq!(
        sms_size(""),
        SmsSize {
            letters: 0,
            parts: 0,
            unicode: false
        }
    );
    assert_eq!(sms_size(&"a".repeat(160)).parts, 1);
    assert_eq!(sms_size(&"a".repeat(161)).parts, 2);
    assert_eq!(sms_size(&"a".repeat(306)).parts, 2);
    assert_eq!(sms_size(&"a".repeat(307)).parts, 3);
    // braces count twice in the basic set
    assert_eq!(sms_size("{}").letters, 4);
    let bangla = sms_size("অর্ডার");
    assert!(bangla.unicode);
    assert_eq!(bangla.letters, 6);
    assert_eq!(sms_size(&"অ".repeat(70)).parts, 1);
    assert_eq!(sms_size(&"অ".repeat(71)).parts, 2);
    assert_eq!(sms_size(&"অ".repeat(134)).parts, 2);
    assert_eq!(sms_size(&"অ".repeat(135)).parts, 3);
}

#[test]
fn a_failed_message_waits_longer_each_time_then_is_given_up() {
    let waits: Vec<Option<i64>> = (1..=MOST_ATTEMPTS).map(retry_after).collect();
    assert_eq!(
        waits,
        vec![Some(60), Some(300), Some(1_800), Some(7_200), None]
    );
}

#[test]
fn made_up_addresses_are_not_e_mail() {
    assert!(is_real_email("buyer@example.com"));
    assert!(!is_real_email("01712345678@phone.invalid"));
    assert!(!is_real_email("01712345678@PHONE.invalid"));
    assert!(!is_real_email("nobody"));
    assert!(!is_real_email("a b@example.com"));
}

#[test]
fn a_product_title_in_an_sms_is_cut() {
    assert_eq!(short_title(&"অ".repeat(50)).chars().count(), 40);
    assert_eq!(short_title("Soap"), "Soap");
}

#[test]
fn messages_staff_ask_for_cannot_be_switched_off() {
    assert!(always_on("sms.refill"));
    assert!(always_on("email.support_reply"));
    assert!(!always_on("sms.order_placed"));
    for key in ["sms.refill", "sms.support_reply", "email.support_reply"] {
        assert!(template(key).is_some(), "{key}");
    }
}

#[test]
fn only_the_review_request_waits_to_be_switched_on() {
    let off: Vec<&str> = super::TEMPLATES
        .iter()
        .map(|t| t.key)
        .filter(|key| !super::starts_on(key))
        .collect();
    assert_eq!(off, ["sms.review_request"]);
}
