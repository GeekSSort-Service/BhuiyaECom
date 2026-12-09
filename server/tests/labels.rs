//! Barcode labels (old admin's "Labels" on the stock page): what to print for some products, and a shop barcode
//! made for a product that has none, saved on it so the till finds it when the label is scanned. Making the code is
//! tried twice and at the same moment: one product only ever gets one code.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{App, app};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

/// A published product at ৳120; its variant's id.
async fn product(
    app: &App,
    admin: &str,
    title: &str,
    barcode: Option<&str>,
    sku: Option<&str>,
) -> String {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": 12_000, "barcode": barcode, "sku": sku, "stock": 4 }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["product"]["variants"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn labels(app: &App, admin: &str, variants: &[&str]) -> Value {
    let answer = app
        .post(
            "/admin/labels",
            Some(admin),
            json!({ "variant_ids": variants }),
        )
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

async fn saved_barcode(app: &App, variant: &str) -> Option<String> {
    sqlx::query_scalar("SELECT barcode FROM variants WHERE id = $1::uuid")
        .bind(variant)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn made_in_history(app: &App) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM activity WHERE kind = 'barcode.made'")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

fn is_shop_code(code: &str) -> bool {
    code.len() == 13 && code.starts_with("20") && code.chars().all(|c| c.is_ascii_digit())
}

#[sqlx::test]
async fn a_product_without_a_barcode_gets_a_shop_barcode_on_its_first_print_and_keeps_it(
    db: PgPool,
) {
    let (app, admin) = setup(db).await;
    let soap = product(&app, &admin, "Sample Soap", None, None).await;

    let first = labels(&app, &admin, &[&soap]).await;
    let item = &first["items"][0];
    assert_eq!(item["variant_id"], soap.as_str());
    assert_eq!(item["title"], "Sample Soap");
    assert_eq!(item["price_paisa"], 12_000);
    assert_eq!(item["made"], true);
    let code = item["barcode"].as_str().unwrap().to_owned();
    assert!(is_shop_code(&code), "{code}");
    assert_eq!(
        saved_barcode(&app, &soap).await.as_deref(),
        Some(code.as_str())
    );
    assert_eq!(made_in_history(&app).await, 1);

    // printed again: the same code, nothing new made
    let again = labels(&app, &admin, &[&soap]).await;
    assert_eq!(again["items"][0]["barcode"], code.as_str());
    assert_eq!(again["items"][0]["made"], false);
    assert_eq!(made_in_history(&app).await, 1);

    // the till finds the product by it
    let found = app
        .get(&format!("/admin/counter/items?q={code}"), Some(&admin))
        .await;
    assert_eq!(found.status, 200, "{}", found.body);
    assert!(found.body.to_string().contains(&soap), "{}", found.body);
}

#[sqlx::test]
async fn a_product_with_a_barcode_prints_its_own_and_two_products_never_share_one(db: PgPool) {
    let (app, admin) = setup(db).await;
    let boxed = product(&app, &admin, "Sample Cream", Some("8901234567"), None).await;
    let a = product(&app, &admin, "Sample Oil", None, None).await;
    let b = product(&app, &admin, "Sample Tea", None, None).await;

    let printed = labels(&app, &admin, &[&boxed, &a, &b]).await;
    let items = printed["items"].as_array().unwrap();
    assert_eq!(items.len(), 3);
    // in the order asked for
    assert_eq!(items[0]["variant_id"], boxed.as_str());
    assert_eq!(items[0]["barcode"], "8901234567");
    assert_eq!(items[0]["made"], false);
    assert_ne!(items[1]["barcode"], items[2]["barcode"]);
    assert_eq!(made_in_history(&app).await, 2);
}

#[sqlx::test]
async fn a_shop_code_already_used_by_another_product_is_skipped(db: PgPool) {
    let (app, admin) = setup(db).await;
    let probe = product(&app, &admin, "Sample Probe", None, None).await;
    let first = labels(&app, &admin, &[&probe]).await["items"][0]["barcode"]
        .as_str()
        .unwrap()
        .to_owned();
    // the next number in line is typed by hand on another product, as a SKU and as a barcode
    let next_number: i64 = sqlx::query_scalar("SELECT last_value + 1 FROM shop_barcode_numbers")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let as_sku = shop_code_of(next_number);
    let as_barcode = shop_code_of(next_number + 1);
    product(
        &app,
        &admin,
        "Sample Typed",
        Some(&as_barcode),
        Some(&as_sku),
    )
    .await;

    let fresh = product(&app, &admin, "Sample Fresh", None, None).await;
    let code = labels(&app, &admin, &[&fresh]).await["items"][0]["barcode"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(is_shop_code(&code));
    assert_ne!(code, first);
    assert_ne!(code, as_sku);
    assert_ne!(code, as_barcode);
}

/// The same rule as the server's: `20`, ten digits, and the EAN-13 check digit.
fn shop_code_of(number: i64) -> String {
    let body = format!("20{number:010}");
    let sum: u32 = body
        .chars()
        .enumerate()
        .map(|(i, c)| c.to_digit(10).unwrap() * if i % 2 == 0 { 1 } else { 3 })
        .sum();
    format!("{body}{}", (10 - sum % 10) % 10)
}

#[sqlx::test]
async fn ten_prints_at_once_make_one_code(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = product(&app, &admin, "Sample Soap", None, None).await;
    let oil = product(&app, &admin, "Sample Oil", None, None).await;
    let app = Arc::new(app);

    // half ask soap then oil, half oil then soap: none may wait on the other for ever
    let tries: Vec<_> = (0..10)
        .map(|i| {
            let (app, admin) = (app.clone(), admin.clone());
            let order = if i % 2 == 0 {
                vec![soap.clone(), oil.clone()]
            } else {
                vec![oil.clone(), soap.clone()]
            };
            tokio::spawn(async move {
                app.post(
                    "/admin/labels",
                    Some(&admin),
                    json!({ "variant_ids": order }),
                )
                .await
            })
        })
        .collect();
    let mut codes = std::collections::BTreeSet::new();
    let mut made = 0;
    for one in tries {
        let answer = one.await.unwrap();
        assert_eq!(answer.status, 200, "{}", answer.body);
        for item in answer.body["items"].as_array().unwrap() {
            codes.insert(item["barcode"].as_str().unwrap().to_owned());
            if item["made"] == true {
                made += 1;
            }
        }
    }
    assert_eq!(codes.len(), 2, "{codes:?}");
    assert_eq!(made, 2);
    assert_eq!(made_in_history(&app).await, 2);
    let kept: i64 = sqlx::query_scalar("SELECT count(*) FROM shop_barcodes")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(kept, 2);
}

#[sqlx::test]
async fn labels_need_the_owner_and_real_products(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = product(&app, &admin, "Sample Soap", None, None).await;

    let nothing = app
        .post("/admin/labels", Some(&admin), json!({ "variant_ids": [] }))
        .await;
    assert_eq!(nothing.status, 400, "{}", nothing.body);

    let unknown = app
        .post(
            "/admin/labels",
            Some(&admin),
            json!({ "variant_ids": [soap, uuid::Uuid::now_v7()] }),
        )
        .await;
    assert_eq!(unknown.status, 404, "{}", unknown.body);
    // refused whole: the real one was not given a code either
    assert_eq!(saved_barcode(&app, &soap).await, None);

    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let refused = app
        .post(
            "/admin/labels",
            Some(&cashier),
            json!({ "variant_ids": [soap] }),
        )
        .await;
    assert_eq!(refused.status, 403);
    assert_eq!(
        app.post("/admin/labels", None, json!({ "variant_ids": [soap] }))
            .await
            .status,
        401
    );
}
