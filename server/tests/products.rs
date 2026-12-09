//! Adding a product the quick way (PHASE-2, products pass): a barcode scanned in when it is added is refused when another
//! product already has it, naming that product under the barcode box; the expiry month can be given at once; the list
//! filters on shown or draft and finds a product by its barcode or code (SKU). Amounts are paisa.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{Answer, App, app};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

fn product(title: &str, barcode: Option<&str>) -> Value {
    json!({ "title": title, "status": "published",
            "variants": [{ "title": "Default", "price_paisa": 25_000, "barcode": barcode, "stock": 4 }] })
}

async fn add(app: &App, admin: &str, body: Value) -> Answer {
    app.post("/admin/products", Some(admin), body).await
}

/// The boxes a refusal names, with their words.
fn fields(answer: &Answer) -> Vec<(String, String)> {
    answer.body["fields"]
        .as_array()
        .unwrap_or_else(|| panic!("no fields in {}", answer.body))
        .iter()
        .map(|f| {
            (
                f["field"].as_str().unwrap().to_owned(),
                f["message"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

#[sqlx::test]
async fn a_barcode_is_kept_when_the_product_is_added(db: PgPool) {
    let (app, admin) = setup(db).await;
    let made = add(&app, &admin, product("Sample Soap", Some("8901234567890"))).await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(
        made.body["product"]["variants"][0]["barcode"],
        "8901234567890"
    );
}

#[sqlx::test]
async fn a_barcode_is_four_to_sixty_four_characters_as_at_the_till(db: PgPool) {
    let (app, admin) = setup(db).await;
    for wrong in ["123", &"8".repeat(65)] {
        let refused = add(&app, &admin, product("Sample Soap", Some(wrong))).await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
        assert_eq!(
            fields(&refused)[0].0,
            "variants[0].barcode",
            "{}",
            refused.body
        );
    }
    let made = add(&app, &admin, product("Sample Soap", Some("1234"))).await;
    assert_eq!(made.status, 200, "{}", made.body);
    let variant = made.body["product"]["variants"][0]["id"].as_str().unwrap();
    let changed = app
        .post(
            &format!("/admin/variants/{variant}"),
            Some(&admin),
            json!({ "barcode": "99" }),
        )
        .await;
    assert_eq!(changed.status, 400, "{}", changed.body);
}

#[sqlx::test]
async fn a_barcode_another_product_has_is_refused_naming_that_product(db: PgPool) {
    let (app, admin) = setup(db).await;
    let first = add(&app, &admin, product("Sample Soap", Some("8901234567890"))).await;
    assert_eq!(first.status, 200, "{}", first.body);

    let again = add(
        &app,
        &admin,
        product("Sample Shampoo", Some("8901234567890")),
    )
    .await;
    assert_eq!(again.status, 422, "{}", again.body);
    let named = fields(&again);
    assert_eq!(named.len(), 1, "{}", again.body);
    let (field, words) = &named[0];
    assert_eq!(field, "variants[0].barcode");
    assert!(words.contains("Sample Soap"), "{words}");
    // nothing of the refused product was kept
    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM products WHERE title = 'Sample Shampoo'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(count, 0);

    // a second size of the same product cannot take it either
    let id = first.body["product"]["id"].as_str().unwrap();
    let size = app
        .post(
            &format!("/admin/products/{id}/variants"),
            Some(&admin),
            json!({ "title": "Large", "price_paisa": 40_000, "barcode": "8901234567890" }),
        )
        .await;
    assert_eq!(size.status, 422, "{}", size.body);
    assert_eq!(fields(&size)[0].0, "barcode");
}

#[sqlx::test]
async fn changing_a_barcode_to_one_in_use_is_refused_but_keeping_its_own_is_not(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = add(&app, &admin, product("Sample Soap", Some("1111"))).await;
    let oil = add(&app, &admin, product("Sample Oil", Some("2222"))).await;
    let oil_variant = oil.body["product"]["variants"][0]["id"].as_str().unwrap();

    let taken = app
        .post(
            &format!("/admin/variants/{oil_variant}"),
            Some(&admin),
            json!({ "barcode": "1111" }),
        )
        .await;
    assert_eq!(taken.status, 422, "{}", taken.body);
    let (field, words) = &fields(&taken)[0];
    assert_eq!(field, "barcode");
    assert!(words.contains("Sample Soap"), "{words}");

    // its own barcode sent again with a new price is fine
    let same = app
        .post(
            &format!("/admin/variants/{oil_variant}"),
            Some(&admin),
            json!({ "barcode": "2222", "price_paisa": 30_000 }),
        )
        .await;
    assert_eq!(same.status, 200, "{}", same.body);
    assert_eq!(soap.status, 200);
}

#[sqlx::test]
async fn a_removed_products_barcode_is_free_again(db: PgPool) {
    let (app, admin) = setup(db).await;
    let first = add(&app, &admin, product("Sample Soap", Some("5555"))).await;
    let id = first.body["product"]["id"].as_str().unwrap();
    let gone = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/products/{id}"),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(gone.status, 204, "{}", gone.body);
    let again = add(&app, &admin, product("Sample Soap, new pack", Some("5555"))).await;
    assert_eq!(again.status, 200, "{}", again.body);
}

#[sqlx::test]
async fn two_products_added_at_once_with_one_barcode_keep_only_one(db: PgPool) {
    let (app, admin) = setup(db).await;
    let app = Arc::new(app);
    let mut tasks = Vec::new();
    for n in 0..4 {
        let app = Arc::clone(&app);
        let admin = admin.clone();
        tasks.push(tokio::spawn(async move {
            add(
                &app,
                &admin,
                product(&format!("Sample Tea {n}"), Some("7777")),
            )
            .await
            .status
        }));
    }
    let mut statuses = Vec::new();
    for task in tasks {
        statuses.push(task.await.unwrap());
    }
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 422, 422, 422]);
    let kept: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM variants WHERE barcode = '7777' AND deleted_at IS NULL",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(kept, 1);
}

#[sqlx::test]
async fn the_expiry_month_can_be_given_when_adding(db: PgPool) {
    let (app, admin) = setup(db).await;
    let mut body = product("Sample Juice", None);
    body["expiry"] = json!("2027-03");
    let made = add(&app, &admin, body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    let id: uuid::Uuid = made.body["product"]["id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let (expiry, set): (Option<String>, bool) =
        sqlx::query_as("SELECT expiry, expiry_set_at IS NOT NULL FROM products WHERE id = $1")
            .bind(id)
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(expiry.as_deref(), Some("2027-03"));
    assert!(set);

    let mut wrong = product("Sample Milk", None);
    wrong["expiry"] = json!("March 2027");
    let refused = add(&app, &admin, wrong).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert_eq!(fields(&refused)[0].0, "expiry");
}

#[sqlx::test]
async fn the_list_filters_shown_and_drafts_and_finds_barcodes_and_codes(db: PgPool) {
    let (app, admin) = setup(db).await;
    add(&app, &admin, product("Sample Rice", Some("4444"))).await;
    let draft = add(
        &app,
        &admin,
        json!({ "title": "Sample Flour", "status": "draft",
                "variants": [{ "title": "Default", "price_paisa": 9_000, "sku": "FLR-1" }] }),
    )
    .await;
    assert_eq!(draft.status, 200, "{}", draft.body);

    let titles = |answer: Answer| -> Vec<String> {
        answer.body["products"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["title"].as_str().unwrap().to_owned())
            .collect()
    };
    let shown = app
        .get("/admin/products?status=published", Some(&admin))
        .await;
    assert_eq!(titles(shown), ["Sample Rice"]);
    let drafts = app.get("/admin/products?status=draft", Some(&admin)).await;
    assert_eq!(titles(drafts), ["Sample Flour"]);
    let by_barcode = app.get("/admin/products?q=4444", Some(&admin)).await;
    assert_eq!(titles(by_barcode), ["Sample Rice"]);
    let by_code = app.get("/admin/products?q=flr-1", Some(&admin)).await;
    assert_eq!(titles(by_code), ["Sample Flour"]);
}
