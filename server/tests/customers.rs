//! Customers: until shoppers have accounts, a customer is a mobile number that has ordered.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, Sold, app};
use serde_json::{Value, json};
use sqlx::PgPool;

/// Delivery inside Dhaka in a fresh database, paisa.
const DELIVERY: i64 = 6_000;

async fn order(app: &App, variant: &str, quantity: i64, phone: &str, first: &str, ip: u8) -> i64 {
    let cart = app.ready_cart(variant, quantity).await;
    let mut address = common::address();
    address["phone"] = json!(phone);
    address["first_name"] = json!(first);
    let saved = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "shipping_address": address }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    let done = app.complete_from(&cart, &format!("198.51.100.{ip}")).await;
    assert_eq!(done.status, 200, "{}", done.body);
    done.body["order"]["display_id"].as_i64().unwrap()
}

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, None).await;
    (app, sold)
}

async fn customers(app: &App, admin: &str, query: &str) -> Value {
    let answer = app
        .get(&format!("/admin/customers{query}"), Some(admin))
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

#[sqlx::test]
async fn orders_from_one_number_are_one_customer(db: PgPool) {
    let (app, sold) = setup(db).await;
    order(&app, &sold.variant, 1, "+67571234567", "Old", 1).await;
    let cancelled = order(&app, &sold.variant, 5, "+675 7123-4567", "Newer", 2).await;
    order(&app, &sold.variant, 2, "+67572234567", "Second", 3).await;
    sqlx::query("UPDATE orders SET status = 'cancelled' WHERE number = $1")
        .bind(cancelled)
        .execute(&app.db)
        .await
        .unwrap();

    let list = customers(&app, &sold.admin, "").await;

    assert_eq!(list["count"], 2);
    // whoever ordered most recently first
    assert_eq!(list["items"][0]["phone"], "+67572234567");
    let first = &list["items"][1];
    assert_eq!(first["phone"], "+67571234567");
    // the name on their latest order
    assert_eq!(first["name"], "Newer Buyer");
    assert_eq!(first["orders"], 2);
    // a cancelled order is not money from them
    assert_eq!(first["sales_paisa"], 10_000 + DELIVERY);

    for (words, phone) in [("second", "+67572234567"), ("7123456", "+67571234567")] {
        let found = customers(&app, &sold.admin, &format!("?q={words}")).await;
        assert_eq!(found["count"], 1, "{words}");
        assert_eq!(found["items"][0]["phone"], phone);
    }
    assert_eq!(customers(&app, &sold.admin, "?q=%25").await["count"], 0);
    let paged = customers(&app, &sold.admin, "?limit=1&offset=1").await;
    assert_eq!(paged["count"], 2);
    assert_eq!(paged["items"][0]["phone"], "+67571234567");
}

#[sqlx::test]
async fn only_the_owner_sees_customers(db: PgPool) {
    let (app, _) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(app.get("/admin/customers", None).await.status, 401);
    assert_eq!(
        app.get("/admin/customers", Some(&cashier)).await.status,
        403
    );
}

#[sqlx::test]
async fn a_customer_shows_their_latest_real_email(db: PgPool) {
    let (app, sold) = setup(db).await;
    let first = order(&app, &sold.variant, 1, "+67571234567", "Mail", 1).await;
    order(&app, &sold.variant, 1, "+67571234567", "Mail", 2).await;
    order(&app, &sold.variant, 1, "+67572234567", "Nomail", 3).await;
    // the older order had a real address; the newer one only the stand-in made from the phone
    sqlx::query("UPDATE orders SET email = 'buyer@example.test' WHERE number = $1")
        .bind(first)
        .execute(&app.db)
        .await
        .unwrap();

    let list = customers(&app, &sold.admin, "").await;

    assert_eq!(list["items"][0]["phone"], "+67572234567");
    assert_eq!(list["items"][0]["email"], Value::Null);
    assert_eq!(list["items"][1]["email"], "buyer@example.test");
}
