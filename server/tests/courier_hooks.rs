//! The couriers' own calls (webhooks, spec/02 E12, E13): only with the secret set on the server, moving the order the
//! way the 30-minute check does, once, and never reopening a delivered or returned order.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, Sold, answer, app, app_with};
use geekcommerce::couriers::Keys;
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

/// Made up; not anyone's real secrets.
const STEADFAST_TOKEN: &str = "sf-hook-token-not-real";
const CARRYBEE_SECRET: &str = "cb-hook-secret-not-real";
const CARRYBEE_REPLY: &str = "cb-hook-reply-not-real";

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app_with(db, |settings| {
        settings.couriers = Keys::from_pairs(&[
            ("COURIERS", "carrybee,steadfast"),
            ("STEADFAST_WEBHOOK_TOKEN", STEADFAST_TOKEN),
            ("CARRYBEE_WEBHOOK_SECRET", CARRYBEE_SECRET),
            ("CARRYBEE_WEBHOOK_REPLY", CARRYBEE_REPLY),
        ]);
    })
    .await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    (app, sold)
}

/// A website order, confirmed and booked with `courier`, its parcel number at the courier `consignment`. (No courier
/// keys are set here, so booking records a test parcel; it is then made to look like a real one.)
async fn booked(app: &App, sold: &Sold, courier: &str, consignment: &str) -> String {
    let cart = app.ready_cart(&sold.variant, 1).await;
    let placed = app
        .complete_from(&cart, &format!("198.51.100.{}", consignment.len()))
        .await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let number = placed.body["order"]["display_id"].as_i64().unwrap();
    let id: String = sqlx::query_scalar("SELECT id::text FROM orders WHERE number = $1")
        .bind(number)
        .fetch_one(&app.db)
        .await
        .unwrap();
    for (what, body) in [
        ("confirm", json!({})),
        ("book", json!({ "courier": courier })),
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
    sqlx::query(
        "UPDATE shipments SET placeholder = false, consignment_id = $2, tracking_code = $2 WHERE order_id::text = $1",
    )
    .bind(&id)
    .bind(consignment)
    .execute(&app.db)
    .await
    .unwrap();
    id
}

async fn status(app: &App, order: &str) -> (String, String) {
    sqlx::query_as(
        "SELECT o.status, s.courier_status FROM orders o JOIN shipments s ON s.order_id = o.id WHERE o.id::text = $1",
    )
    .bind(order)
    .fetch_one(&app.db)
    .await
    .unwrap()
}

/// How many times the order moved to `to`, and how many messages that queued.
async fn moves(app: &App, order: &str, to: &str) -> (i64, i64) {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM order_events WHERE order_id::text = $1 AND to_status = $2),
                (SELECT count(*) FROM outbox WHERE payload ->> 'order_id' = $1 AND kind = 'order_' || $2)",
    )
    .bind(order)
    .bind(to)
    .fetch_one(&app.db)
    .await
    .unwrap()
}

async fn steadfast(app: &App, authorization: Option<&str>, body: Value) -> Answer {
    let mut request = app.raw(Method::POST, "/hooks/steadfast").json(&body);
    if let Some(value) = authorization {
        request = request.header("authorization", value);
    }
    answer(request).await
}

async fn carrybee(app: &App, headers: &[(&str, &str)], body: Value) -> Answer {
    let mut request = app.raw(Method::POST, "/hooks/carrybee").json(&body);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    answer(request).await
}

const SIGNED: (&str, &str) = ("x-carrybee-webhook-signature", CARRYBEE_SECRET);

#[sqlx::test]
async fn without_a_secret_on_the_server_every_courier_call_is_refused(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    let order = booked(&app, &sold, "carrybee", "CB1").await;

    for authorization in [None, Some(""), Some("Bearer "), Some("Bearer anything")] {
        let got = steadfast(
            &app,
            authorization,
            json!({ "consignment_id": "CB1", "status": "delivered" }),
        )
        .await;
        assert_eq!(got.status, 401, "{authorization:?}: {}", got.body);
        assert_eq!(
            got.body,
            json!({ "status": "error", "message": "unauthorized" })
        );
    }
    for headers in [
        vec![],
        vec![("x-carrybee-webhook-signature", "")],
        vec![("x-cb-webhook-integration-header", "anything")],
    ] {
        let got = carrybee(
            &app,
            &headers,
            json!({ "event": "order.delivered", "consignment_id": "CB1" }),
        )
        .await;
        assert_eq!(got.status, 401, "{headers:?}: {}", got.body);
        assert!(got.headers.get("x-cb-webhook-integration-header").is_none());
    }
    assert_eq!(status(&app, &order).await.0, "booked");
}

#[sqlx::test]
async fn steadfast_moves_its_parcel_once_and_a_late_word_changes_nothing(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = booked(&app, &sold, "steadfast", "9001").await;
    // another courier's parcel with the same number is not touched
    let other = booked(&app, &sold, "carrybee", "9001").await;
    let delivered = json!({ "notification_type": "delivery_status", "consignment_id": 9001, "status": "delivered" });

    // a wrong token and no token: refused, nothing moves
    for wrong in [
        None,
        Some("Bearer sf-hook-token-not-rea"),
        Some("sf-hook-token-not-real2"),
        Some("Basic sf-hook-token-not-real"),
    ] {
        let got = steadfast(&app, wrong, delivered.clone()).await;
        assert_eq!(got.status, 401, "{wrong:?}");
    }
    assert_eq!(status(&app, &order).await.0, "booked");

    // signed, with or without "Bearer"; twice, and twice at the same moment
    let first = steadfast(
        &app,
        Some(&format!("Bearer {STEADFAST_TOKEN}")),
        delivered.clone(),
    )
    .await;
    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(
        first.body,
        json!({ "status": "success", "message": "Webhook received successfully." })
    );
    let (a, b) = tokio::join!(
        steadfast(&app, Some(STEADFAST_TOKEN), delivered.clone()),
        steadfast(&app, Some(STEADFAST_TOKEN), delivered.clone())
    );
    assert_eq!((a.status, b.status), (200, 200));
    assert_eq!(
        status(&app, &order).await,
        ("delivered".to_owned(), "delivered".to_owned())
    );
    assert_eq!(moves(&app, &order, "delivered").await, (1, 1));
    assert_eq!(status(&app, &other).await.0, "booked");

    // a late "cancelled" (Steadfast's return) does not reopen it, nor overwrite its last word
    let late = steadfast(
        &app,
        Some(STEADFAST_TOKEN),
        json!({ "consignment_id": "9001", "delivery_status": "cancelled" }),
    )
    .await;
    assert_eq!(late.status, 200);
    assert_eq!(
        status(&app, &order).await,
        ("delivered".to_owned(), "delivered".to_owned())
    );
    assert_eq!(moves(&app, &order, "returned").await, (0, 0));

    // other notices are answered and ignored; a report without its parts is refused
    let notice = steadfast(
        &app,
        Some(STEADFAST_TOKEN),
        json!({ "notification_type": "tracking_update", "consignment_id": 9001 }),
    )
    .await;
    assert_eq!(
        (notice.status, notice.body.clone()),
        (200, json!({ "status": "success" }))
    );
    let missing = steadfast(
        &app,
        Some(STEADFAST_TOKEN),
        json!({ "consignment_id": 9001 }),
    )
    .await;
    assert_eq!(missing.status, 400);
    assert_eq!(missing.message(), "missing consignment_id/status");
    // an unknown parcel is answered as received, so the courier does not keep sending it
    let unknown = steadfast(
        &app,
        Some(STEADFAST_TOKEN),
        json!({ "consignment_id": 1, "status": "delivered" }),
    )
    .await;
    assert_eq!(unknown.status, 200);
}

#[sqlx::test]
async fn carrybee_registers_moves_its_parcel_and_never_reopens_a_returned_one(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = booked(&app, &sold, "carrybee", "CB1").await;

    // registering the webhook: the reply value is accepted for this event only, and sent back
    let registered = carrybee(
        &app,
        &[("x-cb-webhook-integration-header", CARRYBEE_REPLY)],
        json!({ "event": "webhook.integration" }),
    )
    .await;
    assert_eq!(registered.status, 202, "{}", registered.body);
    assert_eq!(registered.body, json!({ "status": "success" }));
    assert_eq!(
        registered.headers["x-cb-webhook-integration-header"],
        CARRYBEE_REPLY
    );
    let reply_is_not_the_secret = carrybee(
        &app,
        &[("x-cb-webhook-integration-header", CARRYBEE_REPLY)],
        json!({ "event": "order.delivered", "consignment_id": "CB1" }),
    )
    .await;
    assert_eq!(reply_is_not_the_secret.status, 401);

    // picked up, in quotes in the other header
    let quoted = format!("\"{CARRYBEE_SECRET}\"");
    let picked = carrybee(
        &app,
        &[("x-cb-webhook-integration-header", &quoted)],
        json!({ "event": "order.picked", "consignment_id": "CB1" }),
    )
    .await;
    assert_eq!(picked.status, 202, "{}", picked.body);
    assert_eq!(status(&app, &order).await.0, "in_transit");

    // a part delivery is no news; an unknown parcel is answered as received
    for event in [
        json!({ "event": "order.partial-delivery", "consignment_id": "CB1" }),
        json!({ "event": "order.delivered", "consignment_id": "NOPE" }),
        json!({ "event": "order.updated" }),
    ] {
        let got = carrybee(&app, &[SIGNED], event).await;
        assert_eq!(got.status, 202, "{}", got.body);
    }
    assert_eq!(status(&app, &order).await.0, "in_transit");

    // back to the shop, twice
    for _ in 0..2 {
        let back = carrybee(
            &app,
            &[SIGNED],
            json!({ "event": "order.returned-to-merchant", "consignment_id": "CB1" }),
        )
        .await;
        assert_eq!(back.status, 202);
    }
    assert_eq!(
        status(&app, &order).await,
        ("returned".to_owned(), "returned-to-merchant".to_owned())
    );
    assert_eq!(moves(&app, &order, "returned").await, (1, 1));

    // a late "delivered" never reopens it: no cash recorded, no message
    let late = carrybee(
        &app,
        &[SIGNED],
        json!({ "event": "order.delivered", "consignment_id": "CB1" }),
    )
    .await;
    assert_eq!(late.status, 202);
    assert_eq!(
        status(&app, &order).await,
        ("returned".to_owned(), "returned-to-merchant".to_owned())
    );
    assert_eq!(moves(&app, &order, "delivered").await, (0, 0));
}

#[sqlx::test]
async fn a_courier_call_for_an_order_delivered_by_hand_keeps_what_staff_wrote(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = booked(&app, &sold, "carrybee", "CB7").await;
    let by_hand = app
        .post(
            &format!("/admin/orders/{order}/delivered"),
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(by_hand.status, 200, "{}", by_hand.body);

    let late = carrybee(
        &app,
        &[SIGNED],
        json!({ "event": "order.in-transit", "consignment_id": "CB7" }),
    )
    .await;
    assert_eq!(late.status, 202);
    assert_eq!(
        status(&app, &order).await,
        ("delivered".to_owned(), "delivered by hand".to_owned())
    );
}
