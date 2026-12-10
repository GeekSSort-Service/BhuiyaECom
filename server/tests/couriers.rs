//! Couriers (spec/02, spec/08 §2.5-2.6): booking, delivered by hand, returned, back on the shelf, the couriers'
//! reports, and Courier settings. The real clients talk to a stand-in courier started here on 127.0.0.1; nothing calls
//! the internet.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use common::{App, Sold, app, app_with};
use geekcommerce::couriers::Keys;
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::net::TcpListener;

// ---- a stand-in courier -------------------------------------------------------------------------------------------

/// What the stand-in was sent, and what it answers.
#[derive(Default)]
struct Seen {
    /// Every booking body, with the courier it was sent to.
    bookings: Vec<(String, Value)>,
    /// Headers of the last booking.
    headers: Vec<(String, String)>,
    /// The status word it reports for every parcel.
    word: String,
    /// `ok`, `refuse` (a clear no), `unclear` (a server error), `empty` (status replies with nothing).
    mode: String,
}

type Shared = Arc<Mutex<Seen>>;

fn note(seen: &Shared, courier: &str, headers: &HeaderMap, body: Value) -> usize {
    let mut seen = seen.lock().unwrap();
    seen.bookings.push((courier.to_owned(), body));
    seen.headers = headers
        .iter()
        .map(|(k, v)| {
            (
                k.as_str().to_owned(),
                v.to_str().unwrap_or_default().to_owned(),
            )
        })
        .collect();
    seen.bookings.len()
}

fn mode(seen: &Shared) -> String {
    seen.lock().unwrap().mode.clone()
}

async fn carrybee_book(
    State(seen): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> (StatusCode, Json<Value>) {
    // slow enough that presses at the same moment overlap
    tokio::time::sleep(Duration::from_millis(300)).await;
    match mode(&seen).as_str() {
        "refuse" => {
            return (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(
                    json!({ "error": true, "message": "Invalid data", "causes": { "recipient_phone": ["invalid"] } }),
                ),
            );
        }
        "unclear" => return (StatusCode::BAD_GATEWAY, Json(json!({}))),
        _ => {}
    }
    let n = note(&seen, "carrybee", &headers, body);
    (
        StatusCode::OK,
        Json(
            json!({ "error": false, "data": { "order": { "consignment_id": format!("CB{n}") } } }),
        ),
    )
}

async fn carrybee_status(State(seen): State<Shared>, Path(_cid): Path<String>) -> Json<Value> {
    if mode(&seen) == "empty" {
        return Json(json!({}));
    }
    let word = seen.lock().unwrap().word.clone();
    Json(json!({ "error": false, "data": { "transfer_status": word } }))
}

async fn carrybee_stores() -> Json<Value> {
    Json(json!({ "error": false, "data": { "stores": [
        { "id": 77, "name": "Sample Shop", "is_active": true, "is_approved": true },
        { "id": 78, "name": "Sample Shop 2", "is_active": false }
    ] } }))
}

async fn steadfast_book(
    State(seen): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Json<Value> {
    let n = note(&seen, "steadfast", &headers, body);
    Json(json!({ "status": 200, "message": "ok", "consignment": {
        "consignment_id": 9000 + n, "tracking_code": format!("SF{n}"), "status": "in_review" } }))
}

async fn steadfast_status(State(seen): State<Shared>, Path(_cid): Path<String>) -> Json<Value> {
    let word = seen.lock().unwrap().word.clone();
    Json(json!({ "status": 200, "delivery_status": word }))
}

async fn steadfast_balance() -> Json<Value> {
    Json(json!({ "status": 200, "current_balance": 1250 }))
}

async fn pathao_token(Json(body): Json<Value>) -> (StatusCode, Json<Value>) {
    if body["password"] == "pathao-password" {
        (
            StatusCode::OK,
            Json(json!({ "access_token": "sample-token", "expires_in": 3600 })),
        )
    } else {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "message": "wrong login" })),
        )
    }
}

async fn pathao_book(State(seen): State<Shared>, headers: HeaderMap, body: String) -> Json<Value> {
    // the weight goes out as the decimal text 0.5, never through a float
    assert!(body.contains("\"item_weight\":0.5"), "{body}");
    let n = note(
        &seen,
        "pathao",
        &headers,
        serde_json::from_str(&body).unwrap(),
    );
    Json(json!({ "data": { "consignment_id": format!("PA{n}"), "order_status": "Pending" } }))
}

async fn pathao_status(State(seen): State<Shared>, Path(_cid): Path<String>) -> Json<Value> {
    let word = seen.lock().unwrap().word.clone();
    Json(json!({ "data": { "order_status": word } }))
}

/// Starts the stand-in; returns its address and what it saw.
async fn courier_server() -> (String, Shared) {
    let seen: Shared = Arc::default();
    let router = axum::Router::new()
        .route("/api/v2/orders", post(carrybee_book))
        .route("/api/v2/orders/{cid}/details", get(carrybee_status))
        .route("/api/v2/stores", get(carrybee_stores))
        .route("/create_order", post(steadfast_book))
        .route("/status_by_cid/{cid}", get(steadfast_status))
        .route("/get_balance", get(steadfast_balance))
        .route("/aladdin/api/v1/issue-token", post(pathao_token))
        .route("/aladdin/api/v1/orders", post(pathao_book))
        .route("/aladdin/api/v1/orders/{cid}", get(pathao_status))
        .with_state(seen.clone());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (address, seen)
}

/// Made-up keys for all three, pointed at the stand-in. Not real keys of anyone.
fn keys(base: &str) -> Keys {
    Keys::from_pairs(&[
        ("COURIERS", "carrybee,steadfast,pathao"),
        ("CARRYBEE_CLIENT_ID", "cb-id"),
        ("CARRYBEE_CLIENT_SECRET", "cb-secret"),
        ("CARRYBEE_CLIENT_CONTEXT", "cb-context"),
        ("CARRYBEE_STORE_ID", "77"),
        ("CARRYBEE_BASE_URL", base),
        ("STEADFAST_API_KEY", "sf-key"),
        ("STEADFAST_SECRET_KEY", "sf-secret"),
        ("STEADFAST_BASE_URL", base),
        ("PATHAO_CLIENT_ID", "pa-id"),
        ("PATHAO_CLIENT_SECRET", "pa-secret"),
        ("PATHAO_USERNAME", "owner@example.test"),
        ("PATHAO_PASSWORD", "pathao-password"),
        ("PATHAO_STORE_ID", "5"),
        ("PATHAO_BASE_URL", base),
    ])
}

// ---- the shop -----------------------------------------------------------------------------------------------------

struct Placed {
    id: String,
    number: i64,
}

async fn place(app: &App, variant: &str, quantity: i64) -> Placed {
    let cart = app.ready_cart(variant, quantity).await;
    let ip = format!(
        "198.51.100.{}",
        cart.bytes()
            .fold(1_u8, |a, b| a.wrapping_mul(31).wrapping_add(b))
            .max(1)
    );
    let done = app.complete_from(&cart, &ip).await;
    assert_eq!(done.status, 200, "{}", done.body);
    let number = done.body["order"]["display_id"].as_i64().unwrap();
    let id: String = sqlx::query_scalar("SELECT id::text FROM orders WHERE number = $1")
        .bind(number)
        .fetch_one(&app.db)
        .await
        .unwrap();
    Placed { id, number }
}

/// A confirmed order of `quantity` pieces of a product with 10 on the shelf.
async fn confirmed(app: &App, sold: &Sold, quantity: i64) -> Placed {
    let order = place(app, &sold.variant, quantity).await;
    let done = act(app, &sold.admin, &order.id, "confirm", json!({})).await;
    assert_eq!(done.status, 200, "{}", done.body);
    order
}

async fn act(app: &App, owner: &str, order: &str, what: &str, body: Value) -> common::Answer {
    app.post(&format!("/admin/orders/{order}/{what}"), Some(owner), body)
        .await
}

/// (on the shelf, held) for the only variant.
async fn shelf(app: &App) -> (i32, i32) {
    sqlx::query_as("SELECT on_hand, reserved FROM variants LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn count(app: &App, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(&app.db).await.unwrap()
}

async fn status(app: &App, order: &str) -> String {
    sqlx::query_scalar("SELECT status FROM orders WHERE id::text = $1")
        .bind(order)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    (app, sold)
}

async fn connected(db: PgPool) -> (App, Sold, Shared) {
    let (base, seen) = courier_server().await;
    let app = app_with(db, |settings| settings.couriers = keys(&base)).await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    (app, sold, seen)
}

// ---- tests --------------------------------------------------------------------------------------------------------

#[sqlx::test]
async fn without_keys_booking_records_a_placeholder_and_the_settings_say_not_connected(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = confirmed(&app, &sold, 2).await;
    assert_eq!(shelf(&app).await, (10, 2));

    let settings = app.get("/admin/couriers", Some(&sold.admin)).await;
    assert_eq!(settings.status, 200, "{}", settings.body);
    // CarryBee alone unless the server offers others
    let only = &settings.body["couriers"];
    assert_eq!(only.as_array().unwrap().len(), 1);
    assert_eq!(only[0]["courier"], "carrybee");
    assert_eq!(only[0]["connected"], false);
    assert_eq!(only[0]["on"], true);
    assert_eq!(
        only[0]["missing"],
        json!([
            "CARRYBEE_CLIENT_ID",
            "CARRYBEE_CLIENT_SECRET",
            "CARRYBEE_CLIENT_CONTEXT"
        ])
    );
    let check = app
        .post(
            "/admin/couriers/carrybee/check",
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(check.body["ok"], false);
    assert_eq!(check.body["not_connected"], true);
    assert_eq!(
        check.body["message"],
        "Not connected: add CARRYBEE_CLIENT_ID, CARRYBEE_CLIENT_SECRET, CARRYBEE_CLIENT_CONTEXT on the server"
    );

    let booked = act(
        &app,
        &sold.admin,
        &order.id,
        "book",
        json!({ "note": "Ring the bell" }),
    )
    .await;

    assert_eq!(booked.status, 200, "{}", booked.body);
    assert_eq!(booked.body["changed"], true);
    let shown = &booked.body["order"];
    assert_eq!(shown["status"], "booked");
    assert_eq!(shown["shipment"]["courier"], "carrybee");
    assert_eq!(shown["shipment"]["label"], "CarryBee");
    assert_eq!(shown["shipment"]["placeholder"], true);
    assert_eq!(
        shown["shipment"]["tracking_code"],
        format!("TEST-ORD{}", order.number)
    );
    // the goods left the shelf and are no longer held
    assert_eq!(shelf(&app).await, (8, 0));
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM stock_movements WHERE reason = 'deliver'"
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM outbox WHERE kind = 'order_booked'"
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'order.booked'"
        )
        .await,
        1
    );
    // placeholders are never asked about
    let synced = app
        .post("/admin/couriers/sync", Some(&sold.admin), json!({}))
        .await;
    assert_eq!(
        synced.body,
        json!({ "tried": 0, "changed": 0, "failed": 0 })
    );
}

#[sqlx::test]
async fn booking_twice_books_once_even_at_the_same_moment(db: PgPool) {
    let (app, sold, seen) = connected(db).await;
    let app = Arc::new(app);
    let order = confirmed(&app, &sold, 3).await;

    let presses: Vec<_> = (0..6)
        .map(|_| {
            let (app, owner, id) = (app.clone(), sold.admin.clone(), order.id.clone());
            tokio::spawn(async move {
                act(&app, &owner, &id, "book", json!({ "courier": "carrybee" })).await
            })
        })
        .collect();
    let mut booked = 0;
    for press in presses {
        let answer = press.await.unwrap();
        if answer.body["changed"] == json!(true) {
            booked += 1;
        } else {
            // the others waited and found it booked, or were told it is being booked
            assert!(
                answer.body["changed"] == json!(false)
                    || answer.message().contains("being booked right now"),
                "{}",
                answer.body
            );
        }
    }
    let again = act(
        &app,
        &sold.admin,
        &order.id,
        "book",
        json!({ "courier": "carrybee" }),
    )
    .await;

    assert_eq!(booked, 1);
    assert_eq!((again.status, &again.body["changed"]), (200, &json!(false)));
    assert_eq!(
        seen.lock().unwrap().bookings.len(),
        1,
        "the courier was asked once"
    );
    assert_eq!(count(&app, "SELECT count(*) FROM shipments").await, 1);
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM stock_movements WHERE reason = 'deliver'"
        )
        .await,
        1
    );
    assert_eq!(shelf(&app).await, (7, 0));
    assert_eq!(again.body["order"]["shipment"]["tracking_code"], "CB1");
    assert_eq!(again.body["order"]["shipment"]["placeholder"], false);
}

#[sqlx::test]
async fn each_real_courier_books_and_its_reports_move_the_order(db: PgPool) {
    let (app, sold, seen) = connected(db).await;
    let settings = app.get("/admin/couriers", Some(&sold.admin)).await;
    let names: Vec<&str> = settings.body["couriers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["courier"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["carrybee", "steadfast", "pathao"]);
    assert!(
        settings.body["couriers"]
            .as_array()
            .unwrap()
            .iter()
            .all(|c| c["connected"] == true)
    );

    for (courier, tracking, delivered_word) in [
        ("carrybee", "CB1", "Delivered"),
        ("steadfast", "SF2", "delivered"),
        ("pathao", "PA3", "Delivered"),
    ] {
        let order = confirmed(&app, &sold, 1).await;
        let booked = act(
            &app,
            &sold.admin,
            &order.id,
            "book",
            json!({ "courier": courier, "note": "Gate 2" }),
        )
        .await;
        assert_eq!(booked.status, 200, "{courier}: {}", booked.body);
        assert_eq!(
            booked.body["order"]["shipment"]["tracking_code"], tracking,
            "{courier}"
        );
        let (sent_to, body) = seen.lock().unwrap().bookings.last().cloned().unwrap();
        assert_eq!(sent_to, courier);
        let invoice = format!("ORD{}", order.number);
        // the server works out the cash: 100 taka of soap and 60 taka delivery
        match courier {
            "carrybee" => {
                assert_eq!(body["merchant_order_id"], invoice.as_str());
                assert_eq!(body["collectable_amount"], 160);
                assert_eq!(body["store_id"], "77");
                assert_eq!(body["recipient_phone"], "+67571234567");
                assert_eq!(body["special_instruction"], "Gate 2");
                let headers = seen.lock().unwrap().headers.clone();
                assert!(headers.contains(&("client-id".to_owned(), "cb-id".to_owned())));
            }
            "steadfast" => {
                assert_eq!(body["invoice"], invoice.as_str());
                assert_eq!(body["cod_amount"], 160);
                assert_eq!(
                    booked.body["order"]["shipment"]["tracking_url"],
                    "https://steadfast.com.bd/t/SF2"
                );
            }
            _ => {
                assert_eq!(body["merchant_order_id"], invoice.as_str());
                assert_eq!(body["amount_to_collect"], 160);
                assert_eq!(body["store_id"], 5);
                let headers = seen.lock().unwrap().headers.clone();
                assert!(
                    headers
                        .contains(&("authorization".to_owned(), "Bearer sample-token".to_owned()))
                );
            }
        }

        // on its way, then delivered
        seen.lock().unwrap().word = if courier == "carrybee" {
            "Picked".to_owned()
        } else {
            "in_transit".to_owned()
        };
        let moved = app
            .post("/admin/couriers/sync", Some(&sold.admin), json!({}))
            .await;
        assert_eq!(
            moved.body,
            json!({ "tried": 1, "changed": 1, "failed": 0 }),
            "{courier}"
        );
        assert_eq!(status(&app, &order.id).await, "in_transit");
        seen.lock().unwrap().word = delivered_word.to_owned();
        let moved = app
            .post("/admin/couriers/sync", Some(&sold.admin), json!({}))
            .await;
        assert_eq!(
            moved.body,
            json!({ "tried": 1, "changed": 1, "failed": 0 }),
            "{courier}"
        );
        let one = app
            .get(&format!("/admin/orders/{}", order.id), Some(&sold.admin))
            .await;
        assert_eq!(one.body["order"]["status"], "delivered");
        assert_eq!(one.body["order"]["paid"], true);
        assert!(one.body["order"]["delivered_at"].is_string());
        assert_eq!(
            one.body["order"]["shipment"]["courier_status"],
            delivered_word
        );
        let by = &one.body["order"]["events"]
            .as_array()
            .unwrap()
            .last()
            .unwrap()["by"];
        assert_eq!(by, &json!(format!("courier:{courier}")));
        // a delivered parcel is never asked about again, and a late report cannot reopen it
        seen.lock().unwrap().word = "returned".to_owned();
        let after = app
            .post("/admin/couriers/sync", Some(&sold.admin), json!({}))
            .await;
        assert_eq!(after.body["tried"], 0);
    }
    // delivered is paid: the cash the riders collected, three times 160 taka
    let figures = app.get("/admin/dashboard", Some(&sold.admin)).await;
    assert_eq!(
        figures.body["collected"],
        json!({ "orders": 3, "paisa": 48_000 })
    );
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM outbox WHERE kind = 'order_delivered'"
        )
        .await,
        3
    );
    // three left the shelf, once each
    assert_eq!(shelf(&app).await, (7, 0));
}

#[sqlx::test]
async fn a_courier_that_gives_no_status_is_a_failure_not_news(db: PgPool) {
    let (app, sold, seen) = connected(db).await;
    let order = confirmed(&app, &sold, 1).await;
    act(&app, &sold.admin, &order.id, "book", json!({})).await;

    seen.lock().unwrap().mode = "empty".to_owned();
    let synced = app
        .post("/admin/couriers/sync", Some(&sold.admin), json!({}))
        .await;
    assert_eq!(
        synced.body,
        json!({ "tried": 1, "changed": 0, "failed": 1 })
    );
    // words that must not move it: a part delivery, an unknown word
    seen.lock().unwrap().mode = "ok".to_owned();
    for word in ["Partial delivery", "something new", "Pickup requested"] {
        seen.lock().unwrap().word = word.to_owned();
        let synced = app
            .post("/admin/couriers/sync", Some(&sold.admin), json!({}))
            .await;
        assert_eq!(
            synced.body,
            json!({ "tried": 1, "changed": 0, "failed": 0 }),
            "{word}"
        );
    }
    assert_eq!(status(&app, &order.id).await, "booked");
    // a returned parcel: off the desk's way, not yet on the shelf
    seen.lock().unwrap().word = "order.returned-to-merchant".to_owned();
    app.post("/admin/couriers/sync", Some(&sold.admin), json!({}))
        .await;
    assert_eq!(status(&app, &order.id).await, "returned");
    assert_eq!(shelf(&app).await, (9, 0));
}

#[sqlx::test]
async fn a_clear_refusal_frees_the_order_and_an_unclear_answer_holds_it(db: PgPool) {
    let (app, sold, seen) = connected(db).await;
    let order = confirmed(&app, &sold, 1).await;

    seen.lock().unwrap().mode = "refuse".to_owned();
    let refused = act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert_eq!(refused.status, 400);
    assert_eq!(
        refused.message(),
        "CarryBee: Invalid data: recipient_phone (invalid)"
    );
    assert_eq!(count(&app, "SELECT count(*) FROM shipments").await, 0);
    assert_eq!(
        (status(&app, &order.id).await.as_str(), shelf(&app).await),
        ("confirmed", (10, 1))
    );

    seen.lock().unwrap().mode = "unclear".to_owned();
    let unclear = act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert_eq!(unclear.status, 400);
    assert!(
        unclear
            .message()
            .contains(&format!("Look for ORD{} in CarryBee's panel", order.number)),
        "{}",
        unclear.message()
    );
    // the parcel may exist: no second parcel, and no cancel, until someone has looked
    seen.lock().unwrap().mode = "ok".to_owned();
    let soon = act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert!(
        soon.message().contains("being booked right now"),
        "{}",
        soon.body
    );
    let cancel = act(&app, &sold.admin, &order.id, "cancel", json!({})).await;
    assert_eq!(cancel.message(), "Order is already with the courier");
    assert_eq!(seen.lock().unwrap().bookings.len(), 0);

    // later (the claim is old) Book works again
    sqlx::query("UPDATE shipments SET started_at = now() - interval '5 minutes'")
        .execute(&app.db)
        .await
        .unwrap();
    let later = act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert_eq!(
        (later.status, &later.body["changed"]),
        (200, &json!(true)),
        "{}",
        later.body
    );
    assert_eq!(shelf(&app).await, (9, 0));
}

#[sqlx::test]
async fn a_return_goes_back_on_the_shelf_once_even_when_pressed_twice_at_once(db: PgPool) {
    let (app, sold) = setup(db).await;
    let app = Arc::new(app);
    let order = confirmed(&app, &sold, 4).await;
    act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert_eq!(shelf(&app).await, (6, 0));

    let early = act(&app, &sold.admin, &order.id, "restock", json!({})).await;
    assert_eq!(
        early.message(),
        "Only a parcel that came back can be put back on the shelf"
    );
    let returned = act(
        &app,
        &sold.admin,
        &order.id,
        "returned",
        json!({ "note": "Customer refused" }),
    )
    .await;
    assert_eq!(
        (returned.status, &returned.body["order"]["status"]),
        (200, &json!("returned"))
    );
    // came back is not yet on the shelf
    assert_eq!(shelf(&app).await, (6, 0));

    let presses: Vec<_> = (0..6)
        .map(|_| {
            let (app, owner, id) = (app.clone(), sold.admin.clone(), order.id.clone());
            tokio::spawn(async move { act(&app, &owner, &id, "restock", json!({})).await })
        })
        .collect();
    let mut added = Vec::new();
    for press in presses {
        let answer = press.await.unwrap();
        assert_eq!(answer.status, 200, "{}", answer.body);
        if answer.body["changed"] == json!(true) {
            added.push(answer.body["pieces"].clone());
        }
    }

    assert_eq!(added, [json!(4)]);
    assert_eq!(shelf(&app).await, (10, 0));
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM stock_movements WHERE reason = 'return'"
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'stock.restock'"
        )
        .await,
        1
    );
    // counted on the shelf again: it cannot also be handed to the customer
    let hand = act(&app, &sold.admin, &order.id, "delivered", json!({})).await;
    assert_eq!(
        (hand.status, hand.message()),
        (
            400,
            "The goods were put back on the shelf. Undo that first."
        )
    );
    let one = app
        .get(&format!("/admin/orders/{}", order.id), Some(&sold.admin))
        .await;
    assert!(one.body["order"]["restocked_at"].is_string());
    assert_eq!(one.body["order"]["paid"], false);
}

#[sqlx::test]
async fn delivered_by_hand_takes_the_goods_off_the_shelf_once(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = confirmed(&app, &sold, 2).await;

    let first = act(
        &app,
        &sold.admin,
        &order.id,
        "delivered",
        json!({ "courier": "Sample Express", "tracking": "SX-1" }),
    )
    .await;
    let again = act(&app, &sold.admin, &order.id, "delivered", json!({})).await;

    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(first.body["changed"], true);
    let shown = &first.body["order"];
    assert_eq!(shown["status"], "delivered");
    assert_eq!(shown["paid"], true);
    assert_eq!(shown["shipment"]["state"], "by_hand");
    assert_eq!(shown["shipment"]["label"], "Sample Express");
    assert_eq!(shown["shipment"]["tracking_code"], "SX-1");
    assert_eq!((again.status, &again.body["changed"]), (200, &json!(false)));
    // the reservation became a shelf decrement (spec/02 §8.25), once
    assert_eq!(shelf(&app).await, (8, 0));
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM stock_movements WHERE reason = 'deliver'"
        )
        .await,
        1
    );
    let figures = app.get("/admin/dashboard", Some(&sold.admin)).await;
    assert_eq!(
        figures.body["collected"],
        json!({ "orders": 1, "paisa": 26_000 })
    );

    // a booked parcel delivered by hand: nothing more leaves the shelf
    let parcel = confirmed(&app, &sold, 1).await;
    act(&app, &sold.admin, &parcel.id, "book", json!({})).await;
    let hand = act(
        &app,
        &sold.admin,
        &parcel.id,
        "delivered",
        json!({ "tracking": "CB-FIX" }),
    )
    .await;
    assert_eq!(hand.body["order"]["status"], "delivered");
    assert_eq!(hand.body["order"]["shipment"]["courier"], "carrybee");
    assert_eq!(hand.body["order"]["shipment"]["tracking_code"], "CB-FIX");
    assert_eq!(shelf(&app).await, (7, 0));
}

#[sqlx::test]
async fn changes_that_do_not_fit_the_order_are_refused(db: PgPool) {
    let (app, sold) = setup(db).await;
    let cancelled = place(&app, &sold.variant, 1).await;
    act(&app, &sold.admin, &cancelled.id, "cancel", json!({})).await;
    for (what, message) in [
        ("book", "Order is cancelled"),
        ("delivered", "Order is cancelled"),
        ("returned", "Order is cancelled"),
        (
            "restock",
            "Only a parcel that came back can be put back on the shelf",
        ),
    ] {
        let refused = act(&app, &sold.admin, &cancelled.id, what, json!({})).await;
        assert_eq!(
            (refused.status, refused.message()),
            (400, message),
            "{what}"
        );
    }

    // nothing was booked: it cannot come back
    let open = confirmed(&app, &sold, 1).await;
    let back = act(&app, &sold.admin, &open.id, "returned", json!({})).await;
    assert_eq!(
        (back.status, back.message()),
        (400, "The order cannot be changed this way")
    );
    let unknown = act(
        &app,
        &sold.admin,
        &open.id,
        "book",
        json!({ "courier": "nobody" }),
    )
    .await;
    assert_eq!(
        (unknown.status, unknown.message()),
        (400, "Invalid request: unknown courier")
    );
    // offered couriers only (CarryBee alone here)
    let hidden = act(
        &app,
        &sold.admin,
        &open.id,
        "book",
        json!({ "courier": "pathao" }),
    )
    .await;
    assert_eq!(
        (hidden.status, hidden.message()),
        (400, "Pathao is not offered by this shop")
    );

    // booked: it cannot be cancelled any more
    act(&app, &sold.admin, &open.id, "book", json!({})).await;
    let cancel = act(&app, &sold.admin, &open.id, "cancel", json!({})).await;
    assert_eq!(
        (cancel.status, cancel.message()),
        (400, "Order is already with the courier")
    );

    // delivered is final
    act(&app, &sold.admin, &open.id, "delivered", json!({})).await;
    let back = act(&app, &sold.admin, &open.id, "returned", json!({})).await;
    assert_eq!(
        (back.status, back.message()),
        (400, "Order is already delivered")
    );
    let rebook = act(&app, &sold.admin, &open.id, "book", json!({})).await;
    assert_eq!(
        (rebook.status, rebook.message()),
        (400, "Order is already delivered")
    );
    assert_eq!(shelf(&app).await, (9, 0));
}

#[sqlx::test]
async fn the_desk_tabs_count_and_list_each_stage(db: PgPool) {
    let (app, sold) = setup(db).await;
    let waiting = place(&app, &sold.variant, 1).await;
    let to_ship = confirmed(&app, &sold, 1).await;
    let booked = confirmed(&app, &sold, 1).await;
    let back = confirmed(&app, &sold, 1).await;
    let done = confirmed(&app, &sold, 1).await;
    for order in [&booked, &back] {
        act(&app, &sold.admin, &order.id, "book", json!({})).await;
    }
    act(&app, &sold.admin, &back.id, "returned", json!({})).await;
    act(&app, &sold.admin, &done.id, "delivered", json!({})).await;

    let list = app.get("/admin/orders", Some(&sold.admin)).await;
    assert_eq!(
        list.body["counts"],
        json!({ "all": 5, "pending": 1, "confirmed": 1, "with_courier": 1, "returned": 1, "delivered": 1, "cancelled": 0 })
    );
    for (tab, expected) in [
        ("pending", waiting.number),
        ("confirmed", to_ship.number),
        ("with_courier", booked.number),
        ("returned", back.number),
        ("delivered", done.number),
    ] {
        let found = app
            .get(&format!("/admin/orders?status={tab}"), Some(&sold.admin))
            .await;
        assert_eq!(found.body["count"], 1, "{tab}");
        assert_eq!(found.body["orders"][0]["number"], expected, "{tab}");
    }
    let parcel = &app
        .get("/admin/orders?status=with_courier", Some(&sold.admin))
        .await
        .body["orders"][0]["shipment"];
    assert_eq!(parcel["label"], "CarryBee");
}

#[sqlx::test]
async fn courier_settings_switch_on_and_off_and_test_the_keys(db: PgPool) {
    let (app, sold, _) = connected(db).await;
    let order = confirmed(&app, &sold, 1).await;

    let check = app
        .post(
            "/admin/couriers/carrybee/check",
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(check.body["ok"], true, "{}", check.body);
    assert_eq!(check.body["store_problem"], Value::Null);
    assert_eq!(
        check.body["stores"][0],
        json!({ "id": "77", "name": "Sample Shop" })
    );
    let steadfast = app
        .post(
            "/admin/couriers/steadfast/check",
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(
        (&steadfast.body["ok"], &steadfast.body["balance"]),
        (&json!(true), &json!("1250"))
    );
    let pathao = app
        .post("/admin/couriers/pathao/check", Some(&sold.admin), json!({}))
        .await;
    assert_eq!(pathao.body["ok"], true, "{}", pathao.body);

    let off = app
        .post(
            "/admin/couriers/carrybee",
            Some(&sold.admin),
            json!({ "on": false, "store_id": "78" }),
        )
        .await;
    assert_eq!(off.status, 200, "{}", off.body);
    let carrybee = &off.body["couriers"][0];
    assert_eq!(
        (
            &carrybee["on"],
            &carrybee["store_id"],
            &carrybee["store_id_from"]
        ),
        (&json!(false), &json!("78"), &json!("saved"))
    );
    let refused = act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert_eq!(
        refused.message(),
        "CarryBee is switched off in Courier settings"
    );
    // the saved store number is the one tested
    let check = app
        .post(
            "/admin/couriers/carrybee/check",
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(
        check.body["store_problem"],
        "Store Sample Shop 2 is switched off in CarryBee"
    );
    let (title, detail): (String, String) =
        sqlx::query_as("SELECT title, detail FROM activity WHERE kind = 'couriers.edit'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(
        (title.as_str(), detail.as_str()),
        ("Courier settings: CarryBee", "switched off, store ID")
    );

    // the same again changes nothing and writes no history
    app.post(
        "/admin/couriers/carrybee",
        Some(&sold.admin),
        json!({ "on": false, "store_id": "78" }),
    )
    .await;
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'couriers.edit'"
        )
        .await,
        1
    );
    let on = app
        .post(
            "/admin/couriers/carrybee",
            Some(&sold.admin),
            json!({ "on": true, "store_id": "" }),
        )
        .await;
    assert_eq!(
        (
            &on.body["couriers"][0]["store_id"],
            &on.body["couriers"][0]["store_id_from"]
        ),
        (&json!("77"), &json!("server"))
    );
    let booked = act(&app, &sold.admin, &order.id, "book", json!({})).await;
    assert_eq!(booked.body["changed"], true, "{}", booked.body);
    assert_eq!(
        app.post(
            "/admin/couriers/nobody",
            Some(&sold.admin),
            json!({ "on": true })
        )
        .await
        .status,
        404
    );
}

#[sqlx::test]
async fn the_courier_addresses_are_the_owners(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = place(&app, &sold.variant, 1).await;
    let cashier = app.signed_in("till@example.test", "cashier").await;
    for (method, path) in [
        (Method::GET, "/admin/couriers".to_owned()),
        (Method::POST, "/admin/couriers/carrybee".to_owned()),
        (Method::POST, "/admin/couriers/carrybee/check".to_owned()),
        (Method::POST, "/admin/couriers/sync".to_owned()),
        (Method::POST, format!("/admin/orders/{}/book", order.id)),
        (
            Method::POST,
            format!("/admin/orders/{}/delivered", order.id),
        ),
        (Method::POST, format!("/admin/orders/{}/returned", order.id)),
        (Method::POST, format!("/admin/orders/{}/restock", order.id)),
    ] {
        let nobody = app
            .send(method.clone(), &path, None, Some(json!({ "on": true })))
            .await;
        let till = app
            .send(
                method.clone(),
                &path,
                Some(&cashier),
                Some(json!({ "on": true })),
            )
            .await;
        assert_eq!((nobody.status, till.status), (401, 403), "{method} {path}");
    }
    let missing = act(
        &app,
        &sold.admin,
        "00000000-0000-0000-0000-000000000000",
        "book",
        json!({}),
    )
    .await;
    assert_eq!(
        (missing.status, missing.message()),
        (404, "Order not found")
    );
    let long = act(
        &app,
        &sold.admin,
        &order.id,
        "delivered",
        json!({ "tracking": "x".repeat(41) }),
    )
    .await;
    assert_eq!(long.status, 400);
    assert_eq!(status(&app, &order.id).await, "pending");
}

#[sqlx::test]
async fn couriers_that_call_the_shop_show_the_address_and_whether_its_secret_is_set(db: PgPool) {
    let app = app_with(db, |settings| {
        settings.couriers = Keys::from_pairs(&[
            ("COURIERS", "carrybee,steadfast,pathao"),
            ("STEADFAST_WEBHOOK_TOKEN", "sf-hook-not-real"),
        ]);
    })
    .await;
    let owner = app.signed_in("owner2@example.test", "owner").await;

    let view = app.get("/admin/couriers", Some(&owner)).await;

    assert_eq!(view.status, 200, "{}", view.body);
    let of = |name: &str| {
        view.body["couriers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["courier"] == name)
            .unwrap()["updates"]
            .clone()
    };
    assert_eq!(
        of("steadfast"),
        json!({ "address": "http://shop.test/hooks/steadfast", "ready": true, "missing": [] })
    );
    assert_eq!(
        of("carrybee"),
        json!({ "address": "http://shop.test/hooks/carrybee", "ready": false,
                "missing": ["CARRYBEE_WEBHOOK_SECRET"] })
    );
    // Pathao is only asked, it never calls
    assert_eq!(of("pathao"), Value::Null);
    // the secret itself is never shown
    assert!(!view.body.to_string().contains("sf-hook-not-real"));
}
