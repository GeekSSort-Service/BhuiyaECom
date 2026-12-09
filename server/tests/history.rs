//! History: who changed what, written in the same transaction as the change (spec/06 2.1).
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

async fn setup(db: PgPool) -> (App, Sold) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 10_000, Some(10)).await;
    (app, sold)
}

async fn history(app: &App, owner: &str, query: &str) -> Value {
    let answer = app
        .get(&format!("/admin/history{query}"), Some(owner))
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

fn kinds(history: &Value) -> Vec<String> {
    history["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|line| line["kind"].as_str().unwrap().to_owned())
        .collect()
}

#[sqlx::test]
async fn each_change_by_hand_leaves_a_line_with_who_did_it(db: PgPool) {
    let (app, sold) = setup(db).await;
    let owner = sold.admin.as_str();
    let variant = sold.variant.strip_prefix("variant_").unwrap();

    let ok = |status: u16| assert_eq!(status, 200);
    ok(app
        .post(
            &format!("/admin/variants/{variant}"),
            Some(owner),
            json!({ "price_paisa": 12_000 }),
        )
        .await
        .status);
    ok(app
        .post(
            &format!("/admin/variants/{variant}/stock"),
            Some(owner),
            json!({ "count": 7 }),
        )
        .await
        .status);
    ok(app
        .post(
            &format!("/admin/products/{}", sold.product),
            Some(owner),
            json!({ "title": "Better soap" }),
        )
        .await
        .status);
    ok(app
        .post("/admin/categories", Some(owner), json!({ "name": "Care" }))
        .await
        .status);
    ok(app
        .post(
            "/admin/delivery",
            Some(owner),
            json!({ "inside_fee_paisa": 7_000, "outside_fee_paisa": 12_000, "free_over_paisa": 0 }),
        )
        .await
        .status);
    ok(app
        .post(
            "/admin/staff",
            Some(owner),
            json!({ "name": "New person", "email": "new@example.test", "role": "cashier" }),
        )
        .await
        .status);
    let cart = app.ready_cart(&sold.variant, 1).await;
    ok(app.complete(&cart).await.status);
    let order: String = sqlx::query_scalar("SELECT id::text FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    ok(app
        .post(
            &format!("/admin/orders/{order}/confirm"),
            Some(owner),
            json!({}),
        )
        .await
        .status);
    // saying it twice is not two changes
    ok(app
        .post(
            &format!("/admin/orders/{order}/confirm"),
            Some(owner),
            json!({}),
        )
        .await
        .status);

    let seen = history(&app, owner, "").await;
    // newest first
    assert_eq!(
        kinds(&seen),
        [
            "order.confirmed",
            "staff.add",
            "delivery.change",
            "category.add",
            "product.change",
            "stock.count",
            "variant.change",
            "product.add",
        ]
    );
    assert_eq!(seen["count"], 8);
    let count = &seen["items"][5];
    assert_eq!(count["title"], "Stock counted: Soap");
    assert_eq!(count["detail"], "7 pieces");
    assert_eq!(count["by"], "Test person");
    let price = &seen["items"][6];
    assert_eq!(price["detail"], "price ৳100 → ৳120");
}

#[sqlx::test]
async fn it_can_be_narrowed_by_area_words_and_day(db: PgPool) {
    let (app, sold) = setup(db).await;
    let owner = sold.admin.as_str();
    app.post("/admin/categories", Some(owner), json!({ "name": "Care" }))
        .await;
    app.post(
        "/admin/delivery",
        Some(owner),
        json!({ "inside_fee_paisa": 7_000, "outside_fee_paisa": 12_000, "free_over_paisa": 0 }),
    )
    .await;

    assert_eq!(
        kinds(&history(&app, owner, "?area=settings").await),
        ["delivery.change"]
    );
    assert_eq!(
        kinds(&history(&app, owner, "?area=stock").await),
        ["category.add", "product.add"]
    );
    assert_eq!(
        kinds(&history(&app, owner, "?q=care").await),
        ["category.add"]
    );
    // per cent and underscore are ordinary characters in what is typed
    assert_eq!(history(&app, owner, "?q=%25").await["count"], 0);

    let today: String = sqlx::query_scalar("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(
        history(&app, owner, &format!("?from={today}&to={today}")).await["count"],
        3
    );
    assert_eq!(history(&app, owner, "?to=2000-01-01").await["count"], 0);

    let paged = history(&app, owner, "?limit=1&offset=1").await;
    assert_eq!(paged["count"], 3);
    assert_eq!(kinds(&paged), ["category.add"]);
}

#[sqlx::test]
async fn only_the_owner_reads_it_and_nobody_changes_it(db: PgPool) {
    let (app, sold) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(app.get("/admin/history", None).await.status, 401);
    assert_eq!(app.get("/admin/history", Some(&cashier)).await.status, 403);
    for query in [
        "?area=money",
        "?from=yesterday",
        "?to=2026-13-01",
        "?limit=0",
    ] {
        let refused = app
            .send(
                Method::GET,
                &format!("/admin/history{query}"),
                Some(&sold.admin),
                None,
            )
            .await;
        assert_eq!(refused.status, 400, "{query}: {}", refused.body);
    }
    for change in ["UPDATE activity SET title = 'x'", "DELETE FROM activity"] {
        assert!(sqlx::query(change).execute(&app.db).await.is_err());
    }
}

#[sqlx::test]
async fn saving_a_category_without_changing_it_leaves_no_line(db: PgPool) {
    let (app, sold) = setup(db).await;
    let owner = sold.admin.as_str();
    let made = app
        .post("/admin/categories", Some(owner), json!({ "name": "Care" }))
        .await;
    let path = format!(
        "/admin/categories/{}",
        made.body["category"]["id"].as_str().unwrap()
    );
    for same in [
        json!({}),
        json!({ "name": "Care", "active": true }),
        json!({ "parent_id": null }),
    ] {
        let saved = app.post(&path, Some(owner), same.clone()).await;
        assert_eq!(saved.status, 200, "{same}: {}", saved.body);
    }
    assert_eq!(history(&app, owner, "?q=changed").await["count"], 0);
    app.post(&path, Some(owner), json!({ "active": false }))
        .await;
    assert_eq!(history(&app, owner, "?q=changed").await["count"], 1);
}
