//! Before sending a parcel: what Steadfast says this order's mobile number did with parcels from all its shops. It
//! only advises. Against a small stand-in on this machine, never the internet.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::get;
use common::{App, app_with};
use geekcommerce::couriers::Keys;
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::net::TcpListener;
use uuid::Uuid;

#[derive(Clone)]
struct Stand {
    answer: Arc<Mutex<(StatusCode, Value)>>,
    /// (phone asked, api key sent)
    asked: Arc<Mutex<Vec<(String, String)>>>,
}

async fn score(
    State(stand): State<Stand>,
    Path(phone): Path<String>,
    headers: HeaderMap,
) -> (StatusCode, Json<Value>) {
    let key = headers
        .get("api-key")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    stand.asked.lock().unwrap().push((phone, key));
    let (status, answer) = stand.answer.lock().unwrap().clone();
    (status, Json(answer))
}

/// A shop connected to a stand-in answering this, with one order; the owner's token and the order's id.
async fn shop(db: PgPool, status: StatusCode, answer: Value) -> (App, Stand, String, Uuid) {
    let stand = Stand {
        answer: Arc::new(Mutex::new((status, answer))),
        asked: Arc::default(),
    };
    let router = axum::Router::new()
        .route("/fraud_check/score/{phone}", get(score))
        .with_state(stand.clone());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let app = app_with(db, |settings| {
        settings.couriers = Keys::from_pairs(&[
            ("STEADFAST_API_KEY", "sf-key"),
            ("STEADFAST_SECRET_KEY", "sf-secret"),
            ("STEADFAST_BASE_URL", &base),
        ]);
    })
    .await;
    let (owner, order) = one_order(&app).await;
    (app, stand, owner, order)
}

async fn one_order(app: &App) -> (String, Uuid) {
    let sold = app.on_sale("Soap", 10_000, Some(5)).await;
    let cart = app.ready_cart(&sold.variant, 1).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let order = sqlx::query_scalar("SELECT id FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    (sold.admin, order)
}

fn path(order: Uuid) -> String {
    format!("/admin/orders/{order}/courier-history")
}

fn history() -> Value {
    json!({ "status": 200, "phone": "+67571234567", "delivery_ratio": 64, "cancellation_ratio": 35,
            "volume_band": "medium", "total_reports": 2, "fraud_categories": { "refused": 2 },
            "score": null, "level": null, "reasons": [], "scoring_disabled": true })
}

#[sqlx::test]
async fn the_owner_sees_how_the_number_did_with_steadfast(db: PgPool) {
    let (app, stand, owner, order) = shop(db, StatusCode::OK, history()).await;

    let got = app.get(&path(order), Some(&owner)).await;
    assert_eq!(got.status, 200, "{}", got.body);
    assert_eq!(
        got.body,
        json!({ "connected": true, "delivered_percent": 64, "cancelled_percent": 35, "volume": "medium", "reports": 2 })
    );
    assert_eq!(
        *stand.asked.lock().unwrap(),
        [("+67571234567".to_owned(), "sf-key".to_owned())]
    );
}

#[sqlx::test]
async fn a_number_with_no_finished_parcel_has_no_percent(db: PgPool) {
    let answer = json!({ "status": 200, "delivery_ratio": null, "cancellation_ratio": null, "volume_band": "none", "total_reports": 0 });
    let (app, _, owner, order) = shop(db, StatusCode::OK, answer).await;
    let got = app.get(&path(order), Some(&owner)).await;
    assert_eq!(got.body["delivered_percent"], Value::Null, "{}", got.body);
    assert_eq!(got.body["volume"], "none");
}

#[sqlx::test]
async fn an_answer_that_is_not_a_history_is_never_shown_as_zeros(db: PgPool) {
    let (app, stand, owner, order) = shop(db, StatusCode::OK, history()).await;
    for (status, answer) in [
        (
            StatusCode::UNAUTHORIZED,
            json!({ "message": "Unauthorized" }),
        ),
        (StatusCode::OK, json!({ "total_parcels": 3 })),
        (StatusCode::NOT_FOUND, json!({})),
    ] {
        *stand.answer.lock().unwrap() = (status, answer);
        let got = app.get(&path(order), Some(&owner)).await;
        assert_eq!(got.status, 400, "{status}: {}", got.body);
        assert!(got.message().contains("Steadfast"), "{}", got.body);
    }
}

#[sqlx::test]
async fn without_steadfast_keys_nobody_is_asked(db: PgPool) {
    let app = common::app(db).await;
    let (owner, order) = one_order(&app).await;
    let got = app.get(&path(order), Some(&owner)).await;
    assert_eq!(got.status, 200, "{}", got.body);
    assert_eq!(
        got.body,
        json!({ "connected": false, "delivered_percent": null, "cancelled_percent": null, "volume": "", "reports": 0 })
    );
}

#[sqlx::test]
async fn only_the_owner_may_ask(db: PgPool) {
    let (app, stand, _, order) = shop(db, StatusCode::OK, history()).await;
    assert_eq!(app.get(&path(order), None).await.status, 401);
    let cashier = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(app.get(&path(order), Some(&cashier)).await.status, 403);
    assert!(stand.asked.lock().unwrap().is_empty());
}
