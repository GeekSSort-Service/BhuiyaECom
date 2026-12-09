//! Size guides: a measurement table the owner types once per kind of product (a category), shown on its products.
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
use uuid::Uuid;

async fn owner(app: &App) -> String {
    app.signed_in("owner@example.test", "owner").await
}

async fn category(app: &App, owner: &str, name: &str, parent: Option<&str>) -> String {
    let made = app
        .post(
            "/admin/categories",
            Some(owner),
            json!({ "name": name, "parent_id": parent }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["category"]["id"].as_str().unwrap().to_owned()
}

/// A published product in these categories; the website's id of it.
async fn product(app: &App, owner: &str, title: &str, categories: &[&str]) -> String {
    let made = app
        .post(
            "/admin/products",
            Some(owner),
            json!({ "title": title, "status": "published", "category_ids": categories,
                    "variants": [{ "title": "Default", "price_paisa": 50_000, "stock": 1 }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    format!(
        "prod_{}",
        made.body["product"]["id"]
            .as_str()
            .unwrap()
            .replace('-', "")
    )
}

fn shirts(request: Uuid, categories: &[&str]) -> Value {
    json!({ "request_id": request, "title": "Shirts", "columns": ["Size", "Chest (in)"],
            "rows": [["M", "40"], ["L", "42"]], "note": "Measured flat", "category_ids": categories })
}

async fn guide_of(app: &App, product: &str) -> Value {
    let got = app
        .store(&format!("/store/kc/products/{product}/size-guide"))
        .await;
    assert_eq!(got.status, 200, "{}", got.body);
    got.body["size_guide"].clone()
}

async fn count(app: &App) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM size_guides")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn a_guide_is_shown_on_the_products_of_its_category_and_those_below_it(db: PgPool) {
    let app = app(db).await;
    let owner = owner(&app).await;
    let clothes = category(&app, &owner, "Clothes", None).await;
    let men = category(&app, &owner, "Men", Some(&clothes)).await;
    let food = category(&app, &owner, "Food", None).await;
    let shirt = product(&app, &owner, "Sample shirt", &[&men]).await;
    let honey = product(&app, &owner, "Sample honey", &[&food]).await;

    let made = app
        .post(
            "/admin/size-guides",
            Some(&owner),
            shirts(Uuid::now_v7(), &[&clothes]),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["guides"][0]["category_ids"], json!([clothes]));

    assert_eq!(
        guide_of(&app, &shirt).await,
        json!({ "title": "Shirts", "columns": ["Size", "Chest (in)"], "rows": [["M", "40"], ["L", "42"]], "note": "Measured flat" })
    );
    assert_eq!(guide_of(&app, &honey).await, Value::Null);
}

#[sqlx::test]
async fn saving_twice_makes_one_guide_and_it_can_be_changed_and_removed(db: PgPool) {
    let app = app(db).await;
    let owner = owner(&app).await;
    let clothes = category(&app, &owner, "Clothes", None).await;
    let shirt = product(&app, &owner, "Sample shirt", &[&clothes]).await;
    let body = shirts(Uuid::now_v7(), &[&clothes]);

    for _ in 0..2 {
        let made = app
            .post("/admin/size-guides", Some(&owner), body.clone())
            .await;
        assert_eq!(made.status, 200, "{}", made.body);
    }
    assert_eq!(count(&app).await, 1);
    let list = app.get("/admin/size-guides", Some(&owner)).await;
    let id = list.body["guides"][0]["id"].as_str().unwrap().to_owned();

    let mut changed = shirts(Uuid::now_v7(), &[&clothes]);
    changed["rows"] = json!([["XL", "44"]]);
    let saved = app
        .post(&format!("/admin/size-guides/{id}"), Some(&owner), changed)
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(guide_of(&app, &shirt).await["rows"], json!([["XL", "44"]]));

    let removed = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/size-guides/{id}"),
            Some(&owner),
            None,
        )
        .await;
    assert_eq!(removed.status, 200, "{}", removed.body);
    assert_eq!(guide_of(&app, &shirt).await, Value::Null);
    assert_eq!(count(&app).await, 0);
}

#[sqlx::test]
async fn a_broken_table_is_refused(db: PgPool) {
    let app = app(db).await;
    let owner = owner(&app).await;
    for (why, field, value) in [
        ("no name", "title", json!(" ")),
        ("one column", "columns", json!(["Size"])),
        ("no rows", "rows", json!([])),
        ("a short row", "rows", json!([["M"]])),
        (
            "an unknown category",
            "category_ids",
            json!([Uuid::now_v7()]),
        ),
    ] {
        let mut body = shirts(Uuid::now_v7(), &[]);
        body[field] = value;
        let refused = app.post("/admin/size-guides", Some(&owner), body).await;
        assert_eq!(refused.status, 400, "{why}: {}", refused.body);
    }
    assert_eq!(count(&app).await, 0);
}

#[sqlx::test]
async fn only_the_owner_may_change_guides(db: PgPool) {
    let app = app(db).await;
    let body = shirts(Uuid::now_v7(), &[]);
    assert_eq!(app.get("/admin/size-guides", None).await.status, 401);
    let cashier = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(
        app.post("/admin/size-guides", Some(&cashier), body)
            .await
            .status,
        403
    );
    assert_eq!(count(&app).await, 0);
}
