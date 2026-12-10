//! Earlier counter sales: the owner's list of what was sold over the counter, by day and by search. Only reads, so
//! there is no repeat or race to try. Amounts are paisa.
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
use uuid::Uuid;

async fn ok(app: &App, token: &str, path: &str, body: Value) -> Value {
    let answer = app.post(path, Some(token), body).await;
    assert_eq!(answer.status, 200, "{path}: {}", answer.body);
    answer.body
}

async fn product(app: &App, admin: &str, title: &str, price: i64) -> String {
    ok(
        app,
        admin,
        "/admin/products",
        json!({ "title": title, "status": "published",
                "variants": [{ "title": "Default", "price_paisa": price, "stock": 50 }] }),
    )
    .await["product"]["variants"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// Sells at the counter and moves the sale to `at`.
async fn sold(app: &App, admin: &str, at: &str, mut sale: Value) -> Value {
    sale["key"] = json!(Uuid::now_v7());
    sale["payment"] = json!("cash");
    let made = ok(app, admin, "/admin/counter/sales", sale).await["sale"].clone();
    sqlx::query("UPDATE counter_sales SET created_at = $1::timestamptz WHERE id = $2::uuid")
        .bind(at)
        .bind(made["id"].as_str().unwrap())
        .execute(&app.db)
        .await
        .unwrap();
    made
}

async fn listed(app: &App, admin: &str, query: &str) -> Value {
    let answer = app
        .get(&format!("/admin/counter-sales{query}"), Some(admin))
        .await;
    assert_eq!(answer.status, 200, "{query}: {}", answer.body);
    answer.body
}

fn receipts(list: &Value) -> Vec<String> {
    list["sales"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["receipt"].as_str().unwrap().to_owned())
        .collect()
}

/// Two sales in October (the second late at night in Dhaka on the 31st) and one just after midnight on 1 November.
async fn three_sales(app: &App, admin: &str) -> [Value; 3] {
    let fan = product(app, admin, "Fan", 30_000).await;
    let brush = product(app, admin, "Brush", 10_000).await;
    let first = sold(
        app,
        admin,
        "2026-10-05 11:00+06",
        json!({ "items": [{ "variant_id": fan, "quantity": 2 }, { "variant_id": brush, "quantity": 1 }],
                "phone": "+67571200345", "name": "Rahima Khatun" }),
    )
    .await;
    let second = sold(
        app,
        admin,
        "2026-10-31 23:30+06",
        json!({ "items": [{ "variant_id": brush, "quantity": 3 }] }),
    )
    .await;
    let november = sold(
        app,
        admin,
        "2026-11-01 00:30+06",
        json!({ "items": [{ "variant_id": fan, "quantity": 1 }] }),
    )
    .await;
    // one fan of the first sale comes back
    ok(
        app,
        admin,
        "/admin/counter/returns",
        json!({ "key": Uuid::now_v7(), "sale_id": first["id"], "refund_by": "cash",
                "items": [{ "item_id": first["items"][0]["id"], "quantity": 1 }] }),
    )
    .await;
    [first, second, november]
}

#[sqlx::test]
async fn the_sales_of_the_days_asked_newest_first_with_what_came_back(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let [first, second, _] = three_sales(&app, &admin).await;

    let list = listed(&app, &admin, "?from=2026-10-01&to=2026-10-31").await;

    assert_eq!(
        receipts(&list),
        [
            second["receipt"].as_str().unwrap(),
            first["receipt"].as_str().unwrap()
        ]
    );
    assert_eq!(list["count"], 2);
    // ৳700 less the ৳300 given back, and ৳300: the month report's counter figure
    assert_eq!(list["total_paisa"], 40_000 + 30_000);
    let report = app
        .get("/admin/reports/month?month=2026-10", Some(&admin))
        .await
        .body;
    assert_eq!(report["total"]["counter_paisa"], list["total_paisa"]);
    let row = &list["sales"][1];
    assert_eq!(row["id"], first["id"]);
    assert_eq!(row["items"], "2 × Fan, 1 × Brush");
    assert_eq!(row["pieces"], 3);
    assert_eq!(row["total_paisa"], 70_000);
    assert_eq!(row["returned_paisa"], 30_000);
    assert_eq!(row["cash_paisa"], 70_000);
    assert_eq!(row["name"], "Rahima Khatun");
    assert_eq!(row["phone"], "+67571200345");
    assert_eq!(row["sold_by"], "Test person");

    // a page at a time, the count and total still of everything
    let page = listed(
        &app,
        &admin,
        "?from=2026-10-01&to=2026-10-31&limit=1&offset=1",
    )
    .await;
    assert_eq!(receipts(&page), [first["receipt"].as_str().unwrap()]);
    assert_eq!(page["count"], 2);
    assert_eq!(page["total_paisa"], 70_000);

    // nothing asked: the last 30 Dhaka days, today included
    let now = listed(&app, &admin, "").await;
    assert_eq!(now["from"].as_str().unwrap().len(), 10);
    assert!(now["from"].as_str().unwrap() < now["to"].as_str().unwrap());
}

#[sqlx::test]
async fn a_search_looks_through_every_day_by_receipt_number_phone_or_name(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let [first, _, november] = three_sales(&app, &admin).await;
    let first_receipt = first["receipt"].as_str().unwrap();
    let november_receipt = november["receipt"].as_str().unwrap();
    // the days asked are October's, and the search still finds November's receipt
    let number = november_receipt.trim_start_matches("KC-");

    for typed in [november_receipt, number] {
        let found = listed(
            &app,
            &admin,
            &format!("?from=2026-10-01&to=2026-10-31&q={typed}"),
        )
        .await;
        assert_eq!(receipts(&found), [november_receipt], "{typed}");
        assert_eq!(found["searched"], true);
    }
    for typed in ["+67571200345", "71200345", "rahima", "KHATUN"] {
        let found = listed(&app, &admin, &format!("?q={typed}")).await;
        assert_eq!(receipts(&found), [first_receipt], "{typed}");
    }
    // signs that mean something to a database are only letters here
    for typed in ["%25", "_", "nobody"] {
        let found = listed(&app, &admin, &format!("?q={typed}")).await;
        assert_eq!(found["count"], 0, "{typed}");
        assert_eq!(found["total_paisa"], 0, "{typed}");
    }
}

#[sqlx::test]
async fn only_the_owner_sees_it_and_wrong_days_are_refused(db: PgPool) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("till@example.test", "cashier").await;

    assert_eq!(
        app.get("/admin/counter-sales", Some(&cashier)).await.status,
        403
    );
    assert_eq!(app.get("/admin/counter-sales", None).await.status, 401);
    for wrong in [
        "?from=2026-10-31&to=2026-10-01",
        "?from=yesterday",
        "?limit=0",
    ] {
        let refused = app
            .get(&format!("/admin/counter-sales{wrong}"), Some(&admin))
            .await;
        assert_eq!(refused.status, 400, "{wrong}");
    }
}
