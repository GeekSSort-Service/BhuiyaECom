//! The SMS asking for a review, a day after a parcel is delivered. Off until the owner switches it on.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app};
use geekcommerce::jobs;
use geekcommerce::jobs::send::Messaging;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

fn with_website() -> Messaging {
    Messaging {
        storefront_url: Some("https://shop.example.test".to_owned()),
        ..Messaging::default()
    }
}

/// A shop with one confirmed website order of soap; gives the owner and the order's id.
async fn confirmed(db: PgPool) -> (App, String, Uuid) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&admin, "Sample soap", 25_000, None).await;
    let cart = app.ready_cart(&soap.variant, 1).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let order: Uuid = sqlx::query_scalar("SELECT id FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let done = app
        .post(
            &format!("/admin/orders/{order}/confirm"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(done.status, 200, "{}", done.body);
    (app, admin, order)
}

async fn switch_on(app: &App, admin: &str) {
    let saved = app
        .post(
            "/admin/messages/templates/sms.review_request",
            Some(admin),
            json!({ "subject": "", "body": "{shop_name}: #{order_number} {product} {link}", "enabled": true }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
}

async fn deliver(app: &App, admin: &str, order: Uuid) {
    let done = app
        .post(
            &format!("/admin/orders/{order}/delivered"),
            Some(admin),
            json!({}),
        )
        .await;
    assert_eq!(done.status, 200, "{}", done.body);
}

/// Runs the worker now, then a day later; the review requests written.
async fn a_day_on(app: &App, messaging: &Messaging) -> Vec<(String, String)> {
    jobs::write_waiting(&app.db, messaging, 20).await.unwrap();
    sqlx::query("UPDATE outbox SET run_at = run_at - interval '25 hours', created_at = created_at - interval '25 hours' WHERE done_at IS NULL")
        .execute(&app.db)
        .await
        .unwrap();
    jobs::write_waiting(&app.db, messaging, 20).await.unwrap();
    requests(app).await
}

async fn requests(app: &App) -> Vec<(String, String)> {
    sqlx::query_as(
        "SELECT recipient, body_text FROM messages WHERE template = 'sms.review_request'",
    )
    .fetch_all(&app.db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn a_day_after_delivery_the_customer_is_asked_once(db: PgPool) {
    let (app, admin, order) = confirmed(db).await;
    switch_on(&app, &admin).await;
    deliver(&app, &admin, order).await;
    // pressed twice: still one delivery, one request
    deliver(&app, &admin, order).await;

    jobs::write_waiting(&app.db, &with_website(), 20)
        .await
        .unwrap();
    assert_eq!(requests(&app).await, [], "not on the day itself");

    let asked = a_day_on(&app, &with_website()).await;
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(asked[0].0, "+67571234567");
    assert!(
        asked[0]
            .1
            .contains("Sample soap https://shop.example.test/bd/products/"),
        "{}",
        asked[0].1
    );
}

#[sqlx::test]
async fn nothing_is_sent_until_the_owner_switches_it_on(db: PgPool) {
    let (app, admin, order) = confirmed(db).await;
    deliver(&app, &admin, order).await;
    assert_eq!(a_day_on(&app, &with_website()).await, []);

    let screen = app.get("/admin/messages", Some(&admin)).await;
    let template = screen.body["templates"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["key"] == "sms.review_request")
        .unwrap();
    assert_eq!(template["enabled"], json!(false));
}

#[sqlx::test]
async fn without_a_website_address_there_is_nothing_to_link_to(db: PgPool) {
    let (app, admin, order) = confirmed(db).await;
    switch_on(&app, &admin).await;
    deliver(&app, &admin, order).await;
    assert_eq!(a_day_on(&app, &Messaging::default()).await, []);
}

#[sqlx::test]
async fn a_customer_who_asked_not_to_be_reminded_is_left_alone(db: PgPool) {
    let (app, admin, order) = confirmed(db).await;
    switch_on(&app, &admin).await;
    deliver(&app, &admin, order).await;
    sqlx::query("INSERT INTO crm_contacts (id, phone, how) VALUES ($1, '+67571234567', 'stop')")
        .bind(Uuid::now_v7())
        .execute(&app.db)
        .await
        .unwrap();
    assert_eq!(a_day_on(&app, &with_website()).await, []);
}

#[sqlx::test]
async fn someone_who_already_reviewed_is_not_asked(db: PgPool) {
    let (app, admin, order) = confirmed(db).await;
    switch_on(&app, &admin).await;
    deliver(&app, &admin, order).await;
    sqlx::query(
        "INSERT INTO reviews (id, product_id, phone, name, rating, title, body, images)
         SELECT $1, product_id, '+67571234567', 'Buyer', 5, NULL, 'A very good soap', '{}' FROM order_items LIMIT 1",
    )
    .bind(Uuid::now_v7())
    .execute(&app.db)
    .await
    .unwrap();
    assert_eq!(a_day_on(&app, &with_website()).await, []);
}
