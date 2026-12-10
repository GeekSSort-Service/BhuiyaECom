//! Live activity (spec/07 2.4 and 3.11 `POST /store/analytics`, spec/08 §2.25): the website reports page views, product
//! views, add to cart and checkout; the owner sees today's visitors, the top pages and how far shoppers got. Nothing
//! personal is kept: no IP, no city, no position, no amount (orders and money come from the orders themselves).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, PUBLISHABLE_KEY, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

fn event(session: &str, kind: &str, path: &str) -> Value {
    json!({ "session_id": session, "type": kind, "path": path })
}

/// Sent from the shopper at `ip`.
async fn report(app: &App, ip: &str, events: Value) -> common::Answer {
    answer(
        app.raw(Method::POST, "/store/analytics")
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .header("x-forwarded-for", ip)
            .json(&json!({ "events": events })),
    )
    .await
}

async fn live(app: &App, admin: &str) -> Value {
    let got = app.get("/admin/visits", Some(admin)).await;
    assert_eq!(got.status, 200, "{}", got.body);
    got.body
}

#[sqlx::test]
async fn the_website_reports_visits_and_nothing_personal_is_kept(db: PgPool) {
    let app = app(db).await;
    let full = json!({
        "session_id": "s-aaaaaaaa", "type": "page_view",
        "path": "/products/soap?utm_source=fb&phone=+67571234567#top",
        "referrer": "https://m.facebook.com/some/page?id=1",
        "utm_source": "facebook", "utm_medium": "paid", "utm_campaign": "Eid Sale",
        "country_code": "BD",
        // not kept: where the shopper is, and amounts anyone could make up
        "city": "Dhaka", "lat": 23.8, "lng": 90.4, "value": 999_999, "ip": "203.0.113.9", "order_id": "order_x"
    });

    let sent = report(&app, "198.51.100.7", json!([full])).await;

    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body, json!({ "success": true, "count": 1 }));
    let row: Value =
        sqlx::query_scalar("SELECT to_jsonb(e) - 'id' - 'created_at' FROM site_events e")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(
        row,
        json!({ "session_id": "s-aaaaaaaa", "type": "page_view", "path": "/products/soap",
                "product_id": null, "referrer": "m.facebook.com", "utm_source": "facebook",
                "utm_medium": "paid", "utm_campaign": "Eid Sale", "country_code": "bd" })
    );
}

#[sqlx::test]
async fn control_characters_cannot_spoil_a_report(db: PgPool) {
    let app = app(db).await;
    let odd = json!({ "session_id": "session-nul", "type": "page_view", "path": "/a\u{0}b",
                      "utm_source": "fa\u{0}ce\nbook", "product_id": "\u{0}", "utm_campaign": "Eid\u{7}" });

    let sent = report(
        &app,
        "198.51.100.13",
        json!([odd, event("session-ok1", "page_view", "/")]),
    )
    .await;

    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body["count"], 2);
    let row: (Option<String>, Option<String>, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT path, utm_source, product_id, utm_campaign FROM site_events WHERE session_id = 'session-nul'",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(
        row,
        (
            None,
            Some("facebook".to_owned()),
            None,
            Some("Eid".to_owned())
        )
    );
}

#[sqlx::test]
async fn only_known_events_are_kept_and_at_most_fifty(db: PgPool) {
    let app = app(db).await;
    let many: Vec<Value> = (0..51)
        .map(|n| event(&format!("session-{n:03}"), "page_view", "/"))
        .collect();

    let sent = report(&app, "198.51.100.8", json!(many)).await;
    assert_eq!(sent.body["count"], 50);

    let mixed = json!([
        event("session-x1", "page_view", "/"),
        event("session-x1", "made_up", "/"),
        event("short", "page_view", "/"),
        event("session x1 with spaces", "page_view", "/"),
        json!({ "type": "page_view", "path": "/" }),
        event("session-x1", "add_to_cart", "not a path"),
        "not an event",
    ]);
    let sent = report(&app, "198.51.100.8", mixed).await;
    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body["count"], 2);
    let path: Option<String> =
        sqlx::query_scalar("SELECT path FROM site_events WHERE type = 'add_to_cart'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(path, None);

    for body in [json!({ "events": [] }), json!({}), json!({ "events": "x" })] {
        let refused = app.store_post("/store/analytics", body.clone()).await;
        assert_eq!(refused.status, 400, "{body}");
        assert_eq!(refused.message(), "events array required");
    }
    let oversized = json!({ "events": [event("session-big", "page_view", &format!("/{}", "a".repeat(70_000)))] });
    let refused = app.store_post("/store/analytics", oversized).await;
    assert_eq!(refused.status, 413, "{}", refused.body);
}

#[sqlx::test]
async fn the_key_is_needed_and_one_address_is_limited(db: PgPool) {
    let app = app(db).await;
    let without = app
        .post(
            "/store/analytics",
            None,
            json!({ "events": [event("session-1", "page_view", "/")] }),
        )
        .await;
    assert_eq!(without.status, 400);

    for n in 0..120 {
        let sent = report(
            &app,
            "198.51.100.9",
            json!([event("session-1", "page_view", "/")]),
        )
        .await;
        assert_eq!(sent.status, 200, "{n}: {}", sent.body);
    }
    let refused = report(
        &app,
        "198.51.100.9",
        json!([event("session-1", "page_view", "/")]),
    )
    .await;
    assert_eq!(refused.status, 429);
    let other = report(
        &app,
        "198.51.100.10",
        json!([event("session-2", "page_view", "/")]),
    )
    .await;
    assert_eq!(other.status, 200);
}

#[sqlx::test]
async fn the_owner_sees_todays_visitors_top_pages_and_how_far_they_got(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 100_000, None).await;
    report(
        &app,
        "198.51.100.11",
        json!([
            event("visitor-a", "page_view", "/"),
            event("visitor-a", "page_view", "/products/soap"),
            event("visitor-a", "product_view", "/products/soap"),
            event("visitor-a", "add_to_cart", "/products/soap"),
            event("visitor-a", "checkout_start", "/checkout"),
            event("visitor-b", "page_view", "/"),
            event("visitor-b", "page_view", "/"),
            event("visitor-b", "product_view", "/products/soap"),
            event("visitor-c", "page_view", "/products/soap"),
            // the website cannot claim an order or its amount
            json!({ "session_id": "visitor-c", "type": "order_complete", "path": "/order/confirmed", "value": 5_000_000 }),
        ]),
    )
    .await;
    // yesterday's visitor is not today's
    report(
        &app,
        "198.51.100.11",
        json!([event("visitor-old", "page_view", "/old")]),
    )
    .await;
    sqlx::query("UPDATE site_events SET created_at = now() - interval '2 days' WHERE session_id = 'visitor-old'")
        .execute(&app.db)
        .await
        .unwrap();
    let cart = app.ready_cart(&soap.variant, 1).await;
    assert_eq!(app.complete(&cart).await.status, 200);

    let got = live(&app, &soap.admin).await;

    assert_eq!(got["visitors"], 3);
    assert_eq!(got["now"], 3);
    assert_eq!(got["page_views"], 5);
    assert_eq!(
        got["funnel"],
        json!([
            { "step": "visited", "label": "Visited the shop", "sessions": 3 },
            { "step": "product_view", "label": "Looked at a product", "sessions": 2 },
            { "step": "add_to_cart", "label": "Added to cart", "sessions": 1 },
            { "step": "checkout_start", "label": "Started checkout", "sessions": 1 },
        ])
    );
    // orders and money come from the orders, never from what a page says
    assert_eq!(got["orders"], 1);
    assert_eq!(got["sales_paisa"], 106_000);
    assert_eq!(
        got["pages"],
        json!([
            { "path": "/", "views": 3, "visitors": 2 },
            { "path": "/products/soap", "views": 2, "visitors": 2 },
        ])
    );
    let latest = got["latest"].as_array().unwrap();
    assert_eq!(latest.len(), 10);
    assert_eq!(latest[0]["type"], "order_complete");
    assert!(latest[0].get("value").is_none());

    let cashier = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(app.get("/admin/visits", Some(&cashier)).await.status, 403);
}

#[sqlx::test]
async fn events_older_than_ninety_days_are_dropped(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    report(
        &app,
        "198.51.100.12",
        json!([
            event("visitor-x", "page_view", "/"),
            event("visitor-y", "page_view", "/")
        ]),
    )
    .await;
    sqlx::query("UPDATE site_events SET created_at = now() - interval '91 days' WHERE session_id = 'visitor-x'")
        .execute(&app.db)
        .await
        .unwrap();

    live(&app, &owner).await;

    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM site_events")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(left, 1);
}
