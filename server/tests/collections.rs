//! Collections: the owner's hand-picked lists of products ("School lunch"). The owner makes, changes and deletes them;
//! the website lists the active ones for its menu row and asks for the products of one.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, Sold, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn make(app: &App, admin: &str, mut body: Value) -> Answer {
    if body.get("key").is_none() {
        body["key"] = json!(Uuid::now_v7());
    }
    app.post("/admin/collections", Some(admin), body).await
}

/// A new collection of these products; gives back its admin id.
async fn collection(
    app: &App,
    admin: &str,
    title: &str,
    products: &[&Sold],
    more: Value,
) -> String {
    let ids: Vec<&str> = products.iter().map(|sold| sold.product.as_str()).collect();
    let mut body = json!({ "title": title, "product_ids": ids });
    for (name, value) in more.as_object().unwrap() {
        body[name] = value.clone();
    }
    let made = make(app, admin, body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["collection"]["id"].as_str().unwrap().to_owned()
}

async fn change(app: &App, admin: &str, id: &str, body: Value) -> Answer {
    app.post(&format!("/admin/collections/{id}"), Some(admin), body)
        .await
}

async fn remove(app: &App, admin: &str, id: &str) -> Answer {
    app.send(
        Method::DELETE,
        &format!("/admin/collections/{id}"),
        Some(admin),
        None,
    )
    .await
}

fn public(id: &str) -> String {
    format!("pcol_{}", id.replace('-', ""))
}

fn titles(list: &Value) -> Vec<String> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|one| one["title"].as_str().unwrap().to_owned())
        .collect()
}

/// The product titles and the count the website gets.
async fn shelf(app: &App, query: &str) -> (Vec<String>, i64) {
    let got = app.store(&format!("/store/products?{query}")).await;
    assert_eq!(got.status, 200, "{query}: {}", got.body);
    (
        titles(&got.body["products"]),
        got.body["count"].as_i64().unwrap(),
    )
}

#[sqlx::test]
async fn the_owner_makes_changes_and_deletes_a_collection(db: PgPool) {
    let app = app(db).await;
    let rice = app.on_sale("Sample rice", 3_000, None).await;
    let admin = rice.admin.clone();
    let tea = app.product_of(&admin, "Sample tea", 1_000, None).await;

    let key = Uuid::now_v7();
    let body = json!({ "title": "  School Lunch ", "description": "For the lunch box",
                       "product_ids": [tea.product, rice.product], "key": key });
    let made = make(&app, &admin, body.clone()).await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["created"], true);
    let shown = &made.body["collection"];
    assert_eq!(shown["title"], "School Lunch");
    assert_eq!(shown["handle"], "school-lunch");
    assert_eq!(shown["description"], "For the lunch box");
    assert_eq!(shown["in_menu"], true);
    assert_eq!(shown["active"], true);
    assert_eq!(shown["position"], 0);
    assert_eq!(shown["product_count"], 2);
    assert_eq!(shown["products"][0]["id"], tea.product.as_str());
    assert_eq!(shown["products"][1]["title"], "Sample rice");
    assert_eq!(shown["products"][1]["published"], true);
    let id = shown["id"].as_str().unwrap().to_owned();

    // the same press again: nothing new
    let again = make(&app, &admin, body).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["collection"]["id"], id.as_str());

    // a made-up address that is taken gets a number, and it goes after the others
    let twin = make(&app, &admin, json!({ "title": "School Lunch" })).await;
    assert_eq!(twin.status, 200, "{}", twin.body);
    assert_eq!(twin.body["collection"]["handle"], "school-lunch-2");
    assert_eq!(twin.body["collection"]["position"], 1);
    assert_eq!(twin.body["collection"]["product_count"], 0);

    // a typed address that is taken is the owner's to change
    let taken = make(
        &app,
        &admin,
        json!({ "title": "Another", "handle": "school-lunch" }),
    )
    .await;
    assert_eq!(taken.status, 422, "{}", taken.body);
    assert_eq!(taken.body["fields"][0]["field"], "handle");

    let changed = change(
        &app,
        &admin,
        &id,
        json!({ "title": "Lunch box", "handle": "lunch-box", "description": "", "in_menu": false,
                "position": 5, "product_ids": [rice.product] }),
    )
    .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    let shown = &changed.body["collection"];
    assert_eq!(shown["handle"], "lunch-box");
    assert_eq!(shown["description"], "");
    assert_eq!(shown["in_menu"], false);
    assert_eq!(shown["position"], 5);
    assert_eq!(shown["product_count"], 1);

    // only what is sent changes
    let off = change(&app, &admin, &id, json!({ "active": false })).await;
    assert_eq!(off.status, 200, "{}", off.body);
    assert_eq!(off.body["collection"]["title"], "Lunch box");
    assert_eq!(off.body["collection"]["product_count"], 1);

    let list = app.get("/admin/collections", Some(&admin)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    assert_eq!(
        titles(&list.body["collections"]),
        ["School Lunch", "Lunch box"]
    );

    assert_eq!(remove(&app, &admin, &id).await.status, 204);
    assert_eq!(remove(&app, &admin, &id).await.status, 404);
    assert_eq!(
        change(&app, &admin, &id, json!({ "active": true }))
            .await
            .status,
        404
    );
    let list = app.get("/admin/collections", Some(&admin)).await;
    assert_eq!(titles(&list.body["collections"]), ["School Lunch"]);
    // the address of a deleted one is free again
    let reused = make(
        &app,
        &admin,
        json!({ "title": "Fresh", "handle": "lunch-box" }),
    )
    .await;
    assert_eq!(reused.status, 200, "{}", reused.body);

    let history: Vec<String> =
        sqlx::query_scalar("SELECT kind FROM activity WHERE kind LIKE 'collection.%' ORDER BY id")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        history,
        [
            "collection.add",
            "collection.add",
            "collection.edit",
            "collection.edit",
            "collection.delete",
            "collection.add"
        ]
    );
}

#[sqlx::test]
async fn bad_input_is_refused_and_nothing_is_saved(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let unknown = Uuid::now_v7();
    for body in [
        json!({ "title": "a" }),
        json!({ "title": "x".repeat(61) }),
        json!({ "title": "Fine", "description": "x".repeat(1001) }),
        json!({ "title": "Fine", "handle": "Not A Handle" }),
        json!({ "title": "Fine", "position": -1 }),
        json!({ "title": "Fine", "product_ids": [unknown] }),
    ] {
        let refused = make(&app, &admin, body.clone()).await;
        assert_eq!(refused.status, 400, "{body}: {}", refused.body);
    }
    let list = app.get("/admin/collections", Some(&admin)).await;
    assert_eq!(list.body["collections"], json!([]));
}

#[sqlx::test]
async fn only_the_owner_may_use_the_admin_addresses(db: PgPool) {
    let app = app(db).await;
    let cashier = app.signed_in("till@example.test", "cashier").await;
    let id = Uuid::now_v7();
    for (method, path) in [
        (Method::GET, "/admin/collections".to_owned()),
        (Method::POST, "/admin/collections".to_owned()),
        (Method::POST, format!("/admin/collections/{id}")),
        (Method::DELETE, format!("/admin/collections/{id}")),
    ] {
        let body = (method == Method::POST).then(|| json!({ "title": "Mine", "key": id }));
        let none = app.send(method.clone(), &path, None, body.clone()).await;
        assert_eq!(none.status, 401, "{method} {path}: {}", none.body);
        let till = app.send(method.clone(), &path, Some(&cashier), body).await;
        assert_eq!(till.status, 403, "{method} {path}: {}", till.body);
    }
}

#[sqlx::test]
async fn one_press_sent_twice_at_once_makes_one_collection(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let body = json!({ "title": "Cleaning Day", "key": Uuid::now_v7() });

    let (one, two) = tokio::join!(
        make(&app, &admin, body.clone()),
        make(&app, &admin, body.clone())
    );

    assert_eq!(
        (one.status, two.status),
        (200, 200),
        "{} {}",
        one.body,
        two.body
    );
    assert_eq!(one.body["collection"]["id"], two.body["collection"]["id"]);
    assert_ne!(one.body["created"], two.body["created"]);
    let list = app.get("/admin/collections", Some(&admin)).await;
    assert_eq!(list.body["collections"].as_array().unwrap().len(), 1);
}

#[sqlx::test]
async fn the_website_lists_the_active_collections_in_their_order(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    collection(&app, &admin, "Zed first", &[], json!({ "position": 0 })).await;
    let second = collection(
        &app,
        &admin,
        "Apple",
        &[],
        json!({ "position": 1, "in_menu": false, "description": "Fruit" }),
    )
    .await;
    collection(&app, &admin, "Banana", &[], json!({ "position": 1 })).await;
    collection(&app, &admin, "Hidden", &[], json!({ "active": false })).await;
    let gone = collection(&app, &admin, "Gone", &[], json!({})).await;
    assert_eq!(remove(&app, &admin, &gone).await.status, 204);

    let got = app.store("/store/collections").await;
    assert_eq!(got.status, 200, "{}", got.body);
    assert_eq!(
        titles(&got.body["collections"]),
        ["Zed first", "Apple", "Banana"]
    );
    assert_eq!(
        (&got.body["count"], &got.body["limit"], &got.body["offset"]),
        (&json!(3), &json!(100), &json!(0))
    );
    assert_eq!(
        got.body["collections"][1],
        json!({ "id": public(&second), "handle": "apple", "title": "Apple", "description": "Fruit",
                "metadata": { "in_menu": false } })
    );

    let page = app.store("/store/collections?limit=1&offset=1").await.body;
    assert_eq!(titles(&page["collections"]), ["Apple"]);
    assert_eq!(page["count"], 3);

    let one = app.store("/store/collections?handle=banana").await.body;
    assert_eq!(titles(&one["collections"]), ["Banana"]);
    assert_eq!(one["count"], 1);
    for handle in ["hidden", "gone", "nothing"] {
        let none = app
            .store(&format!("/store/collections?handle={handle}"))
            .await;
        assert_eq!(none.body["collections"], json!([]), "{handle}");
    }
    assert_eq!(app.get("/store/collections", None).await.status, 400);
}

#[sqlx::test]
async fn the_products_of_a_collection(db: PgPool) {
    let app = app(db).await;
    // made in this order, so "Third" is the newest
    let first = app.on_sale("First", 2_000, None).await;
    let admin = first.admin.clone();
    let second = app.product_of(&admin, "Second", 1_000, Some(0)).await;
    let third = app.product_of(&admin, "Third", 3_000, None).await;
    app.product_of(&admin, "Outside", 500, None).await;
    let lunch = collection(&app, &admin, "Lunch", &[&first, &third, &second], json!({})).await;
    let other = collection(&app, &admin, "Other", &[&first], json!({})).await;
    let in_lunch = format!("collection_id[]={}", public(&lunch));

    assert_eq!(
        shelf(&app, &in_lunch).await,
        (vec!["Third".into(), "Second".into(), "First".into()], 3)
    );
    assert_eq!(
        shelf(&app, &format!("{in_lunch}&order=price")).await.0,
        ["Second", "First", "Third"]
    );
    assert_eq!(
        shelf(&app, &format!("{in_lunch}&limit=1&offset=1")).await,
        (vec!["Second".into()], 3)
    );
    assert_eq!(
        shelf(&app, &format!("{in_lunch}&in_stock=true")).await,
        (vec!["Third".into(), "First".into()], 2)
    );
    assert_eq!(
        shelf(
            &app,
            &format!("{in_lunch}&collection_id[]={}", public(&other))
        )
        .await
        .1,
        3,
        "a product in two of them is listed once"
    );
    // an id that is no collection, or not an id at all, matches nothing
    for query in [
        format!("collection_id[]={}", public(&Uuid::now_v7().to_string())),
        "collection_id[]=pcol_a".to_owned(),
    ] {
        assert_eq!(shelf(&app, &query).await, (vec![], 0), "{query}");
    }

    // a deleted product leaves its collections
    let deleted = app
        .send(
            Method::DELETE,
            &format!("/admin/products/{}", third.product),
            Some(&admin),
            None,
        )
        .await;
    assert!(deleted.status < 300, "{}", deleted.body);
    assert_eq!(shelf(&app, &in_lunch).await.1, 2);
    let list = app.get("/admin/collections", Some(&admin)).await;
    assert_eq!(list.body["collections"][0]["product_count"], 2);

    // switched off or deleted: its address gives nothing
    assert_eq!(
        change(&app, &admin, &lunch, json!({ "active": false }))
            .await
            .status,
        200
    );
    assert_eq!(shelf(&app, &in_lunch).await.1, 0);
    assert_eq!(remove(&app, &admin, &other).await.status, 204);
    assert_eq!(
        shelf(&app, &format!("collection_id[]={}", public(&other)))
            .await
            .1,
        0
    );
}
