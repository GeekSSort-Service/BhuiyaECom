//! What every page of the website needs before any product: the access key, the region and the fixed empty answers
//! (openapi/store-phase1.yaml).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{PUBLISHABLE_KEY, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

/// Every address answered with something fixed, and what it says.
fn fixed() -> Vec<(&'static str, Value)> {
    let page =
        |name: &str, limit: u32| json!({ name: [], "count": 0, "offset": 0, "limit": limit });
    vec![
        ("/store/collections", page("collections", 100)),
        ("/store/product-tags", page("product_tags", 50)),
        ("/store/kc/popular", json!({ "product_ids": [] })),
        (
            "/store/kc/products/prod_x/together",
            json!({ "product_ids": [], "sold": 0 }),
        ),
    ]
}

#[sqlx::test]
async fn the_fixed_empty_answers(db: PgPool) {
    let app = app(db).await;

    for (path, body) in fixed() {
        let got = app.store(&format!("{path}?limit=1&days=14")).await;
        assert_eq!(got.status, 200, "{path}: {}", got.body);
        assert_eq!(got.body, body, "{path}");
    }
}

#[sqlx::test]
async fn the_one_region(db: PgPool) {
    let app = app(db).await;
    let region = json!({ "id": "reg_png", "name": "Papua New Guinea", "currency_code": "pgk",
                         "countries": [{ "iso_2": "pg" }] });

    let list = app.store("/store/regions").await;
    let one = app.store("/store/regions/reg_png").await;
    let other = app.store("/store/regions/reg_us").await;

    assert_eq!(
        list.body,
        json!({ "regions": [region.clone()], "count": 1, "offset": 0, "limit": 50 })
    );
    assert_eq!(one.body, json!({ "region": region }));
    assert_eq!(other.status, 404);
    assert!(!other.message().is_empty());
}

#[sqlx::test]
async fn every_store_address_needs_the_publishable_key(db: PgPool) {
    let app = app(db).await;
    let mut paths: Vec<&str> = fixed().into_iter().map(|(path, _)| path).collect();
    paths.extend([
        "/store/regions",
        "/store/products",
        "/store/product-categories",
        "/store/blog-posts",
        "/store/blog-posts/x",
        "/store/banners",
        "/store/popups",
        "/store/not-there",
    ]);

    for path in paths {
        let none = app.get(path, None).await;
        let wrong = answer(
            app.raw(Method::GET, path)
                .header("x-publishable-api-key", "pk_other"),
        )
        .await;

        assert_eq!(none.status, 400, "{path}");
        assert_eq!(
            none.message(),
            "Publishable API key required in the request header: x-publishable-api-key"
        );
        assert_eq!(wrong.status, 400, "{path}");
        assert_eq!(
            wrong.message(),
            "A valid publishable key is required to proceed with the request"
        );
    }
}

#[sqlx::test]
async fn with_no_key_set_the_store_is_closed_to_everyone(db: PgPool) {
    let app = common::app_with(db, |settings| settings.publishable_key = None).await;

    for key in ["", PUBLISHABLE_KEY] {
        let refused = answer(
            app.raw(Method::GET, "/store/regions")
                .header("x-publishable-api-key", key),
        )
        .await;
        assert_eq!(refused.status, 400, "{key}");
    }
    // the rest still works
    assert_eq!(app.get("/health", None).await.status, 200);
}

#[sqlx::test]
async fn with_the_key_an_address_that_is_not_provided_says_so(db: PgPool) {
    let app = app(db).await;

    for path in [
        "/store/otp/request",
        "/store/order-confirmations/x",
        "/store/carts/x/customer",
    ] {
        let got = app.store(path).await;
        assert_eq!(
            (got.status, got.message()),
            (404, "Not available yet"),
            "{path}"
        );
    }
}
