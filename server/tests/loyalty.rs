//! Loyalty points (spec/06 3.5 and L1-L11, spec/08 §2.14): a delivered order earns points for its phone number, once;
//! the owner sets the rules, adjusts a balance by hand and turns a balance into a one-use voucher code; the code takes
//! its value off one order, and points are never spent twice, even when two presses or two orders come at once.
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

/// The phone of `common::address()`, as it is stored.
const PHONE: &str = "01712345678";

fn rules(on: bool) -> Value {
    json!({ "on": on, "earn_per_taka": 100, "point_taka": 1, "min_redeem": 500, "since": null })
}

async fn set_rules(app: &App, admin: &str, body: Value) -> Answer {
    app.post("/admin/loyalty", Some(admin), body).await
}

async fn page(app: &App, admin: &str) -> Value {
    let read = app.get("/admin/loyalty", Some(admin)).await;
    assert_eq!(read.status, 200, "{}", read.body);
    read.body
}

async fn adjust(app: &App, admin: &str, phone: &str, points: i64, key: Uuid) -> Answer {
    app.post(
        "/admin/loyalty/adjust",
        Some(admin),
        json!({ "phone": phone, "points": points, "note": "Opening balance", "key": key }),
    )
    .await
}

async fn redeem(app: &App, admin: &str, phone: &str, key: Uuid) -> Answer {
    app.post(
        "/admin/loyalty/redeem",
        Some(admin),
        json!({ "phone": phone, "key": key }),
    )
    .await
}

async fn balance(app: &App) -> i64 {
    sqlx::query_scalar("SELECT COALESCE((SELECT points FROM loyalty_balances WHERE phone = $1), 0)")
        .bind(PHONE)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

/// An order of `quantity` × the product, placed from the made-up address, marked delivered as a courier would.
async fn delivered(app: &App, variant: &str, quantity: i64) -> Uuid {
    let cart = app.ready_cart(variant, quantity).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let id: Uuid = sqlx::query_scalar("SELECT completed_order_id FROM carts WHERE id = (SELECT cart_id FROM orders ORDER BY created_at DESC LIMIT 1)")
        .fetch_one(&app.db)
        .await
        .unwrap();
    sqlx::query("UPDATE orders SET status = 'delivered' WHERE id = $1")
        .bind(id)
        .execute(&app.db)
        .await
        .unwrap();
    id
}

async fn apply(app: &App, cart: &str, code: &str) -> Answer {
    app.store_post(
        &format!("/store/carts/{cart}"),
        json!({ "promo_codes": [code] }),
    )
    .await
}

#[sqlx::test]
async fn a_delivered_order_earns_points_once(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 51_000, None).await;
    let admin = lamp.admin.clone();
    // off by default: a delivered order earns nothing
    assert_eq!(page(&app, &admin).await["settings"]["on"], false);
    let first = delivered(&app, &lamp.variant, 10).await;
    assert_eq!(
        geekcommerce::db::loyalty::award_missing(&app.db)
            .await
            .unwrap(),
        0
    );
    assert_eq!(balance(&app).await, 0);

    assert_eq!(set_rules(&app, &admin, rules(true)).await.status, 200);
    // ৳5,100 of products earns 51 points; the ৳60 delivery does not count (spec/06 8.12)
    assert_eq!(
        geekcommerce::db::loyalty::award_missing(&app.db)
            .await
            .unwrap(),
        1
    );
    assert_eq!(balance(&app).await, 51);
    // again, and from two places at once: still once
    let (a, b) = tokio::join!(
        geekcommerce::db::loyalty::award_missing(&app.db),
        geekcommerce::db::loyalty::award_missing(&app.db)
    );
    assert_eq!(a.unwrap() + b.unwrap(), 0);
    let mut transaction = app.db.begin().await.unwrap();
    assert_eq!(
        geekcommerce::db::loyalty::award(&mut transaction, first)
            .await
            .unwrap(),
        None
    );
    transaction.commit().await.unwrap();
    assert_eq!(balance(&app).await, 51);

    // an order not yet delivered, or cancelled, earns nothing
    let cart = app.ready_cart(&lamp.variant, 1).await;
    app.complete(&cart).await;
    sqlx::query("UPDATE orders SET status = 'cancelled' WHERE id <> $1")
        .bind(first)
        .execute(&app.db)
        .await
        .unwrap();
    assert_eq!(
        geekcommerce::db::loyalty::award_missing(&app.db)
            .await
            .unwrap(),
        0
    );

    let shown = page(&app, &admin).await;
    assert_eq!(shown["summary"]["customers"], 1);
    assert_eq!(shown["summary"]["points"], 51);
    // under the 500-point minimum: worth nothing yet
    assert_eq!(shown["summary"]["value_paisa"], 0);
    assert_eq!(shown["customers"][0]["phone"], PHONE);
    assert_eq!(shown["customers"][0]["name"], "Sample Buyer");
    assert_eq!(shown["customers"][0]["value_paisa"], Value::Null);
    assert_eq!(shown["recent"][0]["kind"], "earn");
    assert_eq!(shown["recent"][0]["spend_paisa"], 510_000);
    assert!(shown["recent"][0]["order_number"].is_i64());

    let history = app
        .get("/admin/loyalty/customers/+8801712345678", Some(&admin))
        .await;
    assert_eq!(history.status, 200, "{}", history.body);
    assert_eq!(history.body["points"], 51);
    assert_eq!(history.body["entries"].as_array().unwrap().len(), 1);
}

#[sqlx::test]
async fn orders_before_the_start_day_earn_nothing(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 51_000, None).await;
    delivered(&app, &lamp.variant, 1).await;
    let mut later = rules(true);
    later["since"] = json!("2099-01-01");
    assert_eq!(set_rules(&app, &lamp.admin, later).await.status, 200);
    assert_eq!(
        geekcommerce::db::loyalty::award_missing(&app.db)
            .await
            .unwrap(),
        0
    );
    let mut earlier = rules(true);
    earlier["since"] = json!("2020-01-01");
    set_rules(&app, &lamp.admin, earlier).await;
    assert_eq!(
        geekcommerce::db::loyalty::award_missing(&app.db)
            .await
            .unwrap(),
        1
    );
    assert_eq!(balance(&app).await, 5);
}

#[sqlx::test]
async fn the_rules_are_checked_and_saved_with_history(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let saved = set_rules(
        &app,
        &admin,
        json!({ "on": true, "earn_per_taka": 50, "point_taka": 2, "min_redeem": 100, "since": "2026-12-01" }),
    )
    .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(saved.body["changed"], true);
    assert_eq!(saved.body["settings"]["earn_per_taka"], 50);
    assert_eq!(saved.body["settings"]["since"], "2026-12-01");
    let same = set_rules(
        &app,
        &admin,
        json!({ "on": true, "earn_per_taka": 50, "point_taka": 2, "min_redeem": 100, "since": "2026-12-01" }),
    )
    .await;
    assert_eq!(same.body["changed"], false);
    for bad in [
        json!({ "on": true, "earn_per_taka": 0, "point_taka": 1, "min_redeem": 0 }),
        json!({ "on": true, "earn_per_taka": 1, "point_taka": 1_001, "min_redeem": 0 }),
        json!({ "on": true, "earn_per_taka": 1, "point_taka": 1, "min_redeem": -1 }),
        json!({ "on": true, "earn_per_taka": 1, "point_taka": 1, "min_redeem": 0, "since": "soon" }),
    ] {
        assert_eq!(
            set_rules(&app, &admin, bad.clone()).await.status,
            400,
            "{bad}"
        );
    }
    let lines: Vec<(String, String)> =
        sqlx::query_as("SELECT kind, detail FROM activity WHERE kind LIKE 'loyalty.%'")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(lines.len(), 1);
    assert!(lines[0].0 == "loyalty.settings", "{lines:?}");
    assert!(
        lines[0].1.ends_with(
            "On · ৳50 = 1 point · 1 point = ৳2 · from 100 points · orders from 2026-12-01"
        ),
        "{lines:?}"
    );

    // switched on without a start day: from today, so past orders do not all earn at once
    let today: String =
        sqlx::query_scalar("SELECT ((now() AT TIME ZONE 'Asia/Dhaka')::date)::text")
            .fetch_one(&app.db)
            .await
            .unwrap();
    let from_today = set_rules(&app, &admin, rules(true)).await;
    assert_eq!(from_today.body["settings"]["since"], today.as_str());
    let off = set_rules(&app, &admin, rules(false)).await;
    assert_eq!(off.body["settings"]["since"], Value::Null);

    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(app.get("/admin/loyalty", Some(&cashier)).await.status, 403);
}

#[sqlx::test]
async fn the_owner_gives_and_takes_points_but_never_below_zero(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let key = Uuid::now_v7();
    let given = adjust(&app, &admin, "+88 01712-345678", 120, key).await;
    assert_eq!(given.status, 200, "{}", given.body);
    assert_eq!(given.body["balance"], 120);
    assert_eq!(given.body["created"], true);
    // the same press again
    let again = adjust(&app, &admin, PHONE, 120, key).await;
    assert_eq!(again.body["created"], false);
    assert_eq!(balance(&app).await, 120);

    let too_much = adjust(&app, &admin, PHONE, -121, Uuid::now_v7()).await;
    assert_eq!(
        (too_much.status, too_much.message()),
        (
            400,
            "This number has 120 points, so at most 120 can be taken off"
        )
    );
    let taken = adjust(&app, &admin, PHONE, -20, Uuid::now_v7()).await;
    assert_eq!(taken.body["balance"], 100);
    assert_eq!(
        adjust(&app, &admin, PHONE, 0, Uuid::now_v7())
            .await
            .message(),
        "Say how many points to add or take off"
    );
    assert_eq!(
        adjust(&app, &admin, "12345", 5, Uuid::now_v7())
            .await
            .message(),
        "Enter a valid mobile number (01XXXXXXXXX)"
    );
    let entries: i64 = sqlx::query_scalar("SELECT count(*) FROM loyalty_entries")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(entries, 2);
    let history: i64 =
        sqlx::query_scalar("SELECT count(*) FROM activity WHERE kind = 'loyalty.adjust'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(history, 2);
}

#[sqlx::test]
async fn takings_at_the_same_moment_never_go_below_zero(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    adjust(&app, &admin, PHONE, 100, Uuid::now_v7()).await;
    let (a, b) = tokio::join!(
        adjust(&app, &admin, PHONE, -70, Uuid::now_v7()),
        adjust(&app, &admin, PHONE, -70, Uuid::now_v7())
    );
    let mut statuses = [a.status, b.status];
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400], "{} {}", a.body, b.body);
    assert_eq!(balance(&app).await, 30);
}

#[sqlx::test]
async fn a_balance_becomes_a_voucher_that_takes_its_value_off_one_order(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 100_000, None).await;
    let admin = lamp.admin.clone();
    set_rules(&app, &admin, rules(true)).await;
    adjust(&app, &admin, PHONE, 499, Uuid::now_v7()).await;
    let under = redeem(&app, &admin, PHONE, Uuid::now_v7()).await;
    assert_eq!(
        (under.status, under.message()),
        (
            400,
            "A balance reaches the voucher at 500 points; this number has 499"
        )
    );
    adjust(&app, &admin, PHONE, 101, Uuid::now_v7()).await;

    let key = Uuid::now_v7();
    let made = redeem(&app, &admin, PHONE, key).await;
    assert_eq!(made.status, 200, "{}", made.body);
    let code = made.body["code"].as_str().unwrap().to_owned();
    assert!(code.starts_with("KCL-") && code.len() == 10, "{code}");
    assert_eq!(made.body["points"], 600);
    assert_eq!(made.body["value_paisa"], 60_000);
    assert_eq!(balance(&app).await, 0);
    // the same press again: the same voucher, no more points taken
    let again = redeem(&app, &admin, PHONE, key).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["code"], code.as_str());
    assert_eq!(again.body["created"], false);
    // vouchers are not among the owner's discount codes
    let codes = app.get("/admin/discounts", Some(&admin)).await;
    assert_eq!(codes.body["discounts"], json!([]));

    // the customer types it at checkout: ৳600 off a ৳1,000 lamp
    let cart = app.ready_cart(&lamp.variant, 1).await;
    let applied = apply(&app, &cart, &code).await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    assert_eq!(applied.body["cart"]["discount_total"], 600);
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["discount_total"], 600);
    assert_eq!(placed.body["order"]["total"], 460);

    // used once: refused on another bag
    let other = app.ready_cart(&lamp.variant, 1).await;
    let refused = apply(&app, &other, &code).await;
    assert_eq!(refused.status, 400, "{}", refused.body);

    let history = app
        .get(&format!("/admin/loyalty/customers/{PHONE}"), Some(&admin))
        .await;
    let entries = history.body["entries"].as_array().unwrap();
    assert_eq!(entries[0]["kind"], "redeem");
    assert_eq!(entries[0]["code"], code.as_str());
    assert_eq!(entries[0]["code_used"], true);
    assert_eq!(entries[0]["points"], -600);
    let lines: i64 =
        sqlx::query_scalar("SELECT count(*) FROM activity WHERE kind = 'loyalty.redeem'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(lines, 1);
}

#[sqlx::test]
async fn two_redeems_at_the_same_moment_spend_the_points_once(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    set_rules(&app, &admin, rules(true)).await;
    adjust(&app, &admin, PHONE, 800, Uuid::now_v7()).await;
    let (a, b) = tokio::join!(
        redeem(&app, &admin, PHONE, Uuid::now_v7()),
        redeem(&app, &admin, PHONE, Uuid::now_v7())
    );
    let mut statuses = [a.status, b.status];
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400], "{} {}", a.body, b.body);
    let vouchers: i64 =
        sqlx::query_scalar("SELECT count(*) FROM discount_codes WHERE loyalty_phone IS NOT NULL")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(vouchers, 1);
    assert_eq!(balance(&app).await, 0);

    // the same press twice at once: one voucher, given to both
    adjust(&app, &admin, PHONE, 500, Uuid::now_v7()).await;
    let key = Uuid::now_v7();
    let (c, d) = tokio::join!(
        redeem(&app, &admin, PHONE, key),
        redeem(&app, &admin, PHONE, key)
    );
    assert_eq!((c.status, d.status), (200, 200), "{} {}", c.body, d.body);
    assert_eq!(c.body["code"], d.body["code"]);
    assert_eq!(balance(&app).await, 0);
}

#[sqlx::test]
async fn two_orders_at_the_same_moment_use_a_voucher_once(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 100_000, None).await;
    let admin = lamp.admin.clone();
    set_rules(&app, &admin, rules(true)).await;
    adjust(&app, &admin, PHONE, 500, Uuid::now_v7()).await;
    let code = redeem(&app, &admin, PHONE, Uuid::now_v7()).await.body["code"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut carts = Vec::new();
    for _ in 0..6 {
        let cart = app.ready_cart(&lamp.variant, 1).await;
        assert_eq!(apply(&app, &cart, &code).await.status, 200);
        carts.push(cart);
    }
    let mut running = tokio::task::JoinSet::new();
    for (n, cart) in carts.iter().enumerate() {
        let client = App::external(app.address.clone(), app.db.clone());
        let cart = cart.clone();
        running.spawn(async move {
            client
                .complete_from(&cart, &format!("198.51.100.{}", n + 10))
                .await
        });
    }
    let answers = running.join_all().await;
    let mut given = 0;
    for answer in &answers {
        match answer.status {
            200 => {
                assert_eq!(answer.body["order"]["discount_total"], 500);
                given += 1;
            }
            400 => assert_eq!(
                answer.message(),
                format!(
                    "The promotion code {code} is invalid now; the total of your bag has changed"
                )
            ),
            _ => panic!("{}", answer.body),
        }
    }
    assert_eq!(given, 1);
    let (with_code, left): (i64, i32) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM orders WHERE discount_code = $1),
                (SELECT uses_left FROM discount_codes WHERE code = $1)",
    )
    .bind(&code)
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!((with_code, left), (1, 0));
}

#[sqlx::test]
async fn nothing_is_redeemed_while_the_programme_is_off(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    adjust(&app, &admin, PHONE, 900, Uuid::now_v7()).await;
    let off = redeem(&app, &admin, PHONE, Uuid::now_v7()).await;
    assert_eq!(
        (off.status, off.message()),
        (400, "Loyalty points are not being given right now")
    );
    assert_eq!(balance(&app).await, 900);
}

#[sqlx::test]
async fn the_website_needs_a_signed_in_customer_for_points(db: PgPool) {
    let app = app(db).await;
    let read = app.store("/store/kc/loyalty").await;
    assert_eq!(
        (read.status, read.message()),
        (401, "Sign in to see your points")
    );
    let spend = app.store_post("/store/kc/loyalty/redeem", json!({})).await;
    assert_eq!(spend.status, 401);
}

#[sqlx::test]
async fn an_order_that_fails_keeps_the_voucher_for_the_next_try(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 100_000, Some(1)).await;
    let admin = lamp.admin.clone();
    set_rules(&app, &admin, rules(true)).await;
    adjust(&app, &admin, PHONE, 500, Uuid::now_v7()).await;
    let code = redeem(&app, &admin, PHONE, Uuid::now_v7()).await.body["code"]
        .as_str()
        .unwrap()
        .to_owned();
    let cart = app.ready_cart(&lamp.variant, 1).await;
    assert_eq!(apply(&app, &cart, &code).await.status, 200);
    // someone else buys the last lamp first: this order fails, and the voucher is not used up
    let other = app.ready_cart(&lamp.variant, 1).await;
    assert_eq!(app.complete(&other).await.status, 200);
    let failed = app.complete(&cart).await;
    assert_eq!(
        (failed.status, failed.message()),
        (400, "Some variant does not have the required inventory")
    );
    let left: i32 = sqlx::query_scalar("SELECT uses_left FROM discount_codes WHERE code = $1")
        .bind(&code)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(left, 1);
    assert_eq!(app.cart(&cart).await["discount_total"], 500);
}

#[sqlx::test]
async fn delivering_an_order_by_hand_gives_its_points_at_once(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 51_000, None).await;
    let admin = lamp.admin.clone();
    assert_eq!(set_rules(&app, &admin, rules(true)).await.status, 200);
    let cart = app.ready_cart(&lamp.variant, 2).await;
    assert_eq!(app.complete(&cart).await.status, 200);
    let order: Uuid = sqlx::query_scalar("SELECT id FROM orders ORDER BY created_at DESC LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let confirmed = app
        .post(
            &format!("/admin/orders/{order}/confirm"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(confirmed.status, 200, "{}", confirmed.body);
    let handed = app
        .post(
            &format!("/admin/orders/{order}/delivered"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(handed.status, 200, "{}", handed.body);
    // ৳1,020 of products at ৳100 a point: 10 points, without waiting for the half-hourly catch-up
    assert_eq!(balance(&app).await, 10);
    // the catch-up finds nothing more to give
    assert_eq!(
        geekcommerce::db::loyalty::award_missing(&app.db)
            .await
            .unwrap(),
        0
    );
    assert_eq!(balance(&app).await, 10);
}
