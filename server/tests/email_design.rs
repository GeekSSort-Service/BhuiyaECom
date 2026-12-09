//! How e-mails look: the owner's one design (style, logo, colour, footer) and each e-mail's optional heading and
//! button, checked on what is really written for sending.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use axum::http::Method;
use common::{App, app};
use geekcommerce::jobs;
use geekcommerce::jobs::send::Messaging;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const LOGO: &str = "/static/0123456789abcdef0123456789abcdef.png";

async fn shop(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let details = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({ "shop_name": "Sample Shop", "phone": "01700-000000", "address": "House 1, Dhaka",
                    "facebook": "facebook.com/sample.shop" }),
        )
        .await;
    assert_eq!(details.status, 200, "{}", details.body);
    (app, owner)
}

fn design() -> Value {
    json!({ "style": "soft", "colour": "#AA3300", "logo": LOGO, "footer": ["phone", "address", "facebook"],
            "note": "Thank you for shopping" })
}

fn wording(heading: &str, button: &str, url: &str) -> Value {
    json!({ "subject": "Order #{order_number}", "body": "Hello {customer_name}", "enabled": true,
            "heading": heading, "button": button, "button_label": "", "button_url": url })
}

async fn read(app: &App, owner: &str) -> Value {
    let answer = app.get("/admin/messages", Some(owner)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

/// "Send a test to me", then what the worker wrote for it.
async fn sent_test(app: &App, owner: &str) -> (String, String) {
    let queued = app
        .post(
            "/admin/messages/templates/email.order_placed/test",
            Some(owner),
            json!({ "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(queued.status, 200, "{}", queued.body);
    let messaging = Messaging {
        public_url: "https://api.shop.example".to_owned(),
        ..Messaging::default()
    };
    jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
    sqlx::query_as(
        "SELECT body_html, body_text FROM messages WHERE channel = 'email' ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .fetch_one(&app.db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn the_design_is_on_what_is_sent(db: PgPool) {
    let (app, owner) = shop(db).await;
    let before = read(&app, &owner).await;
    assert_eq!(before["design"]["style"], "band");
    assert_eq!(before["design"]["footer"], json!(["phone"]));
    assert_eq!(before["design"]["logo"], Value::Null);
    // what the footer and the buttons can use, from Shop settings
    assert_eq!(
        before["design"]["filled"],
        json!(["phone", "address", "facebook"])
    );

    let saved = app
        .post("/admin/messages/design", Some(&owner), design())
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(saved.body["colour"], "#aa3300");
    assert_eq!(read(&app, &owner).await["design"]["style"], "soft");

    let changed = app
        .post(
            "/admin/messages/templates/email.order_placed",
            Some(&owner),
            wording("Thank you, {customer_name}", "facebook", ""),
        )
        .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["heading"], "Thank you, {customer_name}");
    assert_eq!(changed.body["button"], "facebook");

    let (html, text) = sent_test(&app, &owner).await;
    assert!(
        html.contains(
            "src=\"https://api.shop.example/static/0123456789abcdef0123456789abcdef.png\""
        ),
        "{html}"
    );
    assert!(html.contains("border-radius:24px"));
    assert!(html.contains("Thank you, Sample Buyer</h1>"), "{html}");
    assert!(html.contains(">Visit our Facebook page</a>"));
    assert!(html.contains("House 1, Dhaka"));
    assert!(html.contains("Thank you for shopping"));
    assert!(
        text.starts_with("Thank you, Sample Buyer\n\nHello Sample Buyer"),
        "{text}"
    );
    assert!(text.contains("Visit our Facebook page: https://facebook.com/sample.shop"));
    assert!(text.contains("House 1, Dhaka"));

    // back to the standard wording takes the heading and button away; the design stays
    let standard = app
        .send(
            Method::DELETE,
            "/admin/messages/templates/email.order_placed",
            Some(&owner),
            None,
        )
        .await;
    assert_eq!(standard.body["heading"], "");
    assert_eq!(standard.body["button"], "none");
    assert_eq!(read(&app, &owner).await["design"]["style"], "soft");
}

#[sqlx::test]
async fn a_draft_design_is_previewed_without_being_saved(db: PgPool) {
    let (app, owner) = shop(db).await;
    let shown = app
        .post(
            "/admin/messages/preview",
            Some(&owner),
            json!({ "key": "email.order_placed", "subject": "S", "body": "Hello", "heading": "A heading",
                    "button": "call", "design": design() }),
        )
        .await;
    assert_eq!(shown.status, 200, "{}", shown.body);
    let html = shown.body["html"].as_str().unwrap();
    assert!(html.contains("A heading</h1>"), "{html}");
    assert!(html.contains("href=\"tel:01700000000\""));
    assert!(html.contains("border-radius:24px"));
    assert_eq!(read(&app, &owner).await["design"]["style"], "band");
}

#[sqlx::test]
async fn what_would_break_an_e_mail_is_refused_with_words(db: PgPool) {
    let (app, owner) = shop(db).await;
    for (change, words) in [
        (json!({ "style": "fancy" }), "style"),
        (json!({ "colour": "red;}" }), "colour"),
        (json!({ "logo": "https://elsewhere.example/a.png" }), "logo"),
        (
            json!({ "logo": "/static/0123456789abcdef0123456789abcdef.webp" }),
            "JPG or PNG",
        ),
        (json!({ "footer": ["passwords"] }), "footer"),
        (json!({ "note": "x".repeat(201) }), "too long"),
    ] {
        let mut wrong = design();
        for (key, value) in change.as_object().unwrap() {
            wrong[key] = value.clone();
        }
        let answer = app
            .post("/admin/messages/design", Some(&owner), wrong)
            .await;
        assert_eq!(answer.status, 400, "{words}: {}", answer.body);
        assert!(
            answer.body["message"].as_str().unwrap().contains(words),
            "{words}: {}",
            answer.body
        );
    }
    for (change, words) in [
        (wording("{password}", "none", ""), "placeholder"),
        (wording("", "link", "javascript:alert(1)"), "web address"),
        (wording("", "whatsapp", ""), "Shop details"),
        (wording("", "dance", ""), "button"),
    ] {
        let answer = app
            .post(
                "/admin/messages/templates/email.order_placed",
                Some(&owner),
                change,
            )
            .await;
        assert_eq!(answer.status, 400, "{words}: {}", answer.body);
        assert!(
            answer.body["message"].as_str().unwrap().contains(words),
            "{words}: {}",
            answer.body
        );
    }
    let cashier = app.signed_in("till@example.test", "cashier").await;
    let refused = app
        .post("/admin/messages/design", Some(&cashier), design())
        .await;
    assert_eq!(refused.status, 403, "{}", refused.body);
}
