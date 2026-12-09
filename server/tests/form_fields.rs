//! A refused admin form names the box that is wrong (UI-AUDIT "errors beside the field"): next to the whole `message`
//! there is `fields`, a list of `{ field, message }` by the name the request used, so the screen can put each problem
//! under its own box. `message` is unchanged for the website and the older screens.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, app};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// The names of the wrong boxes, in the order given.
fn named(answer: &Answer) -> Vec<String> {
    answer.body["fields"]
        .as_array()
        .unwrap_or_else(|| panic!("no fields in {}", answer.body))
        .iter()
        .map(|f| f["field"].as_str().unwrap().to_owned())
        .collect()
}

/// Sends a form that must be refused, and gives back the refusal.
async fn refused(app: &App, admin: &str, path: &str, body: Value) -> Answer {
    let answer = app.post(path, Some(admin), body).await;
    assert!(
        (400..500).contains(&answer.status),
        "{path}: {} {}",
        answer.status,
        answer.body
    );
    assert!(!answer.message().is_empty(), "{}", answer.body);
    answer
}

/// The one box named, with its words.
fn one(answer: &Answer) -> (String, String) {
    let fields = answer.body["fields"]
        .as_array()
        .unwrap_or_else(|| panic!("no fields in {}", answer.body));
    assert_eq!(fields.len(), 1, "{}", answer.body);
    (
        fields[0]["field"].as_str().unwrap().to_owned(),
        fields[0]["message"].as_str().unwrap().to_owned(),
    )
}

#[sqlx::test]
async fn a_checked_body_names_every_wrong_box_and_rows_by_number(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.com", "owner").await;
    let answer = refused(
        &app,
        &admin,
        "/admin/products",
        json!({ "title": "", "subtitle": "x".repeat(201),
                "variants": [{ "title": "Small", "price_paisa": 100 }, { "title": "Large", "price_paisa": -5 }] }),
    )
    .await;
    // the whole message is as it was
    assert!(
        answer.message().starts_with("Invalid request: "),
        "{}",
        answer.body
    );
    assert_eq!(
        named(&answer),
        ["subtitle", "title", "variants[1].price_paisa"]
    );
    let words: Vec<&str> = answer.body["fields"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["message"].as_str().unwrap())
        .collect();
    assert_eq!(words, ["Up to 200 letters", "Fill this in", "At least ৳0"]);
}

#[sqlx::test]
async fn a_refusal_about_no_box_has_no_fields(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.com", "owner").await;
    let answer = refused(&app, &admin, "/admin/settings", json!({})).await;
    assert_eq!(answer.message(), "Invalid request: nothing to change");
    assert!(answer.body.get("fields").is_none(), "{}", answer.body);
    // and the website's refusals are as they were
    let missing = app.store("/store/regions/nothing-here").await;
    assert_eq!(missing.status, 404, "{}", missing.body);
    assert!(missing.body.get("fields").is_none(), "{}", missing.body);
}

#[sqlx::test]
async fn products_and_categories_name_their_boxes(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.com", "owner").await;
    let bad_handle = refused(
        &app,
        &admin,
        "/admin/products",
        json!({ "title": "Soap", "handle": "Not A Handle", "variants": [{ "title": "Default", "price_paisa": 100 }] }),
    )
    .await;
    assert_eq!(
        one(&bad_handle),
        (
            "handle".to_owned(),
            "A handle is lower case English letters and digits joined by dashes".to_owned()
        )
    );
    let no_variants = refused(
        &app,
        &admin,
        "/admin/products",
        json!({ "title": "Soap", "variants": [] }),
    )
    .await;
    assert_eq!(
        one(&no_variants),
        ("variants".to_owned(), "Add at least one".to_owned())
    );

    let category = refused(
        &app,
        &admin,
        "/admin/categories",
        json!({ "name": "", "description": "x".repeat(2001) }),
    )
    .await;
    assert_eq!(named(&category), ["description", "name"]);
    let made = app
        .post(
            "/admin/categories",
            Some(&admin),
            json!({ "name": "Soaps", "handle": "soaps" }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    let taken = refused(
        &app,
        &admin,
        "/admin/categories",
        json!({ "name": "Soaps again", "handle": "soaps" }),
    )
    .await;
    assert_eq!(taken.message(), "That address (handle) is already used");
    assert_eq!(one(&taken).0, "handle");
}

#[sqlx::test]
async fn money_forms_name_their_boxes(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, Some(5)).await;
    let admin = soap.admin.clone();
    let variant = Uuid::parse_str(soap.variant.trim_start_matches("variant_")).unwrap();

    let expense = refused(
        &app,
        &admin,
        "/admin/expenses",
        json!({ "spent_on": "2026-01-02", "category": "rent", "amount_paisa": 150, "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(
        one(&expense),
        (
            "amount_paisa".to_owned(),
            "Type the amount in whole taka".to_owned()
        )
    );
    let expense_day = refused(
        &app,
        &admin,
        "/admin/expenses",
        json!({ "spent_on": "", "category": "rent", "amount_paisa": 100, "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(one(&expense_day).0, "spent_on");

    let purchase = refused(
        &app,
        &admin,
        "/admin/purchases",
        json!({ "supplier": "Sample Supplier", "bought_on": "2026-01-02", "key": Uuid::now_v7(),
                "items": [{ "variant_id": variant, "quantity": 2, "cost_paisa": 100 },
                          { "variant_id": variant, "quantity": 0, "cost_paisa": 100 }] }),
    )
    .await;
    assert_eq!(
        one(&purchase),
        (
            "items[1].quantity".to_owned(),
            "Each line is 1 to 100,000 pieces".to_owned()
        )
    );
    let supplier = refused(
        &app,
        &admin,
        "/admin/purchases",
        json!({ "supplier": "", "bought_on": "2026-01-02", "key": Uuid::now_v7(),
                "items": [{ "variant_id": variant, "quantity": 1, "cost_paisa": 100 }] }),
    )
    .await;
    assert_eq!(one(&supplier).0, "supplier");

    let tax = refused(
        &app,
        &admin,
        "/admin/tax",
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 0, "included": true }),
    )
    .await;
    assert_eq!(
        one(&tax),
        ("rate_bp".to_owned(), "Type the rate".to_owned())
    );

    let delivery = refused(
        &app,
        &admin,
        "/admin/delivery",
        json!({ "inside_fee_paisa": 6_000, "outside_fee_paisa": 12_050 }),
    )
    .await;
    assert_eq!(one(&delivery).0, "outside_fee_paisa");

    let code = refused(
        &app,
        &admin,
        "/admin/discounts",
        json!({ "code": "SAVE10", "kind": "percent", "percent": 95, "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(
        one(&code),
        (
            "percent".to_owned(),
            "A discount of more than 90% is not allowed here".to_owned()
        )
    );
    let short = refused(
        &app,
        &admin,
        "/admin/discounts",
        json!({ "code": "A", "kind": "fixed", "amount_paisa": 5_000, "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(one(&short).0, "code");

    let sale = refused(
        &app,
        &admin,
        "/admin/sales",
        json!({ "name": "Winter", "kind": "fixed", "amount_paisa": 1_050, "scope": "all", "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(one(&sale).0, "amount_paisa");
    let unnamed = refused(
        &app,
        &admin,
        "/admin/sales",
        json!({ "name": " ", "kind": "percent", "percent": 10, "scope": "all", "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(
        one(&unnamed),
        ("name".to_owned(), "Give the sale a name".to_owned())
    );
}

#[sqlx::test]
async fn website_content_forms_name_their_boxes(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.com", "owner").await;
    let banner = refused(
        &app,
        &admin,
        "/admin/banners",
        json!({ "title": "Winter", "placement": "after_hero", "image": "https://elsewhere.example/a.jpg",
                "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(one(&banner).0, "image");
    let banner_link = refused(
        &app,
        &admin,
        "/admin/banners",
        json!({ "title": "Winter", "placement": "after_hero", "link": "javascript:alert(1)", "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(one(&banner_link).0, "link");

    let popup = refused(
        &app,
        &admin,
        "/admin/popups",
        json!({ "headline": "Hello", "trigger": "delay", "delay_seconds": 900, "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(
        one(&popup),
        (
            "delay_seconds".to_owned(),
            "Wait from 0 to 600 seconds".to_owned()
        )
    );

    let post = refused(
        &app,
        &admin,
        "/admin/blog-posts",
        json!({ "key": Uuid::now_v7(), "title": "Hello", "excerpt": "x".repeat(501) }),
    )
    .await;
    assert_eq!(
        one(&post),
        (
            "excerpt".to_owned(),
            "The short description is up to 500 letters".to_owned()
        )
    );
}

#[sqlx::test]
async fn settings_forms_name_their_boxes(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.com", "owner").await;

    // shop details already named every wrong box in its message; now each is a field too
    let details = refused(
        &app,
        &admin,
        "/admin/settings",
        json!({ "phone": "call me", "email": "not-an-address" }),
    )
    .await;
    assert!(
        details.message().starts_with("Please check: "),
        "{}",
        details.body
    );
    assert_eq!(named(&details), ["phone", "email"]);
    assert_eq!(
        details.body["fields"][1]["message"],
        "Not an e-mail address"
    );

    let staff = refused(
        &app,
        &admin,
        "/admin/staff",
        json!({ "name": "Sample Cashier", "email": "not-an-address" }),
    )
    .await;
    assert_eq!(
        one(&staff),
        (
            "email".to_owned(),
            "Enter a valid e-mail address".to_owned()
        )
    );
    let added = app
        .post(
            "/admin/staff",
            Some(&admin),
            json!({ "name": "Sample Cashier", "email": "cashier@example.com" }),
        )
        .await;
    assert_eq!(added.status, 200, "{}", added.body);
    let again = refused(
        &app,
        &admin,
        "/admin/staff",
        json!({ "name": "Sample Cashier", "email": "cashier@example.com" }),
    )
    .await;
    assert_eq!(one(&again).0, "email");

    let loyalty = refused(
        &app,
        &admin,
        "/admin/loyalty",
        json!({ "on": true, "earn_per_taka": 0, "point_taka": 1, "min_redeem": 0 }),
    )
    .await;
    assert_eq!(
        one(&loyalty),
        ("earn_per_taka".to_owned(), "At least 1".to_owned())
    );
    let adjust = refused(
        &app,
        &admin,
        "/admin/loyalty/adjust",
        json!({ "phone": "12345", "points": 10, "key": Uuid::now_v7() }),
    )
    .await;
    assert_eq!(one(&adjust).0, "phone");

    let rules = refused(
        &app,
        &admin,
        "/admin/shop-rules",
        json!({ "cashier_discount_max": 10, "owner_phone": "12345" }),
    )
    .await;
    assert_eq!(one(&rules).0, "owner_phone");
}
