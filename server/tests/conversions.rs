//! Meta's Purchase event (Conversions API, spec/05 6.2): one per website order, sent by the outbox worker outside any
//! transaction, never for a counter sale, and only recorded (not sent) while the keys are not set. The real client
//! talks to a stand-in "Meta" started here on 127.0.0.1; nothing calls the internet.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use common::{App, app};
use geekcommerce::jobs::send::Messaging;
use geekcommerce::jobs::{self, send};
use geekcommerce::meta::Conversions;
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::net::TcpListener;
use uuid::Uuid;

/// The SHA-256 of `8801712345678`, worked out apart from the code (`printf 8801712345678 | shasum -a 256`).
const PHONE_HASH: &str = "c327520f85b0c6058fed05dfc0a63d8755f325b6ea1b550824f4a8e380d75de1";
/// Made up; not anyone's token.
const TOKEN: &str = "capi-test-token-not-real";

/// What the stand-in received: (pixel in the address, Authorization header, body).
#[derive(Clone, Default)]
struct Seen(Arc<Mutex<Vec<(String, String, Value)>>>);

/// A stand-in for Meta's `/{pixel}/events`: answers like Meta, or refuses with `status` when it is not 200.
async fn stand_in(seen: Seen, status: StatusCode) -> String {
    let router = Router::new()
        .route(
            "/{pixel}/events",
            post(
                |State((seen, status)): State<(Seen, StatusCode)>,
                 Path(pixel): Path<String>,
                 headers: HeaderMap,
                 body: String| async move {
                    let auth = headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or_default()
                        .to_owned();
                    seen.0.lock().unwrap().push((
                        pixel,
                        auth,
                        serde_json::from_str(&body).unwrap(),
                    ));
                    if status == StatusCode::OK {
                        (
                            status,
                            axum::Json(json!({ "events_received": 1, "fbtrace_id": "trace-1" })),
                        )
                    } else {
                        (
                            status,
                            axum::Json(
                                json!({ "error": { "message": "Invalid parameter", "code": 100 } }),
                            ),
                        )
                    }
                },
            ),
        )
        .with_state((seen, status));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    address
}

fn connected(base: &str) -> Messaging {
    Messaging {
        meta: Conversions::Real {
            base: base.to_owned(),
            pixel: "1234567890".to_owned(),
            token: TOKEN.to_owned(),
        },
        storefront_url: Some("https://shop.example".to_owned()),
        ..Messaging::default()
    }
}

/// A website order of two soaps at ৳250; (the order id the website sees, its number).
async fn order(app: &App, admin: &str) -> (String, i64) {
    let soap = app.product_of(admin, "Sample soap", 25_000, None).await;
    let cart = app.ready_cart(&soap.variant, 2).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    (
        placed.body["order"]["id"].as_str().unwrap().to_owned(),
        placed.body["order"]["display_id"].as_i64().unwrap(),
    )
}

async fn meta_rows(db: &PgPool) -> Vec<(String, String, String, Option<String>)> {
    sqlx::query_as(
        "SELECT status, recipient, body_text, last_error FROM messages WHERE channel = 'meta' ORDER BY created_at",
    )
    .fetch_all(db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn a_website_order_sends_one_purchase_event_with_the_websites_order_id(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let (order_id, number) = order(&app, &admin).await;
    let seen = Seen::default();
    let messaging = connected(&stand_in(seen.clone(), StatusCode::OK).await);
    let http = send::client().unwrap();

    jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();
    // the same event looked at again, and another round: nothing is sent twice
    jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();

    let sent = seen.0.lock().unwrap().clone();
    assert_eq!(sent.len(), 1, "{sent:?}");
    let (pixel, auth, body) = &sent[0];
    assert_eq!(pixel, "1234567890");
    // the token is in the header, never in the address
    assert_eq!(auth, &format!("Bearer {TOKEN}"));
    let event = &body["data"][0];
    assert_eq!(event["event_name"], "Purchase");
    assert_eq!(event["event_id"], order_id.as_str());
    assert_eq!(event["action_source"], "website");
    assert_eq!(event["event_source_url"], "https://shop.example");
    assert_eq!(event["user_data"]["ph"][0], PHONE_HASH);
    assert_eq!(event["custom_data"]["currency"], "BDT");
    assert_eq!(event["custom_data"]["order_id"], number.to_string());
    // ৳500 of soap and ৳60 delivery, worked out by the server
    assert_eq!(event["custom_data"]["value"], 560);
    assert_eq!(event["custom_data"]["contents"][0]["quantity"], 2);
    assert_eq!(event["custom_data"]["contents"][0]["item_price"], 250);
    let placed_at: i64 = sqlx::query_scalar(
        "SELECT floor(extract(epoch FROM created_at))::bigint FROM orders WHERE number = $1",
    )
    .bind(number)
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(event["event_time"], placed_at);
    assert!(
        !body.to_string().contains("01712345678"),
        "the phone itself never leaves"
    );

    let rows = meta_rows(&app.db).await;
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].0, "sent");
}

#[sqlx::test]
async fn without_the_keys_the_event_is_kept_as_not_connected_and_the_screen_says_what_to_add(
    db: PgPool,
) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let (order_id, _) = order(&app, &admin).await;
    let none = Messaging::default();
    let http = send::client().unwrap();

    jobs::write_waiting(&app.db, &none, 10).await.unwrap();
    jobs::send_waiting(&app.db, &none, &http, 10).await.unwrap();

    let rows = meta_rows(&app.db).await;
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].0, "not_connected");
    assert_eq!(rows[0].1, "meta");
    // what it would have sent is kept to look at
    assert!(rows[0].2.contains(&order_id), "{}", rows[0].2);
    assert!(rows[0].2.contains(PHONE_HASH), "{}", rows[0].2);

    let read = app.get("/admin/messages", Some(&admin)).await;
    assert_eq!(read.status, 200, "{}", read.body);
    let meta = read.body["channels"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["channel"] == "meta")
        .cloned()
        .unwrap();
    assert_eq!(meta["connected"], false);
    assert_eq!(meta["needs"], "META_PIXEL_ID and META_CAPI_TOKEN");
}

#[sqlx::test]
async fn a_refusal_keeps_metas_words_and_is_not_retried_by_itself(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    order(&app, &admin).await;
    let seen = Seen::default();
    let messaging = connected(&stand_in(seen.clone(), StatusCode::BAD_REQUEST).await);
    let http = send::client().unwrap();

    jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();

    assert_eq!(seen.0.lock().unwrap().len(), 1);
    let rows = meta_rows(&app.db).await;
    assert_eq!(rows[0].0, "failed");
    assert_eq!(rows[0].3.as_deref(), Some("Invalid parameter"));
}

#[sqlx::test]
async fn a_counter_sale_never_reaches_meta(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&admin, "Sample soap", 25_000, Some(5)).await;
    let variant = Uuid::parse_str(soap.variant.trim_start_matches("variant_")).unwrap();
    let sold = app
        .post(
            "/admin/counter/sales",
            Some(&admin),
            json!({ "key": Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 1 }], "payment": "cash" }),
        )
        .await;
    assert_eq!(sold.status, 200, "{}", sold.body);
    let seen = Seen::default();
    let messaging = connected(&stand_in(seen.clone(), StatusCode::OK).await);
    let http = send::client().unwrap();

    jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();

    assert!(seen.0.lock().unwrap().is_empty());
    assert!(meta_rows(&app.db).await.is_empty());
}
