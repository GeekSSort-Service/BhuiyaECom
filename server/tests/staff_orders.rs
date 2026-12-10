//! An order the shop types in itself, taken on Messenger, WhatsApp or the phone, and sent by courier like any other.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, Sold, app};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(5)).await;
    (app, sold)
}

/// The admin's id of the one variant.
async fn variant(app: &App) -> Uuid {
    sqlx::query_scalar("SELECT id FROM variants ORDER BY id LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

fn typed(request: Uuid, variant: Uuid, quantity: i64) -> Value {
    json!({ "request_id": request, "channel": "messenger", "name": "Sample Buyer", "phone": "+675 7123-4567",
            "address": "House 1, Road 2", "district": "National Capital District", "note": "after 5pm",
            "items": [{ "variant_id": variant, "quantity": quantity }] })
}

async fn enter(app: &App, who: &str, body: Value) -> Answer {
    app.post("/admin/orders", Some(who), body).await
}

/// (orders, pieces held, carts, messages waiting)
async fn books(app: &App) -> (i64, i32, i64, i64) {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM orders), (SELECT sum(reserved)::int FROM variants),
                (SELECT count(*) FROM carts), (SELECT count(*) FROM outbox)",
    )
    .fetch_one(&app.db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn a_typed_order_is_priced_by_the_server_and_holds_the_goods(db: PgPool) {
    let (app, sold) = setup(db).await;
    let variant = variant(&app).await;

    let made = enter(&app, &sold.admin, typed(Uuid::now_v7(), variant, 2)).await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["created"], json!(true));

    let id = made.body["id"].as_str().unwrap();
    let one = app
        .get(&format!("/admin/orders/{id}"), Some(&sold.admin))
        .await;
    let order = &one.body["order"];
    assert_eq!(order["number"], made.body["number"]);
    assert_eq!(order["status"], "pending");
    assert_eq!(order["source"], "messenger");
    assert_eq!(order["phone"], "+67571234567");
    assert_eq!(order["note"], "after 5pm");
    assert_eq!(order["subtotal_paisa"], 20_000);
    // the delivery charge is the one for the district, never one sent in
    let delivery = order["delivery_paisa"].as_i64().unwrap();
    assert!(delivery > 0);
    assert_eq!(order["total_paisa"], json!(20_000 + delivery));
    assert_eq!(made.body["total_paisa"], order["total_paisa"]);

    assert_eq!(books(&app).await.1, 2, "two pieces held");
    let (actor, held): (String, i64) = sqlx::query_as(
        "SELECT (SELECT actor FROM order_events WHERE from_status IS NULL),
                (SELECT count(*) FROM stock_movements WHERE reason = 'order')",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert!(actor.starts_with("staff:"), "{actor}");
    assert_eq!(held, 1);
}

#[sqlx::test]
async fn outside_dhaka_costs_the_outside_charge(db: PgPool) {
    let (app, sold) = setup(db).await;
    let variant = variant(&app).await;
    let inside = enter(&app, &sold.admin, typed(Uuid::now_v7(), variant, 1)).await;
    let mut body = typed(Uuid::now_v7(), variant, 1);
    body["district"] = json!("Rajshahi");
    let outside = enter(&app, &sold.admin, body).await;
    assert_eq!(outside.status, 200, "{}", outside.body);
    assert!(
        outside.body["total_paisa"].as_i64().unwrap()
            > inside.body["total_paisa"].as_i64().unwrap()
    );
}

#[sqlx::test]
async fn already_agreed_with_the_buyer_means_confirmed_and_no_will_call_message(db: PgPool) {
    let (app, sold) = setup(db).await;
    let mut body = typed(Uuid::now_v7(), variant(&app).await, 1);
    body["confirmed"] = json!(true);
    let made = enter(&app, &sold.admin, body).await;
    assert_eq!(made.status, 200, "{}", made.body);

    let (status, steps, messages): (String, Vec<String>, Vec<String>) = sqlx::query_as(
        "SELECT (SELECT status FROM orders),
                ARRAY(SELECT to_status FROM order_events ORDER BY created_at, id),
                ARRAY(SELECT kind FROM outbox ORDER BY kind)",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(status, "confirmed");
    assert_eq!(steps, ["pending", "confirmed"]);
    assert_eq!(messages, ["order_confirmed"]);
}

#[sqlx::test]
async fn a_typed_order_is_not_reported_to_meta_as_a_website_purchase(db: PgPool) {
    let (app, sold) = setup(db).await;
    let made = enter(
        &app,
        &sold.admin,
        typed(Uuid::now_v7(), variant(&app).await, 1),
    )
    .await;
    let id: Uuid = made.body["id"].as_str().unwrap().parse().unwrap();
    let mut connection = app.db.acquire().await.unwrap();
    assert!(
        geekcommerce::db::messages::purchase_facts(&mut connection, id)
            .await
            .unwrap()
            .is_none()
    );
}

#[sqlx::test]
async fn pressing_save_twice_makes_one_order(db: PgPool) {
    let (app, sold) = setup(db).await;
    let body = typed(Uuid::now_v7(), variant(&app).await, 2);

    let first = enter(&app, &sold.admin, body.clone()).await;
    let again = enter(&app, &sold.admin, body).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["id"], first.body["id"]);
    assert_eq!(again.body["created"], json!(false));
    assert_eq!(books(&app).await, (1, 2, 1, 1));
}

#[sqlx::test]
async fn two_presses_at_the_same_moment_make_one_order(db: PgPool) {
    let (app, sold) = setup(db).await;
    let body = typed(Uuid::now_v7(), variant(&app).await, 2);

    let (one, two) = tokio::join!(
        enter(&app, &sold.admin, body.clone()),
        enter(&app, &sold.admin, body)
    );
    assert_eq!(
        (one.status, two.status),
        (200, 200),
        "{} {}",
        one.body,
        two.body
    );
    assert_eq!(one.body["id"], two.body["id"]);
    assert_eq!(books(&app).await, (1, 2, 1, 1));
}

#[sqlx::test]
async fn two_orders_for_the_last_piece_cannot_both_have_it(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(1)).await;
    let variant = variant(&app).await;

    let (one, two) = tokio::join!(
        enter(&app, &sold.admin, typed(Uuid::now_v7(), variant, 1)),
        enter(&app, &sold.admin, typed(Uuid::now_v7(), variant, 1))
    );
    let mut statuses = [one.status, two.status];
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400], "{} {}", one.body, two.body);
    assert_eq!(books(&app).await, (1, 1, 1, 1));
}

#[sqlx::test]
async fn a_wrong_order_is_refused_and_nothing_of_it_stays(db: PgPool) {
    let (app, sold) = setup(db).await;
    let variant = variant(&app).await;
    let good = || typed(Uuid::now_v7(), variant, 1);
    let with = |field: &str, value: Value| {
        let mut body = good();
        body[field] = value;
        body
    };

    for (why, body) in [
        ("a bad phone", with("phone", json!("12345"))),
        ("no name", with("name", json!("  "))),
        ("no address", with("address", json!(""))),
        ("no district", with("district", json!(""))),
        ("an unknown channel", with("channel", json!("web"))),
        ("no items", with("items", json!([]))),
        (
            "none of an item",
            with("items", json!([{ "variant_id": variant, "quantity": 0 }])),
        ),
        (
            "more than there are",
            with("items", json!([{ "variant_id": variant, "quantity": 6 }])),
        ),
        (
            "an item that is not there",
            with(
                "items",
                json!([{ "variant_id": Uuid::now_v7(), "quantity": 1 }]),
            ),
        ),
    ] {
        let refused = enter(&app, &sold.admin, body).await;
        assert_eq!(refused.status, 400, "{why}: {}", refused.body);
    }
    assert_eq!(books(&app).await, (0, 0, 0, 0));
}

#[sqlx::test]
async fn only_the_owner_may_type_an_order(db: PgPool) {
    let (app, sold) = setup(db).await;
    let body = typed(Uuid::now_v7(), variant(&app).await, 1);

    let nobody = app.post("/admin/orders", None, body.clone()).await;
    assert_eq!(nobody.status, 401);
    let cashier = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(enter(&app, &cashier, body).await.status, 403);
    assert_eq!(books(&app).await, (0, 0, 0, 0));
    let _ = sold;
}
