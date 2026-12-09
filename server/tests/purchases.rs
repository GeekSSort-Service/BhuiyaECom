//! Buying stock (spec/04 4.5 and 4.6). Stock and money flows: the repeat, the race and the half-done case are all
//! tried. Amounts are paisa.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{App, Sold, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Item {
    variant: String,
    product: String,
}

async fn item(app: &App, admin: &str, title: &str, cost: Option<i64>, stock: Option<i32>) -> Item {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": 30_000, "cost_paisa": cost, "stock": stock }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    Item {
        variant: made.body["product"]["variants"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned(),
        product: made.body["product"]["id"].as_str().unwrap().to_owned(),
    }
}

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

fn line(variant: &str, quantity: i32, cost: i64) -> Value {
    json!({ "variant_id": variant, "quantity": quantity, "cost_paisa": cost })
}

fn bought(supplier: &str, day: &str, paid: i64, items: Vec<Value>) -> Value {
    json!({ "supplier": supplier, "bought_on": day, "paid_paisa": paid, "items": items, "key": Uuid::now_v7() })
}

async fn buy(app: &App, admin: &str, body: Value) -> Value {
    let answer = app.post("/admin/purchases", Some(admin), body).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

async fn get(app: &App, admin: &str, path: &str) -> Value {
    let answer = app.get(path, Some(admin)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

/// (pieces on the shelf, counted, cost, price)
async fn shelf(app: &App, variant: &str) -> (i32, bool, Option<i64>, i64) {
    sqlx::query_as(
        "SELECT on_hand, stock_tracked, cost_paisa, price_paisa FROM variants WHERE id = $1::uuid",
    )
    .bind(variant)
    .fetch_one(&app.db)
    .await
    .unwrap()
}

async fn rows(app: &App, table: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) FROM {table}")))
        .fetch_one(&app.db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn a_delivery_adds_to_the_shelf_averages_the_cost_and_can_set_the_price(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", Some(10_000), Some(10)).await;
    let oil = item(&app, &admin, "Oil", None, None).await;

    let mut priced = line(&soap.variant, 30, 20_000);
    priced["price_paisa"] = json!(35_000);
    let mut body = bought(
        "Rahim Traders",
        "2026-11-01",
        100_000,
        vec![priced, line(&oil.variant, 4, 5_050)],
    );
    body["tax_paisa"] = json!(99_999_999);
    body["invoice_no"] = json!("  INV-7 ");
    let made = buy(&app, &admin, body).await;

    assert_eq!(made["created"], true);
    // 30 × 200 + 4 × 50.50 = ৳6,202
    assert_eq!(made["purchase"]["total_paisa"], 620_200);
    assert_eq!(made["purchase"]["paid_paisa"], 100_000);
    // the VAT is inside the total, never more than it
    assert_eq!(made["purchase"]["tax_paisa"], 620_200);
    assert_eq!(made["purchase"]["invoice_no"], "INV-7");
    assert_eq!(made["purchase"]["items"][0]["title"], "Soap");
    // 10 at ৳100 and 30 at ৳200 average to ৳175
    assert_eq!(
        shelf(&app, &soap.variant).await,
        (40, true, Some(17_500), 35_000)
    );
    // an uncounted product starts being counted with what arrived
    assert_eq!(
        shelf(&app, &oil.variant).await,
        (4, true, Some(5_050), 30_000)
    );

    let moves: Vec<(String, i32)> = sqlx::query_as(
        "SELECT reason, on_hand_delta FROM stock_movements WHERE reason = 'purchase' ORDER BY on_hand_delta",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        moves,
        [("purchase".to_owned(), 4), ("purchase".to_owned(), 30)]
    );
    let history = get(&app, &admin, "/admin/history?area=buying").await;
    assert_eq!(history["items"][0]["title"], "Purchase from Rahim Traders");
    assert_eq!(history["items"][0]["detail"], "34 pieces, ৳6,202");
}

#[sqlx::test]
async fn two_lines_of_one_product_are_applied_one_after_the_other(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", Some(10_000), Some(10)).await;
    buy(
        &app,
        &admin,
        bought(
            "A",
            "2026-11-01",
            0,
            vec![
                line(&soap.variant, 10, 20_000),
                line(&soap.variant, 20, 30_000),
            ],
        ),
    )
    .await;
    // (10×100 + 10×200) ÷ 20 = 150, then (20×150 + 20×300) ÷ 40 = 225
    assert_eq!(
        shelf(&app, &soap.variant).await,
        (40, true, Some(22_500), 30_000)
    );
}

#[sqlx::test]
async fn the_month_on_the_pack_is_taken_only_when_the_shelf_was_empty(db: PgPool) {
    let (app, admin) = setup(db).await;
    let empty = item(&app, &admin, "Empty", None, Some(0)).await;
    let full = item(&app, &admin, "Full", None, Some(2)).await;
    let mut lines = vec![line(&empty.variant, 5, 100), line(&full.variant, 5, 100)];
    for one in &mut lines {
        one["expiry"] = json!("2027-03");
    }
    buy(&app, &admin, bought("A", "2026-11-01", 0, lines)).await;

    let months: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT title, expiry FROM products ORDER BY title")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        months,
        [
            ("Empty".to_owned(), Some("2027-03".to_owned())),
            ("Full".to_owned(), None)
        ]
    );
    let by_hand: i64 =
        sqlx::query_scalar("SELECT count(*) FROM products WHERE expiry_set_at IS NOT NULL")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(by_hand, 0);
    // typed by hand, it is stamped
    app.post(
        &format!("/admin/products/{}/expiry", full.product),
        Some(&admin),
        json!({ "expiry": "2027-05" }),
    )
    .await;
    let stamped: bool =
        sqlx::query_scalar("SELECT expiry_set_at IS NOT NULL FROM products WHERE title = 'Full'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert!(stamped);
}

#[sqlx::test]
async fn a_purchase_that_is_wrong_anywhere_saves_nothing(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", Some(10_000), Some(10)).await;
    let tomorrow: String =
        sqlx::query_scalar("SELECT ((now() AT TIME ZONE 'Asia/Dhaka')::date + 1)::text")
            .fetch_one(&app.db)
            .await
            .unwrap();
    let good = || line(&soap.variant, 5, 20_000);
    let unknown = line(&Uuid::now_v7().to_string(), 1, 100);

    let missing = app
        .post(
            "/admin/purchases",
            Some(&admin),
            bought("A", "2026-11-01", 0, vec![good(), unknown]),
        )
        .await;
    assert_eq!(missing.status, 404, "{}", missing.body);

    for body in [
        // paid more than the total
        bought("A", "2026-11-01", 100_100, vec![good()]),
        // paid in part of a taka
        bought("A", "2026-11-01", 50, vec![good()]),
        bought("", "2026-11-01", 0, vec![good()]),
        bought("A", &tomorrow, 0, vec![good()]),
        bought("A", "2026-11-01", 0, vec![]),
        bought("A", "2026-11-01", 0, vec![line(&soap.variant, 0, 100)]),
        bought("A", "2026-11-01", 0, vec![line(&soap.variant, 1, -1)]),
    ] {
        let refused = app
            .post("/admin/purchases", Some(&admin), body.clone())
            .await;
        assert_eq!(refused.status, 400, "{body}: {}", refused.body);
    }

    assert_eq!(rows(&app, "purchases").await, 0);
    assert_eq!(rows(&app, "purchase_items").await, 0);
    assert_eq!(
        shelf(&app, &soap.variant).await,
        (10, true, Some(10_000), 30_000)
    );
}

#[sqlx::test]
async fn one_press_adds_the_goods_once_and_separate_deliveries_all_count(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", Some(10_000), Some(0)).await;
    let app = Arc::new(app);

    let same = bought("A", "2026-11-01", 0, vec![line(&soap.variant, 3, 10_000)]);
    let tries: Vec<_> = (0..10)
        .map(|_| {
            let (app, admin, body) = (app.clone(), admin.clone(), same.clone());
            tokio::spawn(async move { app.post("/admin/purchases", Some(&admin), body).await })
        })
        .collect();
    let mut created = 0;
    for one in tries {
        let answer = one.await.unwrap();
        assert_eq!(answer.status, 200, "{}", answer.body);
        if answer.body["created"] == true {
            created += 1;
        }
    }
    assert_eq!(created, 1);
    assert_eq!(shelf(&app, &soap.variant).await.0, 3);

    let separate: Vec<_> = (0..10)
        .map(|_| {
            let (app, admin) = (app.clone(), admin.clone());
            let body = bought("A", "2026-11-01", 0, vec![line(&soap.variant, 2, 10_000)]);
            tokio::spawn(async move {
                app.post("/admin/purchases", Some(&admin), body)
                    .await
                    .status
            })
        })
        .collect();
    for one in separate {
        let status = one.await.unwrap();
        assert_eq!(status, 200);
    }
    assert_eq!(
        shelf(&app, &soap.variant).await,
        (23, true, Some(10_000), 30_000)
    );
}

#[sqlx::test]
async fn deleting_takes_back_only_free_pieces_once_and_says_how_many(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(0)).await;
    let loose = item(&app, &admin, "Loose", None, Some(0)).await;
    let made = buy(
        &app,
        &admin,
        bought(
            "A",
            "2026-11-01",
            0,
            vec![line(&soap.variant, 5, 10_000), line(&loose.variant, 2, 100)],
        ),
    )
    .await;
    // four are ordered meanwhile, and the other product stops being counted
    let sold = Sold {
        admin: admin.clone(),
        variant: format!("variant_{}", soap.variant.replace('-', "")),
        product: soap.product.clone(),
    };
    let cart = app.ready_cart(&sold.variant, 4).await;
    assert_eq!(app.complete(&cart).await.status, 200);
    app.post(
        &format!("/admin/variants/{}/stock", loose.variant),
        Some(&admin),
        json!({ "count": null }),
    )
    .await;

    let app = Arc::new(app);
    let path = format!(
        "/admin/purchases/{}",
        made["purchase"]["id"].as_str().unwrap()
    );
    let tries: Vec<_> = (0..10)
        .map(|_| {
            let (app, admin, path) = (app.clone(), admin.clone(), path.clone());
            tokio::spawn(async move { app.send(Method::DELETE, &path, Some(&admin), None).await })
        })
        .collect();
    let mut done = Vec::new();
    for one in tries {
        let answer = one.await.unwrap();
        match answer.status {
            200 => done.push(answer.body),
            other => assert_eq!(other, 404, "{}", answer.body),
        }
    }
    assert_eq!(done.len(), 1);
    assert_eq!(
        done[0],
        json!({ "pieces_taken": 1, "pieces_held": 4, "not_counted": ["Loose"] })
    );
    // the four held for the order stay; the cost price is not turned back
    assert_eq!(
        shelf(&app, &soap.variant).await,
        (4, true, Some(10_000), 30_000)
    );
    let list = get(&app, &admin, "/admin/purchases?month=2026-11").await;
    assert_eq!(list["purchases"], json!([]));
    assert_eq!(list["dues"], json!([]));
}

#[sqlx::test]
async fn a_payment_pays_the_oldest_first_once_and_never_more_than_is_owed(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(0)).await;
    let one =
        |supplier: &str, day: &str| bought(supplier, day, 0, vec![line(&soap.variant, 1, 100_000)]);
    buy(&app, &admin, one("Rahim Traders", "2026-11-05")).await;
    buy(&app, &admin, one("rahim traders", "2026-10-01")).await;
    buy(&app, &admin, one("Karim", "2026-10-02")).await;

    let pay = |supplier: &str, amount: i64| json!({ "supplier": supplier, "amount_paisa": amount, "key": Uuid::now_v7() });
    let first = pay("  RAHIM TRADERS ", 130_000);
    let paid = app
        .post("/admin/purchases/pay-supplier", Some(&admin), first.clone())
        .await;
    assert_eq!(paid.status, 200, "{}", paid.body);
    assert_eq!(paid.body["still_owed_paisa"], 70_000);
    let again = app
        .post("/admin/purchases/pay-supplier", Some(&admin), first)
        .await;
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["still_owed_paisa"], 70_000);

    let paid: Vec<(String, i64)> =
        sqlx::query_as("SELECT bought_on::text, paid_paisa FROM purchases WHERE supplier <> 'Karim' ORDER BY bought_on")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        paid,
        [
            ("2026-10-01".to_owned(), 100_000),
            ("2026-11-05".to_owned(), 30_000)
        ]
    );

    for wrong in [
        pay("Rahim Traders", 70_100),
        pay("Nobody", 100),
        pay("Rahim Traders", 50),
        pay("Rahim Traders", 0),
    ] {
        let refused = app
            .post("/admin/purchases/pay-supplier", Some(&admin), wrong.clone())
            .await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }

    // two payments that together are more than is owed
    let app = Arc::new(app);
    let both: Vec<_> = (0..2)
        .map(|_| {
            let (app, admin, body) = (app.clone(), admin.clone(), pay("Rahim Traders", 50_000));
            tokio::spawn(async move {
                app.post("/admin/purchases/pay-supplier", Some(&admin), body)
                    .await
                    .status
            })
        })
        .collect();
    let mut statuses = Vec::new();
    for one in both {
        statuses.push(one.await.unwrap());
    }
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400]);

    let list = get(&app, &admin, "/admin/purchases?month=2026-10").await;
    assert_eq!(list["total_paisa"], 200_000);
    assert_eq!(list["owed_paisa"], 120_000);
    assert_eq!(
        list["dues"],
        json!([{ "supplier": "Karim", "due_paisa": 100_000 },
               { "supplier": "Rahim Traders", "due_paisa": 20_000 }])
    );
    assert_eq!(list["suppliers"], json!(["Karim", "Rahim Traders"]));
    assert_eq!(rows(&app, "supplier_payments").await, 2);
}

#[sqlx::test]
async fn the_papers_of_a_purchase_can_be_corrected_but_not_its_goods(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(0)).await;
    let made = buy(
        &app,
        &admin,
        bought(
            "A",
            "2026-11-01",
            100_000,
            vec![line(&soap.variant, 1, 100_000)],
        ),
    )
    .await;
    let path = format!(
        "/admin/purchases/{}",
        made["purchase"]["id"].as_str().unwrap()
    );

    let changed = app
        .post(
            &path,
            Some(&admin),
            json!({ "supplier": "B", "bought_on": "2026-10-30", "invoice_no": "", "note": "late", "tax_paisa": 500_000 }),
        )
        .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["purchase"]["supplier"], "B");
    assert_eq!(changed.body["purchase"]["invoice_no"], Value::Null);
    assert_eq!(changed.body["purchase"]["tax_paisa"], 100_000);
    assert_eq!(changed.body["purchase"]["total_paisa"], 100_000);
    assert_eq!(shelf(&app, &soap.variant).await.0, 1);
}

#[sqlx::test]
async fn what_to_buy_lists_what_is_running_low_with_who_it_came_from(db: PgPool) {
    let (app, admin) = setup(db).await;
    let low = item(&app, &admin, "Low", None, Some(0)).await;
    item(&app, &admin, "Never bought", None, Some(1)).await;
    item(&app, &admin, "Plenty", None, Some(50)).await;
    item(&app, &admin, "Uncounted", None, None).await;
    buy(
        &app,
        &admin,
        bought("Old", "2026-10-01", 0, vec![line(&low.variant, 1, 9_000)]),
    )
    .await;
    buy(
        &app,
        &admin,
        bought("New", "2026-11-01", 0, vec![line(&low.variant, 2, 11_000)]),
    )
    .await;

    let list = get(&app, &admin, "/admin/purchases/reorder").await;

    assert_eq!(list["count"], 2);
    // the unknown supplier comes last
    assert_eq!(list["groups"][0]["supplier"], "New");
    let first = &list["groups"][0]["items"][0];
    assert_eq!(first["title"], "Low");
    assert_eq!(first["available"], 3);
    assert_eq!(first["sold_30"], 0);
    assert_eq!(first["suggest"], 6);
    assert_eq!(first["last_cost_paisa"], 11_000);
    assert_eq!(list["groups"][1]["supplier"], "");
    assert_eq!(list["groups"][1]["items"][0]["title"], "Never bought");
}

#[sqlx::test]
async fn purchases_are_the_owners(db: PgPool) {
    let (app, admin) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    for path in ["/admin/purchases", "/admin/purchases/reorder"] {
        assert_eq!(app.get(path, None).await.status, 401, "{path}");
        assert_eq!(app.get(path, Some(&cashier)).await.status, 403, "{path}");
    }
    let refused = app
        .post(
            "/admin/purchases",
            Some(&cashier),
            bought("A", "2026-11-01", 0, vec![]),
        )
        .await;
    assert_eq!(refused.status, 403);
    assert_eq!(
        app.get("/admin/purchases?month=2026-13", Some(&admin))
            .await
            .status,
        400
    );
}
