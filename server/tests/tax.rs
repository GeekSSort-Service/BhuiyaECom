//! VAT, GST or sales tax (spec/04 4.10, spec/08 §2.8): off by default; inside the prices or on top; a product's own
//! rate; the month's figures for the tax office. Amounts are paisa, rates hundredths of a percent.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn set(app: &App, admin: &str, body: Value) -> Value {
    let answer = app.post("/admin/tax", Some(admin), body).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

/// Orders one piece and gives back the order as the website reads it.
async fn order_one(app: &App, variant: &str) -> Value {
    let cart = app.ready_cart(variant, 1).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    placed.body["order"].clone()
}

#[sqlx::test]
async fn the_shop_charges_no_tax_until_the_owner_says_so(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let read = app.get("/admin/tax", Some(&soap.admin)).await;
    assert_eq!(read.status, 200, "{}", read.body);
    assert_eq!(
        read.body["settings"],
        json!({ "on": false, "country": "bd", "name": "VAT", "rate_bp": 0, "included": true, "number": "" })
    );
    assert_eq!(
        app.store("/store/kc/tax").await.body,
        json!({ "tax": { "on": false, "name": "VAT", "rate": 0, "included": true } })
    );
    let order = order_one(&app, &soap.variant).await;
    assert_eq!(order["tax_total"], 0);
    assert_eq!(order["total"], 115 + 60);
}

#[sqlx::test]
async fn vat_inside_the_prices_changes_nothing_the_customer_pays(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let bread = app.product_of(&soap.admin, "Bread", 10_000, None).await;
    set(
        &app,
        &soap.admin,
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "000000001-0101" }),
    )
    .await;
    // bread is exempt
    let exempt = app
        .post(
            "/admin/tax/products",
            Some(&soap.admin),
            json!({ "product_id": bread.product, "rate_bp": 0 }),
        )
        .await;
    assert_eq!(exempt.status, 200, "{}", exempt.body);

    let order = order_one(&app, &soap.variant).await;
    assert_eq!(order["tax_total"], 15);
    assert_eq!(order["total"], 115 + 60);
    assert_eq!(order["items"][0]["is_tax_inclusive"], true);
    let bread_order = order_one(&app, &bread.variant).await;
    assert_eq!(bread_order["tax_total"], 0);

    let line_tax: i64 =
        sqlx::query_scalar("SELECT tax_paisa FROM order_items WHERE title = 'Soap'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(line_tax, 1_500);
    assert_eq!(
        app.store("/store/kc/tax").await.body,
        json!({ "tax": { "on": true, "name": "VAT", "rate": 15, "included": true } })
    );

    let listed = app.get("/admin/tax/products", Some(&soap.admin)).await.body;
    assert_eq!(listed["products"][0]["title"], "Bread");
    assert_eq!(listed["products"][0]["rate_bp"], 0);
}

#[sqlx::test]
async fn tax_on_top_is_added_and_the_month_shows_what_to_pay(db: PgPool) {
    let app = app(db).await;
    let lamp = app.on_sale("Lamp", 100_000, Some(5)).await;
    set(
        &app,
        &lamp.admin,
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 750, "included": false, "number": "" }),
    )
    .await;
    let cart = app.ready_cart(&lamp.variant, 2).await;
    let shown = app.store(&format!("/store/carts/{cart}")).await.body;
    // 7.5% of ৳2,000 = ৳150 on top; delivery is not taxed
    assert_eq!(shown["cart"]["tax_total"], 150);
    assert_eq!(shown["cart"]["total"], 2_000 + 60 + 150);
    let placed = app.complete(&cart).await.body;
    assert_eq!(placed["order"]["total"], 2_210);

    // the supplier's VAT on a purchase this month comes off what is owed
    let lamp_variant: String = sqlx::query_scalar("SELECT id::text FROM variants LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let today: String = sqlx::query_scalar("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let bought = app
        .post(
            "/admin/purchases",
            Some(&lamp.admin),
            json!({ "supplier": "A", "bought_on": today, "paid_paisa": 0, "tax_paisa": 4_000,
                    "items": [{ "variant_id": lamp_variant, "quantity": 1, "cost_paisa": 50_000 }],
                    "key": uuid::Uuid::now_v7() }),
        )
        .await;
    assert_eq!(bought.status, 200, "{}", bought.body);

    let month = app.get("/admin/tax", Some(&lamp.admin)).await.body;
    let now = &month["this_month"];
    assert_eq!(now["orders"], 1);
    assert_eq!(now["sales_paisa"], 221_000);
    assert_eq!(now["collected_paisa"], 15_000);
    assert_eq!(now["paid_paisa"], 4_000);
    assert_eq!(now["to_pay_paisa"], 11_000);
    assert_eq!(now["credit_paisa"], 0);
    assert_eq!(month["last_month"]["orders"], 0);
}

#[sqlx::test]
async fn a_whole_category_can_be_set_and_put_back(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 10_000, None).await;
    let made = app
        .post(
            "/admin/categories",
            Some(&soap.admin),
            json!({ "name": "Food" }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    let category = made.body["category"]["id"].as_str().unwrap().to_owned();
    app.post(
        &format!("/admin/products/{}", soap.product),
        Some(&soap.admin),
        json!({ "category_ids": [category] }),
    )
    .await;

    let set_all = app
        .post(
            "/admin/tax/category",
            Some(&soap.admin),
            json!({ "category_id": category, "rate_bp": 500 }),
        )
        .await;
    assert_eq!(set_all.status, 200, "{}", set_all.body);
    assert_eq!(set_all.body["products"], 1);
    let back = app
        .post(
            "/admin/tax/category",
            Some(&soap.admin),
            json!({ "category_id": category, "rate_bp": null }),
        )
        .await;
    assert_eq!(back.body["products"], 1);
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM product_tax_rates")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
    let history = app
        .get("/admin/history?area=settings", Some(&soap.admin))
        .await
        .body;
    assert_eq!(
        history["items"][0]["title"],
        "Tax rate of a category put back"
    );
}

#[sqlx::test]
async fn wrong_settings_are_refused_and_tax_is_the_owners(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let good = json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "" });
    for wrong in [
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 0, "included": true, "number": "" }),
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 5_001, "included": true, "number": "" }),
        json!({ "on": true, "country": "b", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "" }),
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "x".repeat(41) }),
    ] {
        let refused = app.post("/admin/tax", Some(&admin), wrong.clone()).await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }
    // switching off keeps the rate for next time
    set(&app, &admin, good).await;
    let off = set(
        &app,
        &admin,
        json!({ "on": false, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "" }),
    )
    .await;
    assert_eq!(off["settings"]["rate_bp"], 1_500);
    assert_eq!(off["settings"]["on"], false);

    for path in ["/admin/tax", "/admin/tax/products"] {
        assert_eq!(app.get(path, Some(&cashier)).await.status, 403, "{path}");
        assert_eq!(app.get(path, None).await.status, 401, "{path}");
    }
    let lines = app
        .get("/admin/history?area=settings&q=tax", Some(&admin))
        .await
        .body;
    assert_eq!(lines["count"], 2);
}

#[sqlx::test]
async fn profit_leaves_out_the_vat_inside_the_prices(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    sqlx::query("UPDATE variants SET cost_paisa = 5000")
        .execute(&app.db)
        .await
        .unwrap();
    set(
        &app,
        &soap.admin,
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "" }),
    )
    .await;
    order_one(&app, &soap.variant).await;
    let today = app.get("/admin/dashboard?days=7", Some(&soap.admin)).await;
    assert_eq!(today.status, 200, "{}", today.body);
    // sold for ৳115 of which ৳15 is VAT: ৳100 is the shop's, less ৳50 cost
    assert_eq!(today.body["profit"]["today"]["sales_paisa"], 10_000);
    assert_eq!(today.body["profit"]["today"]["profit_paisa"], 5_000);
}
