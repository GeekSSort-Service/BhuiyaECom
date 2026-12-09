//! The delivery charge taken in advance (bKash or Nagad): staff type the transaction ID, the shop works out the
//! amount, and the rider is then asked to collect that much less. Against a small stand-in courier on this machine,
//! never the internet.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::{Arc, Mutex};

use axum::Json;
use axum::extract::State;
use axum::routing::post;
use common::{Answer, App, Sold, app_with};
use geekcommerce::couriers::Keys;
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::net::TcpListener;
use uuid::Uuid;

/// Every booking body the stand-in courier was sent.
type Bookings = Arc<Mutex<Vec<Value>>>;

async fn book(State(bookings): State<Bookings>, Json(body): Json<Value>) -> Json<Value> {
    let mut bookings = bookings.lock().unwrap();
    bookings.push(body);
    let n = bookings.len();
    Json(json!({ "status": 200, "message": "ok", "consignment": {
        "consignment_id": 9000 + n, "tracking_code": format!("SF{n}"), "status": "in_review" } }))
}

struct Shop {
    app: App,
    sold: Sold,
    bookings: Bookings,
}

async fn shop(db: PgPool) -> Shop {
    let bookings: Bookings = Arc::default();
    let router = axum::Router::new()
        .route("/create_order", post(book))
        .with_state(bookings.clone());
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let app = app_with(db, |settings| {
        settings.couriers = Keys::from_pairs(&[
            ("COURIERS", "steadfast"),
            ("STEADFAST_API_KEY", "sf-key"),
            ("STEADFAST_SECRET_KEY", "sf-secret"),
            ("STEADFAST_BASE_URL", &base),
        ]);
    })
    .await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    Shop {
        app,
        sold,
        bookings,
    }
}

#[derive(Clone)]
struct Placed {
    id: String,
    delivery: i64,
    total: i64,
}

impl Shop {
    async fn place(&self, shopper: u8) -> Placed {
        let cart = self.app.ready_cart(&self.sold.variant, 1).await;
        let done = self
            .app
            .complete_from(&cart, &format!("198.51.100.{shopper}"))
            .await;
        assert_eq!(done.status, 200, "{}", done.body);
        let number = done.body["order"]["display_id"].as_i64().unwrap();
        let (id, delivery, total): (String, i64, i64) = sqlx::query_as(
            "SELECT id::text, delivery_paisa, total_paisa FROM orders WHERE number = $1",
        )
        .bind(number)
        .fetch_one(&self.app.db)
        .await
        .unwrap();
        assert!(delivery > 0 && total > delivery);
        Placed {
            id,
            delivery,
            total,
        }
    }

    async fn post(&self, path: &str, body: Value) -> Answer {
        self.app.post(path, Some(&self.sold.admin), body).await
    }

    async fn advance(&self, order: &Placed, trx: &str) -> Answer {
        self.post(
            &format!("/admin/orders/{}/advance", order.id),
            taken(Uuid::now_v7(), trx),
        )
        .await
    }

    async fn take_back(&self, order: &Placed) -> Answer {
        self.post(
            &format!("/admin/orders/{}/advance/return", order.id),
            json!({}),
        )
        .await
    }

    async fn confirm_and_book(&self, order: &Placed) {
        for (what, body) in [
            ("confirm", json!({})),
            ("book", json!({ "courier": "steadfast" })),
        ] {
            let done = self
                .post(&format!("/admin/orders/{}/{what}", order.id), body)
                .await;
            assert_eq!(done.status, 200, "{what}: {}", done.body);
        }
    }

    async fn count(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM order_advances")
            .fetch_one(&self.app.db)
            .await
            .unwrap()
    }

    async fn due(&self, order: &Placed) -> i64 {
        sqlx::query_scalar("SELECT due_paisa FROM orders WHERE id::text = $1")
            .bind(&order.id)
            .fetch_one(&self.app.db)
            .await
            .unwrap()
    }
}

fn taken(request: Uuid, trx: &str) -> Value {
    json!({ "request_id": request, "method": "bkash", "trx_id": trx })
}

#[sqlx::test]
async fn the_shop_works_out_the_amount_and_the_rest_is_left_to_pay(db: PgPool) {
    let shop = shop(db).await;
    let order = shop.place(1).await;

    // an amount from the screen is not listened to
    let mut body = taken(Uuid::now_v7(), " ab12cd34ef ");
    body["amount_paisa"] = json!(1);
    let done = shop
        .post(&format!("/admin/orders/{}/advance", order.id), body)
        .await;

    assert_eq!(done.status, 200, "{}", done.body);
    let seen = &done.body["order"];
    assert_eq!(seen["advance"]["amount_paisa"], order.delivery);
    assert_eq!(seen["advance"]["method"], "bkash");
    assert_eq!(seen["advance"]["trx_id"], "AB12CD34EF");
    assert_eq!(seen["due_paisa"], order.total - order.delivery);
    assert_eq!(seen["total_paisa"], order.total);
}

#[sqlx::test]
async fn it_is_recorded_once_however_often_it_is_sent(db: PgPool) {
    let shop = shop(db).await;
    let order = shop.place(1).await;
    let path = format!("/admin/orders/{}/advance", order.id);
    let same = taken(Uuid::now_v7(), "AB12CD34EF");

    for _ in 0..2 {
        let done = shop.post(&path, same.clone()).await;
        assert_eq!(done.status, 200, "{}", done.body);
    }
    // a second, different payment on the same order is refused
    let other = shop.post(&path, taken(Uuid::now_v7(), "ZZ99ZZ99ZZ")).await;
    assert_eq!(other.status, 400, "{}", other.body);
    assert_eq!(shop.count().await, 1);
    assert_eq!(shop.due(&order).await, order.total - order.delivery);
}

#[sqlx::test]
async fn presses_at_the_same_moment_record_one(db: PgPool) {
    let shop = shop(db).await;
    let order = shop.place(1).await;
    let shop = Arc::new(shop);
    let tries: Vec<_> = (0..8)
        .map(|n| {
            let shop = shop.clone();
            let path = format!("/admin/orders/{}/advance", order.id);
            tokio::spawn(async move {
                let body = taken(Uuid::now_v7(), &format!("RACE00000{n}"));
                shop.post(&path, body).await.status
            })
        })
        .collect();
    let mut taken_once = 0;
    for one in tries {
        match one.await.unwrap() {
            200 => taken_once += 1,
            status => assert_eq!(status, 400),
        }
    }
    assert_eq!(taken_once, 1);
    assert_eq!(shop.count().await, 1);
}

#[sqlx::test]
async fn one_transaction_id_pays_for_one_thing(db: PgPool) {
    let shop = shop(db).await;
    let first = shop.place(1).await;
    let second = shop.place(2).await;
    assert_eq!(shop.advance(&first, "AB12CD34EF").await.status, 200);

    let again = shop.advance(&second, "ab12cd34ef").await;
    assert_eq!(again.status, 422, "{}", again.body);

    // nor one the till already took
    let variant: String = sqlx::query_scalar("SELECT id::text FROM variants LIMIT 1")
        .fetch_one(&shop.app.db)
        .await
        .unwrap();
    let sale = shop
        .post(
            "/admin/counter/sales",
            json!({ "key": Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 1 }],
                    "payment": "bkash", "bkash_trx": "TILL000001" }),
        )
        .await;
    assert_eq!(sale.status, 200, "{}", sale.body);
    let used = shop.advance(&second, "TILL000001").await;
    assert_eq!(used.status, 422, "{}", used.body);
    assert!(used.message().contains("counter"), "{}", used.body);

    assert_eq!(shop.count().await, 1);
}

#[sqlx::test]
async fn the_rider_is_asked_for_what_is_left(db: PgPool) {
    let shop = shop(db).await;
    let order = shop.place(1).await;
    assert_eq!(shop.advance(&order, "AB12CD34EF").await.status, 200);
    shop.confirm_and_book(&order).await;

    let sent = shop.bookings.lock().unwrap()[0].clone();
    assert_eq!(sent["cod_amount"], (order.total - order.delivery) / 100);

    // the courier delivers: what it owes the shop, and what was collected, leave the advance out
    sqlx::query("UPDATE orders SET status = 'delivered', delivered_at = now() WHERE id::text = $1")
        .bind(&order.id)
        .execute(&shop.app.db)
        .await
        .unwrap();
    let left = order.total - order.delivery;
    let figures = shop
        .app
        .get("/admin/dashboard", Some(&shop.sold.admin))
        .await;
    assert_eq!(
        figures.body["needs"]["with_couriers_paisa"], left,
        "{}",
        figures.body
    );
    assert_eq!(
        figures.body["collected"],
        json!({ "orders": 1, "paisa": left })
    );
    let paid = shop
        .post(
            "/admin/courier-money",
            json!({ "key": Uuid::now_v7(), "order_ids": [order.id] }),
        )
        .await;
    assert_eq!(paid.status, 200, "{}", paid.body);
    let amount: i64 = sqlx::query_scalar("SELECT amount_paisa FROM courier_payouts")
        .fetch_one(&shop.app.db)
        .await
        .unwrap();
    assert_eq!(amount, left);
}

#[sqlx::test]
async fn it_cannot_change_once_the_parcel_is_booked(db: PgPool) {
    let shop = shop(db).await;
    let paid = shop.place(1).await;
    let unpaid = shop.place(2).await;
    assert_eq!(shop.advance(&paid, "AB12CD34EF").await.status, 200);
    shop.confirm_and_book(&paid).await;
    shop.confirm_and_book(&unpaid).await;

    let late = shop.advance(&unpaid, "ZZ99ZZ99ZZ").await;
    assert_eq!(late.status, 400, "{}", late.body);
    let back = shop.take_back(&paid).await;
    assert_eq!(back.status, 400, "{}", back.body);
    assert_eq!(shop.due(&paid).await, paid.total - paid.delivery);
    assert_eq!(shop.due(&unpaid).await, unpaid.total);
}

#[sqlx::test]
async fn sent_back_or_typed_by_mistake_puts_the_whole_amount_back(db: PgPool) {
    let shop = shop(db).await;
    let wrong = shop.place(1).await;
    let right = shop.place(2).await;
    assert_eq!(shop.advance(&wrong, "AB12CD34EF").await.status, 200);

    for _ in 0..2 {
        let back = shop.take_back(&wrong).await;
        assert_eq!(back.status, 200, "{}", back.body);
        assert_eq!(back.body["order"]["advance"], Value::Null);
        assert_eq!(back.body["order"]["due_paisa"], wrong.total);
    }
    // the record stays, and the ID can go on the order it was really for
    assert_eq!(shop.count().await, 1);
    assert_eq!(shop.advance(&right, "AB12CD34EF").await.status, 200);

    // after a cancel the money can still be sent back, but no more can be taken
    let cancelled = shop
        .post(&format!("/admin/orders/{}/cancel", right.id), json!({}))
        .await;
    assert_eq!(cancelled.status, 200, "{}", cancelled.body);
    assert_eq!(shop.take_back(&right).await.status, 200);
    assert_eq!(shop.advance(&right, "ZZ99ZZ99ZZ").await.status, 400);
}

#[sqlx::test]
async fn the_buyer_sees_what_is_left_on_the_website(db: PgPool) {
    let shop = shop(db).await;
    let cart = shop.app.ready_cart(&shop.sold.variant, 1).await;
    let done = shop.app.complete(&cart).await;
    let id = done.body["order"]["id"].as_str().unwrap().to_owned();
    let before = shop.app.order(&id, &cart).await;
    assert_eq!(before.status, 200, "{}", before.body);
    assert_eq!(before.body["order"]["metadata"]["kc_advance"], Value::Null);

    let (row, delivery, total): (String, i64, i64) =
        sqlx::query_as("SELECT id::text, delivery_paisa, total_paisa FROM orders")
            .fetch_one(&shop.app.db)
            .await
            .unwrap();
    let order = Placed {
        id: row,
        delivery,
        total,
    };
    assert_eq!(shop.advance(&order, "AB12CD34EF").await.status, 200);

    let after = shop.app.order(&id, &cart).await;
    let taka = |paisa: i64| paisa / 100;
    assert_eq!(
        after.body["order"]["metadata"]["kc_advance"],
        json!({ "paid": taka(order.delivery), "to_pay": taka(order.total - order.delivery) }),
        "{}",
        after.body
    );
}

#[sqlx::test]
async fn only_the_owner_may_record_it(db: PgPool) {
    let shop = shop(db).await;
    let order = shop.place(1).await;
    let path = format!("/admin/orders/{}/advance", order.id);
    let body = taken(Uuid::now_v7(), "AB12CD34EF");
    assert_eq!(shop.app.post(&path, None, body.clone()).await.status, 401);
    let cashier = shop.app.signed_in("till@example.test", "cashier").await;
    assert_eq!(shop.app.post(&path, Some(&cashier), body).await.status, 403);
    assert_eq!(shop.count().await, 0);
}
