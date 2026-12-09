//! Category pictures and order (spec/08 §2.21, §3.4, §4.8): the owner moves a category up or down among its
//! neighbours, and gives it a home-page picture and a banner picture. The website lists them in that order.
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

async fn add(app: &App, owner: &str, body: Value) -> String {
    let made = app.post("/admin/categories", Some(owner), body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["category"]["id"].as_str().unwrap().to_owned()
}

async fn website_names(app: &App) -> Vec<String> {
    let list = app.store("/store/product-categories").await;
    assert_eq!(list.status, 200, "{}", list.body);
    list.body["product_categories"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["parent_category_id"].is_null())
        .map(|c| c["name"].as_str().unwrap().to_owned())
        .collect()
}

async fn move_it(app: &App, owner: &str, id: &str, direction: &str) -> u16 {
    app.post(
        &format!("/admin/categories/{id}/move"),
        Some(owner),
        json!({ "direction": direction }),
    )
    .await
    .status
}

#[sqlx::test]
async fn the_owner_moves_a_category_and_the_website_follows(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    // a new one goes to the end of its row
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    let food = add(&app, &owner, json!({ "name": "Food" })).await;
    let baby = add(&app, &owner, json!({ "name": "Baby" })).await;
    let sub_a = add(&app, &owner, json!({ "name": "Soap", "parent_id": care })).await;
    add(&app, &owner, json!({ "name": "Cream", "parent_id": care })).await;
    assert_eq!(website_names(&app).await, ["Care", "Food", "Baby"]);

    assert_eq!(move_it(&app, &owner, &baby, "up").await, 200);
    assert_eq!(website_names(&app).await, ["Care", "Baby", "Food"]);
    assert_eq!(move_it(&app, &owner, &baby, "up").await, 200);
    assert_eq!(website_names(&app).await, ["Baby", "Care", "Food"]);
    // the first cannot go higher: nothing changes, no error
    assert_eq!(move_it(&app, &owner, &baby, "up").await, 200);
    assert_eq!(website_names(&app).await, ["Baby", "Care", "Food"]);
    assert_eq!(move_it(&app, &owner, &care, "down").await, 200);
    assert_eq!(website_names(&app).await, ["Baby", "Food", "Care"]);

    // sub categories move among their own neighbours only
    assert_eq!(move_it(&app, &owner, &sub_a, "down").await, 200);
    let list = app.store("/store/product-categories").await.body;
    let subs: Vec<&str> = list["product_categories"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["name"] == "Care")
        .unwrap()["category_children"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    assert_eq!(subs, ["Cream", "Soap"]);
    assert_eq!(website_names(&app).await, ["Baby", "Food", "Care"]);

    // the admin list is in the same order, and the move is in History
    let admin = app.get("/admin/categories", Some(&owner)).await.body;
    let tops: Vec<&str> = admin["categories"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["parent_id"].is_null())
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    assert_eq!(tops, ["Baby", "Food", "Care"]);
    let moves: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM activity WHERE kind = 'category.change' AND title LIKE 'Category moved%'",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    // the move at the top changed nothing, so it wrote nothing
    assert_eq!(moves, 4);

    assert_eq!(move_it(&app, &owner, &food, "sideways").await, 400);
    assert_eq!(
        move_it(&app, &owner, "00000000-0000-0000-0000-000000000000", "up").await,
        404
    );
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(move_it(&app, &cashier, &care, "up").await, 403);
}

#[sqlx::test]
async fn two_moves_at_once_keep_every_category_once(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let mut ids = Vec::new();
    for name in ["A", "B", "C", "D", "E"] {
        ids.push(add(&app, &owner, json!({ "name": name })).await);
    }
    let (one, two, three) = tokio::join!(
        move_it(&app, &owner, &ids[4], "up"),
        move_it(&app, &owner, &ids[3], "up"),
        move_it(&app, &owner, &ids[0], "down"),
    );
    assert_eq!((one, two, three), (200, 200, 200));
    let mut names = website_names(&app).await;
    assert_eq!(names.len(), 5);
    names.sort();
    assert_eq!(names, ["A", "B", "C", "D", "E"]);
    // the places are 0 to 4, each once
    let places: Vec<i32> = sqlx::query_scalar("SELECT position FROM categories ORDER BY position")
        .fetch_all(&app.db)
        .await
        .unwrap();
    assert_eq!(places, [0, 1, 2, 3, 4]);
}

#[sqlx::test]
async fn a_category_gets_its_pictures_and_the_website_shows_them(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let care = add(&app, &owner, json!({ "name": "Care" })).await;
    let path = "/static/0123456789abcdef0123456789abcdef.png";
    let wide = "/static/0123456789abcdef0123456789abcdee.jpg";

    let changed = app
        .post(
            &format!("/admin/categories/{care}"),
            Some(&owner),
            json!({ "image": path, "hero_image": wide }),
        )
        .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(
        changed.body["category"]["image"],
        json!({ "path": path, "url": format!("http://shop.test{path}") })
    );
    assert_eq!(changed.body["category"]["hero_image"]["path"], wide);

    let list = app.store("/store/product-categories").await.body;
    assert_eq!(
        list["product_categories"][0]["metadata"],
        json!({ "kc_image": format!("http://shop.test{path}"),
                "kc_hero_image": format!("http://shop.test{wide}") })
    );

    // an outside address is refused: only pictures sent to this shop are shown
    let outside = app
        .post(
            &format!("/admin/categories/{care}"),
            Some(&owner),
            json!({ "image": "https://elsewhere.test/a.png" }),
        )
        .await;
    assert_eq!(outside.status, 400, "{}", outside.body);

    // null takes it away; the other stays
    let removed = app
        .post(
            &format!("/admin/categories/{care}"),
            Some(&owner),
            json!({ "image": null }),
        )
        .await;
    assert_eq!(removed.status, 200, "{}", removed.body);
    assert!(removed.body["category"]["image"].is_null());
    let list = app.store("/store/product-categories").await.body;
    assert_eq!(
        list["product_categories"][0]["metadata"],
        json!({ "kc_hero_image": format!("http://shop.test{wide}") })
    );
    let details: Vec<Option<String>> = sqlx::query_scalar(
        "SELECT detail FROM activity WHERE kind = 'category.change' ORDER BY created_at",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        details,
        [
            Some("home picture, banner picture".to_owned()),
            Some("home picture".to_owned())
        ]
    );
}
