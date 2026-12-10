//! Calls to confirm an order that did not settle it: who rang, when, and what came of it.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, app};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// A shop with one order waiting for its call; gives the owner and the order's id.
async fn waiting(db: PgPool) -> (App, String, String) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(5)).await;
    let variant: Uuid = sqlx::query_scalar("SELECT id FROM variants")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let made = app
        .post(
            "/admin/orders",
            Some(&sold.admin),
            json!({ "request_id": Uuid::now_v7(), "channel": "phone", "name": "Sample Buyer", "phone": "+67571234567",
                    "address": "House 1", "district": "National Capital District", "items": [{ "variant_id": variant, "quantity": 1 }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    let id = made.body["id"].as_str().unwrap().to_owned();
    (app, sold.admin, id)
}

fn call(request: Uuid, outcome: &str) -> Value {
    json!({ "request_id": request, "outcome": outcome, "note": "  " })
}

async fn ring(app: &App, who: &str, order: &str, body: Value) -> Answer {
    app.post(&format!("/admin/orders/{order}/calls"), Some(who), body)
        .await
}

async fn recorded(app: &App) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM order_calls")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn a_call_is_kept_with_the_order_and_the_order_still_waits(db: PgPool) {
    let (app, owner, order) = waiting(db).await;

    let first = ring(&app, &owner, &order, call(Uuid::now_v7(), "no_answer")).await;
    assert_eq!(first.status, 200, "{}", first.body);
    let mut again = call(Uuid::now_v7(), "call_later");
    again["note"] = json!("after 5pm");
    let second = ring(&app, &owner, &order, again).await;
    assert_eq!(second.status, 200, "{}", second.body);

    assert_eq!(second.body["order"]["status"], "pending");
    let calls = second.body["order"]["calls"].as_array().unwrap();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0]["outcome"], "no_answer");
    assert_eq!(calls[1]["outcome"], "call_later");
    assert_eq!(calls[1]["note"], "after 5pm");
    assert!(!calls[1]["by"].as_str().unwrap().is_empty());

    // the desk's list says the same, so it can be read without opening each order
    let list = app.get("/admin/orders?status=pending", Some(&owner)).await;
    assert_eq!(list.body["orders"][0]["calls"].as_array().unwrap().len(), 2);
}

#[sqlx::test]
async fn pressing_twice_records_one_call(db: PgPool) {
    let (app, owner, order) = waiting(db).await;
    let body = call(Uuid::now_v7(), "no_answer");

    let (one, two) = tokio::join!(
        ring(&app, &owner, &order, body.clone()),
        ring(&app, &owner, &order, body.clone())
    );
    assert_eq!((one.status, two.status), (200, 200), "{}", two.body);
    assert_eq!(ring(&app, &owner, &order, body).await.status, 200);
    assert_eq!(recorded(&app).await, 1);
}

#[sqlx::test]
async fn an_order_already_decided_takes_no_more_calls(db: PgPool) {
    let (app, owner, order) = waiting(db).await;
    let confirmed = app
        .post(
            &format!("/admin/orders/{order}/confirm"),
            Some(&owner),
            json!({}),
        )
        .await;
    assert_eq!(confirmed.status, 200, "{}", confirmed.body);

    let late = ring(&app, &owner, &order, call(Uuid::now_v7(), "no_answer")).await;
    assert_eq!(late.status, 400, "{}", late.body);
    assert_eq!(recorded(&app).await, 0);
}

#[sqlx::test]
async fn a_wrong_call_is_refused(db: PgPool) {
    let (app, owner, order) = waiting(db).await;

    let unknown = ring(&app, &owner, &order, call(Uuid::now_v7(), "confirmed")).await;
    assert_eq!(unknown.status, 400, "{}", unknown.body);
    let nowhere = ring(
        &app,
        &owner,
        &Uuid::now_v7().to_string(),
        call(Uuid::now_v7(), "no_answer"),
    )
    .await;
    assert_eq!(nowhere.status, 404, "{}", nowhere.body);
    assert_eq!(recorded(&app).await, 0);
}

#[sqlx::test]
async fn only_the_owner_may_record_a_call(db: PgPool) {
    let (app, _, order) = waiting(db).await;
    let path = format!("/admin/orders/{order}/calls");

    let nobody = app
        .post(&path, None, call(Uuid::now_v7(), "no_answer"))
        .await;
    assert_eq!(nobody.status, 401);
    let cashier = app.signed_in("till@example.test", "cashier").await;
    let refused = ring(&app, &cashier, &order, call(Uuid::now_v7(), "no_answer")).await;
    assert_eq!(refused.status, 403);
    assert_eq!(recorded(&app).await, 0);
}
