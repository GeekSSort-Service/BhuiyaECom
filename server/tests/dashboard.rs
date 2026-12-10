//! The owner's daily figures. A sale is an order that is neither cancelled nor returned, counted on the Dhaka day it
//! was placed (spec/05 4.4).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, Sold, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

/// Delivery inside Dhaka in a fresh database, paisa.
const DELIVERY: i64 = 6_000;

/// An order from its own made-up shopper address. Returns its number.
async fn place(app: &App, variant: &str, quantity: i64, shopper: u8) -> i64 {
    let cart = app.ready_cart(variant, quantity).await;
    let done = app
        .complete_from(&cart, &format!("198.51.100.{shopper}"))
        .await;
    assert_eq!(done.status, 200, "{}", done.body);
    done.body["order"]["display_id"].as_i64().unwrap()
}

/// Moves an order to `time` of the Dhaka day that was `days_ago` days before today.
async fn placed_on(app: &App, number: i64, days_ago: i32, time: &str) {
    sqlx::query(
        "UPDATE orders SET created_at =
             (((now() AT TIME ZONE 'Asia/Dhaka')::date - $2::int) + $3::time) AT TIME ZONE 'Asia/Dhaka'
         WHERE number = $1",
    )
    .bind(number)
    .bind(days_ago)
    .bind(time)
    .execute(&app.db)
    .await
    .unwrap();
}

async fn set_status(app: &App, number: i64, status: &str) {
    sqlx::query("UPDATE orders SET status = $2 WHERE number = $1")
        .bind(number)
        .bind(status)
        .execute(&app.db)
        .await
        .unwrap();
}

async fn figures(app: &App, owner: &str, query: &str) -> Value {
    let answer = app
        .get(&format!("/admin/dashboard{query}"), Some(owner))
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, None).await;
    (app, sold)
}

/// The day `back` places before the last one.
fn day(figures: &Value, back: usize) -> &Value {
    let days = figures["daily"].as_array().unwrap();
    &days[days.len() - 1 - back]
}

#[sqlx::test]
async fn a_shop_with_no_orders_shows_zeros_for_every_day(db: PgPool) {
    let (app, sold) = setup(db).await;
    let seen = figures(&app, &sold.admin, "").await;

    let today: String = sqlx::query_scalar("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(seen["today"], today.as_str());
    assert_eq!(seen["days"], 30);
    // enough days for the 26-week calendar
    assert_eq!(seen["daily"].as_array().unwrap().len(), 182);
    assert_eq!(day(&seen, 0)["date"], today.as_str());
    let nothing = json!({ "orders": 0, "sales_paisa": 0, "pieces": 0, "average_order_paisa": 0 });
    assert_eq!(seen["current"], nothing);
    assert_eq!(seen["previous"], nothing);
    assert_eq!(seen["waiting"], 0);
    assert_eq!(seen["products"], json!([]));
    assert_eq!(seen["latest"], json!([]));
    assert_eq!(
        seen["outcomes"],
        json!({ "pending": 0, "confirmed": 0, "booked": 0, "in_transit": 0, "delivered": 0,
                "returned": 0, "cancelled": 0 })
    );
}

#[sqlx::test]
async fn cancelled_and_returned_orders_are_not_sales(db: PgPool) {
    let (app, sold) = setup(db).await;
    let kept = place(&app, &sold.variant, 2, 1).await;
    let cancelled = place(&app, &sold.variant, 1, 2).await;
    let returned = place(&app, &sold.variant, 5, 3).await;
    set_status(&app, cancelled, "cancelled").await;
    set_status(&app, returned, "returned").await;

    let seen = figures(&app, &sold.admin, "").await;

    let total = 2 * 10_000 + DELIVERY;
    assert_eq!(
        seen["current"],
        json!({ "orders": 1, "sales_paisa": total, "pieces": 2, "average_order_paisa": total })
    );
    assert_eq!(day(&seen, 0)["orders"], 1);
    assert_eq!(day(&seen, 0)["sales_paisa"], total);
    assert_eq!(day(&seen, 0)["pieces"], 2);
    assert_eq!(seen["outcomes"]["pending"], 1);
    assert_eq!(seen["outcomes"]["cancelled"], 1);
    assert_eq!(seen["outcomes"]["returned"], 1);
    assert_eq!(seen["waiting"], 1);
    assert_eq!(seen["products"][0]["pieces"], 2);
    assert_eq!(seen["products"][0]["sales_paisa"], 20_000);
    // the list of latest orders shows every order, newest first
    let numbers: Vec<i64> = seen["latest"]
        .as_array()
        .unwrap()
        .iter()
        .map(|order| order["number"].as_i64().unwrap())
        .collect();
    assert_eq!(numbers, [returned, cancelled, kept]);
}

#[sqlx::test]
async fn a_day_starts_at_midnight_in_dhaka(db: PgPool) {
    let (app, sold) = setup(db).await;
    let last_night = place(&app, &sold.variant, 1, 1).await;
    let this_morning = place(&app, &sold.variant, 3, 2).await;
    // six hours apart from the UTC day: both of these are the same date in UTC
    placed_on(&app, last_night, 1, "23:59:59").await;
    placed_on(&app, this_morning, 0, "00:00:00").await;

    let seen = figures(&app, &sold.admin, "").await;

    assert_eq!(day(&seen, 0)["pieces"], 3);
    assert_eq!(day(&seen, 1)["pieces"], 1);
}

#[sqlx::test]
async fn the_range_and_the_one_before_it_are_counted_apart(db: PgPool) {
    let (app, sold) = setup(db).await;
    let first_day = place(&app, &sold.variant, 1, 1).await;
    let day_before = place(&app, &sold.variant, 2, 2).await;
    let too_old = place(&app, &sold.variant, 4, 3).await;
    placed_on(&app, first_day, 6, "00:00:00").await;
    placed_on(&app, day_before, 7, "23:59:59").await;
    placed_on(&app, too_old, 14, "23:59:59").await;

    let seen = figures(&app, &sold.admin, "?days=7").await;

    assert_eq!(seen["days"], 7);
    assert_eq!(seen["current"]["pieces"], 1);
    assert_eq!(seen["previous"]["pieces"], 2);
    assert_eq!(seen["outcomes"]["pending"], 1);
    // waiting to be confirmed is work to do, however old
    assert_eq!(seen["waiting"], 3);
    assert_eq!(seen["products"][0]["pieces"], 1);
    assert_eq!(seen["products"][0]["previous_pieces"], 2);
}

#[sqlx::test]
async fn the_average_order_is_rounded_to_the_paisa_and_best_sellers_come_first(db: PgPool) {
    let (app, sold) = setup(db).await;
    let towel = app.product_of(&sold.admin, "Towel", 10_001, None).await;
    let oil = app.product_of(&sold.admin, "Oil", 100, None).await;
    place(&app, &sold.variant, 1, 1).await;
    place(&app, &towel.variant, 1, 2).await;
    let seen = figures(&app, &sold.admin, "").await;
    // 16000 and 16001 paisa: half a paisa goes up
    assert_eq!(seen["current"]["average_order_paisa"], 16_001);

    place(&app, &oil.variant, 9, 3).await;
    let seen = figures(&app, &sold.admin, "?days=90").await;
    let titles: Vec<&str> = seen["products"]
        .as_array()
        .unwrap()
        .iter()
        .map(|product| product["title"].as_str().unwrap())
        .collect();
    // most pieces first; the same pieces, then more money first
    assert_eq!(titles, ["Oil", "Towel", "Soap"]);
    assert_eq!(seen["daily"].as_array().unwrap().len(), 182);
    let seen = figures(&app, &sold.admin, "?days=364").await;
    assert_eq!(seen["daily"].as_array().unwrap().len(), 728);
}

#[sqlx::test]
async fn only_the_owner_sees_the_figures(db: PgPool) {
    let (app, sold) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    let nobody = app.get("/admin/dashboard", None).await;
    assert_eq!(nobody.status, 401, "{}", nobody.body);
    let cashier = app.get("/admin/dashboard", Some(&cashier)).await;
    assert_eq!(cashier.status, 403, "{}", cashier.body);

    for query in ["?days=5", "?days=0", "?days=month", "?days=100000"] {
        let refused = app
            .send(
                Method::GET,
                &format!("/admin/dashboard{query}"),
                Some(&sold.admin),
                None,
            )
            .await;
        assert_eq!(refused.status, 400, "{query}: {}", refused.body);
    }
}

async fn spend(app: &App, owner: &str, day: &str, paisa: i64, key: u8) {
    let saved = app
        .post(
            "/admin/expenses",
            Some(owner),
            json!({ "spent_on": day, "category": "rent", "amount_paisa": paisa,
                    "key": format!("00000000-0000-4000-8000-0000000000{key:02}") }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
}

#[sqlx::test]
async fn profit_and_costs_follow_the_range_that_is_asked_for(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let costed = app.product_of(&owner, "Soap", 10_000, None).await;
    let uncosted = app.product_of(&owner, "Oil", 5_000, None).await;
    sqlx::query("UPDATE variants SET cost_paisa = 6000 WHERE price_paisa = 10000")
        .execute(&app.db)
        .await
        .unwrap();
    place(&app, &costed.variant, 2, 1).await;
    place(&app, &uncosted.variant, 1, 2).await;
    let older = place(&app, &costed.variant, 1, 3).await;
    let gone = place(&app, &costed.variant, 9, 4).await;
    placed_on(&app, older, 10, "12:00:00").await;
    set_status(&app, gone, "cancelled").await;
    // the cost saved on the order wins over what the product costs now
    sqlx::query("UPDATE variants SET cost_paisa = 9000 WHERE price_paisa = 10000")
        .execute(&app.db)
        .await
        .unwrap();
    let (today, ten_days_ago): (String, String) = sqlx::query_as(
        "SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text, ((now() AT TIME ZONE 'Asia/Dhaka')::date - 10)::text",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    spend(&app, &owner, &today, 1_000, 1).await;
    spend(&app, &owner, &ten_days_ago, 500_000, 2).await;

    let week = figures(&app, &owner, "?days=7").await;

    // today: 2 × ৳100 sold, cost 2 × ৳60; the oil has no cost and is left out
    assert_eq!(week["profit"]["today"]["sales_paisa"], 20_000);
    assert_eq!(week["profit"]["today"]["cost_paisa"], 12_000);
    assert_eq!(week["profit"]["today"]["profit_paisa"], 8_000);
    assert_eq!(week["profit"]["today"]["unknown_pieces"], 1);
    assert_eq!(week["profit"]["today"]["unknown_sales_paisa"], 5_000);
    // seven days leave out what happened ten days ago
    assert_eq!(week["profit"]["range"]["profit_paisa"], 8_000);
    assert_eq!(week["profit"]["expenses_paisa"], 1_000);
    assert_eq!(week["profit"]["written_off_paisa"], 0);
    assert_eq!(week["profit"]["net_paisa"], 7_000);

    let month = figures(&app, &owner, "?days=30").await;
    assert_eq!(month["profit"]["range"]["profit_paisa"], 12_000);
    assert_eq!(month["profit"]["expenses_paisa"], 501_000);
    assert_eq!(month["profit"]["net_paisa"], -489_000);
}

#[sqlx::test]
async fn counter_sales_count_in_sales_and_profit_less_what_came_back(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&owner, "Soap", 10_000, Some(10)).await;
    sqlx::query("UPDATE variants SET cost_paisa = 6000")
        .execute(&app.db)
        .await
        .unwrap();
    place(&app, &soap.variant, 2, 1).await;
    let variant: String = sqlx::query_scalar("SELECT id::text FROM variants LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let sold = app
        .post(
            "/admin/counter/sales",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 3 }],
                    "payment": "cash", "discount_paisa": 1_000 }),
        )
        .await;
    assert_eq!(sold.status, 200, "{}", sold.body);
    let back = app
        .post(
            "/admin/counter/returns",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "sale_id": sold.body["sale"]["id"], "refund_by": "cash",
                    "items": [{ "item_id": sold.body["sale"]["items"][0]["id"], "quantity": 1 }] }),
        )
        .await;
    assert_eq!(back.status, 200, "{}", back.body);
    assert_eq!(back.body["refunded_paisa"], 9_667);

    let seen = figures(&app, &owner, "").await;

    // the website order (৳200 + delivery) and the counter sale (৳290, ৳96.67 of it given back)
    assert_eq!(seen["current"]["orders"], 2);
    assert_eq!(
        seen["current"]["sales_paisa"],
        20_000 + DELIVERY + 29_000 - 9_667
    );
    assert_eq!(seen["current"]["pieces"], 4);
    assert_eq!(day(&seen, 0)["pieces"], 4);
    assert_eq!(seen["products"][0]["pieces"], 4);
    // profit: ৳200 − ৳120 on the website; ৳193.33 − ৳120 at the counter
    assert_eq!(seen["profit"]["today"]["sales_paisa"], 20_000 + 19_333);
    assert_eq!(seen["profit"]["today"]["cost_paisa"], 24_000);
    assert_eq!(seen["profit"]["today"]["profit_paisa"], 15_333);
}

async fn read(app: &App, owner: &str, path: &str) -> Value {
    let answer = app.get(path, Some(owner)).await;
    assert_eq!(answer.status, 200, "{path}: {}", answer.body);
    answer.body
}

/// The admin's id of the only variant.
async fn variant_id(app: &App) -> String {
    sqlx::query_scalar("SELECT id::text FROM variants LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn ok(answer: common::Answer) -> Value {
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

#[sqlx::test]
async fn needs_you_now_counts_what_waits_on_each_page(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = app
        .product_of(&owner, "Sample soap", 10_000, Some(50))
        .await;
    let variant = variant_id(&app).await;

    let empty = figures(&app, &owner, "").await;
    assert_eq!(
        empty["needs"],
        json!({ "to_confirm": 0, "to_ship": 0, "support_overdue": 0, "reviews_waiting": 0, "to_remind": 0,
                "supplier_dues_paisa": 0, "suppliers_owed": 0, "counter_dues_paisa": 0, "customers_owing": 0,
                "with_couriers_paisa": 0, "with_couriers_orders": 0 })
    );

    // orders: two to confirm, one to ship, one already with the courier
    place(&app, &soap.variant, 1, 1).await;
    place(&app, &soap.variant, 1, 2).await;
    let to_ship = place(&app, &soap.variant, 1, 3).await;
    let on_way = place(&app, &soap.variant, 1, 4).await;
    set_status(&app, to_ship, "confirmed").await;
    set_status(&app, on_way, "in_transit").await;

    // support: two open messages, one of them past the promised time
    for text in ["Where is my parcel?", "Can I change the colour?"] {
        let sent = app
            .store_post(
                "/store/support-tickets",
                json!({ "name": "Sample Buyer", "phone": "+67571234567", "email": "", "order_number": "",
                        "topic": "delivery", "message": text }),
            )
            .await;
        ok(sent).await;
    }
    sqlx::query(
        "UPDATE support_tickets SET due_at = now() - interval '1 hour'
         WHERE id = (SELECT id FROM support_tickets ORDER BY created_at LIMIT 1)",
    )
    .execute(&app.db)
    .await
    .unwrap();

    // one review waiting for approval
    ok(app
        .store_post(
            "/store/reviews",
            json!({ "product_id": format!("prod_{}", soap.product.replace('-', "")), "name": "Sample Buyer",
                    "phone": "+67571234567", "rating": 5, "title": "", "body": "Lathers well." }),
        )
        .await)
    .await;

    // a supplier still owed ৳300 of ৳500, another paid in full
    for (supplier, paid) in [("Sample Traders", 20_000), ("Paid Supplier", 50_000)] {
        ok(app
            .post(
                "/admin/purchases",
                Some(&owner),
                json!({ "supplier": supplier, "bought_on": "2026-11-01", "paid_paisa": paid, "key": uuid::Uuid::now_v7(),
                        "items": [{ "variant_id": variant, "quantity": 5, "cost_paisa": 10_000 }] }),
            )
            .await)
        .await;
    }

    // two counter customers bought on credit, one paid part of it back
    for phone in ["+67572111111", "+67572222222"] {
        ok(app
            .post(
                "/admin/counter/sales",
                Some(&owner),
                json!({ "key": uuid::Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 1 }],
                        "payment": "due", "phone": phone }),
            )
            .await)
        .await;
    }
    ok(app
        .post(
            "/admin/counter/dues",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "phone": "+67572111111", "amount_paisa": 4_000, "method": "cash" }),
        )
        .await)
    .await;

    // a customer whose soap runs out in three days
    ok(app
        .post(
            "/admin/reminders/lasts",
            Some(&owner),
            json!({ "product_id": soap.product, "days": 30 }),
        )
        .await)
    .await;
    let delivered = place(&app, &soap.variant, 1, 5).await;
    // another customer: the orders above are newer buys of the same soap by the first one
    sqlx::query(
        "UPDATE orders SET status = 'delivered', sms_ok = true, created_at = now() - interval '29 days', phone = '+67579999999',
                delivered_at = now() - interval '27 days'
         WHERE number = $1",
    )
    .bind(delivered)
    .execute(&app.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO order_events (id, order_id, from_status, to_status, actor, created_at)
         SELECT gen_random_uuid(), id, 'in_transit', 'delivered', 'courier', now() - interval '27 days'
         FROM orders WHERE number = $1",
    )
    .bind(delivered)
    .execute(&app.db)
    .await
    .unwrap();

    let seen = figures(&app, &owner, "").await;
    assert_eq!(
        seen["needs"],
        json!({ "to_confirm": 2, "to_ship": 1, "support_overdue": 1, "reviews_waiting": 1, "to_remind": 1,
                "supplier_dues_paisa": 30_000, "suppliers_owed": 1, "counter_dues_paisa": 16_000,
                "customers_owing": 2, "with_couriers_paisa": 0, "with_couriers_orders": 0 })
    );
    assert_eq!(seen["waiting"], 2);

    // each figure is the one its own page shows
    let orders = read(&app, &owner, "/admin/orders").await;
    assert_eq!(orders["counts"]["pending"], seen["needs"]["to_confirm"]);
    assert_eq!(orders["counts"]["confirmed"], seen["needs"]["to_ship"]);
    let support = read(&app, &owner, "/admin/support-tickets").await;
    assert_eq!(
        support["counts"]["overdue"],
        seen["needs"]["support_overdue"]
    );
    let reviews = read(&app, &owner, "/admin/reviews").await;
    assert_eq!(
        reviews["counts"]["pending"],
        seen["needs"]["reviews_waiting"]
    );
    let reminders = read(&app, &owner, "/admin/reminders").await;
    assert_eq!(reminders["counts"]["now"], seen["needs"]["to_remind"]);
    let purchases = read(&app, &owner, "/admin/purchases").await;
    assert_eq!(
        purchases["owed_paisa"],
        seen["needs"]["supplier_dues_paisa"]
    );
    let dues = read(&app, &owner, "/admin/counter/dues").await;
    assert_eq!(dues["total_paisa"], seen["needs"]["counter_dues_paisa"]);
}

#[sqlx::test]
async fn cash_collected_counts_deliveries_on_the_dhaka_day_they_were_paid(db: PgPool) {
    let (app, sold) = setup(db).await;
    let today = place(&app, &sold.variant, 1, 1).await;
    let week_edge = place(&app, &sold.variant, 2, 2).await;
    let too_old = place(&app, &sold.variant, 3, 3).await;
    let not_yet = place(&app, &sold.variant, 4, 4).await;
    for (number, days_ago, time) in [
        (today, 0, "00:00:00"),
        (week_edge, 6, "00:00:00"),
        (too_old, 7, "23:59:59"),
    ] {
        sqlx::query(
            "UPDATE orders SET status = 'delivered',
                 delivered_at = (((now() AT TIME ZONE 'Asia/Dhaka')::date - $2::int) + $3::time) AT TIME ZONE 'Asia/Dhaka'
             WHERE number = $1",
        )
        .bind(number)
        .bind(days_ago)
        .bind(time)
        .execute(&app.db)
        .await
        .unwrap();
    }
    set_status(&app, not_yet, "in_transit").await;

    let week = figures(&app, &sold.admin, "?days=7").await;
    // ৳100 + delivery, and ৳200 + delivery; the one paid eight Dhaka days ago is outside the week
    assert_eq!(
        week["collected"],
        json!({ "orders": 2, "paisa": 10_000 + DELIVERY + 20_000 + DELIVERY })
    );
    let month = figures(&app, &sold.admin, "?days=30").await;
    assert_eq!(month["collected"]["orders"], 3);
    assert_eq!(month["collected"]["paisa"], 60_000 + 3 * DELIVERY);
}

#[sqlx::test]
async fn the_drawer_holds_what_the_till_says(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    app.product_of(&owner, "Sample soap", 10_050, Some(10))
        .await;
    let variant = variant_id(&app).await;

    let empty = figures(&app, &owner, "").await;
    assert_eq!(empty["drawer"], json!({ "paisa": 0, "since": null }));

    // ৳100.50 in cash, and a credit sale that puts nothing in the drawer
    for (payment, phone) in [("cash", None), ("due", Some("+67572111111"))] {
        ok(app
            .post(
                "/admin/counter/sales",
                Some(&owner),
                json!({ "key": uuid::Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 1 }],
                        "payment": payment, "phone": phone }),
            )
            .await)
        .await;
    }
    let seen = figures(&app, &owner, "").await;
    let till = read(&app, &owner, "/admin/counter/closing").await;
    // whole taka, half a taka up, as the till counts it
    assert_eq!(seen["drawer"]["paisa"], 10_100);
    assert_eq!(seen["drawer"]["paisa"], till["expected_paisa"]);
    assert_eq!(seen["drawer"]["since"], Value::Null);
}

#[sqlx::test]
async fn each_day_splits_its_sales_between_the_website_and_the_counter(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = app
        .product_of(&owner, "Sample soap", 10_000, Some(20))
        .await;
    let variant = variant_id(&app).await;
    let yesterday = place(&app, &soap.variant, 1, 1).await;
    placed_on(&app, yesterday, 1, "12:00:00").await;
    place(&app, &soap.variant, 2, 2).await;
    ok(app
        .post(
            "/admin/counter/sales",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 3 }],
                    "payment": "cash" }),
        )
        .await)
    .await;

    let seen = figures(&app, &owner, "").await;
    let today = day(&seen, 0);
    assert_eq!(today["website_paisa"], 20_000 + DELIVERY);
    assert_eq!(today["counter_paisa"], 30_000);
    assert_eq!(today["sales_paisa"], 20_000 + DELIVERY + 30_000);
    let before = day(&seen, 1);
    assert_eq!(before["website_paisa"], 10_000 + DELIVERY);
    assert_eq!(before["counter_paisa"], 0);
    // every day's two parts make its total
    for one in seen["daily"].as_array().unwrap() {
        assert_eq!(
            one["website_paisa"].as_i64().unwrap() + one["counter_paisa"].as_i64().unwrap(),
            one["sales_paisa"].as_i64().unwrap()
        );
    }
}

#[sqlx::test]
async fn refunds_today_are_the_money_handed_back_at_the_till(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    app.product_of(&owner, "Sample soap", 10_000, Some(20))
        .await;
    let variant = variant_id(&app).await;
    assert_eq!(figures(&app, &owner, "").await["refunds_today_paisa"], 0);

    // one sold for cash, one on credit; a piece of each comes back
    let mut sales = Vec::new();
    for (payment, phone) in [("cash", None), ("due", Some("+67572111111"))] {
        sales.push(
            ok(app
                .post(
                    "/admin/counter/sales",
                    Some(&owner),
                    json!({ "key": uuid::Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 2 }],
                            "payment": payment, "phone": phone }),
                )
                .await)
            .await,
        );
    }
    for (sale, refund_by) in sales.iter().zip(["cash", "due"]) {
        ok(app
            .post(
                "/admin/counter/returns",
                Some(&owner),
                json!({ "key": uuid::Uuid::now_v7(), "sale_id": sale["sale"]["id"], "refund_by": refund_by,
                        "items": [{ "item_id": sale["sale"]["items"][0]["id"], "quantity": 1 }] }),
            )
            .await)
        .await;
    }
    // taken off what was owed is not money handed back; yesterday's refunds are not today's
    let seen = figures(&app, &owner, "").await;
    assert_eq!(seen["refunds_today_paisa"], 10_000);
    sqlx::query("UPDATE counter_returns SET created_at = now() - interval '1 day'")
        .execute(&app.db)
        .await
        .unwrap();
    assert_eq!(figures(&app, &owner, "").await["refunds_today_paisa"], 0);
}

/// Marks an order delivered by a courier (`Some`) or by the shop's own hand (`None`).
async fn delivered_by(app: &App, number: i64, courier: Option<&str>) -> String {
    let id: uuid::Uuid = sqlx::query_scalar(
        "UPDATE orders SET status = 'delivered', delivered_at = now() WHERE number = $1 RETURNING id",
    )
    .bind(number)
    .fetch_one(&app.db)
    .await
    .unwrap();
    let (name, state, consignment) = match courier {
        Some(name) => (name, "booked", Some(format!("C{number}"))),
        None => ("manual", "by_hand", None),
    };
    sqlx::query(
        "INSERT INTO shipments (id, order_id, courier, state, consignment_id, booked_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, now())",
    )
    .bind(id)
    .bind(name)
    .bind(state)
    .bind(consignment)
    .execute(&app.db)
    .await
    .unwrap();
    id.to_string()
}

#[sqlx::test]
async fn money_with_couriers_is_delivered_cash_the_courier_has_not_paid_yet(db: PgPool) {
    let (app, sold) = setup(db).await;
    let owner = sold.admin.clone();
    let first = place(&app, &sold.variant, 1, 1).await;
    let second = place(&app, &sold.variant, 2, 2).await;
    let by_hand = place(&app, &sold.variant, 3, 3).await;
    let on_way = place(&app, &sold.variant, 4, 4).await;
    let first = delivered_by(&app, first, Some("steadfast")).await;
    let second = delivered_by(&app, second, Some("pathao")).await;
    // the shop's own rider brought the cash back: nothing is with a courier
    delivered_by(&app, by_hand, None).await;
    // still on the way: the courier has not collected anything yet
    set_status(&app, on_way, "in_transit").await;

    let seen = figures(&app, &owner, "").await;
    assert_eq!(seen["needs"]["with_couriers_orders"], 2);
    assert_eq!(seen["needs"]["with_couriers_paisa"], 30_000 + 2 * DELIVERY);
    let list = read(&app, &owner, "/admin/courier-money").await;
    assert_eq!(list["paisa"], seen["needs"]["with_couriers_paisa"]);
    let couriers: Vec<&str> = list["orders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["courier"].as_str().unwrap())
        .collect();
    assert_eq!(couriers.len(), 2);
    assert!(couriers.contains(&"steadfast") && couriers.contains(&"pathao"));

    // the courier pays for the first one
    let key = uuid::Uuid::now_v7();
    let got = ok(app
        .post(
            "/admin/courier-money",
            Some(&owner),
            json!({ "key": key, "order_ids": [first] }),
        )
        .await)
    .await;
    assert_eq!(
        got,
        json!({ "new": true, "orders": 1, "paisa": 10_000 + DELIVERY })
    );
    // pressed again after a lost connection: the same answer, nothing counted twice
    let again = ok(app
        .post(
            "/admin/courier-money",
            Some(&owner),
            json!({ "key": key, "order_ids": [first] }),
        )
        .await)
    .await;
    assert_eq!(
        again,
        json!({ "new": false, "orders": 1, "paisa": 10_000 + DELIVERY })
    );
    let after = figures(&app, &owner, "").await;
    assert_eq!(after["needs"]["with_couriers_orders"], 1);
    assert_eq!(after["needs"]["with_couriers_paisa"], 20_000 + DELIVERY);

    // an order already paid for, or one not with a courier, is refused
    let paid_again = app
        .post(
            "/admin/courier-money",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "order_ids": [first] }),
        )
        .await;
    assert_eq!(paid_again.status, 409, "{}", paid_again.body);
    let empty = app
        .post(
            "/admin/courier-money",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "order_ids": [] }),
        )
        .await;
    assert_eq!(empty.status, 400, "{}", empty.body);

    // two people mark the second one at the same moment: it is counted once
    let (a, b) = tokio::join!(
        app.post(
            "/admin/courier-money",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "order_ids": [second] }),
        ),
        app.post(
            "/admin/courier-money",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "order_ids": [second] }),
        ),
    );
    let mut statuses = [a.status, b.status];
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 409], "{} / {}", a.body, b.body);
    let payouts: i64 = sqlx::query_scalar("SELECT count(*) FROM courier_payouts")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(payouts, 2);
    let last = figures(&app, &owner, "").await;
    assert_eq!(last["needs"]["with_couriers_orders"], 0);
    // written in History
    let history: i64 =
        sqlx::query_scalar("SELECT count(*) FROM activity WHERE kind = 'courier.paid'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(history, 2);

    // only the owner
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(
        app.get("/admin/courier-money", Some(&cashier)).await.status,
        403
    );
}

#[sqlx::test]
async fn not_selling_lists_stocked_products_with_no_sale_in_30_days(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let selling = app
        .product_of(&owner, "Selling soap", 10_000, Some(5))
        .await;
    let idle = app.product_of(&owner, "Idle lamp", 50_000, Some(4)).await;
    let empty = app.product_of(&owner, "Empty jar", 10_000, Some(0)).await;
    let fresh = app.product_of(&owner, "New cup", 10_000, Some(3)).await;
    let old_sale = app.product_of(&owner, "Old seller", 10_000, Some(6)).await;
    sqlx::query("UPDATE variants SET cost_paisa = 30000 WHERE product_id = $1::uuid")
        .bind(&idle.product)
        .execute(&app.db)
        .await
        .unwrap();
    // every product but the new cup was added long ago
    sqlx::query("UPDATE products SET created_at = now() - interval '90 days' WHERE id <> $1::uuid")
        .bind(&fresh.product)
        .execute(&app.db)
        .await
        .unwrap();
    place(&app, &selling.variant, 1, 1).await;
    let long_ago = place(&app, &old_sale.variant, 1, 2).await;
    placed_on(&app, long_ago, 31, "12:00:00").await;
    let _ = empty;

    let seen = figures(&app, &owner, "").await;
    let titles: Vec<&str> = seen["not_selling"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["title"].as_str().unwrap())
        .collect();
    // the most money tied up first; a product with no cost price after those with one
    assert_eq!(titles, ["Idle lamp", "Old seller"]);
    assert_eq!(seen["not_selling"]["count"], 2);
    assert_eq!(seen["not_selling"]["items"][0]["pieces"], 4);
    assert_eq!(seen["not_selling"]["items"][0]["value_paisa"], 120_000);
    assert_eq!(seen["not_selling"]["items"][1]["value_paisa"], Value::Null);
    // it does not follow the range: always the last 30 days
    let week = figures(&app, &owner, "?days=7").await;
    assert_eq!(week["not_selling"], seen["not_selling"]);
}
