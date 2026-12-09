#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::default_numeric_fallback,
    clippy::indexing_slicing,
    clippy::arithmetic_side_effects
)]

use super::*;

fn contacts() -> Contacts {
    Contacts {
        phone: "01700-000000".to_owned(),
        address: "House 1, Road 2 <Dhaka>".to_owned(),
        whatsapp: "01711-111111".to_owned(),
        facebook: "https://facebook.com/sample".to_owned(),
        instagram: String::new(),
        youtube: String::new(),
        tiktok: String::new(),
    }
}

fn page(design: &Design, colour: &str, extras: &Extras) -> Page {
    draw(&Frame {
        shop_name: "Sample Shop",
        colour,
        design,
        contacts: &contacts(),
        subject: "Subject",
        heading: &extras.heading,
        body: "<p>Hello</p>",
        extras,
    })
}

#[test]
fn an_untouched_design_looks_as_e_mails_always_have() {
    let done = page(&Design::default(), "#0f766e", &Extras::default());
    assert!(
        done.html
            .contains("background:#0f766e;padding:20px 24px;color:#ffffff"),
        "{}",
        done.html
    );
    assert!(done.html.contains("Sample Shop · 01700-000000"));
    assert!(!done.html.contains("<img"));
    assert!(!done.html.contains("<a "));
    assert!(!done.html.contains("House 1"));
    assert_eq!(done.text_footer, "Sample Shop · 01700-000000");
    assert_eq!(done.text_button, None);
}

#[test]
fn a_logo_takes_the_place_of_the_name_and_only_a_web_address_is_used() {
    let design = Design {
        logo_url: Some("https://shop.example/static/a.png".to_owned()),
        ..Design::default()
    };
    let done = page(&design, "#0f766e", &Extras::default());
    assert!(
        done.html
            .contains("<img src=\"https://shop.example/static/a.png\" alt=\"Sample Shop\""),
        "{}",
        done.html
    );

    let odd = Design {
        logo_url: Some("javascript:alert(1)".to_owned()),
        ..Design::default()
    };
    let done = page(&odd, "#0f766e", &Extras::default());
    assert!(!done.html.contains("<img"));
    assert!(done.html.contains(">Sample Shop</td>"));
}

#[test]
fn each_style_draws_its_own_top() {
    let top = |style| {
        page(
            &Design {
                style,
                ..Design::default()
            },
            "#0f766e",
            &Extras::default(),
        )
        .html
    };
    assert!(top(Style::Band).contains("background:#0f766e;padding:20px 24px"));
    assert!(top(Style::Plain).contains("border-bottom:4px solid #0f766e"));
    assert!(!top(Style::Plain).contains("background:#0f766e"));
    assert!(top(Style::Soft).contains("border-radius:24px"));
}

#[test]
fn words_on_a_light_colour_are_dark_so_they_can_be_read() {
    let light = page(&Design::default(), "#ffee00", &Extras::default()).html;
    assert!(
        light.contains("background:#ffee00;padding:20px 24px;color:#111827"),
        "{light}"
    );
    // and a light colour is not used for words on white
    let plain = page(
        &Design {
            style: Style::Plain,
            ..Design::default()
        },
        "#ffee00",
        &Extras::default(),
    )
    .html;
    assert!(!plain.contains("color:#ffee00"), "{plain}");
}

#[test]
fn the_footer_shows_what_is_ticked_and_filled_in() {
    let design = Design {
        footer: vec![
            Part::Address,
            Part::Whatsapp,
            Part::Facebook,
            Part::Instagram,
        ],
        note: "Thank you <3".to_owned(),
        ..Design::default()
    };
    let done = page(&design, "#0f766e", &Extras::default());
    assert!(done.html.contains("House 1, Road 2 &lt;Dhaka&gt;"));
    assert!(
        done.html.contains("href=\"https://wa.me/8801711111111\""),
        "{}",
        done.html
    );
    assert!(done.html.contains("href=\"https://facebook.com/sample\""));
    assert!(!done.html.contains("Instagram"), "not filled in");
    assert!(
        !done.html.contains("01700-000000"),
        "the phone is not ticked"
    );
    assert!(done.html.contains("Thank you &lt;3"));
    assert_eq!(
        done.text_footer,
        "Sample Shop\nHouse 1, Road 2 <Dhaka>\nWhatsApp: https://wa.me/8801711111111\nFacebook: https://facebook.com/sample\nThank you <3"
    );
}

#[test]
fn a_heading_and_a_button_are_added_and_made_safe() {
    let extras = Extras {
        heading: "Good news <b>".to_owned(),
        button: ButtonKind::Facebook,
        label: String::new(),
        url: String::new(),
    };
    let done = page(&Design::default(), "#0f766e", &extras);
    assert!(
        done.html.contains("Good news &lt;b&gt;</h1>"),
        "{}",
        done.html
    );
    assert!(done.html.contains("href=\"https://facebook.com/sample\""));
    assert!(done.html.contains(">Visit our Facebook page</a>"));
    assert_eq!(
        done.text_button.as_deref(),
        Some("Visit our Facebook page: https://facebook.com/sample")
    );

    let call = Extras {
        button: ButtonKind::Call,
        label: "Ring us \"now\"".to_owned(),
        ..Extras::default()
    };
    let done = page(&Design::default(), "#0f766e", &call);
    assert!(
        done.html.contains("href=\"tel:01700000000\""),
        "{}",
        done.html
    );
    assert!(done.html.contains(">Ring us &quot;now&quot;</a>"));
}

#[test]
fn a_button_with_nowhere_safe_to_go_is_left_out_and_the_message_still_goes() {
    for url in [
        "javascript:alert(1)",
        "data:text/html,x",
        "https://a b",
        "https://a\"b",
        "",
    ] {
        let extras = Extras {
            button: ButtonKind::Link,
            label: "Open".to_owned(),
            url: url.to_owned(),
            ..Extras::default()
        };
        let done = page(&Design::default(), "#0f766e", &extras);
        assert!(!done.html.contains("<a "), "{url}: {}", done.html);
        assert!(done.html.contains("<p>Hello</p>"));
        assert_eq!(done.text_button, None);
    }
    // the shop has no Instagram: a part with nothing in it makes no link
    assert_eq!(href(ButtonKind::Whatsapp, "", &Contacts::default()), None);
    assert_eq!(href(ButtonKind::Call, "", &Contacts::default()), None);
}
