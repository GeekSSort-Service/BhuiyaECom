//! The owner's words on every product page, and the shop window (spec/07 §2.5, §3.5, §3.6; spec/08 §2.22): saved in
//! Settings, read by the website.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::app;
use serde_json::json;
use sqlx::PgPool;

async fn lines(db: &PgPool) -> Vec<(String, Option<String>)> {
    sqlx::query_as(
        "SELECT title, detail FROM activity WHERE kind = 'display.change' ORDER BY created_at, id",
    )
    .fetch_all(db)
    .await
    .unwrap()
}

#[sqlx::test]
async fn nothing_saved_means_the_websites_own_words(db: PgPool) {
    let app = app(db).await;
    let empty = json!({ "en": "", "bn": "" });
    let standard = json!({ "product_page": {
        "strip": { "on": true, "lines": [empty, empty, empty] },
        "compare": { "on": true, "title": empty, "rows": [] },
        "help": { "on": true, "title": empty, "text": empty },
        "packs": { "on": true, "options": [1, 2, 3] },
    }});
    let website = app.store("/store/kc/product-page").await;
    assert_eq!(website.status, 200, "{}", website.body);
    assert_eq!(website.body, standard);
    let owner = app.signed_in("owner@example.test", "owner").await;
    assert_eq!(
        app.get("/admin/product-page", Some(&owner)).await.body,
        standard
    );
    assert_eq!(
        app.store("/store/kc/display").await.body,
        json!({ "display": { "discount_pill": false, "hero_image": "" } })
    );
}

#[sqlx::test]
async fn the_owner_writes_the_words_block_by_block(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let saved = app
        .post(
            "/admin/product-page",
            Some(&owner),
            json!({
                "strip": { "on": true, "lines": [{ "en": " Delivery in {dhaka} ", "bn": "ঢাকায় ডেলিভারি" }] },
                "compare": { "on": true, "title": { "en": "Why buy here", "bn": "" }, "rows": [
                    { "q": { "en": "Returns?", "bn": "" }, "us": { "en": "{return_days} days", "bn": "" }, "them": { "en": "Rarely", "bn": "" } },
                    { "q": { "en": "Half a row", "bn": "" }, "us": { "en": "", "bn": "" }, "them": { "en": "", "bn": "" } }
                ] },
                "packs": { "on": true, "options": [3, 1, 3] },
            }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    let page = &saved.body["product_page"];
    assert_eq!(
        page["strip"]["lines"][0],
        json!({ "en": "Delivery in {dhaka}", "bn": "ঢাকায় ডেলিভারি" })
    );
    assert_eq!(page["strip"]["lines"].as_array().unwrap().len(), 3);
    assert_eq!(page["compare"]["rows"].as_array().unwrap().len(), 1);
    assert_eq!(page["packs"]["options"], json!([1, 3]));

    // a block left out stays; a block sent replaces that block whole
    let again = app
        .post(
            "/admin/product-page",
            Some(&owner),
            json!({ "help": { "on": false, "title": { "en": "", "bn": "" }, "text": { "en": "", "bn": "" } } }),
        )
        .await;
    assert_eq!(again.status, 200, "{}", again.body);
    let website = app.store("/store/kc/product-page").await.body;
    assert_eq!(website["product_page"]["help"]["on"], false);
    assert_eq!(website["product_page"]["packs"]["options"], json!([1, 3]));
    assert_eq!(
        website["product_page"]["strip"]["lines"][0]["en"],
        "Delivery in {dhaka}"
    );

    // saving the same again writes nothing
    let same = app
        .post(
            "/admin/product-page",
            Some(&owner),
            json!({ "packs": { "on": true, "options": [1, 3] } }),
        )
        .await;
    assert_eq!(same.status, 200, "{}", same.body);
    assert_eq!(
        lines(&app.db).await,
        [
            (
                "Product page words changed".to_owned(),
                Some("changed: promise line, comparison, packs".to_owned())
            ),
            (
                "Product page words changed".to_owned(),
                Some("changed: help box".to_owned())
            ),
        ]
    );
}

#[sqlx::test]
async fn words_the_screen_could_not_send_are_refused(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    for (body, message) in [
        (
            json!({ "help": { "on": true, "title": { "en": "x".repeat(201), "bn": "" }, "text": { "en": "", "bn": "" } } }),
            "A text can be at most 200 letters",
        ),
        (
            json!({ "packs": { "on": true, "options": [11] } }),
            "A pack is 1 to 10 pieces",
        ),
        (
            json!({ "packs": { "on": true, "options": [1, 2, 3, 4, 5, 6] } }),
            "Offer 5 packs at most",
        ),
        (
            json!({ "strip": { "on": true, "lines": [{}, {}, {}, {}] } }),
            "The promise line has 3 parts at most",
        ),
    ] {
        let refused = app.post("/admin/product-page", Some(&owner), body).await;
        assert_eq!(refused.status, 400, "{}", refused.body);
        assert_eq!(refused.message(), message);
    }
    assert!(lines(&app.db).await.is_empty());

    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let not_theirs = app
        .post(
            "/admin/product-page",
            Some(&cashier),
            json!({ "packs": { "on": false, "options": [] } }),
        )
        .await;
    assert_eq!(not_theirs.status, 403);
    assert_eq!(app.get("/admin/display", Some(&cashier)).await.status, 403);
}

#[sqlx::test]
async fn the_sticker_and_the_first_slide_picture(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let path = "/static/0123456789abcdef0123456789abcdef.jpg";

    let on = app
        .post(
            "/admin/display",
            Some(&owner),
            json!({ "discount_pill": true }),
        )
        .await;
    assert_eq!(on.status, 200, "{}", on.body);
    assert_eq!(
        on.body,
        json!({ "display": { "discount_pill": true, "hero_image": null } })
    );
    let picture = app
        .post(
            "/admin/display",
            Some(&owner),
            json!({ "hero_image": path }),
        )
        .await;
    assert_eq!(picture.status, 200, "{}", picture.body);
    assert_eq!(
        picture.body["display"]["hero_image"],
        json!({ "path": path, "url": format!("http://shop.test{path}") })
    );
    assert_eq!(
        app.store("/store/kc/display").await.body,
        json!({ "display": { "discount_pill": true, "hero_image": format!("http://shop.test{path}") } })
    );

    let outside = app
        .post(
            "/admin/display",
            Some(&owner),
            json!({ "hero_image": "https://elsewhere.test/a.jpg" }),
        )
        .await;
    assert_eq!(outside.status, 400, "{}", outside.body);

    let removed = app
        .post("/admin/display", Some(&owner), json!({ "hero_image": "" }))
        .await;
    assert_eq!(removed.status, 200, "{}", removed.body);
    assert_eq!(
        app.store("/store/kc/display").await.body,
        json!({ "display": { "discount_pill": true, "hero_image": "" } })
    );
    // the same again: no line
    app.post(
        "/admin/display",
        Some(&owner),
        json!({ "discount_pill": true }),
    )
    .await;
    assert_eq!(
        lines(&app.db).await,
        [
            (
                "Shop window changed".to_owned(),
                Some("\"% off\" sticker hidden → shown".to_owned())
            ),
            (
                "Shop window changed".to_owned(),
                Some("first slide picture added".to_owned())
            ),
            (
                "Shop window changed".to_owned(),
                Some("first slide picture removed".to_owned())
            ),
        ]
    );
}

#[sqlx::test]
async fn two_saves_at_once_both_land(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let (a, b) = tokio::join!(
        app.post(
            "/admin/product-page",
            Some(&owner),
            json!({ "packs": { "on": true, "options": [2] } }),
        ),
        app.post(
            "/admin/product-page",
            Some(&owner),
            json!({ "help": { "on": false, "title": { "en": "", "bn": "" }, "text": { "en": "", "bn": "" } } }),
        ),
    );
    assert_eq!((a.status, b.status), (200, 200));
    let page = app.store("/store/kc/product-page").await.body;
    assert_eq!(page["product_page"]["packs"]["options"], json!([2]));
    assert_eq!(page["product_page"]["help"]["on"], false);
    assert_eq!(lines(&app.db).await.len(), 2);
}
