//! Discount codes (spec/04 4.9, spec/08 §2.7): the owner makes, changes, switches off and deletes codes; the website
//! applies one to a cart (`promo_codes`), and the server works out what it takes off. Amounts are paisa in the admin and
//! taka on the website.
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

fn message(answer: &Answer) -> (u16, &str) {
    (answer.status, answer.message())
}

async fn make(app: &App, admin: &str, body: Value) -> Answer {
    let mut body = body;
    if body.get("key").is_none() {
        body["key"] = json!(Uuid::now_v7());
    }
    app.post("/admin/discounts", Some(admin), body).await
}

/// A new code that is on; gives back its id.
async fn code(app: &App, admin: &str, body: Value) -> String {
    let made = make(app, admin, body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["discount"]["id"].as_str().unwrap().to_owned()
}

async fn change(app: &App, admin: &str, id: &str, body: Value) -> Answer {
    app.post(&format!("/admin/discounts/{id}"), Some(admin), body)
        .await
}

async fn apply(app: &App, cart: &str, codes: Value) -> Answer {
    app.store_post(
        &format!("/store/carts/{cart}"),
        json!({ "promo_codes": codes }),
    )
    .await
}

async fn listed(app: &App, admin: &str) -> Value {
    let list = app.get("/admin/discounts", Some(admin)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    list.body["discounts"].clone()
}

async fn vat(app: &App, admin: &str, included: bool) {
    let set = app
        .post(
            "/admin/tax",
            Some(admin),
            json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": included, "number": "" }),
        )
        .await;
    assert_eq!(set.status, 200, "{}", set.body);
}

/// (discount, code) of the only order.
async fn stored(app: &App) -> (i64, Option<String>) {
    sqlx::query_as("SELECT discount_paisa, discount_code FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn the_owner_makes_changes_switches_off_and_deletes_codes(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let key = Uuid::now_v7();

    let made = make(
        &app,
        &admin,
        json!({ "code": "  summer 10 off! ", "kind": "percent", "percent": 10, "key": key }),
    )
    .await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["created"], true);
    let first = &made.body["discount"];
    assert_eq!(first["code"], "SUMMER10OFF");
    assert_eq!(first["kind"], "percent");
    assert_eq!(first["percent"], 10);
    assert_eq!(first["amount_paisa"], Value::Null);
    assert_eq!(first["active"], true);
    assert_eq!(first["used"], 0);
    assert_eq!(first["given_paisa"], 0);
    let id = first["id"].as_str().unwrap().to_owned();

    // the same press sent twice makes one code
    let again = make(
        &app,
        &admin,
        json!({ "code": "SUMMER10OFF", "kind": "percent", "percent": 10, "key": key }),
    )
    .await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["discount"]["id"], id.as_str());
    assert_eq!(listed(&app, &admin).await.as_array().unwrap().len(), 1);

    for (wrong, words) in [
        (
            json!({ "code": "summer10off", "kind": "fixed", "amount_paisa": 10_000 }),
            (422, "This code already exists"),
        ),
        (
            json!({ "code": "a!", "kind": "percent", "percent": 10 }),
            (400, "The code needs at least 3 letters or numbers"),
        ),
        (
            json!({ "code": "X".repeat(31), "kind": "percent", "percent": 10 }),
            (400, "A code is at most 30 letters or numbers"),
        ),
        (
            json!({ "code": "BIG", "kind": "percent", "percent": 91 }),
            (400, "A discount of more than 90% is not allowed here"),
        ),
        (
            json!({ "code": "NONE", "kind": "percent", "percent": 0 }),
            (400, "Type how much it takes off"),
        ),
        (
            json!({ "code": "NONE", "kind": "fixed" }),
            (400, "Type how much it takes off"),
        ),
        (
            json!({ "code": "HALF", "kind": "fixed", "amount_paisa": 5_050 }),
            (400, "Type the amount in whole taka"),
        ),
        (
            json!({ "code": "ODD", "kind": "other", "percent": 5 }),
            (400, "Choose % off or ৳ off"),
        ),
    ] {
        let refused = make(&app, &admin, wrong.clone()).await;
        assert_eq!(message(&refused), words, "{wrong}");
    }

    let changed = change(
        &app,
        &admin,
        &id,
        json!({ "kind": "fixed", "amount_paisa": 10_000 }),
    )
    .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["discount"]["kind"], "fixed");
    assert_eq!(changed.body["discount"]["amount_paisa"], 10_000);
    assert_eq!(changed.body["discount"]["percent"], Value::Null);
    let off = change(&app, &admin, &id, json!({ "active": false })).await;
    assert_eq!(off.body["discount"]["active"], false);
    let too_much = change(
        &app,
        &admin,
        &id,
        json!({ "kind": "percent", "percent": 95 }),
    )
    .await;
    assert_eq!(too_much.status, 400);

    let gone = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/discounts/{id}"),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(gone.status, 204, "{}", gone.body);
    assert_eq!(listed(&app, &admin).await, json!([]));
    let twice = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/discounts/{id}"),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(twice.status, 404);
    // a deleted code's word may be used again
    code(
        &app,
        &admin,
        json!({ "code": "SUMMER10OFF", "kind": "percent", "percent": 5 }),
    )
    .await;

    let history = app
        .get("/admin/history?area=sales&q=code", Some(&admin))
        .await
        .body;
    let titles: Vec<&str> = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["title"].as_str().unwrap())
        .collect();
    assert_eq!(
        titles,
        [
            "Discount code SUMMER10OFF added",
            "Discount code SUMMER10OFF deleted",
            "Discount code SUMMER10OFF switched off",
            "Discount code SUMMER10OFF changed",
            "Discount code SUMMER10OFF added",
        ]
    );

    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(
        app.get("/admin/discounts", Some(&cashier)).await.status,
        403
    );
    assert_eq!(app.get("/admin/discounts", None).await.status, 401);
    let by_cashier = make(
        &app,
        &cashier,
        json!({ "code": "MINE", "kind": "percent", "percent": 50 }),
    )
    .await;
    assert_eq!(by_cashier.status, 403);
}

#[sqlx::test]
async fn the_same_press_sent_twice_at_once_makes_one_code(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let body = json!({ "code": "TWICE", "kind": "percent", "percent": 5, "key": Uuid::now_v7() });
    let (a, b) = tokio::join!(
        make(&app, &admin, body.clone()),
        make(&app, &admin, body.clone())
    );
    assert_eq!((a.status, b.status), (200, 200), "{} {}", a.body, b.body);
    assert_eq!(a.body["discount"]["id"], b.body["discount"]["id"]);
    let created = [&a, &b]
        .iter()
        .filter(|made| made.body["created"] == true)
        .count();
    assert_eq!(created, 1);
}

#[sqlx::test]
async fn a_percentage_code_takes_off_the_items_and_the_order_keeps_it(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 19_950, Some(5)).await;
    code(
        &app,
        &soap.admin,
        json!({ "code": "TEN", "kind": "percent", "percent": 10 }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 2).await;

    let applied = apply(&app, &cart, json!(["ten"])).await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    let shown = &applied.body["cart"];
    // 10% of ৳399 = ৳39.90; delivery is not discounted
    assert_eq!(shown["item_subtotal"], 399);
    assert_eq!(shown["discount_total"].to_string(), "39.9");
    assert_eq!(shown["total"].to_string(), "419.1");
    assert_eq!(shown["promotions"][0]["code"], "TEN");
    assert_eq!(shown["promotions"][0]["is_automatic"], false);
    assert_eq!(
        shown["promotions"][0]["application_method"],
        json!({ "type": "percentage", "value": 10, "currency_code": "bdt" })
    );
    assert_eq!(shown["items"][0]["discount_total"].to_string(), "39.9");

    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let order = &placed.body["order"];
    assert_eq!(order["discount_total"].to_string(), "39.9");
    assert_eq!(order["total"].to_string(), "419.1");
    assert_eq!(stored(&app).await, (3_990, Some("TEN".to_owned())));
    let line: i64 = sqlx::query_scalar("SELECT discount_paisa FROM order_items")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(line, 3_990);
    let desk = app.get("/admin/orders", Some(&soap.admin)).await.body;
    assert_eq!(desk["orders"][0]["discount_code"], "TEN");
    assert_eq!(desk["orders"][0]["discount_paisa"], 3_990);

    // the repeat: the same cart is the same order, and the code is counted once
    let again = app.complete(&cart).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["order"]["id"], order["id"]);
    let list = listed(&app, &soap.admin).await;
    assert_eq!(list[0]["used"], 1);
    assert_eq!(list[0]["given_paisa"], 3_990);

    // taking the code off again
    let other = app.ready_cart(&soap.variant, 1).await;
    apply(&app, &other, json!(["TEN"])).await;
    let removed = apply(&app, &other, json!([])).await;
    assert_eq!(removed.body["cart"]["discount_total"], 0);
    assert_eq!(removed.body["cart"]["promotions"], json!([]));
}

#[sqlx::test]
async fn a_fixed_code_is_spread_over_the_lines_and_never_more_than_the_items(db: PgPool) {
    let app = app(db).await;
    let pen = app.on_sale("Pen", 3_000, None).await;
    let book = app.product_of(&pen.admin, "Book", 9_000, None).await;
    code(
        &app,
        &pen.admin,
        json!({ "code": "FORTY", "kind": "fixed", "amount_paisa": 4_000 }),
    )
    .await;
    code(
        &app,
        &pen.admin,
        json!({ "code": "HUNDRED", "kind": "fixed", "amount_paisa": 10_000 }),
    )
    .await;

    let cart = app.ready_cart(&pen.variant, 1).await;
    app.add_line(&cart, &book.variant, 1).await;
    let applied = apply(&app, &cart, json!(["FORTY"])).await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    assert_eq!(applied.body["cart"]["discount_total"], 40);
    assert_eq!(applied.body["cart"]["total"], 120 - 40 + 60);
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    // ৳40 over ৳30 and ৳90: ৳10 and ৳30
    let lines: Vec<(String, i64)> =
        sqlx::query_as("SELECT title, discount_paisa FROM order_items ORDER BY title")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        lines,
        [("Book".to_owned(), 3_000), ("Pen".to_owned(), 1_000)]
    );

    // ৳100 off a ৳30 pen takes ৳30
    let small = app.ready_cart(&pen.variant, 1).await;
    let applied = apply(&app, &small, json!(["HUNDRED"])).await;
    assert_eq!(applied.body["cart"]["discount_total"], 30);
    assert_eq!(applied.body["cart"]["total"], 60);
    let placed = app.complete(&small).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["total"], 60);
}

#[sqlx::test]
async fn a_wrong_switched_off_or_deleted_code_is_refused_and_changes_nothing(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, None).await;
    let off = code(
        &app,
        &soap.admin,
        json!({ "code": "SLEEPY", "kind": "percent", "percent": 10 }),
    )
    .await;
    change(&app, &soap.admin, &off, json!({ "active": false })).await;
    let gone = code(
        &app,
        &soap.admin,
        json!({ "code": "GONE", "kind": "percent", "percent": 10 }),
    )
    .await;
    app.send(
        reqwest::Method::DELETE,
        &format!("/admin/discounts/{gone}"),
        Some(&soap.admin),
        None,
    )
    .await;
    code(
        &app,
        &soap.admin,
        json!({ "code": "GOOD", "kind": "percent", "percent": 10 }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 1).await;

    for wrong in ["NOPE", "SLEEPY", "GONE"] {
        let refused = app
            .store_post(
                &format!("/store/carts/{cart}"),
                json!({ "email": "changed@example.test", "promo_codes": [wrong] }),
            )
            .await;
        assert_eq!(
            message(&refused),
            (
                400,
                format!("The promotion code {wrong} is invalid").as_str()
            )
        );
    }
    let two = apply(&app, &cart, json!(["GOOD", "SLEEPY"])).await;
    assert_eq!(
        message(&two),
        (400, "Only one promotion code can be used on an order")
    );
    let shown = app.cart(&cart).await;
    assert_ne!(
        shown["email"], "changed@example.test",
        "a refused change changes nothing"
    );
    assert_eq!(shown["discount_total"], 0);
    assert_eq!(shown["promotions"], json!([]));

    // the same code twice is one code
    let same = apply(&app, &cart, json!(["GOOD", "good"])).await;
    assert_eq!(same.status, 200, "{}", same.body);
    assert_eq!(same.body["cart"]["discount_total"], 10);
}

#[sqlx::test]
async fn a_code_switched_off_after_it_was_applied_is_not_given(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, Some(5)).await;
    let id = code(
        &app,
        &soap.admin,
        json!({ "code": "BRIEF", "kind": "percent", "percent": 20 }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 1).await;
    let applied = apply(&app, &cart, json!(["BRIEF"])).await;
    assert_eq!(applied.body["cart"]["discount_total"], 20);

    change(&app, &soap.admin, &id, json!({ "active": false })).await;
    // the bag shows the price as it is now
    let shown = app.cart(&cart).await;
    assert_eq!(shown["discount_total"], 0);
    assert_eq!(shown["total"], 160);

    // the shopper is told once, and the code is taken off the bag
    let refused = app.complete(&cart).await;
    assert_eq!(
        message(&refused),
        (
            400,
            "The promotion code BRIEF is invalid now; the total of your bag has changed"
        )
    );
    let held: i64 = sqlx::query_scalar("SELECT sum(reserved)::bigint FROM variants")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(held, 0, "nothing of the refused order is kept");
    assert_eq!(app.cart(&cart).await["promotions"], json!([]));
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["total"], 160);
    assert_eq!(stored(&app).await, (0, None));
}

#[sqlx::test]
async fn a_changed_amount_is_used_by_the_next_order(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, None).await;
    let id = code(
        &app,
        &soap.admin,
        json!({ "code": "MOVING", "kind": "percent", "percent": 10 }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 1).await;
    apply(&app, &cart, json!(["MOVING"])).await;
    change(
        &app,
        &soap.admin,
        &id,
        json!({ "kind": "fixed", "amount_paisa": 2_500 }),
    )
    .await;
    assert_eq!(app.cart(&cart).await["discount_total"], 25);
    let placed = app.complete(&cart).await;
    assert_eq!(placed.body["order"]["discount_total"], 25);
}

#[sqlx::test]
async fn with_vat_inside_the_prices_the_tax_is_on_what_is_paid(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    vat(&app, &soap.admin, true).await;
    code(
        &app,
        &soap.admin,
        json!({ "code": "TEN", "kind": "percent", "percent": 10 }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 1).await;
    let shown = apply(&app, &cart, json!(["TEN"])).await.body;
    // ৳115 less ৳11.50 = ৳103.50, which holds 103.50 × 15/115 = ৳13.50 VAT
    assert_eq!(shown["cart"]["discount_total"].to_string(), "11.5");
    assert_eq!(shown["cart"]["tax_total"].to_string(), "13.5");
    assert_eq!(shown["cart"]["total"].to_string(), "163.5");

    let order = app.complete(&cart).await.body["order"].clone();
    assert_eq!(order["discount_total"], shown["cart"]["discount_total"]);
    assert_eq!(order["tax_total"], shown["cart"]["tax_total"]);
    assert_eq!(order["total"], shown["cart"]["total"]);
    let line: (i64, i64) = sqlx::query_as("SELECT discount_paisa, tax_paisa FROM order_items")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(line, (1_150, 1_350));
}

#[sqlx::test]
async fn with_vat_on_top_a_fixed_code_saves_exactly_its_amount(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Lamp", 10_000, None).await;
    let bulb = app.product_of(&lamp.admin, "Bulb", 5_000, None).await;
    vat(&app, &lamp.admin, false).await;
    // the bulb is exempt
    app.post(
        "/admin/tax/products",
        Some(&lamp.admin),
        json!({ "product_id": bulb.product, "rate_bp": 0 }),
    )
    .await;
    code(
        &app,
        &lamp.admin,
        json!({ "code": "THIRTY", "kind": "fixed", "amount_paisa": 3_000 }),
    )
    .await;
    let cart = app.ready_cart(&lamp.variant, 1).await;
    app.add_line(&cart, &bulb.variant, 1).await;
    let full = app.cart(&cart).await;
    assert_eq!(full["total"], 150 + 60 + 15);
    let shown = apply(&app, &cart, json!(["THIRTY"])).await.body;
    // the shopper pays exactly ৳30 less: ৳225 → ৳195. Shared by what each line costs with its VAT (৳115 and ৳50):
    // ৳20.91 and ৳9.09. The lamp's ৳20.91 is ৳18.18 off its price and ৳2.73 less VAT (15% of ৳81.82 = ৳12.27)
    assert_eq!(shown["cart"]["discount_total"].to_string(), "27.27");
    assert_eq!(shown["cart"]["tax_total"].to_string(), "12.27");
    assert_eq!(shown["cart"]["total"], 195);

    let order = app.complete(&cart).await.body["order"].clone();
    assert_eq!(order["total"], 195);
    assert_eq!(order["discount_total"].to_string(), "27.27");
    assert_eq!(order["tax_total"].to_string(), "12.27");
    let lines: Vec<(String, i64, i64)> =
        sqlx::query_as("SELECT title, discount_paisa, tax_paisa FROM order_items ORDER BY title")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        lines,
        [
            ("Bulb".to_owned(), 909, 0),
            ("Lamp".to_owned(), 1_818, 1_227)
        ]
    );
}

#[sqlx::test]
async fn free_delivery_counts_the_items_after_the_discount(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 52_000, None).await;
    let set = app
        .post(
            "/admin/delivery",
            Some(&soap.admin),
            json!({ "inside_fee_paisa": 6_000, "outside_fee_paisa": 12_000, "free_over_paisa": 50_000 }),
        )
        .await;
    assert_eq!(set.status, 200, "{}", set.body);
    code(
        &app,
        &soap.admin,
        json!({ "code": "TEN", "kind": "percent", "percent": 10 }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 1).await;
    assert_eq!(app.cart(&cart).await["shipping_total"], 0);
    let shown = apply(&app, &cart, json!(["TEN"])).await.body;
    // ৳520 less ৳52 is ৳468, under ৳500
    assert_eq!(shown["cart"]["shipping_total"], 60);
    assert_eq!(shown["cart"]["total"], 468 + 60);
    let options = app
        .store(&format!("/store/shipping-options?cart_id={cart}"))
        .await
        .body;
    assert_eq!(options["shipping_options"][0]["amount"], 60);
    let order = app.complete(&cart).await.body["order"].clone();
    assert_eq!(order["total"], 528);
}

#[sqlx::test]
async fn orders_placed_while_the_owner_switches_the_code_off_get_all_or_nothing(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, Some(100)).await;
    let id = code(
        &app,
        &soap.admin,
        json!({ "code": "RUSH", "kind": "percent", "percent": 25 }),
    )
    .await;
    let mut carts = Vec::new();
    for _ in 0..16 {
        let cart = app.ready_cart(&soap.variant, 1).await;
        let applied = apply(&app, &cart, json!(["RUSH"])).await;
        assert_eq!(applied.status, 200, "{}", applied.body);
        carts.push(cart);
    }

    let orders = all_at_once(&app, &carts);
    // the owner presses Off as soon as the first of them is written, while the rest are on their way
    let switch = async {
        loop {
            let placed: i64 = sqlx::query_scalar("SELECT count(*) FROM orders")
                .fetch_one(&app.db)
                .await
                .unwrap();
            if placed > 0 {
                break;
            }
            tokio::task::yield_now().await;
        }
        let switched = change(&app, &soap.admin, &id, json!({ "active": false })).await;
        // the switch waits for the orders already using the code: none with it can be written after this answer
        let by_then: i64 =
            sqlx::query_scalar("SELECT count(*) FROM orders WHERE discount_code = 'RUSH'")
                .fetch_one(&app.db)
                .await
                .unwrap();
        (switched, by_then)
    };
    let (answers, (switched, by_then)) = tokio::join!(orders, switch);
    assert_eq!(switched.status, 200, "{}", switched.body);

    let mut given = 0;
    for answer in &answers {
        match answer.status {
            200 => {
                let order = &answer.body["order"];
                let total = order["total"].as_i64().unwrap();
                assert!(
                    (order["discount_total"] == 25 && total == 135)
                        || (order["discount_total"] == 0 && total == 160),
                    "{order}"
                );
                if order["discount_total"] == 25 {
                    given += 1;
                }
            }
            400 => assert_eq!(
                answer.message(),
                "The promotion code RUSH is invalid now; the total of your bag has changed"
            ),
            _ => panic!("{}", answer.body),
        }
    }
    let (with_code, wrong): (i64, i64) = sqlx::query_as(
        "SELECT count(*) FILTER (WHERE discount_code = 'RUSH'),
                count(*) FILTER (WHERE (discount_code IS NULL) <> (discount_paisa = 0))
         FROM orders",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert!(given > 0, "the first order was written before the switch");
    assert_eq!(with_code, given);
    assert_eq!(
        by_then, given,
        "no order got the code after the switch answered"
    );
    assert_eq!(wrong, 0);
    let list = listed(&app, &soap.admin).await;
    assert_eq!(list[0]["used"], given);
    assert_eq!(list[0]["given_paisa"], given * 2_500);

    // after the switch has answered, the code is not given
    let late = app.ready_cart(&soap.variant, 1).await;
    assert_eq!(apply(&app, &late, json!(["RUSH"])).await.status, 400);
}

/// Every cart's order, asked for at the same moment.
async fn all_at_once(app: &App, carts: &[String]) -> Vec<Answer> {
    let mut running = tokio::task::JoinSet::new();
    for (n, cart) in carts.iter().enumerate() {
        let address = app.address.clone();
        let db = app.db.clone();
        let cart = cart.clone();
        running.spawn(async move {
            let client = App::external(address, db);
            client
                .complete_from(&cart, &format!("198.51.100.{}", n + 10))
                .await
        });
    }
    running.join_all().await
}

#[sqlx::test]
async fn the_database_itself_refuses_a_bad_code(db: PgPool) {
    let app = app(db).await;
    let admin = app.staff("owner@example.test", "owner").await;
    let insert = |code: &'static str,
                  kind: &'static str,
                  percent: Option<i32>,
                  amount: Option<i64>| {
        sqlx::query(
            "INSERT INTO discount_codes (id, idempotency_key, code, kind, percent, amount_paisa, staff_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(Uuid::now_v7())
        .bind(Uuid::now_v7())
        .bind(code)
        .bind(kind)
        .bind(percent)
        .bind(amount)
        .bind(admin)
        .execute(&app.db)
    };
    insert("GOOD", "percent", Some(10), None).await.unwrap();
    for (code, kind, percent, amount, rule) in [
        (
            "GOOD",
            "fixed",
            None,
            Some(10_000),
            "discount_codes_code_unique",
        ),
        (
            "good",
            "percent",
            Some(10),
            None,
            "discount_codes_code_clean",
        ),
        (
            "BIG",
            "percent",
            Some(91),
            None,
            "discount_codes_value_fits",
        ),
        (
            "BOTH",
            "percent",
            Some(10),
            Some(100),
            "discount_codes_value_fits",
        ),
        (
            "HALF",
            "fixed",
            None,
            Some(5_050),
            "discount_codes_value_fits",
        ),
        ("ODD", "other", Some(10), None, "discount_codes_kind_known"),
    ] {
        let refused = insert(code, kind, percent, amount).await.unwrap_err();
        assert_eq!(
            refused.as_database_error().and_then(|e| e.constraint()),
            Some(rule),
            "{code}"
        );
    }
}

// "More options" (spec/08 §2.7): dates, a use limit and a minimum order, all checked by the server.

async fn uses_left(app: &App, code: &str) -> Option<i32> {
    sqlx::query_scalar("SELECT uses_left FROM discount_codes WHERE code = $1")
        .bind(code)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn more_options_are_checked_kept_and_changed(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;

    for (options, words) in [
        (
            json!({ "starts_at": "2026-12-10T00:00:00Z", "ends_at": "2026-12-01T00:00:00Z" }),
            "The end must be after the start",
        ),
        (
            json!({ "max_uses": 0 }),
            "Type how many times it can be used, at least 1",
        ),
        (
            json!({ "min_order_paisa": 50 }),
            "Type the smallest order in whole taka, at least ৳1",
        ),
        (
            json!({ "min_order_paisa": 50_050 }),
            "Type the amount in whole taka",
        ),
    ] {
        let refused = make(
            &app,
            &admin,
            json!({ "code": "WINTER", "kind": "percent", "percent": 10, "options": options }),
        )
        .await;
        assert_eq!(message(&refused), (400, words), "{options}");
    }
    assert_eq!(listed(&app, &admin).await, json!([]));

    let made = make(
        &app,
        &admin,
        json!({ "code": "WINTER", "kind": "percent", "percent": 10, "options": {
            "starts_at": "2020-01-01T00:00:00Z", "ends_at": "2099-01-01T00:00:00Z",
            "max_uses": 100, "min_order_paisa": 50_000 } }),
    )
    .await;
    assert_eq!(made.status, 200, "{}", made.body);
    let shown = &made.body["discount"];
    assert_eq!(shown["starts_at"], "2020-01-01T00:00:00Z");
    assert_eq!(shown["ends_at"], "2099-01-01T00:00:00Z");
    assert_eq!(shown["max_uses"], 100);
    assert_eq!(shown["uses_left"], 100);
    assert_eq!(shown["min_order_paisa"], 50_000);
    assert_eq!(shown["state"], "live");
    let id = shown["id"].as_str().unwrap().to_owned();

    // a plain code has none of them
    let plain = code(
        &app,
        &admin,
        json!({ "code": "PLAIN", "kind": "fixed", "amount_paisa": 5_000 }),
    )
    .await;
    let list = listed(&app, &admin).await;
    let plain_row = list
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == plain.as_str())
        .unwrap();
    for field in [
        "starts_at",
        "ends_at",
        "max_uses",
        "uses_left",
        "min_order_paisa",
    ] {
        assert_eq!(plain_row[field], Value::Null, "{field}");
    }

    // the whole set is replaced: an empty one takes the limits off
    let later = change(
        &app,
        &admin,
        &id,
        json!({ "options": { "starts_at": "2099-01-01T00:00:00Z" } }),
    )
    .await;
    assert_eq!(later.status, 200, "{}", later.body);
    assert_eq!(later.body["discount"]["state"], "scheduled");
    assert_eq!(later.body["discount"]["max_uses"], Value::Null);
    assert_eq!(later.body["discount"]["min_order_paisa"], Value::Null);
    let ended = change(
        &app,
        &admin,
        &id,
        json!({ "options": { "ends_at": "2021-01-01T00:00:00Z" } }),
    )
    .await;
    assert_eq!(ended.body["discount"]["state"], "ended");

    let history = app.get("/admin/history?limit=20", Some(&admin)).await.body;
    let titles: Vec<&str> = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|e| e["title"].as_str())
        .collect();
    assert!(
        titles.contains(&"Discount code WINTER limits changed"),
        "{history}"
    );
}

#[sqlx::test]
async fn a_code_is_given_only_between_its_dates(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, Some(10)).await;
    let id = code(
        &app,
        &soap.admin,
        json!({ "code": "SOON", "kind": "percent", "percent": 20,
                "options": { "starts_at": "2099-01-01T00:00:00Z" } }),
    )
    .await;
    let cart = app.ready_cart(&soap.variant, 1).await;
    assert_eq!(
        message(&apply(&app, &cart, json!(["SOON"])).await),
        (400, "The promotion code SOON is invalid")
    );

    let started = change(
        &app,
        &soap.admin,
        &id,
        json!({ "options": { "starts_at": "2020-01-01T00:00:00Z", "ends_at": "2099-01-01T00:00:00Z" } }),
    )
    .await;
    assert_eq!(started.body["discount"]["state"], "live");
    let applied = apply(&app, &cart, json!(["SOON"])).await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    assert_eq!(applied.body["cart"]["discount_total"], 20);

    // it ends while it is in the bag: the bag shows the full price, and ordering says so once
    change(
        &app,
        &soap.admin,
        &id,
        json!({ "options": { "ends_at": "2021-01-01T00:00:00Z" } }),
    )
    .await;
    assert_eq!(app.cart(&cart).await["discount_total"], 0);
    assert_eq!(
        message(&app.complete(&cart).await),
        (
            400,
            "The promotion code SOON is invalid now; the total of your bag has changed"
        )
    );
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(stored(&app).await, (0, None));
}

#[sqlx::test]
async fn a_minimum_order_is_checked_on_the_bag_and_when_ordering(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, Some(20)).await;
    code(
        &app,
        &soap.admin,
        json!({ "code": "BIG500", "kind": "fixed", "amount_paisa": 5_000,
                "options": { "min_order_paisa": 50_000, "max_uses": 10 } }),
    )
    .await;

    let small = app.ready_cart(&soap.variant, 4).await;
    assert_eq!(
        message(&apply(&app, &small, json!(["BIG500"])).await),
        (
            400,
            "The promotion code BIG500 needs items worth at least ৳500"
        )
    );

    let cart = app.ready_cart(&soap.variant, 5).await;
    let applied = apply(&app, &cart, json!(["BIG500"])).await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    assert_eq!(applied.body["cart"]["discount_total"], 50);

    // the bag is made smaller: no discount is shown, and ordering takes the code off without using it
    let line = applied.body["cart"]["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let fewer = app
        .store_post(
            &format!("/store/carts/{cart}/line-items/{line}"),
            json!({ "quantity": 4 }),
        )
        .await;
    assert_eq!(fewer.status, 200, "{}", fewer.body);
    assert_eq!(fewer.body["cart"]["discount_total"], 0);
    assert_eq!(
        message(&app.complete(&cart).await),
        (
            400,
            "The promotion code BIG500 needs items worth at least ৳500; the total of your bag has changed"
        )
    );
    assert_eq!(
        uses_left(&app, "BIG500").await,
        Some(10),
        "no use was taken"
    );
    assert_eq!(app.cart(&cart).await["promotions"], json!([]));

    // a bag that reaches it gets it, and one use is taken, once for the same cart sent twice
    let enough = app.ready_cart(&soap.variant, 5).await;
    apply(&app, &enough, json!(["BIG500"])).await;
    let placed = app.complete(&enough).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["discount_total"], 50);
    let again = app.complete(&enough).await;
    assert_eq!(again.body["order"]["id"], placed.body["order"]["id"]);
    assert_eq!(uses_left(&app, "BIG500").await, Some(9));
}

#[sqlx::test]
async fn the_last_use_of_a_code_goes_to_one_order_only(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, Some(100)).await;
    let id = code(
        &app,
        &soap.admin,
        json!({ "code": "ONCE", "kind": "percent", "percent": 25, "options": { "max_uses": 1 } }),
    )
    .await;
    let mut carts = Vec::new();
    for _ in 0..10 {
        let cart = app.ready_cart(&soap.variant, 1).await;
        let applied = apply(&app, &cart, json!(["ONCE"])).await;
        assert_eq!(applied.status, 200, "{}", applied.body);
        carts.push(cart);
    }

    let answers = all_at_once(&app, &carts).await;
    let mut given = 0;
    for answer in &answers {
        match answer.status {
            200 => {
                assert_eq!(
                    answer.body["order"]["discount_total"], 25,
                    "{}",
                    answer.body
                );
                given += 1;
            }
            400 => assert_eq!(
                answer.message(),
                "The promotion code ONCE is invalid now; the total of your bag has changed"
            ),
            _ => panic!("{}", answer.body),
        }
    }
    assert_eq!(given, 1, "exactly one order got the last use");
    let with_code: i64 =
        sqlx::query_scalar("SELECT count(*) FROM orders WHERE discount_code = 'ONCE'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(with_code, 1);
    assert_eq!(uses_left(&app, "ONCE").await, Some(0));
    let list = listed(&app, &soap.admin).await;
    assert_eq!(list[0]["state"], "used_up");
    assert_eq!(list[0]["used"], 1);

    // a bigger limit counts the use already had
    let more = change(
        &app,
        &soap.admin,
        &id,
        json!({ "options": { "max_uses": 3 } }),
    )
    .await;
    assert_eq!(more.status, 200, "{}", more.body);
    assert_eq!(more.body["discount"]["uses_left"], 2);
    assert_eq!(more.body["discount"]["state"], "live");
}
