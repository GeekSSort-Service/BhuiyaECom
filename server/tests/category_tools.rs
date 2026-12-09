//! The Categories page's tools: how many products each has, choosing its products, deleting one, a name used twice
//! in the same place, and one level of subcategories only.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

async fn add(app: &App, owner: &str, body: Value) -> String {
    let made = app.post("/admin/categories", Some(owner), body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["category"]["id"].as_str().unwrap().to_owned()
}

async fn listed(app: &App, owner: &str, id: &str) -> Value {
    let list = app.get("/admin/categories", Some(owner)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    list.body["categories"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == id)
        .cloned()
        .unwrap_or(Value::Null)
}

async fn choose(app: &App, owner: &str, id: &str, add: &[&str], remove: &[&str]) -> common::Answer {
    app.post(
        &format!("/admin/categories/{id}/products"),
        Some(owner),
        json!({ "add": add, "remove": remove }),
    )
    .await
}

async fn delete(app: &App, owner: &str, id: &str) -> common::Answer {
    app.send(
        Method::DELETE,
        &format!("/admin/categories/{id}"),
        Some(owner),
        None,
    )
    .await
}

#[sqlx::test]
async fn the_list_counts_each_categorys_products_and_products_can_be_chosen(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&owner, "Sample Soap", 19_900, Some(5)).await;
    let oil = app.product_of(&owner, "Sample Oil", 29_900, Some(5)).await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    assert_eq!(listed(&app, &owner, &care).await["products"], 0);

    let chosen = choose(&app, &owner, &care, &[&soap.product, &oil.product], &[]).await;
    assert_eq!(chosen.status, 200, "{}", chosen.body);
    assert_eq!(chosen.body["products"], 2);
    assert_eq!(listed(&app, &owner, &care).await["products"], 2);

    // the same again changes nothing; taking one out leaves the other
    assert_eq!(
        choose(&app, &owner, &care, &[&soap.product], &[])
            .await
            .body["products"],
        2
    );
    let fewer = choose(&app, &owner, &care, &[], &[&oil.product]).await;
    assert_eq!(fewer.body["products"], 1);

    // the product shows its category
    let product = app
        .get(&format!("/admin/products/{}", soap.product), Some(&owner))
        .await;
    assert_eq!(
        product.body["product"]["categories"][0]["id"],
        care.as_str(),
        "{}",
        product.body
    );

    let history = app.get("/admin/history?limit=5", Some(&owner)).await;
    assert!(
        history.body.to_string().contains("Products of Care"),
        "{}",
        history.body
    );

    let unknown = choose(
        &app,
        &owner,
        &care,
        &["0190a0b0-0000-7000-8000-000000000000"],
        &[],
    )
    .await;
    assert_eq!(unknown.status, 400, "{}", unknown.body);
}

#[sqlx::test]
async fn a_category_is_deleted_with_its_products_let_go_but_not_while_it_has_subcategories(
    db: PgPool,
) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&owner, "Sample Soap", 19_900, Some(5)).await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    let hair = add(&app, &owner, json!({ "name": "Hair", "parent_id": care })).await;
    choose(&app, &owner, &hair, &[&soap.product], &[]).await;

    let refused = delete(&app, &owner, &care).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert!(refused.message().contains("subcategor"), "{}", refused.body);

    let gone = delete(&app, &owner, &hair).await;
    assert_eq!(gone.status, 200, "{}", gone.body);
    assert_eq!(listed(&app, &owner, &hair).await, Value::Null);
    // the product stays, without the category
    let product = app
        .get(&format!("/admin/products/{}", soap.product), Some(&owner))
        .await;
    assert_eq!(product.status, 200);
    assert_eq!(
        product.body["product"]["categories"],
        json!([]),
        "{}",
        product.body
    );

    assert_eq!(delete(&app, &owner, &care).await.status, 200);
    assert_eq!(delete(&app, &owner, &care).await.status, 404);
    let history = app.get("/admin/history?limit=5", Some(&owner)).await;
    assert!(
        history.body.to_string().contains("Category deleted: Hair"),
        "{}",
        history.body
    );
}

#[sqlx::test]
async fn a_category_an_automatic_sale_uses_is_not_deleted(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&owner, "Sample Soap", 19_900, Some(5)).await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    choose(&app, &owner, &care, &[&soap.product], &[]).await;
    let sale = app
        .post(
            "/admin/sales",
            Some(&owner),
            json!({ "key": uuid::Uuid::now_v7(), "name": "Sample sale", "kind": "percent", "percent": 10, "scope": "category", "category_ids": [care] }),
        )
        .await;
    assert_eq!(sale.status, 200, "{}", sale.body);

    let refused = delete(&app, &owner, &care).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert!(refused.message().contains("sale"), "{}", refused.body);
}

#[sqlx::test]
async fn a_name_is_used_once_in_the_same_place(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    let food = add(&app, &owner, json!({ "name": "Food" })).await;
    add(&app, &owner, json!({ "name": "Oils", "parent_id": care })).await;

    let twice = app
        .post(
            "/admin/categories",
            Some(&owner),
            json!({ "name": "  care " }),
        )
        .await;
    assert_eq!(twice.status, 422, "{}", twice.body);
    assert_eq!(twice.body["fields"][0]["field"], "name", "{}", twice.body);
    let inside = app
        .post(
            "/admin/categories",
            Some(&owner),
            json!({ "name": "OILS", "parent_id": care }),
        )
        .await;
    assert_eq!(inside.status, 422, "{}", inside.body);
    // the same name under another category is fine
    add(&app, &owner, json!({ "name": "Oils", "parent_id": food })).await;

    let renamed = app
        .post(
            &format!("/admin/categories/{food}"),
            Some(&owner),
            json!({ "name": "Care" }),
        )
        .await;
    assert_eq!(renamed.status, 422, "{}", renamed.body);
    // its own name again is not a clash
    let same = app
        .post(
            &format!("/admin/categories/{food}"),
            Some(&owner),
            json!({ "name": "Food" }),
        )
        .await;
    assert_eq!(same.status, 200, "{}", same.body);
}

#[sqlx::test]
async fn a_subcategory_has_no_subcategories_of_its_own(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    let hair = add(&app, &owner, json!({ "name": "Hair", "parent_id": care })).await;

    let deeper = app
        .post(
            "/admin/categories",
            Some(&owner),
            json!({ "name": "Shampoo", "parent_id": hair }),
        )
        .await;
    assert_eq!(deeper.status, 400, "{}", deeper.body);
    assert_eq!(
        deeper.body["fields"][0]["field"], "parent_id",
        "{}",
        deeper.body
    );

    // a top category with subcategories is not put inside another
    let food = add(&app, &owner, json!({ "name": "Food" })).await;
    let moved = app
        .post(
            &format!("/admin/categories/{care}"),
            Some(&owner),
            json!({ "parent_id": food }),
        )
        .await;
    assert_eq!(moved.status, 400, "{}", moved.body);
    // nor inside itself
    let itself = app
        .post(
            &format!("/admin/categories/{food}"),
            Some(&owner),
            json!({ "parent_id": food }),
        )
        .await;
    assert_eq!(itself.status, 400, "{}", itself.body);
    let unknown = app
        .post(
            "/admin/categories",
            Some(&owner),
            json!({ "name": "Lost", "parent_id": "0190a0b0-0000-7000-8000-000000000000" }),
        )
        .await;
    assert_eq!(unknown.status, 400, "{}", unknown.body);
}

#[sqlx::test]
async fn a_cashier_cannot_change_categories(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    assert_eq!(delete(&app, &cashier, &care).await.status, 403);
    assert_eq!(choose(&app, &cashier, &care, &[], &[]).await.status, 403);
}
