//! Products, categories, pictures and stock: added in the admin, read by the website (PHASE-1 step 6).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

async fn owner(app: &App) -> String {
    app.signed_in("owner@example.test", "owner").await
}

async fn add(app: &App, token: &str, path: &str, body: Value) -> Value {
    let answer = app.post(path, Some(token), body.clone()).await;
    assert_eq!(answer.status, 200, "{path} {body}: {}", answer.body);
    answer.body
}

async fn category(app: &App, token: &str, name: &str, parent: Option<&str>) -> String {
    let made = add(
        app,
        token,
        "/admin/categories",
        json!({ "name": name, "parent_id": parent }),
    )
    .await;
    made["category"]["id"].as_str().unwrap().to_owned()
}

/// A published product with one variant at 450 taka, unless the body says otherwise.
async fn product(app: &App, token: &str, title: &str, extra: Value) -> Value {
    let mut body = json!({ "title": title, "status": "published",
                           "variants": [{ "title": "Default", "price_paisa": 45_000 }] });
    for (key, value) in extra.as_object().unwrap() {
        body[key] = value.clone();
    }
    add(app, token, "/admin/products", body).await["product"].clone()
}

fn titles(list: &Value) -> Vec<&str> {
    list["products"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["title"].as_str().unwrap())
        .collect()
}

fn hex(admin_id: &Value) -> String {
    admin_id.as_str().unwrap().replace('-', "")
}

#[sqlx::test]
async fn a_published_product_shows_in_the_store_and_a_draft_does_not(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let skin = category(&app, &token, "Skin care", None).await;

    let made = product(
        &app,
        &token,
        "Sample Cream 50 g",
        json!({ "description": "For testing.", "subtitle": "Small jar", "category_ids": [skin] }),
    )
    .await;
    product(&app, &token, "Hidden draft", json!({ "status": "draft" })).await;

    let list = app.store("/store/products").await;

    assert_eq!(list.status, 200, "{}", list.body);
    assert_eq!(titles(&list.body), ["Sample Cream 50 g"]);
    assert_eq!(list.body["count"], 1);
    let shown = &list.body["products"][0];
    assert_eq!(shown["id"], format!("prod_{}", hex(&made["id"])));
    assert!(
        shown["handle"]
            .as_str()
            .unwrap()
            .starts_with("sample-cream-50-g-"),
        "{shown}"
    );
    assert_eq!(shown["subtitle"], "Small jar");
    assert_eq!(shown["thumbnail"], Value::Null);
    assert_eq!(shown["categories"][0]["handle"], "skin-care");
    assert_eq!(shown["options"], json!([]));
    assert_eq!(shown["collection"], Value::Null);
    assert_eq!(shown["tags"], json!([]));
    assert_eq!(shown["metadata"], json!({}));
    let variant = &shown["variants"][0];
    assert!(variant["id"].as_str().unwrap().starts_with("variant_"));
    assert_eq!(variant["options"], json!([]));
    assert_eq!(variant["manage_inventory"], false);
    assert_eq!(variant.get("inventory_quantity"), None);
    assert_eq!(
        variant["calculated_price"],
        json!({ "calculated_amount": 450, "original_amount": 450, "currency_code": "pgk",
                "calculated_price": { "price_list_type": null } })
    );
}

#[sqlx::test]
async fn money_is_written_in_taka_as_a_plain_number(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    product(
        &app,
        &token,
        "Priced",
        json!({ "variants": [{ "title": "Default", "price_paisa": 54_405, "compare_at_paisa": 60_000 }] }),
    )
    .await;

    let text = app
        .raw(Method::GET, "/store/products")
        .header("x-publishable-api-key", common::PUBLISHABLE_KEY)
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    // not 600.0, not "600"
    for part in [
        r#""calculated_amount":544.05,"#,
        r#""original_amount":600,"#,
        r#""price_list_type":"sale""#,
    ] {
        assert!(text.contains(part), "{part} not in {text}");
    }
}

#[sqlx::test]
async fn several_variants_get_selection_buttons_built_from_their_names(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    product(
        &app,
        &token,
        "Shirt",
        json!({ "variants": [{ "title": "Small", "price_paisa": 100, "stock": 3 },
                              { "title": "Large", "price_paisa": 200, "stock": 0 }] }),
    )
    .await;

    let shown = app.store("/store/products").await.body["products"][0].clone();

    let option = &shown["options"][0];
    assert_eq!(option["title"], "Option");
    let values: Vec<&str> = option["values"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["value"].as_str().unwrap())
        .collect();
    assert_eq!(values, ["Small", "Large"]);
    for (variant, name, left) in [
        (&shown["variants"][0], "Small", 3),
        (&shown["variants"][1], "Large", 0),
    ] {
        assert_eq!(variant["title"], name);
        assert_eq!(variant["manage_inventory"], true);
        assert_eq!(variant["inventory_quantity"], left);
        assert_eq!(variant["options"][0]["option_id"], option["id"]);
        assert_eq!(variant["options"][0]["value"], name);
    }

    let twice = app
        .post(
            "/admin/products",
            Some(&token),
            json!({ "title": "Twin", "variants": [{ "title": "Same", "price_paisa": 1 }, { "title": "Same", "price_paisa": 2 }] }),
        )
        .await;
    assert_eq!(twice.status, 422, "{}", twice.body);
    // nothing half made is left behind
    let products: i64 = sqlx::query_scalar("SELECT count(*) FROM products")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(products, 1);
}

#[sqlx::test]
async fn the_list_can_keep_only_what_is_in_stock_or_on_sale(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    // not counted (no "stock"): always available; counted: only while some is left
    product(&app, &token, "Plain", json!({})).await;
    product(
        &app,
        &token,
        "Counted",
        json!({ "variants": [{ "title": "a", "price_paisa": 100, "stock": 3 }] }),
    )
    .await;
    product(
        &app,
        &token,
        "Gone",
        json!({ "variants": [{ "title": "a", "price_paisa": 100, "stock": 0 }] }),
    )
    .await;
    // one option sold out, another not: the product can still be bought
    product(
        &app,
        &token,
        "Mixed",
        json!({ "variants": [{ "title": "a", "price_paisa": 100, "stock": 0 },
                              { "title": "b", "price_paisa": 100, "stock": 2 }] }),
    )
    .await;
    product(
        &app,
        &token,
        "Old price",
        json!({ "variants": [{ "title": "a", "price_paisa": 100, "compare_at_paisa": 150 }] }),
    )
    .await;
    // an old price that is not higher is no saving
    product(
        &app,
        &token,
        "Same price",
        json!({ "variants": [{ "title": "a", "price_paisa": 100, "compare_at_paisa": 100 }] }),
    )
    .await;

    for (query, expected) in [
        (
            "in_stock=true",
            vec!["Same price", "Old price", "Mixed", "Counted", "Plain"],
        ),
        ("on_sale=true", vec!["Old price"]),
        ("in_stock=true&on_sale=true", vec!["Old price"]),
        // anything but "true" is no filter
        (
            "in_stock=false",
            vec![
                "Same price",
                "Old price",
                "Mixed",
                "Gone",
                "Counted",
                "Plain",
            ],
        ),
    ] {
        let got = app.store(&format!("/store/products?{query}")).await;
        assert_eq!(got.status, 200, "{query}: {}", got.body);
        assert_eq!(titles(&got.body), expected, "{query}");
        assert_eq!(got.body["count"], expected.len(), "{query}");
    }

    // a live automatic sale puts everything it covers on sale
    let sale = app
        .post(
            "/admin/sales",
            Some(&token),
            json!({ "name": "All", "kind": "percent", "percent": 10, "scope": "all", "key": uuid::Uuid::now_v7() }),
        )
        .await;
    assert_eq!(sale.status, 200, "{}", sale.body);
    let got = app.store("/store/products?on_sale=true").await;
    assert_eq!(got.body["count"], 6);
}

#[sqlx::test]
async fn the_list_can_be_filtered_searched_and_paged(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let parent = category(&app, &token, "Parent", None).await;
    let child = category(&app, &token, "Child", Some(&parent)).await;
    let first = product(
        &app,
        &token,
        "Apple 100%",
        json!({ "category_ids": [parent], "handle": "apple" }),
    )
    .await;
    product(
        &app,
        &token,
        "Banana",
        json!({ "category_ids": [child], "handle": "banana",
            "variants": [{ "title": "Default", "price_paisa": 1, "sku": "FRUIT-2" }] }),
    )
    .await;
    product(
        &app,
        &token,
        "Cherry_x",
        json!({ "handle": "cherry", "description": "a red fruit" }),
    )
    .await;

    let pcat = |id: &str| format!("pcat_{}", id.replace('-', ""));
    let prod = format!("prod_{}", hex(&first["id"]));
    for (query, expected) in [
        // newest first unless asked
        ("".to_owned(), vec!["Cherry_x", "Banana", "Apple 100%"]),
        (
            "order=created_at".to_owned(),
            vec!["Apple 100%", "Banana", "Cherry_x"],
        ),
        // by price (the cheapest variant): the same price keeps newest first, so pages never overlap
        (
            "order=price".to_owned(),
            vec!["Banana", "Cherry_x", "Apple 100%"],
        ),
        (
            "order=-price".to_owned(),
            vec!["Cherry_x", "Apple 100%", "Banana"],
        ),
        ("handle=banana".to_owned(), vec!["Banana"]),
        (
            "handle[0]=banana&handle[1]=apple".to_owned(),
            vec!["Banana", "Apple 100%"],
        ),
        (
            "handle=banana&handle=cherry".to_owned(),
            vec!["Cherry_x", "Banana"],
        ),
        ("handle[]=apple".to_owned(), vec!["Apple 100%"]),
        (format!("id%5B0%5D={prod}"), vec!["Apple 100%"]),
        ("id=prod_nothing".to_owned(), vec![]),
        (
            format!("category_id[0]={}", pcat(&parent)),
            vec!["Apple 100%"],
        ),
        (
            format!(
                "category_id[0]={}&category_id[1]={}",
                pcat(&parent),
                pcat(&child)
            ),
            vec!["Banana", "Apple 100%"],
        ),
        ("q=APPLE".to_owned(), vec!["Apple 100%"]),
        ("q=red+fruit".to_owned(), vec!["Cherry_x"]),
        ("q=fruit-2".to_owned(), vec!["Banana"]),
        // the search signs of the database are ordinary letters here
        ("q=%25".to_owned(), vec!["Apple 100%"]),
        ("q=_".to_owned(), vec!["Cherry_x"]),
        // no such collection, and there are no tags: nothing matches (tests/collections.rs has the real ones)
        ("collection_id[0]=pcol_a".to_owned(), vec![]),
        ("tag_id[0]=ptag_a".to_owned(), vec![]),
    ] {
        let got = app
            .store(&format!(
                "/store/products?region_id=reg_png&fields=id&{query}"
            ))
            .await;
        assert_eq!(got.status, 200, "{query}: {}", got.body);
        assert_eq!(titles(&got.body), expected, "{query}");
        assert_eq!(got.body["count"], expected.len(), "{query}");
    }

    let page = app.store("/store/products?limit=2&offset=2").await.body;
    assert_eq!(
        (
            titles(&page),
            &page["count"],
            &page["limit"],
            &page["offset"]
        ),
        (vec!["Apple 100%"], &json!(3), &json!(2), &json!(2))
    );
    let capped = app.store("/store/products?limit=5000").await.body;
    assert_eq!(capped["limit"], 100);
    for bad in [
        "limit=0",
        "limit=-1",
        "offset=-1",
        "limit=many",
        "order=name",
    ] {
        let refused = app.store(&format!("/store/products?{bad}")).await;
        assert_eq!(refused.status, 400, "{bad}");
        assert_eq!(refused.body["type"], "invalid_data", "{bad}");
    }
}

#[sqlx::test]
async fn categories_one_level_hidden_ones_left_out(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let second = category(&app, &token, "Second", None).await;
    let first = category(&app, &token, "First", None).await;
    let child = category(&app, &token, "Child", Some(&first)).await;
    let hidden = category(&app, &token, "Hidden", None).await;
    add(
        &app,
        &token,
        &format!("/admin/categories/{first}"),
        json!({ "position": 1 }),
    )
    .await;
    add(
        &app,
        &token,
        &format!("/admin/categories/{second}"),
        json!({ "position": 2 }),
    )
    .await;
    add(
        &app,
        &token,
        &format!("/admin/categories/{hidden}"),
        json!({ "active": false }),
    )
    .await;
    category(&app, &token, "Under hidden", Some(&hidden)).await;

    let list = app
        .store("/store/product-categories?limit=100&fields=handle")
        .await
        .body;
    let names: Vec<&str> = list["product_categories"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["name"].as_str().unwrap())
        .collect();

    assert_eq!(names, ["Child", "First", "Second"]);
    assert_eq!(list["count"], 3);
    let parent = &list["product_categories"][1];
    assert_eq!(parent["handle"], "first");
    assert_eq!(parent["rank"], 1);
    assert_eq!(parent["parent_category_id"], Value::Null);
    assert_eq!(parent["category_children"][0]["handle"], "child");
    let kid = &list["product_categories"][0];
    assert_eq!(kid["parent_category"]["handle"], "first");
    assert_eq!(kid["parent_category_id"], parent["id"]);

    let one = app
        .store("/store/product-categories?handle=child")
        .await
        .body;
    assert_eq!(one["product_categories"].as_array().unwrap().len(), 1);
    let none = app
        .store("/store/product-categories?handle=hidden")
        .await
        .body;
    assert_eq!(none["product_categories"], json!([]));

    let grandchild = app
        .post(
            "/admin/categories",
            Some(&token),
            json!({ "name": "G", "parent_id": child }),
        )
        .await;
    assert_eq!(
        (grandchild.status, grandchild.message()),
        (400, "Categories go one level deep")
    );
    let taken = app
        .post(
            "/admin/categories",
            Some(&token),
            json!({ "name": "x", "handle": "first" }),
        )
        .await;
    assert_eq!(
        (taken.status, taken.message()),
        (422, "That address (handle) is already used")
    );
}

#[sqlx::test]
async fn a_product_can_be_edited_hidden_and_removed(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let made = product(&app, &token, "Before", json!({ "handle": "thing" })).await;
    let id = made["id"].as_str().unwrap();
    let variant = made["variants"][0]["id"].as_str().unwrap();

    add(
        &app,
        &token,
        &format!("/admin/products/{id}"),
        json!({ "title": "After" }),
    )
    .await;
    add(
        &app,
        &token,
        &format!("/admin/variants/{variant}"),
        json!({ "price_paisa": 99_000 }),
    )
    .await;
    let shown = app.store("/store/products?handle=thing").await.body["products"][0].clone();
    assert_eq!(shown["title"], "After");
    assert_eq!(
        shown["variants"][0]["calculated_price"]["calculated_amount"],
        990
    );

    add(
        &app,
        &token,
        &format!("/admin/products/{id}"),
        json!({ "status": "draft" }),
    )
    .await;
    assert_eq!(app.store("/store/products").await.body["count"], 0);
    add(
        &app,
        &token,
        &format!("/admin/products/{id}"),
        json!({ "status": "published" }),
    )
    .await;

    let removed = app
        .send(
            Method::DELETE,
            &format!("/admin/products/{id}"),
            Some(&token),
            None,
        )
        .await;
    assert_eq!(removed.status, 204);
    assert_eq!(app.store("/store/products").await.body["count"], 0);
    assert_eq!(
        app.get(&format!("/admin/products/{id}"), Some(&token))
            .await
            .status,
        404
    );
}

#[sqlx::test]
async fn variants_can_be_added_and_removed_but_not_the_last(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let made = product(&app, &token, "Thing", json!({})).await;
    let id = made["id"].as_str().unwrap();
    let first = made["variants"][0]["id"].as_str().unwrap().to_owned();

    let grown = add(
        &app,
        &token,
        &format!("/admin/products/{id}/variants"),
        json!({ "title": "Big", "price_paisa": 5 }),
    )
    .await;
    assert_eq!(grown["product"]["variants"].as_array().unwrap().len(), 2);

    let removed = app
        .send(
            Method::DELETE,
            &format!("/admin/variants/{first}"),
            Some(&token),
            None,
        )
        .await;
    assert_eq!(removed.status, 204);
    let shown = app.store("/store/products").await.body["products"][0].clone();
    assert_eq!(shown["variants"].as_array().unwrap().len(), 1);

    let big = shown["variants"][0]["id"]
        .as_str()
        .unwrap()
        .replace("variant_", "");
    let last = app
        .send(
            Method::DELETE,
            &format!("/admin/variants/{big}"),
            Some(&token),
            None,
        )
        .await;
    assert_eq!(
        (last.status, last.message()),
        (400, "A product needs at least one variant")
    );
}

#[sqlx::test]
async fn bad_products_are_refused(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    product(
        &app,
        &token,
        "First",
        json!({ "handle": "first", "variants": [{ "title": "a", "price_paisa": 1, "sku": "X1" }] }),
    )
    .await;
    let one = json!([{ "title": "a", "price_paisa": 1 }]);

    for (body, status) in [
        (json!({ "title": "", "variants": one }), 400),
        (json!({ "title": "x", "variants": [] }), 400),
        (json!({ "title": "x" }), 400),
        (
            json!({ "title": "x", "variants": [{ "title": "a", "price_paisa": -1 }] }),
            400,
        ),
        (
            json!({ "title": "x", "variants": [{ "title": "a", "price_paisa": 1.5 }] }),
            400,
        ),
        (
            json!({ "title": "x", "variants": [{ "title": "a", "price_paisa": 1, "stock": -1 }] }),
            400,
        ),
        (
            json!({ "title": "x", "handle": "Not A Handle", "variants": one }),
            400,
        ),
        (
            json!({ "title": "x", "category_ids": ["00000000-0000-0000-0000-000000000000"], "variants": one }),
            400,
        ),
        (
            json!({ "title": "x", "images": ["https://elsewhere.test/a.jpg"], "variants": one }),
            400,
        ),
        (
            json!({ "title": "x", "handle": "first", "variants": one }),
            422,
        ),
        (
            json!({ "title": "x", "variants": [{ "title": "a", "price_paisa": 1, "sku": "X1" }] }),
            422,
        ),
    ] {
        let refused = app
            .post("/admin/products", Some(&token), body.clone())
            .await;
        assert_eq!(refused.status, status, "{body}: {}", refused.body);
        assert!(!refused.message().is_empty(), "{body}");
    }
    let products: i64 = sqlx::query_scalar("SELECT count(*) FROM products")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(products, 1);
}

#[sqlx::test]
async fn stock_is_changed_by_a_count_and_every_change_is_recorded(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let made = product(
        &app,
        &token,
        "Counted",
        json!({ "variants": [{ "title": "a", "price_paisa": 1, "stock": 5 }] }),
    )
    .await;
    let variant = made["variants"][0]["id"].as_str().unwrap();
    let path = format!("/admin/variants/{variant}/stock");
    let movements = || async {
        sqlx::query_as::<_, (i32, i32, String)>(
            "SELECT on_hand_delta, reserved_delta, reason FROM stock_movements ORDER BY created_at, id",
        )
        .fetch_all(&app.db)
        .await
        .unwrap()
    };

    let counted = add(&app, &token, &path, json!({ "count": 2 })).await;
    assert_eq!(counted["variant"]["on_hand"], 2);
    assert_eq!(
        movements().await,
        [(5, 0, "count".to_owned()), (-3, 0, "count".to_owned())]
    );

    // two are held for an order: the shelf cannot hold fewer than that
    sqlx::query("UPDATE variants SET reserved = 2")
        .execute(&app.db)
        .await
        .unwrap();
    let low = app.post(&path, Some(&token), json!({ "count": 1 })).await;
    assert_eq!(
        (low.status, low.message()),
        (
            400,
            "Some pieces are held for orders: the count cannot be lower than that, and counting cannot stop"
        )
    );
    let stop = app
        .post(&path, Some(&token), json!({ "count": null }))
        .await;
    assert_eq!(stop.status, 400);
    let shown = app.store("/store/products").await.body["products"][0]["variants"][0].clone();
    assert_eq!(shown["inventory_quantity"], 0);
    assert_eq!(movements().await.len(), 2);

    sqlx::query("UPDATE variants SET reserved = 0")
        .execute(&app.db)
        .await
        .unwrap();
    add(&app, &token, &path, json!({ "count": null })).await;
    let shown = app.store("/store/products").await.body["products"][0]["variants"][0].clone();
    assert_eq!(shown["manage_inventory"], false);
    assert_eq!(movements().await.len(), 3);

    let missing = app.post(&path, Some(&token), json!({})).await;
    assert_eq!(
        missing.status, 400,
        "leaving the count out must not stop the counting"
    );
}

/// The smallest files that start the way real pictures do.
const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 1];
const WEBP: &[u8] = b"RIFF\x04\x00\x00\x00WEBPdata";

async fn upload(app: &App, token: &str, bytes: Vec<u8>) -> common::Answer {
    answer(
        app.raw(Method::POST, "/admin/uploads")
            .header("authorization", format!("Bearer {token}"))
            // what the sender claims is not believed
            .header("content-type", "text/html")
            .body(bytes),
    )
    .await
}

#[sqlx::test]
async fn a_picture_is_uploaded_served_and_shown_on_the_product(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;

    let mut paths = Vec::new();
    for (bytes, ending, kind) in [
        (JPEG, ".jpg", "image/jpeg"),
        (PNG, ".png", "image/png"),
        (WEBP, ".webp", "image/webp"),
    ] {
        let sent = upload(&app, &token, bytes.to_vec()).await;
        assert_eq!(sent.status, 200, "{}", sent.body);
        let path = sent.body["path"].as_str().unwrap().to_owned();
        assert!(
            path.starts_with("/static/") && path.ends_with(ending),
            "{path}"
        );
        assert_eq!(sent.body["url"], format!("http://shop.test{path}"));

        let served = app.raw(Method::GET, &path).send().await.unwrap();
        assert_eq!(served.status().as_u16(), 200);
        assert_eq!(served.headers()["content-type"], kind);
        assert_eq!(served.headers()["x-content-type-options"], "nosniff");
        assert_eq!(served.bytes().await.unwrap().as_ref(), bytes);
        paths.push(path);
    }

    product(
        &app,
        &token,
        "Pictured",
        json!({ "images": [paths[1], paths[0]] }),
    )
    .await;
    let shown = app.store("/store/products").await.body["products"][0].clone();
    assert_eq!(shown["thumbnail"], format!("http://shop.test{}", paths[1]));
    assert_eq!(
        shown["images"][1]["url"],
        format!("http://shop.test{}", paths[0])
    );
    assert!(
        shown["images"][0]["id"]
            .as_str()
            .unwrap()
            .starts_with("img_")
    );
}

#[sqlx::test]
async fn only_pictures_of_a_sensible_size_are_accepted(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;

    for bytes in [
        b"<html><script>alert(1)</script>".to_vec(),
        b"GIF89a....".to_vec(),
        Vec::new(),
    ] {
        let refused = upload(&app, &token, bytes).await;
        assert_eq!(
            (refused.status, refused.message()),
            (400, "Only JPG, PNG or WEBP photos")
        );
    }
    let mut big = JPEG.to_vec();
    big.resize(6 * 1024 * 1024 + 1, 0);
    let refused = upload(&app, &token, big).await;
    assert_eq!(
        (refused.status, refused.message()),
        (413, "A photo can be at most 6 MB")
    );

    for path in [
        "/static/..%2f..%2fCargo.toml",
        "/static/.env",
        "/static/nothing.jpg",
        "/static/a%00.jpg",
    ] {
        assert_eq!(app.get(path, None).await.status, 404, "{path}");
    }
}

#[sqlx::test]
async fn only_the_owner_changes_the_catalogue(db: PgPool) {
    let app = app(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let id = "00000000-0000-0000-0000-000000000000";

    for (method, path) in [
        (Method::GET, "/admin/products".to_owned()),
        (Method::POST, "/admin/products".to_owned()),
        (Method::GET, format!("/admin/products/{id}")),
        (Method::POST, format!("/admin/products/{id}")),
        (Method::DELETE, format!("/admin/products/{id}")),
        (Method::POST, format!("/admin/products/{id}/variants")),
        (Method::POST, format!("/admin/variants/{id}")),
        (Method::DELETE, format!("/admin/variants/{id}")),
        (Method::POST, format!("/admin/variants/{id}/stock")),
        (Method::GET, "/admin/categories".to_owned()),
        (Method::POST, "/admin/categories".to_owned()),
        (Method::POST, format!("/admin/categories/{id}")),
        (Method::POST, "/admin/uploads".to_owned()),
    ] {
        let nobody = app.send(method.clone(), &path, None, Some(json!({}))).await;
        let till = app
            .send(method.clone(), &path, Some(&cashier), Some(json!({})))
            .await;

        assert_eq!(nobody.status, 401, "{method} {path}");
        assert_eq!(till.status, 403, "{method} {path}");
    }
}

#[sqlx::test]
async fn the_admin_list_includes_drafts_and_can_be_searched(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    product(&app, &token, "Live one", json!({})).await;
    product(&app, &token, "Draft one", json!({ "status": "draft",
            "variants": [{ "title": "a", "price_paisa": 12_345, "cost_paisa": 100, "barcode": "880001" }] })).await;

    let all = app.get("/admin/products", Some(&token)).await.body;
    let drafts = app
        .get("/admin/products?status=draft", Some(&token))
        .await
        .body;
    let found = app.get("/admin/products?q=880001", Some(&token)).await.body;

    assert_eq!(all["count"], 2);
    assert_eq!(titles(&drafts), ["Draft one"]);
    assert_eq!(titles(&found), ["Draft one"]);
    // the admin sees paisa and the cost; the store never sees the cost
    assert_eq!(found["products"][0]["variants"][0]["price_paisa"], 12_345);
    assert_eq!(found["products"][0]["variants"][0]["cost_paisa"], 100);
    let store = app.store("/store/products").await.body.to_string();
    assert!(!store.contains("cost"), "{store}");
}

#[sqlx::test]
async fn counts_made_at_the_same_moment_still_add_up(db: PgPool) {
    // CLAUDE.md: a stock flow is tested repeated and racing. The movements must always add up to the shelf.
    let app = std::sync::Arc::new(app(db).await);
    let token = owner(&app).await;
    let made = product(
        &app,
        &token,
        "Counted",
        json!({ "variants": [{ "title": "a", "price_paisa": 1, "stock": 0 }] }),
    )
    .await;
    let path = format!(
        "/admin/variants/{}/stock",
        made["variants"][0]["id"].as_str().unwrap()
    );

    for round in 0..5 {
        let counts: Vec<_> = (1..=8)
            .map(|n| {
                let (app, token, path) = (app.clone(), token.clone(), path.clone());
                tokio::spawn(async move {
                    app.post(&path, Some(&token), json!({ "count": n * 10 }))
                        .await
                        .status
                })
            })
            .collect();
        for count in counts {
            assert_eq!(count.await.unwrap(), 200);
        }
        let (on_hand, moved): (i32, i64) = sqlx::query_as(
            "SELECT on_hand, (SELECT sum(on_hand_delta) FROM stock_movements) FROM variants",
        )
        .fetch_one(&app.db)
        .await
        .unwrap();
        assert_eq!(i64::from(on_hand), moved, "round {round}");
    }

    // the same count twice changes nothing the second time, and is still recorded
    add(&app, &token, &path, json!({ "count": 7 })).await;
    add(&app, &token, &path, json!({ "count": 7 })).await;
    let last: i32 = sqlx::query_scalar(
        "SELECT on_hand_delta FROM stock_movements ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(last, 0);
}

#[sqlx::test]
async fn editing_is_no_looser_than_adding(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let parent = category(&app, &token, "Shelf", None).await;
    let made = product(&app, &token, "Thing", json!({})).await;
    let id = made["id"].as_str().unwrap();
    let variant = made["variants"][0]["id"].as_str().unwrap();

    for (path, body) in [
        (format!("/admin/products/{id}"), json!({ "title": "   " })),
        (
            format!("/admin/variants/{variant}"),
            json!({ "title": "  " }),
        ),
        (format!("/admin/variants/{variant}"), json!({ "sku": "  " })),
        (
            format!("/admin/variants/{variant}"),
            json!({ "barcode": "" }),
        ),
        (
            format!("/admin/variants/{variant}"),
            json!({ "sku": "x".repeat(101) }),
        ),
        (
            format!("/admin/categories/{parent}"),
            json!({ "name": "  " }),
        ),
        (
            "/admin/products".to_owned(),
            json!({ "title": "x", "variants": [{ "title": "a", "price_paisa": 1, "sku": "  " }] }),
        ),
    ] {
        let refused = app.post(&path, Some(&token), body.clone()).await;
        assert_eq!(refused.status, 400, "{path} {body}: {}", refused.body);
    }
    // spaces around a good value are cut off, and null still clears
    let changed = add(
        &app,
        &token,
        &format!("/admin/variants/{variant}"),
        json!({ "sku": " AB-1 " }),
    )
    .await;
    assert_eq!(changed["variant"]["sku"], "AB-1");
    let cleared = add(
        &app,
        &token,
        &format!("/admin/variants/{variant}"),
        json!({ "sku": null }),
    )
    .await;
    assert_eq!(cleared["variant"]["sku"], Value::Null);
}

#[sqlx::test]
async fn a_photo_just_under_the_limit_gets_through(db: PgPool) {
    let app = app(db).await;
    let token = owner(&app).await;
    let mut photo = JPEG.to_vec();
    photo.resize(6 * 1024 * 1024, 7);

    let sent = upload(&app, &token, photo.clone()).await;

    assert_eq!(sent.status, 200, "{}", sent.body);
    let served = app
        .raw(Method::GET, sent.body["path"].as_str().unwrap())
        .send()
        .await
        .unwrap();
    assert_eq!(served.bytes().await.unwrap().len(), photo.len());
}
