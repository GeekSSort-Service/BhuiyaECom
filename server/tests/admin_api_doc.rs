//! The admin API is described by the program itself (utoipa); the screens' TypeScript types are generated from that
//! description (CLAUDE.md).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::app;
use reqwest::Method;
use serde_json::Value;
use sqlx::PgPool;

fn described() -> Value {
    serde_json::from_str(&geekcommerce::http::admin_openapi().unwrap()).unwrap()
}

/// Every admin address the program has.
const ADDRESSES: [(&str, &str); 176] = [
    ("post", "/admin/login"),
    ("post", "/admin/logout"),
    ("get", "/admin/me"),
    ("post", "/admin/logout-everywhere"),
    ("get", "/admin/settings"),
    ("post", "/admin/settings"),
    ("get", "/admin/staff"),
    ("post", "/admin/staff"),
    ("post", "/admin/staff/{id}"),
    ("post", "/admin/staff/{id}/password"),
    ("get", "/admin/products"),
    ("post", "/admin/products"),
    ("get", "/admin/products/{id}"),
    ("post", "/admin/products/{id}"),
    ("delete", "/admin/products/{id}"),
    ("post", "/admin/products/{id}/variants"),
    ("post", "/admin/variants/{id}"),
    ("delete", "/admin/variants/{id}"),
    ("post", "/admin/variants/{id}/stock"),
    ("get", "/admin/categories"),
    ("post", "/admin/categories"),
    ("post", "/admin/categories/{id}"),
    ("post", "/admin/categories/{id}/move"),
    ("delete", "/admin/categories/{id}"),
    ("post", "/admin/categories/{id}/products"),
    ("get", "/admin/product-page"),
    ("post", "/admin/product-page"),
    ("get", "/admin/display"),
    ("post", "/admin/display"),
    ("post", "/admin/imports"),
    ("get", "/admin/imports"),
    ("get", "/admin/imports/{id}"),
    ("post", "/admin/imports/{id}/start"),
    ("get", "/admin/products/{id}/page"),
    ("post", "/admin/products/{id}/page"),
    ("post", "/admin/uploads"),
    ("post", "/admin/uploads/video"),
    ("get", "/admin/delivery"),
    ("post", "/admin/delivery"),
    ("get", "/admin/orders"),
    ("post", "/admin/orders"),
    ("get", "/admin/orders/{id}"),
    ("post", "/admin/orders/{id}/calls"),
    ("post", "/admin/orders/{id}/advance"),
    ("post", "/admin/orders/{id}/advance/return"),
    ("get", "/admin/orders/{id}/courier-history"),
    ("post", "/admin/orders/{id}/confirm"),
    ("post", "/admin/orders/{id}/cancel"),
    ("post", "/admin/orders/{id}/book"),
    ("post", "/admin/orders/{id}/delivered"),
    ("post", "/admin/orders/{id}/returned"),
    ("post", "/admin/orders/{id}/restock"),
    ("get", "/admin/couriers"),
    ("post", "/admin/couriers/{courier}"),
    ("post", "/admin/couriers/{courier}/check"),
    ("post", "/admin/couriers/sync"),
    ("get", "/admin/dashboard"),
    ("get", "/admin/courier-money"),
    ("post", "/admin/courier-money"),
    ("get", "/admin/history"),
    ("get", "/admin/customers"),
    ("get", "/admin/expenses"),
    ("post", "/admin/expenses"),
    ("post", "/admin/expenses/{id}"),
    ("delete", "/admin/expenses/{id}"),
    ("get", "/admin/stock"),
    ("post", "/admin/products/{id}/expiry"),
    ("get", "/admin/writeoffs"),
    ("post", "/admin/writeoffs"),
    ("delete", "/admin/writeoffs/{id}"),
    ("post", "/admin/labels"),
    ("get", "/admin/purchases"),
    ("post", "/admin/purchases"),
    ("post", "/admin/purchases/{id}"),
    ("delete", "/admin/purchases/{id}"),
    ("post", "/admin/purchases/pay-supplier"),
    ("get", "/admin/purchases/reorder"),
    ("get", "/admin/counter"),
    ("get", "/admin/counter/items"),
    ("post", "/admin/counter/barcode"),
    ("get", "/admin/counter/customer"),
    ("post", "/admin/counter/sales"),
    ("get", "/admin/counter/sales/{id}"),
    ("post", "/admin/counter/sales/{id}/payment"),
    ("get", "/admin/counter/returns"),
    ("post", "/admin/counter/returns"),
    ("get", "/admin/counter/dues"),
    ("post", "/admin/counter/dues"),
    ("get", "/admin/counter-sales"),
    ("get", "/admin/counter/closing"),
    ("post", "/admin/counter/closing"),
    ("post", "/admin/counter/closing/{id}"),
    ("get", "/admin/counter/held"),
    ("post", "/admin/counter/held"),
    ("delete", "/admin/counter/held/{id}"),
    ("get", "/admin/shop-rules"),
    ("post", "/admin/shop-rules"),
    ("get", "/admin/language"),
    ("post", "/admin/language"),
    ("get", "/admin/colour"),
    ("post", "/admin/colour"),
    ("get", "/admin/tax"),
    ("post", "/admin/tax"),
    ("get", "/admin/tax/products"),
    ("post", "/admin/tax/products"),
    ("post", "/admin/tax/category"),
    ("get", "/admin/banners"),
    ("post", "/admin/banners"),
    ("post", "/admin/banners/{id}"),
    ("delete", "/admin/banners/{id}"),
    ("get", "/admin/popups"),
    ("post", "/admin/popups"),
    ("post", "/admin/popups/{id}"),
    ("delete", "/admin/popups/{id}"),
    ("get", "/admin/discounts"),
    ("post", "/admin/discounts"),
    ("post", "/admin/discounts/{id}"),
    ("delete", "/admin/discounts/{id}"),
    ("get", "/admin/sales"),
    ("post", "/admin/sales"),
    ("post", "/admin/sales/{id}"),
    ("delete", "/admin/sales/{id}"),
    ("get", "/admin/bundles"),
    ("post", "/admin/bundles"),
    ("get", "/admin/bundles/{id}"),
    ("post", "/admin/bundles/{id}"),
    ("delete", "/admin/bundles/{id}"),
    ("get", "/admin/collections"),
    ("post", "/admin/collections"),
    ("post", "/admin/collections/{id}"),
    ("delete", "/admin/collections/{id}"),
    ("get", "/admin/loyalty"),
    ("post", "/admin/loyalty"),
    ("post", "/admin/loyalty/adjust"),
    ("post", "/admin/loyalty/redeem"),
    ("get", "/admin/loyalty/customers/{phone}"),
    ("get", "/admin/reports/month"),
    ("get", "/admin/reports/month/file"),
    ("get", "/admin/exports/{list}"),
    ("get", "/admin/reviews"),
    ("post", "/admin/reviews/{id}"),
    ("get", "/admin/size-guides"),
    ("post", "/admin/size-guides"),
    ("post", "/admin/size-guides/{id}"),
    ("delete", "/admin/size-guides/{id}"),
    ("get", "/admin/stock-waits"),
    ("post", "/admin/stock-waits"),
    ("delete", "/admin/stock-waits/{id}"),
    ("get", "/admin/support-tickets"),
    ("post", "/admin/support-tickets/{id}"),
    ("post", "/admin/support-tickets/{id}/reply"),
    ("get", "/admin/blog-posts"),
    ("post", "/admin/blog-posts"),
    ("get", "/admin/blog-posts/{id}"),
    ("post", "/admin/blog-posts/{id}"),
    ("delete", "/admin/blog-posts/{id}"),
    ("get", "/admin/ads"),
    ("post", "/admin/ads/rate"),
    ("get", "/admin/visits"),
    ("get", "/health"),
    ("get", "/health/deep"),
    ("get", "/admin/messages"),
    ("post", "/admin/messages/preview"),
    ("post", "/admin/messages/design"),
    ("post", "/admin/messages/templates/{key}"),
    ("delete", "/admin/messages/templates/{key}"),
    ("post", "/admin/messages/templates/{key}/test"),
    ("get", "/admin/messages/log"),
    ("get", "/admin/messages/log/{id}"),
    ("post", "/admin/messages/log/{id}/retry"),
    ("get", "/admin/reminders"),
    ("post", "/admin/reminders"),
    ("get", "/admin/reminders/customer"),
    ("post", "/admin/reminders/settings"),
    ("get", "/admin/reminders/lasts"),
    ("post", "/admin/reminders/lasts"),
];

#[test]
fn every_admin_address_is_described_with_who_may_call_it() {
    let paths = described()["paths"].clone();
    let mut listed = Vec::new();
    for (path, item) in paths.as_object().unwrap() {
        for method in item.as_object().unwrap().keys() {
            listed.push(format!("{method} {path}"));
        }
    }
    let mut expected: Vec<String> = ADDRESSES.iter().map(|(m, p)| format!("{m} {p}")).collect();
    listed.sort();
    expected.sort();
    assert_eq!(listed, expected);

    for (method, path) in ADDRESSES {
        let operation = &paths[path][method];
        let open = path == "/admin/login" || path.starts_with("/health");
        assert_eq!(
            operation.get("security").is_none(),
            open,
            "{method} {path}: {operation}"
        );
    }
}

#[sqlx::test]
async fn every_described_address_exists(db: PgPool) {
    let app = app(db).await;
    for (method, path) in ADDRESSES {
        if !path.starts_with("/admin/") {
            continue;
        }
        let path = path.replace("{id}", "00000000-0000-0000-0000-000000000000");
        let method = Method::from_bytes(method.to_uppercase().as_bytes()).unwrap();
        let answer = app.send(method.clone(), &path, None, None).await;
        assert!(
            ![404, 405].contains(&answer.status),
            "{method} {path}: {}",
            answer.status
        );
    }
}

#[test]
fn the_screens_copy_is_up_to_date() {
    let saved = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../docs/openapi/admin.json"
    ))
    .expect("run `pnpm server:openapi`");
    assert!(
        saved == geekcommerce::http::admin_openapi().unwrap(),
        "docs/openapi/admin.json is old: run `pnpm server:openapi`"
    );
}

#[test]
fn types_with_like_names_do_not_overwrite_each_other() {
    // two types of one name would silently become one in the description
    let schemas = described()["components"]["schemas"].clone();
    assert!(schemas["Category"]["properties"]["handle"].is_object());
    assert!(schemas["ExpenseCategory"]["enum"].is_array());
}

#[test]
fn no_two_addresses_share_a_name() {
    // the generated types are keyed by these names
    let mut names = Vec::new();
    for item in described()["paths"].as_object().unwrap().values() {
        for operation in item.as_object().unwrap().values() {
            names.push(operation["operationId"].as_str().unwrap().to_owned());
        }
    }
    let all = names.len();
    names.sort();
    names.dedup();
    assert_eq!(names.len(), all, "{names:?}");
}
