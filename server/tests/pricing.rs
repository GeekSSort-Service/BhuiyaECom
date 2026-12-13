//! Automatic sales (spec/04 4.8, spec/08 §2.7): the owner starts a sale of a percentage or an amount off the whole
//! shop, a category or chosen products; the website shows the sale price with the regular price crossed out; the bag
//! and the order charge the sale price, worked out on the server; overlapping sales give the lowest price; a discount
//! code comes off what is left, and VAT is on what is paid. Amounts are paisa in the admin and taka on the website.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use chrono::{Duration, Utc};
use common::{Answer, App, app};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn start(app: &App, admin: &str, body: Value) -> Answer {
    let mut body = body;
    if body.get("key").is_none() {
        body["key"] = json!(Uuid::now_v7());
    }
    app.post("/admin/sales", Some(admin), body).await
}

/// A new sale; gives back its id.
async fn sale(app: &App, admin: &str, body: Value) -> String {
    let made = start(app, admin, body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["sale"]["id"].as_str().unwrap().to_owned()
}

async fn change(app: &App, admin: &str, id: &str, body: Value) -> Answer {
    app.post(&format!("/admin/sales/{id}"), Some(admin), body)
        .await
}

async fn listed(app: &App, admin: &str) -> Value {
    let list = app.get("/admin/sales", Some(admin)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    list.body["sales"].clone()
}

/// The website's price of the only variant of `product` (an admin id): (paid, crossed out, price list type).
async fn website_price(app: &App, product: &str) -> (Value, Value, Value) {
    let id = format!("prod_{}", product.replace('-', ""));
    let read = app
        .store(&format!("/store/products?id={id}&region_id=reg_png"))
        .await;
    assert_eq!(read.status, 200, "{}", read.body);
    let price = &read.body["products"][0]["variants"][0]["calculated_price"];
    (
        price["calculated_amount"].clone(),
        price["original_amount"].clone(),
        price["calculated_price"]["price_list_type"].clone(),
    )
}

async fn category(app: &App, admin: &str, name: &str) -> String {
    let made = app
        .post("/admin/categories", Some(admin), json!({ "name": name }))
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["category"]["id"].as_str().unwrap().to_owned()
}

async fn put_in(app: &App, admin: &str, product: &str, category: &str) {
    let put = app
        .post(
            &format!("/admin/products/{product}"),
            Some(admin),
            json!({ "category_ids": [category] }),
        )
        .await;
    assert_eq!(put.status, 200, "{}", put.body);
}

#[sqlx::test]
async fn the_owner_starts_changes_switches_off_and_deletes_a_sale(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, None).await;
    let admin = lamp.admin.clone();
    app.product_of(&admin, "Sample bulb", 10_000, None).await;

    let key = Uuid::now_v7();
    let made = start(
        &app,
        &admin,
        json!({ "name": " Winter sale ", "kind": "percent", "percent": 10, "scope": "all", "key": key }),
    )
    .await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["created"], true);
    let shown = &made.body["sale"];
    assert_eq!(shown["name"], "Winter sale");
    assert_eq!(shown["status"], "live");
    assert_eq!(shown["product_count"], 2);
    let id = shown["id"].as_str().unwrap().to_owned();

    // the same press again: nothing new
    let again = start(
        &app,
        &admin,
        json!({ "name": "Winter sale", "kind": "percent", "percent": 10, "scope": "all", "key": key }),
    )
    .await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["sale"]["id"], id.as_str());
    assert_eq!(listed(&app, &admin).await.as_array().unwrap().len(), 1);

    let changed = change(
        &app,
        &admin,
        &id,
        json!({ "kind": "fixed", "amount_paisa": 5_000 }),
    )
    .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["sale"]["kind"], "fixed");
    assert_eq!(changed.body["sale"]["amount_paisa"], 5_000);
    assert_eq!(changed.body["sale"]["percent"], Value::Null);
    assert_eq!(website_price(&app, &lamp.product).await.0, 450);

    // nothing sent, or nothing different: refused, or nothing written
    assert_eq!(
        change(&app, &admin, &id, json!({})).await.message(),
        "Nothing to change"
    );
    let same = change(&app, &admin, &id, json!({ "name": "Winter sale" })).await;
    assert_eq!(same.status, 200, "{}", same.body);

    let off = change(&app, &admin, &id, json!({ "active": false })).await;
    assert_eq!(off.body["sale"]["status"], "off");
    assert_eq!(website_price(&app, &lamp.product).await.0, 500);

    let gone = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/sales/{id}"),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(gone.status, 204);
    assert_eq!(listed(&app, &admin).await, json!([]));
    assert_eq!(
        change(&app, &admin, &id, json!({ "active": true }))
            .await
            .status,
        404
    );

    let kinds: Vec<String> = sqlx::query_scalar(
        "SELECT kind FROM activity WHERE kind LIKE 'autosale.%' ORDER BY created_at, id",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        kinds,
        [
            "autosale.add",
            "autosale.edit",
            "autosale.edit",
            "autosale.delete"
        ]
    );

    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(app.get("/admin/sales", Some(&cashier)).await.status, 403);
}

#[sqlx::test]
async fn the_same_press_sent_twice_at_once_makes_one_sale(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let body = json!({ "name": "Rush", "kind": "percent", "percent": 5, "scope": "all", "key": Uuid::now_v7() });
    let (a, b) = tokio::join!(
        start(&app, &admin, body.clone()),
        start(&app, &admin, body.clone())
    );
    assert_eq!((a.status, b.status), (200, 200), "{} {}", a.body, b.body);
    assert_eq!(a.body["sale"]["id"], b.body["sale"]["id"]);
    let made: i64 = sqlx::query_scalar("SELECT count(*) FROM automatic_sales")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(made, 1);
}

#[sqlx::test]
async fn a_sale_is_checked(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let refused = |body: Value| {
        let app = &app;
        let admin = admin.clone();
        async move {
            let answer = start(app, &admin, body).await;
            (answer.status, answer.message().to_owned())
        }
    };
    let now = Utc::now();
    let cases = [
        (
            json!({ "name": "", "kind": "percent", "percent": 10, "scope": "all" }),
            "Give the sale a name",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "percent": 91, "scope": "all" }),
            "A sale of more than 90% is not allowed here",
        ),
        (
            json!({ "name": "Big", "kind": "fixed", "amount_paisa": 1_050, "scope": "all" }),
            "Type the amount in whole taka",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "scope": "all" }),
            "Type how much it takes off",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "percent": 10, "scope": "category" }),
            "Choose the category",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "percent": 10, "scope": "products", "product_ids": [] }),
            "Choose at least one product",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "percent": 10, "scope": "products",
                    "product_ids": [Uuid::now_v7()] }),
            "No such product",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "percent": 10, "scope": "all",
                    "starts_at": now, "ends_at": now - Duration::hours(1) }),
            "The end must be after the start",
        ),
        (
            json!({ "name": "Big", "kind": "percent", "percent": 10, "scope": "everything" }),
            "Choose the whole shop, a category or chosen products",
        ),
    ];
    for (body, message) in cases {
        assert_eq!(
            refused(body.clone()).await,
            (400, message.to_owned()),
            "{body}"
        );
    }
    let none: i64 = sqlx::query_scalar("SELECT count(*) FROM automatic_sales")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(none, 0);
}

#[sqlx::test]
async fn the_website_shows_the_sale_price_with_the_regular_price_crossed_out(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 49_900, None).await;
    assert_eq!(
        website_price(&app, &lamp.product).await,
        (json!(499), json!(499), Value::Null)
    );
    sale(
        &app,
        &lamp.admin,
        json!({ "name": "Ten off", "kind": "percent", "percent": 10, "scope": "all" }),
    )
    .await;
    // ৳499 less 10% = ৳449.10, shown as ৳449
    assert_eq!(
        website_price(&app, &lamp.product).await,
        (json!(449), json!(499), json!("sale"))
    );
}

#[sqlx::test]
async fn the_bag_and_the_order_charge_the_sale_price(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, Some(5)).await;
    let id = sale(
        &app,
        &lamp.admin,
        json!({ "name": "Lamp week", "kind": "fixed", "amount_paisa": 5_000, "scope": "products",
                "product_ids": [lamp.product] }),
    )
    .await;
    let cart = app.ready_cart(&lamp.variant, 2).await;
    let shown = app.cart(&cart).await;
    assert_eq!(shown["items"][0]["unit_price"], 450);
    assert_eq!(shown["items"][0]["compare_at_unit_price"], 500);
    assert_eq!(shown["item_subtotal"], 900);
    assert_eq!(shown["total"], 960);

    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["total"], 960);
    let line: (i64, Option<i64>, Option<Uuid>) =
        sqlx::query_as("SELECT unit_price_paisa, compare_at_paisa, sale_id FROM order_items")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(
        line,
        (45_000, Some(50_000), Some(Uuid::parse_str(&id).unwrap()))
    );
    let subtotal: i64 = sqlx::query_scalar("SELECT subtotal_paisa FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(subtotal, 90_000);
}

#[sqlx::test]
async fn a_sale_switched_off_before_the_order_is_not_charged(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, None).await;
    let id = sale(
        &app,
        &lamp.admin,
        json!({ "name": "Short", "kind": "percent", "percent": 20, "scope": "all" }),
    )
    .await;
    let cart = app.ready_cart(&lamp.variant, 1).await;
    assert_eq!(app.cart(&cart).await["item_subtotal"], 400);
    change(&app, &lamp.admin, &id, json!({ "active": false })).await;
    // the bag follows at once, and the order charges what is true when it is placed
    assert_eq!(app.cart(&cart).await["item_subtotal"], 500);
    let placed = app.complete(&cart).await;
    assert_eq!(placed.body["order"]["item_subtotal"], 500);
}

#[sqlx::test]
async fn overlapping_sales_give_the_lowest_price(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, None).await;
    let admin = lamp.admin.clone();
    let bulb = app.product_of(&admin, "Sample bulb", 100_000, None).await;
    let lights = category(&app, &admin, "Lights").await;
    put_in(&app, &admin, &lamp.product, &lights).await;
    put_in(&app, &admin, &bulb.product, &lights).await;

    sale(
        &app,
        &admin,
        json!({ "name": "Shop", "kind": "percent", "percent": 10, "scope": "all" }),
    )
    .await;
    sale(
        &app,
        &admin,
        json!({ "name": "Lights", "kind": "fixed", "amount_paisa": 7_000, "scope": "category",
                "category_ids": [lights] }),
    )
    .await;
    // the lamp: 10% → ৳450, ৳70 off → ৳430; the bulb: 10% → ৳900, ৳70 off → ৳930
    assert_eq!(website_price(&app, &lamp.product).await.0, 430);
    assert_eq!(website_price(&app, &bulb.product).await.0, 900);

    let cart = app.ready_cart(&lamp.variant, 1).await;
    app.add_line(&cart, &bulb.variant, 1).await;
    assert_eq!(app.cart(&cart).await["item_subtotal"], 1_330);
    let placed = app.complete(&cart).await;
    assert_eq!(placed.body["order"]["item_subtotal"], 1_330);
}

#[sqlx::test]
async fn a_category_sale_covers_only_the_products_in_it(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, None).await;
    let admin = lamp.admin.clone();
    let soap = app.product_of(&admin, "Sample soap", 10_000, None).await;
    let lights = category(&app, &admin, "Lights").await;
    put_in(&app, &admin, &lamp.product, &lights).await;
    let made = start(
        &app,
        &admin,
        json!({ "name": "Lights", "kind": "percent", "percent": 50, "scope": "category",
                "category_ids": [lights] }),
    )
    .await;
    assert_eq!(made.body["sale"]["product_count"], 1);
    assert_eq!(made.body["sale"]["categories"][0]["name"], "Lights");
    assert_eq!(website_price(&app, &lamp.product).await.0, 250);
    assert_eq!(website_price(&app, &soap.product).await.0, 100);

    // a product put in the category later is covered at once: nothing to refresh
    put_in(&app, &admin, &soap.product, &lights).await;
    assert_eq!(website_price(&app, &soap.product).await.0, 50);
    // and a price change shows at once
    let hex = soap.variant.trim_start_matches("variant_");
    let variant = Uuid::parse_str(hex).unwrap();
    let repriced = app
        .post(
            &format!("/admin/variants/{variant}"),
            Some(&admin),
            json!({ "price_paisa": 20_000 }),
        )
        .await;
    assert_eq!(repriced.status, 200, "{}", repriced.body);
    assert_eq!(
        website_price(&app, &soap.product).await,
        (json!(100), json!(200), json!("sale"))
    );
}

#[sqlx::test]
async fn a_sale_counts_only_between_its_start_and_end(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, None).await;
    let now = Utc::now();
    let later = start(
        &app,
        &lamp.admin,
        json!({ "name": "Later", "kind": "percent", "percent": 50, "scope": "all",
                "starts_at": now + Duration::days(1) }),
    )
    .await;
    assert_eq!(later.body["sale"]["status"], "scheduled");
    let over = start(
        &app,
        &lamp.admin,
        json!({ "name": "Over", "kind": "percent", "percent": 40, "scope": "all",
                "starts_at": now - Duration::days(3), "ends_at": now - Duration::days(1) }),
    )
    .await;
    assert_eq!(over.body["sale"]["status"], "ended");
    assert_eq!(website_price(&app, &lamp.product).await.0, 500);
    let cart = app.ready_cart(&lamp.variant, 1).await;
    assert_eq!(app.cart(&cart).await["item_subtotal"], 500);

    // brought forward: live now
    let id = later.body["sale"]["id"].as_str().unwrap();
    let now_on = change(&app, &lamp.admin, id, json!({ "starts_at": null })).await;
    assert_eq!(now_on.body["sale"]["status"], "live");
    assert_eq!(app.cart(&cart).await["item_subtotal"], 250);
}

#[sqlx::test]
async fn a_discount_code_comes_off_the_sale_price_and_vat_is_on_what_is_paid(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Sample lamp", 50_000, None).await;
    let admin = lamp.admin.clone();
    // VAT 15% added on top of the prices
    let vat = app
        .post(
            "/admin/tax",
            Some(&admin),
            json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": false, "number": "" }),
        )
        .await;
    assert_eq!(vat.status, 200, "{}", vat.body);
    sale(
        &app,
        &admin,
        json!({ "name": "Ten", "kind": "percent", "percent": 10, "scope": "all" }),
    )
    .await;
    let code = app
        .post(
            "/admin/discounts",
            Some(&admin),
            json!({ "code": "HALF", "kind": "percent", "percent": 50, "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(code.status, 200, "{}", code.body);

    let cart = app.ready_cart(&lamp.variant, 1).await;
    let applied = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "promo_codes": ["HALF"] }),
        )
        .await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    let shown = &applied.body["cart"];
    // ৳450 on sale, half of it off: ৳225 left, VAT 15% of that = ৳33.75, delivery ৳60
    assert_eq!(shown["item_subtotal"], 450);
    assert_eq!(shown["discount_total"], 225);
    assert_eq!(shown["tax_total"].to_string(), "33.75");
    assert_eq!(shown["total"].to_string(), "318.75");

    let order = app.complete(&cart).await.body["order"].clone();
    assert_eq!(order["item_subtotal"], 450);
    assert_eq!(order["discount_total"], 225);
    assert_eq!(order["total"], shown["total"]);
}
