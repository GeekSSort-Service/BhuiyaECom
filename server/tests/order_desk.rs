//! The order desk: list, confirm, cancel (PHASE-1 step 10).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{App, Sold, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

struct Placed {
    /// The admin's id for it.
    id: String,
    number: i64,
    public: String,
    cart: String,
}

async fn place(app: &App, variant: &str, quantity: i64) -> Placed {
    let cart = app.ready_cart(variant, quantity).await;
    let done = app
        .complete_from(&cart, &format!("198.51.100.{}", rand_octet(&cart)))
        .await;
    assert_eq!(done.status, 200, "{}", done.body);
    let public = done.body["order"]["id"].as_str().unwrap().to_owned();
    let id: String = sqlx::query_scalar("SELECT id::text FROM orders WHERE number = $1")
        .bind(done.body["order"]["display_id"].as_i64().unwrap())
        .fetch_one(&app.db)
        .await
        .unwrap();
    Placed {
        id,
        number: done.body["order"]["display_id"].as_i64().unwrap(),
        public,
        cart,
    }
}

/// A different shopper address for each cart.
fn rand_octet(cart: &str) -> u8 {
    cart.bytes()
        .fold(1_u8, |a, b| a.wrapping_mul(31).wrapping_add(b))
        .max(1)
}

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    (app, sold)
}

/// (status, pieces held, history rows after the first, messages after the first, release movements)
async fn books(app: &App) -> (String, i32, i64, i64, i64) {
    sqlx::query_as(
        "SELECT (SELECT status FROM orders ORDER BY number LIMIT 1),
                (SELECT reserved FROM variants LIMIT 1),
                (SELECT count(*) FROM order_events WHERE from_status IS NOT NULL),
                (SELECT count(*) FROM outbox WHERE kind <> 'order_placed'),
                (SELECT count(*) FROM stock_movements WHERE reason = 'release')",
    )
    .fetch_one(&app.db)
    .await
    .unwrap()
}

async fn decide(app: &App, owner: &str, order: &str, what: &str) -> common::Answer {
    app.post(
        &format!("/admin/orders/{order}/{what}"),
        Some(owner),
        json!({}),
    )
    .await
}

#[sqlx::test]
async fn the_desk_lists_orders_with_everything_needed_to_ring_the_buyer(db: PgPool) {
    let (app, sold) = setup(db).await;
    let first = place(&app, &sold.variant, 2).await;
    let second = place(&app, &sold.variant, 1).await;
    decide(&app, &sold.admin, &second.id, "confirm").await;

    let all = app.get("/admin/orders", Some(&sold.admin)).await;

    assert_eq!(all.status, 200, "{}", all.body);
    assert_eq!(all.body["count"], 2);
    // newest first
    assert_eq!(all.body["orders"][0]["number"], second.number);
    let order = &all.body["orders"][1];
    assert_eq!(order["id"], first.id.as_str());
    assert_eq!(order["status"], "pending");
    assert_eq!(order["first_name"], "Sample");
    assert_eq!(order["phone"], "+67571234567");
    assert_eq!(order["address"], "House 1, Road 2");
    assert_eq!(order["district"], "National Capital District");
    assert_eq!(order["note"], "Call first");
    assert_eq!(order["total_paisa"], 26_000);
    assert_eq!(order["delivery_paisa"], 6_000);
    assert_eq!(order["items"][0]["title"], "Soap");
    assert_eq!(order["items"][0]["quantity"], 2);

    let numbers = |body: &Value| -> Vec<i64> {
        body["orders"]
            .as_array()
            .unwrap()
            .iter()
            .map(|o| o["number"].as_i64().unwrap())
            .collect()
    };
    for (query, expected) in [
        ("status=pending".to_owned(), vec![first.number]),
        ("status=confirmed".to_owned(), vec![second.number]),
        (format!("q={}", first.number), vec![first.number]),
        (format!("q=%23{}", first.number), vec![first.number]),
        (
            "q=+67571234567".to_owned(),
            vec![second.number, first.number],
        ),
        (
            "q=%2B675+7123-4567".to_owned(),
            vec![second.number, first.number],
        ),
        (
            "q=sample+buyer".to_owned(),
            vec![second.number, first.number],
        ),
        ("q=nobody".to_owned(), vec![]),
        ("limit=1&offset=1".to_owned(), vec![first.number]),
    ] {
        let found = app
            .get(&format!("/admin/orders?{query}"), Some(&sold.admin))
            .await;
        assert_eq!(numbers(&found.body), expected, "{query}: {}", found.body);
    }
    assert_eq!(
        app.get("/admin/orders?status=shipped", Some(&sold.admin))
            .await
            .status,
        400
    );

    let one = app
        .get(&format!("/admin/orders/{}", second.id), Some(&sold.admin))
        .await;
    let history = one.body["order"]["events"].as_array().unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(
        (&history[0]["to_status"], &history[0]["by"]),
        (&json!("pending"), &json!("shopper"))
    );
    assert_eq!(
        (
            &history[1]["from_status"],
            &history[1]["to_status"],
            &history[1]["by"]
        ),
        (
            &json!("pending"),
            &json!("confirmed"),
            &json!("Test person")
        )
    );
}

#[sqlx::test]
async fn confirming_twice_happens_once(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = place(&app, &sold.variant, 3).await;

    let first = app
        .post(
            &format!("/admin/orders/{}/confirm", order.id),
            Some(&sold.admin),
            json!({ "note": "Rang them" }),
        )
        .await;
    let again = decide(&app, &sold.admin, &order.id, "confirm").await;

    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(first.body["order"]["status"], "confirmed");
    assert_eq!(first.body["changed"], true);
    assert_eq!((again.status, &again.body["changed"]), (200, &json!(false)));
    // confirming holds on to the stock
    assert_eq!(books(&app).await, ("confirmed".to_owned(), 3, 1, 1, 0));
    assert_eq!(again.body["order"]["events"][1]["note"], "Rang them");
    let thanks = app.order(&order.public, &order.cart).await;
    assert_eq!(thanks.body["order"]["status"], "pending");
    assert_eq!(
        thanks.body["order"]["metadata"]["kc_confirmation"],
        "confirmed"
    );
}

#[sqlx::test]
async fn cancelling_gives_the_held_stock_back_once(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = place(&app, &sold.variant, 3).await;
    assert_eq!(books(&app).await.1, 3);

    let first = decide(&app, &sold.admin, &order.id, "cancel").await;
    let again = decide(&app, &sold.admin, &order.id, "cancel").await;

    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(first.body["order"]["status"], "cancelled");
    assert_eq!((again.status, &again.body["changed"]), (200, &json!(false)));
    assert_eq!(books(&app).await, ("cancelled".to_owned(), 0, 1, 1, 1));
    // all ten can be sold again
    assert_eq!(
        app.add_line(&app.new_cart().await, &sold.variant, 10)
            .await
            .status,
        200
    );
    let thanks = app.order(&order.public, &order.cart).await;
    assert_eq!(thanks.body["order"]["status"], "canceled");
    assert_eq!(
        thanks.body["order"]["metadata"]["kc_confirmation"],
        "cancelled"
    );

    let confirm = decide(&app, &sold.admin, &order.id, "confirm").await;
    assert_eq!(
        (confirm.status, confirm.message()),
        (400, "Order is cancelled")
    );
    assert_eq!(books(&app).await, ("cancelled".to_owned(), 0, 1, 1, 1));
}

#[sqlx::test]
async fn many_presses_at_the_same_moment_still_happen_once(db: PgPool) {
    let (app, sold) = setup(db).await;
    let app = Arc::new(app);
    for (what, expected) in [
        ("confirm", ("confirmed".to_owned(), 3, 1, 1, 0)),
        ("cancel", ("cancelled".to_owned(), 0, 2, 2, 1)),
    ] {
        if what == "confirm" {
            place(&app, &sold.variant, 3).await;
        }
        let id: String = sqlx::query_scalar("SELECT id::text FROM orders")
            .fetch_one(&app.db)
            .await
            .unwrap();
        let presses: Vec<_> = (0..8)
            .map(|_| {
                let (app, owner, id) = (app.clone(), sold.admin.clone(), id.clone());
                tokio::spawn(async move {
                    decide(&app, &owner, &id, what).await.body["changed"].clone()
                })
            })
            .collect();
        let mut changed = 0;
        for press in presses {
            if press.await.unwrap() == json!(true) {
                changed += 1;
            }
        }
        assert_eq!(changed, 1, "{what}");
        assert_eq!(books(&app).await, expected, "{what}");
    }
}

#[sqlx::test]
async fn confirm_and_cancel_at_the_same_moment_end_cancelled_with_the_stock_free(db: PgPool) {
    let (app, sold) = setup(db).await;
    for _ in 0..5 {
        let order = place(&app, &sold.variant, 2).await;

        let (confirm, cancel) = tokio::join!(
            decide(&app, &sold.admin, &order.id, "confirm"),
            decide(&app, &sold.admin, &order.id, "cancel")
        );

        // cancel always wins in the end: before the confirm, the confirm is refused; after it, it cancels
        assert_eq!(cancel.status, 200, "{}", cancel.body);
        assert!(
            confirm.status == 200 || confirm.message() == "Order is cancelled",
            "{}",
            confirm.body
        );
        let (status, held): (String, i32) = sqlx::query_as(
            "SELECT status, (SELECT reserved FROM variants) FROM orders WHERE id::text = $1",
        )
        .bind(&order.id)
        .fetch_one(&app.db)
        .await
        .unwrap();
        assert_eq!((status.as_str(), held), ("cancelled", 0));
    }
}

#[sqlx::test]
async fn the_desk_is_the_owners_and_refuses_nonsense(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = place(&app, &sold.variant, 1).await;
    let cashier = app.signed_in("till@example.test", "cashier").await;

    for (method, path) in [
        (Method::GET, "/admin/orders".to_owned()),
        (Method::GET, format!("/admin/orders/{}", order.id)),
        (Method::POST, format!("/admin/orders/{}/confirm", order.id)),
        (Method::POST, format!("/admin/orders/{}/cancel", order.id)),
    ] {
        let nobody = app.send(method.clone(), &path, None, Some(json!({}))).await;
        let till = app
            .send(method.clone(), &path, Some(&cashier), Some(json!({})))
            .await;
        assert_eq!((nobody.status, till.status), (401, 403), "{method} {path}");
    }
    for id in ["00000000-0000-0000-0000-000000000000", "abc"] {
        let missing = decide(&app, &sold.admin, id, "cancel").await;
        assert_eq!(
            (missing.status, missing.message()),
            (404, "Order not found"),
            "{id}"
        );
        assert_eq!(
            app.get(&format!("/admin/orders/{id}"), Some(&sold.admin))
                .await
                .status,
            404
        );
    }
    let long = app
        .post(
            &format!("/admin/orders/{}/cancel", order.id),
            Some(&sold.admin),
            json!({ "note": "x".repeat(501) }),
        )
        .await;
    assert_eq!(long.status, 400);
    assert_eq!(books(&app).await.0, "pending");
}

#[sqlx::test]
async fn the_list_counts_each_tab_whatever_is_being_shown(db: PgPool) {
    let (app, sold) = setup(db).await;
    let first = place(&app, &sold.variant, 1).await;
    place(&app, &sold.variant, 1).await;
    place(&app, &sold.variant, 1).await;
    app.post(
        &format!("/admin/orders/{}/confirm", first.id),
        Some(&sold.admin),
        json!({}),
    )
    .await;

    let expected = json!({ "all": 3, "pending": 2, "confirmed": 1, "with_courier": 0, "returned": 0,
                           "delivered": 0, "cancelled": 0 });
    for query in ["", "?status=confirmed", "?status=cancelled", "?q=nobody"] {
        let list = app
            .get(&format!("/admin/orders{query}"), Some(&sold.admin))
            .await;
        assert_eq!(list.status, 200, "{}", list.body);
        assert_eq!(list.body["counts"], expected, "{query}");
    }
}

#[sqlx::test]
async fn a_scanned_slip_finds_its_order(db: PgPool) {
    let (app, sold) = setup(db).await;
    place(&app, &sold.variant, 1).await;
    let second = place(&app, &sold.variant, 1).await;
    for typed in [
        format!("ORD{}", second.number),
        format!("ord{}", second.number),
        format!("#{}", second.number),
    ] {
        let found = app
            .get(
                &format!("/admin/orders?q={}", typed.replace('#', "%23")),
                Some(&sold.admin),
            )
            .await;
        assert_eq!(found.status, 200, "{}", found.body);
        assert_eq!(found.body["count"], 1, "{typed}");
        assert_eq!(found.body["orders"][0]["number"], second.number);
    }
}
