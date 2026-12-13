//! Placing an order with cash on delivery (PHASE-1 step 8).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, PUBLISHABLE_KEY, address, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

fn message(answer: &common::Answer) -> (u16, &str) {
    (answer.status, answer.message())
}

/// (orders, order lines, history rows, outbox messages, stock held)
async fn made(app: &App) -> (i64, i64, i64, i64, i64) {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM orders), (SELECT count(*) FROM order_items),
                (SELECT count(*) FROM order_events), (SELECT count(*) FROM outbox),
                (SELECT COALESCE(sum(reserved), 0)::bigint FROM variants)",
    )
    .fetch_one(&app.db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn a_cash_order_is_placed_and_everything_is_written_together(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 19_950, Some(5)).await;
    let cart = app.ready_cart(&sold.variant, 2).await;

    let done = app.complete(&cart).await;

    assert_eq!(done.status, 200, "{}", done.body);
    assert_eq!(done.body["type"], "order");
    let order = &done.body["order"];
    let id = order["id"].as_str().unwrap();
    assert!(id.starts_with("order_") && id.len() == 38, "{id}");
    assert_eq!(order["display_id"], 1);
    assert_eq!(order["status"], "pending");
    assert_eq!(order["metadata"], json!({ "kc_confirmation": "pending" }));
    assert_eq!(order["currency_code"], "pgk");
    assert_eq!(order["item_subtotal"].to_string(), "399");
    assert_eq!(order["shipping_total"], 60);
    assert_eq!(order["total"], 459);
    assert_eq!(order["discount_total"], 0);
    assert_eq!(order["tax_total"], 0);
    assert_eq!(
        order["shipping_methods"],
        json!([{ "name": "Port Moresby", "amount": 60 }])
    );
    assert_eq!(
        order["payment_collections"],
        json!([{ "payments": [{ "provider_id": "pp_system_default" }] }])
    );
    assert_eq!(
        order["shipping_address"],
        json!({ "first_name": "Sample", "last_name": "Buyer", "phone": "+67571234567",
            "address_1": "House 1, Road 2", "address_2": "Sample area", "city": "National Capital District",
            "province": "Dhaka", "postal_code": "", "country_code": "bd" })
    );
    let line = &order["items"][0];
    assert_eq!(
        (&line["quantity"], line["unit_price"].to_string()),
        (&json!(2), "199.5".to_owned())
    );
    assert_eq!(line["product_title"], "Soap");
    assert!(line["product_id"].as_str().unwrap().starts_with("prod_"));

    assert_eq!(made(&app).await, (1, 1, 1, 1, 2));
    let movement: (i32, i32, String, bool) =
        sqlx::query_as("SELECT on_hand_delta, reserved_delta, reason, order_id IS NOT NULL FROM stock_movements WHERE reason = 'order'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(movement, (0, 2, "order".to_owned(), true));
    let message: (String, String) =
        sqlx::query_as("SELECT kind, payload ->> 'order_id' FROM outbox")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(message.0, "order_placed");
    assert_eq!(format!("order_{}", message.1.replace('-', "")), id);
    // the stock is held, not yet off the shelf
    let on_hand: i32 = sqlx::query_scalar("SELECT on_hand FROM variants")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(on_hand, 5);
    // the cart says it is done, so the website starts a new bag
    let read = app.cart(&cart).await;
    assert!(read["completed_at"].is_string(), "{read}");
    for refused in [
        app.add_line(&cart, &sold.variant, 1).await,
        app.store_post(
            &format!("/store/carts/{cart}"),
            json!({ "email": "x@example.test" }),
        )
        .await,
    ] {
        assert_eq!(message_of(&refused), (400, "Cart is already completed."));
    }
}

fn message_of(answer: &common::Answer) -> (u16, &str) {
    message(answer)
}

#[sqlx::test]
async fn pressing_twice_gives_the_same_order(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, Some(5)).await;
    let cart = app.ready_cart(&sold.variant, 1).await;

    let first = app.complete(&cart).await;
    let again = app.complete(&cart).await;

    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(first.body, again.body);
    assert_eq!(made(&app).await, (1, 1, 1, 1, 1));
}

#[sqlx::test]
async fn the_order_is_what_the_server_charges_not_what_the_browser_says(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 45_000, None).await;
    let cart = app.ready_cart(&sold.variant, 1).await;
    // the price changes after the bag was filled: the price at order time is charged
    let variant: String = sqlx::query_scalar("SELECT id::text FROM variants")
        .fetch_one(&app.db)
        .await
        .unwrap();
    app.post(
        &format!("/admin/variants/{variant}"),
        Some(&sold.admin),
        json!({ "price_paisa": 50_000 }),
    )
    .await;

    let done = answer(
        app.raw(Method::POST, &format!("/store/carts/{cart}/complete"))
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .json(&json!({ "total": 1, "unit_price": 1, "shipping_total": 0 })),
    )
    .await;

    assert_eq!(done.body["order"]["total"], 560, "{}", done.body);
    assert_eq!(done.body["order"]["items"][0]["unit_price"], 500);
    // an old order does not follow later changes
    app.post(
        &format!("/admin/variants/{variant}"),
        Some(&sold.admin),
        json!({ "price_paisa": 1 }),
    )
    .await;
    app.post(
        &format!("/admin/products/{}", sold.product),
        Some(&sold.admin),
        json!({ "title": "Renamed" }),
    )
    .await;
    let read = app
        .order(done.body["order"]["id"].as_str().unwrap(), &cart)
        .await;
    assert_eq!(read.body["order"]["items"][0]["unit_price"], 500);
    assert_eq!(read.body["order"]["items"][0]["product_title"], "Soap");
}

#[sqlx::test]
async fn an_order_that_is_not_ready_is_refused_and_nothing_stays(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, Some(5)).await;
    let save = |cart: &str, address: Value| {
        let (path, body) = (
            format!("/store/carts/{cart}"),
            json!({ "shipping_address": address }),
        );
        let app = &app;
        async move { assert_eq!(app.store_post(&path, body).await.status, 200) }
    };
    let changed = |field: &str, value: &str| {
        let mut a = address();
        a[field] = value.into();
        a
    };

    let empty = app.new_cart().await;
    app.fill(&empty).await;
    assert_eq!(
        message(&app.complete(&empty).await),
        (400, "Your bag is empty")
    );

    let cart = app.ready_cart(&sold.variant, 1).await;
    let phone = "A valid Papua New Guinea mobile number (for example 7000 0000) is needed to place an order";
    let incomplete = "Please give your name, address and district";
    for (field, value, said) in [
        ("phone", "", phone),
        ("phone", "01212345678", phone),
        ("first_name", "  ", incomplete),
        ("address_1", "", incomplete),
        ("city", "", incomplete),
        (
            "city",
            "Chattogram",
            "Please choose the delivery option for your district",
        ),
    ] {
        save(&cart, changed(field, value)).await;
        assert_eq!(
            message(&app.complete(&cart).await),
            (400, said),
            "{field}={value}"
        );
    }

    let no_delivery = app.new_cart().await;
    app.add_line(&no_delivery, &sold.variant, 1).await;
    save(&no_delivery, address()).await;
    assert_eq!(
        message(&app.complete(&no_delivery).await),
        (400, "Please choose the delivery option for your district")
    );

    save(&cart, address()).await;
    app.post(
        &format!("/admin/products/{}", sold.product),
        Some(&sold.admin),
        json!({ "status": "draft" }),
    )
    .await;
    assert_eq!(
        message(&app.complete(&cart).await),
        (400, "An item in your bag is no longer available")
    );

    assert_eq!(made(&app).await, (0, 0, 0, 0, 0));
    assert_eq!(app.complete("cart_x").await.status, 404);
}

#[sqlx::test]
async fn one_item_out_of_stock_refuses_the_whole_order(db: PgPool) {
    let app = app(db).await;
    let plenty = app.on_sale("Plenty", 100, Some(50)).await;
    let scarce = app.product_of(&plenty.admin, "Scarce", 100, Some(2)).await;
    let cart = app.ready_cart(&plenty.variant, 3).await;
    app.add_line(&cart, &scarce.variant, 2).await;
    // someone else takes one of the two first
    let other = app.ready_cart(&scarce.variant, 1).await;
    assert_eq!(app.complete(&other).await.status, 200);
    let before = made(&app).await;

    let refused = app.complete(&cart).await;

    assert_eq!(
        message(&refused),
        (400, "Some variant does not have the required inventory")
    );
    assert_eq!(
        made(&app).await,
        before,
        "the plentiful item must not stay held"
    );
}

#[sqlx::test]
async fn only_the_browser_that_ordered_can_read_the_order(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let cart = app.ready_cart(&sold.variant, 1).await;
    let stranger = app.ready_cart(&sold.variant, 1).await;
    let id = app.complete(&cart).await.body["order"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    app.complete(&stranger).await;

    let mine = app.order(&id, &cart).await;
    assert_eq!(mine.status, 200, "{}", mine.body);
    assert_eq!(mine.headers["cache-control"], "private, no-store");
    assert_eq!(mine.body["order"]["id"], id.as_str());

    let unknown = "order_00000000000000000000000000000000";
    for (order, held) in [
        (id.as_str(), stranger.as_str()),
        (&id, "cart_x"),
        (&id, ""),
        (unknown, cart.as_str()),
        ("order_x", &cart),
    ] {
        let refused = app.order(order, held).await;
        assert_eq!(
            message(&refused),
            (404, "Order not found"),
            "{order} {held}"
        );
    }
    let without = app.store(&format!("/store/orders/{id}")).await;
    assert_eq!(message(&without), (404, "Order not found"));
    // the order list is not provided at all
    assert_eq!(app.store("/store/orders").await.status, 404);
}

#[sqlx::test]
async fn an_uncounted_product_holds_nothing(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let cart = app.ready_cart(&sold.variant, 100).await;

    assert_eq!(app.complete(&cart).await.status, 200);

    assert_eq!(made(&app).await, (1, 1, 1, 1, 0));
    let held: i32 = sqlx::query_scalar("SELECT reserved_quantity FROM order_items")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(held, 0);
}

#[sqlx::test]
async fn one_address_cannot_pour_in_orders(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let mut carts = Vec::new();
    for _ in 0..22 {
        carts.push(app.ready_cart(&sold.variant, 1).await);
    }

    let mut statuses = Vec::new();
    for cart in carts.iter().take(21) {
        statuses.push(app.complete_from(cart, "203.0.113.7").await.status);
    }

    assert_eq!(
        statuses.iter().filter(|s| **s == 200).count(),
        20,
        "{statuses:?}"
    );
    assert_eq!(statuses.last(), Some(&429));
    // another shopper is not affected, and asking again for an order already made is not limited
    assert_eq!(
        app.complete_from(&carts[21], "203.0.113.8").await.status,
        200
    );
    assert_eq!(
        app.complete_from(&carts[0], "203.0.113.7").await.status,
        200
    );
}

#[sqlx::test]
async fn the_shopper_sees_where_the_parcel_is(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let cart = app.ready_cart(&sold.variant, 1).await;
    let id = app.complete(&cart).await.body["order"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let set = |status: &'static str| {
        sqlx::query("UPDATE orders SET status = $1")
            .bind(status)
            .execute(&app.db)
    };
    let seen = |order: Value| {
        (
            order["status"].as_str().unwrap().to_owned(),
            order["metadata"]["kc_confirmation"]
                .as_str()
                .unwrap()
                .to_owned(),
            order["metadata"]["kc_courier"].clone(),
        )
    };

    // before a parcel: the words the website already knew
    for (status, words, confirmation) in [
        ("pending", "pending", "pending"),
        ("confirmed", "pending", "confirmed"),
        ("cancelled", "canceled", "cancelled"),
    ] {
        set(status).await.unwrap();
        let read = app.order(&id, &cart).await;
        assert_eq!(read.status, 200, "{}", read.body);
        let (shown, confirmed, courier) = seen(read.body["order"].clone());
        assert_eq!(
            (shown.as_str(), confirmed.as_str()),
            (words, confirmation),
            "{status}"
        );
        assert_eq!(courier, Value::Null, "{status}");
    }

    // a booked order without its parcel row (made by hand in the database) still says where it is
    set("booked").await.unwrap();
    let (_, _, courier) = seen(app.order(&id, &cart).await.body["order"].clone());
    assert_eq!(
        courier,
        json!({ "name": null, "status": "booked", "tracking_code": null, "tracking_url": null })
    );

    sqlx::query(
        "INSERT INTO shipments (id, order_id, courier, state, consignment_id, tracking_code, tracking_url)
         SELECT gen_random_uuid(), id, 'steadfast', 'booked', 'C-1', 'SF-1', 'https://courier.example/SF-1' FROM orders",
    )
    .execute(&app.db)
    .await
    .unwrap();
    for status in ["booked", "in_transit", "delivered", "returned"] {
        set(status).await.unwrap();
        let read = app.order(&id, &cart).await;
        assert_eq!(read.status, 200, "{}", read.body);
        let (shown, confirmed, courier) = seen(read.body["order"].clone());
        // the website reads the stage from the courier's status (spec/01 §3.7)
        assert_eq!(
            (shown.as_str(), confirmed.as_str()),
            ("pending", "confirmed"),
            "{status}"
        );
        assert_eq!(
            courier,
            json!({ "name": "Steadfast", "status": status, "tracking_code": "SF-1",
                    "tracking_url": "https://courier.example/SF-1" }),
            "{status}"
        );
    }
    // the thank-you answer at the moment of ordering has no parcel yet: covered by the first loop's shape
}
