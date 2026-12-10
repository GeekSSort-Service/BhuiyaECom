//! Guest order tracking on the website (spec/02 E14, spec/01 X1): the order's number and the phone it was placed with
//! show its steps and its courier, never the phone or the street address; guesses are limited per address.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, PUBLISHABLE_KEY, Sold, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

async fn track_from(app: &App, ip: &str, body: Value) -> Answer {
    answer(
        app.raw(Method::POST, "/store/kc/track")
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .header("x-forwarded-for", ip)
            .json(&body),
    )
    .await
}

/// A website order of one soap (৳100 and ৳60 delivery) by +67571234567: (id, number).
async fn placed(app: &App, sold: &Sold) -> (String, i64) {
    let cart = app.ready_cart(&sold.variant, 1).await;
    let done = app.complete(&cart).await;
    assert_eq!(done.status, 200, "{}", done.body);
    let number = done.body["order"]["display_id"].as_i64().unwrap();
    let id: String = sqlx::query_scalar("SELECT id::text FROM orders WHERE number = $1")
        .bind(number)
        .fetch_one(&app.db)
        .await
        .unwrap();
    (id, number)
}

fn done(order: &Value) -> Vec<bool> {
    order["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["done"].as_bool().unwrap())
        .collect()
}

#[sqlx::test]
async fn a_guest_follows_the_order_from_placed_to_delivered(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Sample soap", 10_000, Some(10)).await;
    let (id, number) = placed(&app, &sold).await;

    // any way of writing the phone and the number
    let got = track_from(
        &app,
        "198.51.100.1",
        json!({ "phone": "+675 7123-4567", "order": format!("#{number}") }),
    )
    .await;
    assert_eq!(got.status, 200, "{}", got.body);
    assert_eq!(got.headers["cache-control"], "private, no-store");
    let order = &got.body["order"];
    assert_eq!(order["display_id"], number);
    assert_eq!(order["name"], "Sample");
    assert_eq!(order["city"], "National Capital District");
    assert_eq!(order["total"], 160);
    assert_eq!(order["currency_code"], "pgk");
    assert_eq!(order["cancelled"], false);
    assert_eq!(order["courier"], Value::Null);
    assert_eq!(order["items"][0]["title"], "Sample soap");
    assert_eq!(order["items"][0]["quantity"], 1);
    assert_eq!(done(order), [true, false, false, false]);
    let keys: Vec<&str> = order["steps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["key"].as_str().unwrap())
        .collect();
    assert_eq!(keys, ["placed", "confirmed", "shipped", "delivered"]);
    // nothing personal beyond the first name and the district
    let text = got.body.to_string();
    for private in ["+67571234567", "House 1", "Buyer", "Sample area"] {
        assert!(!text.contains(private), "{private} in {text}");
    }

    // confirmed and booked while CarryBee is not connected: a test parcel has no code to follow
    for (what, body) in [
        ("confirm", json!({})),
        ("book", json!({ "courier": "carrybee" })),
    ] {
        let done = app
            .post(
                &format!("/admin/orders/{id}/{what}"),
                Some(&sold.admin),
                body,
            )
            .await;
        assert_eq!(done.status, 200, "{what}: {}", done.body);
    }
    let got = track_from(
        &app,
        "198.51.100.1",
        json!({ "phone": "+67571234567", "order": number }),
    )
    .await;
    let order = &got.body["order"];
    assert_eq!(done(order), [true, true, true, false]);
    assert_eq!(order["steps"][2]["label"], "With CarryBee");
    assert!(order["steps"][1]["at"].is_string());
    assert_eq!(order["courier"]["name"], "CarryBee");
    assert_eq!(order["courier"]["tracking_code"], Value::Null);

    // a real parcel shows its code; delivered closes the last step
    sqlx::query("UPDATE shipments SET placeholder = false, tracking_code = 'CB55' WHERE order_id::text = $1")
        .bind(&id)
        .execute(&app.db)
        .await
        .unwrap();
    let delivered = app
        .post(
            &format!("/admin/orders/{id}/delivered"),
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(delivered.status, 200, "{}", delivered.body);
    let got = track_from(
        &app,
        "198.51.100.1",
        json!({ "phone": "+67571234567", "order": number }),
    )
    .await;
    let order = &got.body["order"];
    assert_eq!(done(order), [true, true, true, true]);
    assert_eq!(order["courier"]["tracking_code"], "CB55");
    assert!(order["steps"][3]["at"].is_string());
}

#[sqlx::test]
async fn a_wrong_phone_and_an_unknown_number_get_the_same_answer(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Sample soap", 10_000, Some(10)).await;
    let (id, number) = placed(&app, &sold).await;

    let wrong_phone = track_from(
        &app,
        "198.51.100.2",
        json!({ "phone": "+67572234567", "order": number }),
    )
    .await;
    let unknown = track_from(
        &app,
        "198.51.100.2",
        json!({ "phone": "+67571234567", "order": number + 100 }),
    )
    .await;
    assert_eq!(wrong_phone.status, 404);
    assert_eq!(
        wrong_phone.message(),
        "No order found with that phone and order number"
    );
    assert_eq!(
        (unknown.status, unknown.body),
        (wrong_phone.status, wrong_phone.body)
    );

    for incomplete in [
        json!({}),
        json!({ "phone": "+67571234567" }),
        json!({ "order": number }),
        json!({ "phone": "12345", "order": number }),
        json!({ "phone": "+67571234567", "order": "#" }),
    ] {
        let got = track_from(&app, "198.51.100.3", incomplete.clone()).await;
        assert_eq!(got.status, 400, "{incomplete}");
        assert_eq!(got.message(), "Enter your mobile number and order number");
    }

    // a cancelled order says so
    let cancelled = app
        .post(
            &format!("/admin/orders/{id}/cancel"),
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(cancelled.status, 200, "{}", cancelled.body);
    let got = track_from(
        &app,
        "198.51.100.4",
        json!({ "phone": "+67571234567", "order": number }),
    )
    .await;
    assert_eq!(got.body["order"]["cancelled"], true);
    assert_eq!(done(&got.body["order"]), [true, false, false, false]);

    // only the website may ask
    let no_key = answer(
        app.raw(Method::POST, "/store/kc/track")
            .json(&json!({ "phone": "+67571234567", "order": number })),
    )
    .await;
    assert_eq!(no_key.status, 400);
}

#[sqlx::test]
async fn one_address_may_try_twenty_times_in_ten_minutes(db: PgPool) {
    let app = app(db).await;
    for n in 0..20 {
        let got = track_from(
            &app,
            "198.51.100.9",
            json!({ "phone": "+67571234567", "order": n + 1 }),
        )
        .await;
        assert_eq!(got.status, 404);
    }
    let refused = track_from(
        &app,
        "198.51.100.9",
        json!({ "phone": "+67571234567", "order": 1 }),
    )
    .await;
    assert_eq!(refused.status, 429);
    assert_eq!(
        refused.message(),
        "Too many attempts. Please wait a few minutes."
    );
    let other = track_from(
        &app,
        "198.51.100.10",
        json!({ "phone": "+67571234567", "order": 1 }),
    )
    .await;
    assert_eq!(other.status, 404);
}
