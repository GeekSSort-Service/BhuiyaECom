//! "Tell me when it is back": a mobile number kept against a sold-out item, from the website or typed in by the shop,
//! and one SMS when there is stock again.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, Sold, app};
use geekcommerce::jobs::send::{Messaging, Sms};
use geekcommerce::jobs::{self, stock_waits};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// SMS connected, to an address nothing answers: messages are written here, never sent.
fn with_sms() -> Messaging {
    Messaging {
        sms: Sms::BulkSmsBd {
            base: "http://127.0.0.1:9".to_owned(),
            api_key: "test-key-not-real".to_owned(),
            sender_id: "SAMPLE".to_owned(),
        },
        ..Messaging::default()
    }
}

/// A shop whose soap is sold out; the admin's id of that variant too.
async fn sold_out(db: PgPool) -> (App, Sold, Uuid) {
    let app = app(db).await;
    let sold = app.on_sale("Sample soap", 10_000, Some(0)).await;
    let variant = sqlx::query_scalar("SELECT id FROM variants")
        .fetch_one(&app.db)
        .await
        .unwrap();
    (app, sold, variant)
}

async fn ask(app: &App, variant: &str, phone: &str) -> common::Answer {
    app.store_post(
        "/store/kc/stock-alerts",
        json!({ "variant_id": variant, "phone": phone }),
    )
    .await
}

async fn stock(app: &App, pieces: i32) {
    sqlx::query("UPDATE variants SET on_hand = $1")
        .bind(pieces)
        .execute(&app.db)
        .await
        .unwrap();
}

/// (waiting, told)
async fn waits(app: &App) -> (i64, i64) {
    sqlx::query_as(
        "SELECT count(*) FILTER (WHERE told_at IS NULL), count(told_at) FROM stock_waits",
    )
    .fetch_one(&app.db)
    .await
    .unwrap()
}

/// The back-in-stock messages written so far: (to, text).
async fn written(app: &App, messaging: &Messaging) -> Vec<(String, String)> {
    jobs::write_waiting(&app.db, messaging, 20).await.unwrap();
    sqlx::query_as(
        "SELECT recipient, body_text FROM messages WHERE template = 'sms.back_in_stock' ORDER BY recipient",
    )
    .fetch_all(&app.db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn a_shopper_leaves_a_number_once(db: PgPool) {
    let (app, sold, _) = sold_out(db).await;

    for phone in ["+67571234567", "+675 7123-4567"] {
        let asked = ask(&app, &sold.variant, phone).await;
        assert_eq!(asked.status, 200, "{}", asked.body);
        assert_eq!(asked.body, json!({ "ok": true }));
    }
    assert_eq!(waits(&app).await, (1, 0));
}

#[sqlx::test]
async fn only_a_sold_out_item_and_a_real_number_are_taken(db: PgPool) {
    let (app, sold, _) = sold_out(db).await;

    assert_eq!(ask(&app, &sold.variant, "12345").await.status, 400);
    let unknown = format!("variant_{}", Uuid::now_v7().simple());
    assert_eq!(ask(&app, &unknown, "+67571234567").await.status, 404);
    stock(&app, 3).await;
    assert_eq!(ask(&app, &sold.variant, "+67571234567").await.status, 400);
    assert_eq!(waits(&app).await, (0, 0));
}

#[sqlx::test]
async fn when_stock_returns_each_number_is_told_once(db: PgPool) {
    let (app, sold, _) = sold_out(db).await;
    ask(&app, &sold.variant, "+67571234567").await;
    ask(&app, &sold.variant, "+67572234567").await;
    let sms = with_sms();

    assert_eq!(
        stock_waits::tell(&app.db, &sms).await.unwrap(),
        0,
        "still sold out"
    );
    stock(&app, 1).await;
    // two workers at the same moment
    let (one, two) = tokio::join!(
        stock_waits::tell(&app.db, &sms),
        stock_waits::tell(&app.db, &sms)
    );
    assert_eq!(one.unwrap() + two.unwrap(), 2);
    assert_eq!(stock_waits::tell(&app.db, &sms).await.unwrap(), 0);

    let messages = written(&app, &sms).await;
    assert_eq!(messages.len(), 2, "{messages:?}");
    assert_eq!(messages[0].0, "+67571234567");
    assert!(messages[0].1.contains("Sample soap"), "{}", messages[0].1);
    assert_eq!(waits(&app).await, (0, 2));
}

#[sqlx::test]
async fn without_sms_the_numbers_stay_for_the_shop_to_ring(db: PgPool) {
    let (app, sold, _) = sold_out(db).await;
    ask(&app, &sold.variant, "+67571234567").await;
    stock(&app, 2).await;

    assert_eq!(
        stock_waits::tell(&app.db, &Messaging::default())
            .await
            .unwrap(),
        0
    );
    assert_eq!(waits(&app).await, (1, 0));
    let list = app.get("/admin/stock-waits", Some(&sold.admin)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    assert_eq!(list.body["waits"][0]["available"], json!(2));
    assert_eq!(list.body["waits"][0]["product_title"], "Sample soap");
    assert_eq!(list.body["automatic"], json!(false));
}

#[sqlx::test]
async fn the_owner_adds_someone_who_asked_on_messenger_and_removes_them(db: PgPool) {
    let (app, sold, variant) = sold_out(db).await;
    let body = || json!({ "variant_id": variant, "phone": "+67571234567" });

    for _ in 0..2 {
        let added = app
            .post("/admin/stock-waits", Some(&sold.admin), body())
            .await;
        assert_eq!(added.status, 200, "{}", added.body);
    }
    let list = app.get("/admin/stock-waits", Some(&sold.admin)).await;
    let all = list.body["waits"].as_array().unwrap();
    assert_eq!(all.len(), 1);
    assert_eq!(all[0]["typed_in"], json!(true));

    let id = all[0]["id"].as_str().unwrap();
    let removed = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/stock-waits/{id}"),
            Some(&sold.admin),
            None,
        )
        .await;
    assert_eq!(removed.status, 200, "{}", removed.body);
    assert_eq!(waits(&app).await, (0, 0));
}

#[sqlx::test]
async fn the_list_is_the_owners_only(db: PgPool) {
    let (app, _, variant) = sold_out(db).await;
    let body: Value = json!({ "variant_id": variant, "phone": "+67571234567" });

    assert_eq!(app.get("/admin/stock-waits", None).await.status, 401);
    let cashier = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(
        app.get("/admin/stock-waits", Some(&cashier)).await.status,
        403
    );
    assert_eq!(
        app.post("/admin/stock-waits", Some(&cashier), body)
            .await
            .status,
        403
    );
    assert_eq!(waits(&app).await, (0, 0));
}
