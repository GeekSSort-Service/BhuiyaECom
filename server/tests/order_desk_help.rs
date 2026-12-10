//! The order desk's helpers for a busy seller (wave 4): search by product, district or address, the Inside / Outside
//! Dhaka filter, the plain risk hint from the number's earlier orders, and whether the customer will get an SMS.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, Sold, app, app_with};
use geekcommerce::couriers::Keys;
use geekcommerce::jobs::send::Messaging;
use serde_json::{Value, json};
use sqlx::PgPool;

struct Placed {
    id: String,
    number: i64,
}

async fn place(app: &App, variant: &str) -> Placed {
    let cart = app.ready_cart(variant, 1).await;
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

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(50)).await;
    (app, sold)
}

async fn sql(app: &App, text: &'static str, number: i64) {
    sqlx::query(text)
        .bind(number)
        .execute(&app.db)
        .await
        .unwrap();
}

fn numbers(body: &Value) -> Vec<i64> {
    body["orders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["number"].as_i64().unwrap())
        .collect()
}

#[sqlx::test]
async fn search_finds_a_product_a_district_or_an_address_and_the_area_chip_narrows(db: PgPool) {
    let (app, sold) = setup(db).await;
    let dhaka = place(&app, &sold.variant).await;
    let sylhet = place(&app, &sold.variant).await;
    // a made-up second order elsewhere, with another product on it
    sql(
        &app,
        "UPDATE orders SET district = 'Sylhet', area = 'Zindabazar', address = 'Lane 9, Shop 4' WHERE number = $1",
        sylhet.number,
    )
    .await;
    sql(
        &app,
        "UPDATE order_items SET title = 'Sample Honey' WHERE order_id = (SELECT id FROM orders WHERE number = $1)",
        sylhet.number,
    )
    .await;

    for (query, expected) in [
        ("q=honey", vec![sylhet.number]),
        ("q=SOAP", vec![dhaka.number]),
        ("q=sylhet", vec![sylhet.number]),
        ("q=zindabazar", vec![sylhet.number]),
        ("q=lane+9", vec![sylhet.number]),
        ("q=national+capital", vec![dhaka.number]),
        ("q=sample+buyer", vec![sylhet.number, dhaka.number]),
        ("area=inside", vec![dhaka.number]),
        ("area=outside", vec![sylhet.number]),
        ("area=outside&q=soap", vec![]),
        ("area=inside&status=pending", vec![dhaka.number]),
        ("area=", vec![sylhet.number, dhaka.number]),
    ] {
        let found = app
            .get(&format!("/admin/orders?{query}"), Some(&sold.admin))
            .await;
        assert_eq!(found.status, 200, "{query}: {}", found.body);
        assert_eq!(numbers(&found.body), expected, "{query}: {}", found.body);
        // the tab counts are the whole shop's, whatever is shown
        assert_eq!(found.body["counts"]["all"], 2, "{query}");
    }
    let wrong = app.get("/admin/orders?area=moon", Some(&sold.admin)).await;
    assert_eq!(wrong.status, 400, "{}", wrong.body);
}

/// What is typed is looked for as it is: `%`, `_` and `\` stand for themselves, not for "anything" or an escape.
#[sqlx::test]
async fn search_takes_percent_underscore_and_backslash_as_plain_characters(db: PgPool) {
    let (app, sold) = setup(db).await;
    let plain = place(&app, &sold.variant).await;
    let marked = place(&app, &sold.variant).await;
    sql(
        &app,
        "UPDATE orders SET address = 'Shop 5xoff, Road 2' WHERE number = $1",
        plain.number,
    )
    .await;
    sql(
        &app,
        "UPDATE orders SET address = 'Shop 5%off, Road 2' WHERE number = $1",
        marked.number,
    )
    .await;
    sql(
        &app,
        "UPDATE order_items SET title = 'Mug_Red' WHERE order_id = (SELECT id FROM orders WHERE number = $1)",
        marked.number,
    )
    .await;
    sql(
        &app,
        "UPDATE order_items SET title = 'MugXRed' WHERE order_id = (SELECT id FROM orders WHERE number = $1)",
        plain.number,
    )
    .await;

    for (query, expected) in [
        // `%` in the address is a percent sign, not "any letters"
        ("q=5%25off", vec![marked.number]),
        ("q=5xoff", vec![plain.number]),
        // `_` in a product's title is an underscore, not "any one letter"
        ("q=mug_red", vec![marked.number]),
        ("q=mugxred", vec![plain.number]),
        // a backslash finds nothing here, and does not turn the next letter into something else
        ("q=%5Cshop", vec![]),
        ("q=%5C", vec![]),
    ] {
        let found = app
            .get(&format!("/admin/orders?{query}"), Some(&sold.admin))
            .await;
        assert_eq!(found.status, 200, "{query}: {}", found.body);
        assert_eq!(numbers(&found.body), expected, "{query}: {}", found.body);
    }
}

#[sqlx::test]
async fn the_risk_hint_counts_what_this_number_did_with_its_earlier_orders(db: PgPool) {
    let (app, sold) = setup(db).await;
    let first = place(&app, &sold.variant).await;
    let second = place(&app, &sold.variant).await;
    let third = place(&app, &sold.variant).await;
    let fourth = place(&app, &sold.variant).await;
    sql(
        &app,
        "UPDATE orders SET status = 'cancelled' WHERE number = $1",
        first.number,
    )
    .await;
    sql(
        &app,
        "UPDATE orders SET status = 'returned' WHERE number = $1",
        second.number,
    )
    .await;
    // another number's order is not theirs
    let other = place(&app, &sold.variant).await;
    sql(
        &app,
        "UPDATE orders SET phone = '+67572234567' WHERE number = $1",
        other.number,
    )
    .await;

    let one = |id: String| {
        let app = &app;
        let admin = sold.admin.clone();
        async move {
            let answer = app.get(&format!("/admin/orders/{id}"), Some(&admin)).await;
            assert_eq!(answer.status, 200, "{}", answer.body);
            answer.body["order"]["risk"].clone()
        }
    };
    assert_eq!(
        one(first.id.clone()).await,
        json!({ "earlier": 0, "delivered": 0, "refused": 0, "level": "new" })
    );
    // one of one refused: 60 - 15
    assert_eq!(
        one(second.id.clone()).await,
        json!({ "earlier": 1, "delivered": 0, "refused": 1, "level": "medium" })
    );
    // two refused of two: 60 - 30, worth a red word
    assert_eq!(
        one(third.id.clone()).await,
        json!({ "earlier": 2, "delivered": 0, "refused": 2, "level": "high" })
    );
    // the still-open third is counted, not as refused
    assert_eq!(
        one(fourth.id.clone()).await,
        json!({ "earlier": 3, "delivered": 0, "refused": 2, "level": "high" })
    );
    assert_eq!(
        one(other.id.clone()).await,
        json!({ "earlier": 0, "delivered": 0, "refused": 0, "level": "new" })
    );

    // the list says the same, one figure per row
    let list = app
        .get("/admin/orders?q=+67571234567", Some(&sold.admin))
        .await;
    let risks: Vec<(i64, Value)> = list.body["orders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| (o["number"].as_i64().unwrap(), o["risk"]["refused"].clone()))
        .collect();
    assert_eq!(
        risks,
        vec![
            (fourth.number, json!(2)),
            (third.number, json!(2)),
            (second.number, json!(1)),
            (first.number, json!(0)),
        ]
    );
    // one delivery does not outweigh two refusals: 60 + 10 - 30
    sql(
        &app,
        "UPDATE orders SET status = 'delivered' WHERE number = $1",
        third.number,
    )
    .await;
    assert_eq!(
        one(fourth.id.clone()).await,
        json!({ "earlier": 3, "delivered": 1, "refused": 2, "level": "high" })
    );
    // three deliveries and one refusal: 60 + 30 - 15, nothing to worry about
    sql(
        &app,
        "UPDATE orders SET status = 'delivered' WHERE number = $1",
        second.number,
    )
    .await;
    sql(
        &app,
        "UPDATE orders SET status = 'delivered' WHERE number = $1",
        fourth.number,
    )
    .await;
    let fifth = place(&app, &sold.variant).await;
    assert_eq!(
        one(fifth.id.clone()).await,
        json!({ "earlier": 4, "delivered": 3, "refused": 1, "level": "low" })
    );
}

#[sqlx::test]
async fn the_answer_says_whether_the_customer_will_get_an_sms(db: PgPool) {
    let (app, sold) = setup(db).await;
    let order = place(&app, &sold.variant).await;
    let act = |what: &'static str, id: String| {
        let app = &app;
        let admin = sold.admin.clone();
        async move {
            let answer = app
                .post(
                    &format!("/admin/orders/{id}/{what}"),
                    Some(&admin),
                    json!({}),
                )
                .await;
            assert_eq!(answer.status, 200, "{}", answer.body);
            answer.body
        }
    };

    // no SMS keys on the server: the message is written down, not sent
    let first = act("confirm", order.id.clone()).await;
    assert_eq!(first["sms"], "not_connected");
    // nothing changed, nothing new to say
    let again = act("confirm", order.id.clone()).await;
    assert_eq!(
        (&again["changed"], &again["sms"]),
        (&json!(false), &json!("none"))
    );

    // the owner switched the cancel SMS off in Messages
    sqlx::query(
        "INSERT INTO message_templates (key, subject, body, enabled) VALUES ('sms.order_cancelled', '', 'x', false)",
    )
    .execute(&app.db)
    .await
    .unwrap();
    let cancelled = act("cancel", order.id.clone()).await;
    assert_eq!(cancelled["sms"], "off");
}

#[sqlx::test]
async fn with_sms_connected_confirming_and_booking_say_an_sms_is_on_its_way(db: PgPool) {
    let app = app_with(db, |settings| {
        // a made-up key: the outbox worker does not run in tests, so nothing is sent anywhere
        settings.messaging = Messaging::from_lookup(|name| {
            (name == "SMS_API_KEY").then(|| "not-a-real-key".to_owned())
        })
        .unwrap();
        settings.couriers = Keys::default();
    })
    .await;
    let sold = app.on_sale("Soap", 10_000, Some(50)).await;
    let order = place(&app, &sold.variant).await;

    let confirmed = app
        .post(
            &format!("/admin/orders/{}/confirm", order.id),
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(confirmed.body["sms"], "queued", "{}", confirmed.body);
    let booked = app
        .post(
            &format!("/admin/orders/{}/book", order.id),
            Some(&sold.admin),
            json!({}),
        )
        .await;
    assert_eq!(booked.status, 200, "{}", booked.body);
    assert_eq!(booked.body["sms"], "queued", "{}", booked.body);
}
