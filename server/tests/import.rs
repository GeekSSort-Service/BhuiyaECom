//! Importing products from a Shopify products file (spec/04 4.11, spec/08 §2.13): a preview that saves nothing, then
//! one import per file, all in one transaction. Outside pictures are kept to fetch later, never shown.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const HEADER: &str = "Handle,Title,Body (HTML),Vendor,Product Category,Type,Tags,Published,Option1 Name,Option1 Value,Variant SKU,Variant Grams,Variant Inventory Policy,Variant Price,Variant Compare At Price,Image Src,Image Position";

/// A made-up shop's export: a soap with two pictures, a cream with no price, a lotion already in the shop.
fn sample() -> String {
    [
        HEADER,
        "sample-soap,Sample Soap,\"<p>Gentle soap, for <b>every</b> day</p>\",Sample Brand,Health & Beauty > Skin Care,,,TRUE,Title,Default Title,SOAP-1,100,deny,120.50,,https://cdn.example.test/soap-2.jpg?v=1,2",
        "sample-soap,,,,,,,,,,,,,,,https://cdn.example.test/soap-1.jpg,1",
        "sample-cream,Sample Cream,,Sample Brand,,Skin Care,,TRUE,Size,50 g,,,deny,,,,",
        "sample-lotion,Sample Lotion,,Sample Brand,,,,TRUE,Title,Default Title,,,deny,300,,,",
    ]
    .join("\r\n")
}

async fn check(app: &App, token: &str, key: Uuid, csv: &str) -> Answer {
    answer(
        app.raw(
            Method::POST,
            &format!("/admin/imports?key={key}&file=products_export.csv"),
        )
        .header("authorization", format!("Bearer {token}"))
        .header("content-type", "text/csv")
        .body(csv.to_owned()),
    )
    .await
}

async fn start(app: &App, token: &str, id: &str, publish: bool) -> Answer {
    app.post(
        &format!("/admin/imports/{id}/start"),
        Some(token),
        json!({ "publish": publish }),
    )
    .await
}

async fn count(app: &App, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(&app.db).await.unwrap()
}

/// An owner, the category "Skin Care" and the lotion already in the shop.
async fn shop(app: &App) -> String {
    let owner = app.signed_in("owner@example.test", "owner").await;
    let category = app
        .post(
            "/admin/categories",
            Some(&owner),
            json!({ "name": "Skin Care" }),
        )
        .await;
    assert_eq!(category.status, 200, "{}", category.body);
    let lotion = app
        .post(
            "/admin/products",
            Some(&owner),
            json!({ "title": "Sample Lotion", "handle": "sample-lotion", "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": 25_000 }] }),
        )
        .await;
    assert_eq!(lotion.status, 200, "{}", lotion.body);
    owner
}

fn states(body: &Value) -> Vec<(String, String)> {
    body["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| {
            (
                r["handle"].as_str().unwrap().to_owned(),
                r["state"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

#[sqlx::test]
async fn the_preview_says_what_will_happen_and_saves_no_product(db: PgPool) {
    let app = app(db).await;
    let owner = shop(&app).await;
    let key = Uuid::now_v7();

    let preview = check(&app, &owner, key, &sample()).await;
    assert_eq!(preview.status, 200, "{}", preview.body);
    let body = &preview.body;
    assert_eq!(body["import"]["status"], "checked");
    assert_eq!(body["import"]["file_name"], "products_export.csv");
    assert_eq!(body["import"]["total"], 3);
    assert_eq!(body["import"]["to_create"], 2);
    assert_eq!(body["import"]["in_shop"], 1);
    assert_eq!(
        states(body),
        [
            ("sample-soap".to_owned(), "new".to_owned()),
            ("sample-cream".to_owned(), "new".to_owned()),
            ("sample-lotion".to_owned(), "in_shop".to_owned()),
        ]
    );
    let soap = &body["rows"][0];
    assert_eq!(soap["price_paisa"], 12_050);
    assert_eq!(soap["category"], "Skin Care");
    assert_eq!(soap["sku"], "SOAP-1");
    assert_eq!(soap["variant"], "Default");
    assert_eq!(soap["description"], "Gentle soap, for every day");
    assert_eq!(
        soap["pictures"],
        json!([
            "https://cdn.example.test/soap-1.jpg",
            "https://cdn.example.test/soap-2.jpg"
        ])
    );
    assert_eq!(body["rows"][1]["variant"], "50 g");
    assert_eq!(body["rows"][1]["category"], "Skin Care");
    assert_eq!(
        body["rows"][2]["notes"],
        json!(["In the shop already, not changed (price in the shop ৳250, in the file ৳300)"])
    );
    let checks: Vec<&str> = body["checks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["key"].as_str().unwrap())
        .collect();
    assert_eq!(checks, ["price", "have", "pic"]);
    assert_eq!(
        body["categories"],
        json!([{ "name": "Skin Care", "count": 2 }])
    );

    // nothing is in the shop yet
    assert_eq!(count(&app, "SELECT count(*) FROM products").await, 1);
    // the same press again is the same preview
    let again = check(&app, &owner, key, &sample()).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["import"]["id"], body["import"]["id"]);
    assert_eq!(count(&app, "SELECT count(*) FROM product_imports").await, 1);
    // and it can be opened again later
    let id = body["import"]["id"].as_str().unwrap();
    let opened = app.get(&format!("/admin/imports/{id}"), Some(&owner)).await;
    assert_eq!(opened.status, 200, "{}", opened.body);
    assert_eq!(opened.body["rows"], body["rows"]);
}

#[sqlx::test]
async fn importing_adds_the_new_products_once(db: PgPool) {
    let app = app(db).await;
    let owner = shop(&app).await;
    let preview = check(&app, &owner, Uuid::now_v7(), &sample()).await;
    let id = preview.body["import"]["id"].as_str().unwrap().to_owned();

    let done = start(&app, &owner, &id, true).await;
    assert_eq!(done.status, 200, "{}", done.body);
    assert_eq!(done.body["import"]["status"], "imported");
    assert_eq!(done.body["import"]["created"], 2);
    assert_eq!(done.body["import"]["skipped"], 1);
    assert_eq!(done.body["import"]["published"], true);
    let added: Vec<&str> = done.body["added"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["title"].as_str().unwrap())
        .collect();
    assert_eq!(added, ["Sample Soap", "Sample Cream"]);

    // the soap is on the website with its price and category, without the outside pictures
    let soap_id = done.body["added"][0]["id"].as_str().unwrap();
    let soap = app
        .get(&format!("/admin/products/{soap_id}"), Some(&owner))
        .await
        .body;
    assert_eq!(soap["product"]["status"], "published");
    assert_eq!(soap["product"]["handle"], "sample-soap");
    assert_eq!(soap["product"]["categories"][0]["name"], "Skin Care");
    assert_eq!(soap["product"]["variants"][0]["price_paisa"], 12_050);
    assert_eq!(soap["product"]["variants"][0]["sku"], "SOAP-1");
    assert_eq!(soap["product"]["variants"][0]["counted"], false);
    assert_eq!(soap["product"]["images"], json!([]));
    let to_fetch: Vec<String> = sqlx::query_scalar(
        "SELECT unnest(pictures_to_fetch) FROM products WHERE handle = 'sample-soap'",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        to_fetch,
        [
            "https://cdn.example.test/soap-1.jpg",
            "https://cdn.example.test/soap-2.jpg"
        ]
    );
    // no price: hidden from the website whatever was chosen
    let cream_status: String =
        sqlx::query_scalar("SELECT status FROM products WHERE handle = 'sample-cream'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(cream_status, "draft");
    let website = app.store("/store/products?handle=sample-soap").await.body;
    assert_eq!(website["count"], 1);
    // the lotion in the shop is left as it was
    assert_eq!(
        count(&app, "SELECT price_paisa FROM variants v JOIN products p ON p.id = v.product_id WHERE p.handle = 'sample-lotion'").await,
        25_000
    );

    // pressing Import again changes nothing and answers the same
    let again = start(&app, &owner, &id, true).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["import"], done.body["import"]);
    assert_eq!(count(&app, "SELECT count(*) FROM products").await, 3);
    let history: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT title, detail FROM activity WHERE kind = 'product.import'")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        history,
        [(
            "Products imported from products_export.csv".to_owned(),
            Some("2 added (1 shown on the website, 1 hidden); 1 already in the shop".to_owned())
        )]
    );
    let list = app.get("/admin/imports", Some(&owner)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    assert_eq!(list.body["imports"][0]["created"], 2);
}

#[sqlx::test]
async fn two_presses_at_once_import_once(db: PgPool) {
    let app = app(db).await;
    let owner = shop(&app).await;
    let preview = check(&app, &owner, Uuid::now_v7(), &sample()).await;
    let id = preview.body["import"]["id"].as_str().unwrap().to_owned();
    let (a, b) = tokio::join!(
        start(&app, &owner, &id, false),
        start(&app, &owner, &id, false)
    );
    assert_eq!((a.status, b.status), (200, 200), "{} {}", a.body, b.body);
    assert_eq!(a.body["import"], b.body["import"]);
    assert_eq!(count(&app, "SELECT count(*) FROM products").await, 3);
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'product.import'"
        )
        .await,
        1
    );
    // hidden, as chosen
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM products WHERE status = 'published'"
        )
        .await,
        1
    );
}

#[sqlx::test]
async fn what_changed_since_the_preview_is_checked_again(db: PgPool) {
    let app = app(db).await;
    let owner = shop(&app).await;
    let preview = check(&app, &owner, Uuid::now_v7(), &sample()).await;
    let id = preview.body["import"]["id"].as_str().unwrap().to_owned();
    // after the preview, someone adds a soap with the same address and takes nothing else
    let made = app
        .post(
            "/admin/products",
            Some(&owner),
            json!({ "title": "Typed Soap", "handle": "sample-soap",
                    "variants": [{ "title": "Default", "price_paisa": 100, "sku": "SOAP-1" }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);

    let done = start(&app, &owner, &id, true).await;
    assert_eq!(done.status, 200, "{}", done.body);
    assert_eq!(done.body["import"]["created"], 1);
    assert_eq!(done.body["import"]["skipped"], 2);
    assert_eq!(
        done.body["failed"],
        json!([{ "title": "Sample Soap", "reason": "A product with this web address was added since the check" }])
    );
    assert_eq!(count(&app, "SELECT count(*) FROM products").await, 3);
}

#[sqlx::test]
async fn files_that_cannot_be_imported_are_refused(db: PgPool) {
    let app = app(db).await;
    let owner = shop(&app).await;
    let not_shopify = check(&app, &owner, Uuid::now_v7(), "Name,Price\nSoap,100").await;
    assert_eq!(not_shopify.status, 400, "{}", not_shopify.body);
    assert_eq!(
        not_shopify.message(),
        "This is not a Shopify products file: it needs the columns Handle and Title"
    );
    let empty = check(&app, &owner, Uuid::now_v7(), HEADER).await;
    assert_eq!(empty.status, 400, "{}", empty.body);

    let no_key = answer(
        app.raw(Method::POST, "/admin/imports?file=a.csv")
            .header("authorization", format!("Bearer {owner}"))
            .body(sample()),
    )
    .await;
    assert_eq!(no_key.status, 400, "{}", no_key.body);

    let not_text = answer(
        app.raw(
            Method::POST,
            &format!("/admin/imports?key={}&file=a.csv", Uuid::now_v7()),
        )
        .header("authorization", format!("Bearer {owner}"))
        .body(vec![0xff_u8, 0xfe, 0x00, 0x41]),
    )
    .await;
    assert_eq!(not_text.status, 400, "{}", not_text.body);

    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(
        check(&app, &cashier, Uuid::now_v7(), &sample())
            .await
            .status,
        403
    );
    assert_eq!(count(&app, "SELECT count(*) FROM product_imports").await, 0);
    let missing = start(&app, &owner, &Uuid::now_v7().to_string(), true).await;
    assert_eq!(missing.status, 404, "{}", missing.body);
}

#[sqlx::test]
/// 5,000 products, the most a file may have: checked and imported in about two seconds here.
async fn a_large_file_comes_in_at_once(db: PgPool) {
    let app = app(db).await;
    let owner = shop(&app).await;
    // a long description, as real exports have: the file is well over the usual 2 MB a request may carry
    let words = "Gentle and mild for every day. ".repeat(25);
    let mut lines = vec![HEADER.to_owned()];
    for n in 0..5_000 {
        lines.push(format!(
            "item-{n},Sample item {n},<p>{words}</p>,,Skin Care,,,TRUE,Title,Default Title,SKU-{n},,deny,{n}.25,,https://cdn.example.test/{n}.jpg,1"
        ));
    }
    assert!(lines.join("\n").len() > 4_000_000);
    let preview = check(&app, &owner, Uuid::now_v7(), &lines.join("\n")).await;
    assert_eq!(preview.status, 200, "{}", preview.body);
    assert_eq!(preview.body["import"]["to_create"], 5_000);
    let id = preview.body["import"]["id"].as_str().unwrap().to_owned();
    let done = start(&app, &owner, &id, true).await;
    assert_eq!(done.status, 200, "{}", done.body);
    assert_eq!(done.body["import"]["created"], 5_000);
    // one too many is refused
    lines.push("item-x,One more,,,,,,,,,,,,1,,,".to_owned());
    let refused = check(&app, &owner, Uuid::now_v7(), &lines.join("\n")).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
}
