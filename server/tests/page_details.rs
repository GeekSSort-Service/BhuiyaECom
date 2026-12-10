//! A product's page details (spec/08 §3.3, §4.4): what the product page says besides the description, read by the
//! website as the product's `metadata`; and the prescription-medicine switch that stops online orders of it.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::app;
use serde_json::{Value, json};
use sqlx::PgPool;

fn details() -> Value {
    json!({
        "highlights": "Gentle | Mild on skin\nFresh | Light smell\n",
        "who": "Adults",
        "how_to_use": "",
        "ingredients": "Water: the base",
        "warnings": "",
        "origin": " Bangladesh ",
        "importer": "",
        "net_qty": "100 g",
        "batch": "",
        "refill_days": 30,
        "faq": [{ "q": "Is it safe?", "a": "Yes." }, { "q": "Half a pair", "a": "" }],
        "videos": [{ "url": "https://video.example.test/v/1", "title": "How to use" }],
    })
}

#[sqlx::test]
async fn the_owner_fills_in_the_page_and_the_website_reads_it(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Sample Soap", 12_000, None).await;
    let path = format!("/admin/products/{}/page", soap.product);

    let empty = app.get(&path, Some(&soap.admin)).await;
    assert_eq!(empty.status, 200, "{}", empty.body);
    assert_eq!(empty.body["filled"], 0);
    assert_eq!(empty.body["missing"].as_array().unwrap().len(), 9);
    assert_eq!(empty.body["restricted"], false);

    let saved = app
        .post(
            &path,
            Some(&soap.admin),
            json!({ "details": details(), "restricted": false }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(saved.body["details"]["origin"], "Bangladesh");
    assert_eq!(
        saved.body["details"]["faq"],
        json!([{ "q": "Is it safe?", "a": "Yes." }])
    );
    // benefits, inside, who, made in, pack size
    assert_eq!(saved.body["filled"], 5);
    assert_eq!(
        saved.body["missing"],
        json!([
            "about this product",
            "how to use it",
            "warnings",
            "batch number"
        ])
    );

    let website = app.store("/store/products").await;
    assert_eq!(website.status, 200, "{}", website.body);
    let metadata = &website.body["products"][0]["metadata"];
    assert_eq!(
        *metadata,
        json!({
            "kc_highlights": "Gentle | Mild on skin\nFresh | Light smell",
            "kc_who": "Adults",
            "kc_ingredients": "Water: the base",
            "kc_origin": "Bangladesh",
            "kc_net_qty": "100 g",
            "kc_refill_days": 30,
            "kc_faq": [{ "q": "Is it safe?", "a": "Yes." }],
            "kc_videos": [{ "url": "https://video.example.test/v/1", "title": "How to use" }],
        })
    );

    // the same again leaves no second line
    app.post(
        &path,
        Some(&soap.admin),
        json!({ "details": details(), "restricted": false }),
    )
    .await;
    let lines: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT title, detail FROM activity WHERE kind = 'product.page'")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        lines,
        [(
            "Product page details: Sample Soap".to_owned(),
            Some("Key benefits, Who it is for, What is inside, Made in, Pack size, Lasts about, Questions, Videos".to_owned())
        )]
    );
}

#[sqlx::test]
async fn details_the_screen_could_not_send_are_refused(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Sample Soap", 12_000, None).await;
    let path = format!("/admin/products/{}/page", soap.product);
    let mut bad = details();
    bad["videos"] = json!([{ "url": "javascript:alert(1)", "title": "" }]);
    let refused = app
        .post(
            &path,
            Some(&soap.admin),
            json!({ "details": bad, "restricted": false }),
        )
        .await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert_eq!(refused.message(), "A video's address starts with https://");
    let missing = app
        .post(
            "/admin/products/00000000-0000-0000-0000-000000000000/page",
            Some(&soap.admin),
            json!({ "details": {}, "restricted": false }),
        )
        .await;
    assert_eq!(missing.status, 404, "{}", missing.body);
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(app.get(&path, Some(&cashier)).await.status, 403);
}

#[sqlx::test]
async fn a_prescription_medicine_is_shown_but_not_sold_online(db: PgPool) {
    let app = app(db).await;
    let pill = app.on_sale("Sample Tablet", 5_000, None).await;
    let soap = app
        .product_of(&pill.admin, "Sample Soap", 12_000, None)
        .await;
    // already in a cart before the switch: that cart is not touched
    let cart = app.new_cart().await;
    let added = app.add_line(&cart, &pill.variant, 1).await;
    assert_eq!(added.status, 200, "{}", added.body);

    let switched = app
        .post(
            &format!("/admin/products/{}/page", pill.product),
            Some(&pill.admin),
            json!({ "details": {}, "restricted": true }),
        )
        .await;
    assert_eq!(switched.status, 200, "{}", switched.body);

    let refused = app.add_line(&cart, &pill.variant, 1).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert_eq!(refused.body["type"], "not_allowed");
    let new_cart = app
        .store_post(
            "/store/carts",
            json!({ "region_id": "reg_png", "items": [{ "variant_id": pill.variant, "quantity": 1 }] }),
        )
        .await;
    assert_eq!(new_cart.status, 400, "{}", new_cart.body);
    // other products still go in
    assert_eq!(app.add_line(&cart, &soap.variant, 1).await.status, 200);

    // the website still shows it, marked
    let website = app.store("/store/products").await.body;
    let tablet = website["products"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["title"] == "Sample Tablet")
        .unwrap()
        .clone();
    assert_eq!(tablet["metadata"], json!({ "kc_restricted": true }));
    let detail: Option<String> =
        sqlx::query_scalar("SELECT detail FROM activity WHERE kind = 'product.page'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(
        detail.as_deref(),
        Some("prescription medicine: not sold online")
    );
}
