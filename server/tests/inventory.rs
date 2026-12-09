//! Inventory: every published product's stock on one list, expiry months, and write-offs (spec/04 3.1, 4.2, 4.7).
//! A write-off is a stock flow: the repeat and the race are tested too.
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

/// A published product costing `cost` paisa with `stock` pieces.
async fn item(app: &App, admin: &str, title: &str, cost: Option<i64>, stock: Option<i32>) -> Item {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": 10_000, "cost_paisa": cost, "stock": stock }] }),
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

async fn get(app: &App, admin: &str, path: &str) -> Value {
    let answer = app.get(path, Some(admin)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

fn titles(list: &Value) -> Vec<&str> {
    list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["title"].as_str().unwrap())
        .collect()
}

async fn on_hand(app: &App, variant: &str) -> i32 {
    sqlx::query_scalar("SELECT on_hand FROM variants WHERE id = $1::uuid")
        .bind(variant)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

fn off(variant: &str, quantity: i32) -> Value {
    json!({ "variant_id": variant, "quantity": quantity, "reason": "damaged", "key": Uuid::now_v7() })
}

#[sqlx::test]
async fn the_list_shows_each_published_product_with_where_its_stock_stands(db: PgPool) {
    let (app, admin) = setup(db).await;
    item(&app, &admin, "Apple", Some(4_000), Some(20)).await;
    item(&app, &admin, "Banana", None, Some(5)).await;
    item(&app, &admin, "Cherry", Some(1_000), Some(0)).await;
    item(&app, &admin, "Date", None, None).await;
    let hidden = item(&app, &admin, "Elder", None, Some(9)).await;
    app.post(
        &format!("/admin/products/{}", hidden.product),
        Some(&admin),
        json!({ "status": "draft" }),
    )
    .await;

    let all = get(&app, &admin, "/admin/stock").await;

    assert_eq!(titles(&all), ["Apple", "Banana", "Cherry", "Date"]);
    assert_eq!(
        all["counts"],
        json!({ "all": 4, "in": 1, "low": 1, "out": 1, "uncounted": 1, "expired": 0, "expiring": 0 })
    );
    // 20 pieces at ৳40; the ones without a cost price cannot be valued
    assert_eq!(all["value_paisa"], 80_000);
    assert_eq!(all["units"], 25);
    let apple = &all["items"][0];
    assert_eq!(apple["status"], "in");
    assert_eq!(apple["on_hand"], 20);
    assert_eq!(apple["available"], 20);
    assert_eq!(apple["cost_paisa"], 4_000);
    assert_eq!(apple["variant_title"], Value::Null);
    assert_eq!(all["items"][3]["on_hand"], Value::Null);

    let low = get(&app, &admin, "/admin/stock?status=low").await;
    assert_eq!(titles(&low), ["Banana"]);
    assert_eq!(low["counts"]["all"], 4);
    assert_eq!(
        titles(&get(&app, &admin, "/admin/stock?q=err").await),
        ["Cherry"]
    );
    assert_eq!(
        titles(&get(&app, &admin, "/admin/stock?missing=cost").await),
        ["Banana", "Date"]
    );
    let page = get(&app, &admin, "/admin/stock?limit=2&offset=2").await;
    assert_eq!(titles(&page), ["Cherry", "Date"]);
    assert_eq!(page["count"], 4);
}

#[sqlx::test]
async fn an_expiry_month_is_kept_and_judged_against_today_in_dhaka(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(3)).await;
    let path = format!("/admin/products/{}/expiry", soap.product);
    let months_from_now = |n: i32| {
        format!(
            "SELECT to_char((now() AT TIME ZONE 'Asia/Dhaka')::date + make_interval(months => {n}), 'YYYY-MM')"
        )
    };

    for (months, state) in [(-1, "expired"), (1, "soon"), (8, "ok")] {
        let month: String = sqlx::query_scalar(sqlx::AssertSqlSafe(months_from_now(months)))
            .fetch_one(&app.db)
            .await
            .unwrap();
        let saved = app
            .post(&path, Some(&admin), json!({ "expiry": month }))
            .await;
        assert_eq!(saved.status, 200, "{}", saved.body);
        let row = get(&app, &admin, "/admin/stock").await["items"][0].clone();
        assert_eq!(row["expiry"], month.as_str());
        assert_eq!(row["expiry_state"], state, "{month}");
    }

    for wrong in [
        json!({ "expiry": "2027-13" }),
        json!({ "expiry": "soon" }),
        json!({}),
    ] {
        let refused = app.post(&path, Some(&admin), wrong.clone()).await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }
    let cleared = app
        .post(&path, Some(&admin), json!({ "expiry": null }))
        .await;
    assert_eq!(cleared.status, 200);
    assert_eq!(
        get(&app, &admin, "/admin/stock?missing=expiry").await["count"],
        1
    );
    let lines = get(&app, &admin, "/admin/history?q=expiry").await;
    assert_eq!(lines["count"], 4);
    assert_eq!(lines["items"][0]["detail"], "removed");
}

#[sqlx::test]
async fn a_write_off_takes_pieces_off_the_shelf_once_and_can_be_undone_once(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", Some(4_000), Some(10)).await;
    let body = off(&soap.variant, 3);

    let first = app
        .post("/admin/writeoffs", Some(&admin), body.clone())
        .await;
    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(first.body["writeoff"]["loss_paisa"], 12_000);
    assert_eq!(first.body["created"], true);
    // the same press sent again
    let again = app.post("/admin/writeoffs", Some(&admin), body).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["writeoff"]["id"], first.body["writeoff"]["id"]);
    assert_eq!(on_hand(&app, &soap.variant).await, 7);

    let list = get(&app, &admin, "/admin/writeoffs").await;
    assert_eq!(list["loss_paisa"], 12_000);
    assert_eq!(list["items"][0]["title"], "Soap");
    assert_eq!(list["items"][0]["reason"], "damaged");

    let path = format!(
        "/admin/writeoffs/{}",
        first.body["writeoff"]["id"].as_str().unwrap()
    );
    let undone = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(undone.status, 204, "{}", undone.body);
    let twice = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(twice.status, 404, "{}", twice.body);
    assert_eq!(on_hand(&app, &soap.variant).await, 10);
    assert_eq!(
        get(&app, &admin, "/admin/writeoffs").await["items"],
        json!([])
    );

    let moves: Vec<(String, i32)> =
        sqlx::query_as("SELECT reason, on_hand_delta FROM stock_movements ORDER BY created_at, id")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        moves,
        [
            ("count".to_owned(), 10),
            ("writeoff".to_owned(), -3),
            ("writeoff_undo".to_owned(), 3)
        ]
    );
}

#[sqlx::test]
async fn pieces_held_for_orders_and_uncounted_goods_cannot_be_written_off(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(4)).await;
    let loose = item(&app, &admin, "Loose", None, None).await;
    let sold = Sold {
        admin: admin.clone(),
        variant: format!("variant_{}", soap.variant.replace('-', "")),
        product: soap.product.clone(),
    };
    let cart = app.ready_cart(&sold.variant, 3).await;
    assert_eq!(app.complete(&cart).await.status, 200);

    for body in [off(&soap.variant, 2), off(&loose.variant, 1)] {
        let refused = app.post("/admin/writeoffs", Some(&admin), body).await;
        assert_eq!(refused.status, 400, "{}", refused.body);
    }
    assert_eq!(on_hand(&app, &soap.variant).await, 4);
    let kept: i64 = sqlx::query_scalar("SELECT count(*) FROM write_offs")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(kept, 0);
    let one = app
        .post("/admin/writeoffs", Some(&admin), off(&soap.variant, 1))
        .await;
    assert_eq!(one.status, 200, "{}", one.body);

    let unknown = app
        .post(
            "/admin/writeoffs",
            Some(&admin),
            off(&Uuid::now_v7().to_string(), 1),
        )
        .await;
    assert_eq!(unknown.status, 404, "{}", unknown.body);
}

#[sqlx::test]
async fn ten_at_once_cannot_take_more_than_is_there_nor_undo_twice(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(3)).await;
    let app = Arc::new(app);

    let tries: Vec<_> = (0..10)
        .map(|_| {
            let (app, admin, body) = (app.clone(), admin.clone(), off(&soap.variant, 1));
            tokio::spawn(async move {
                app.post("/admin/writeoffs", Some(&admin), body)
                    .await
                    .status
            })
        })
        .collect();
    let mut statuses = Vec::new();
    for one in tries {
        statuses.push(one.await.unwrap());
    }
    assert_eq!(statuses.iter().filter(|s| **s == 200).count(), 3);
    assert_eq!(statuses.iter().filter(|s| **s == 400).count(), 7);
    assert_eq!(on_hand(&app, &soap.variant).await, 0);

    let id: String = sqlx::query_scalar("SELECT id::text FROM write_offs LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let undos: Vec<_> = (0..10)
        .map(|_| {
            let (app, admin, path) = (app.clone(), admin.clone(), format!("/admin/writeoffs/{id}"));
            tokio::spawn(async move {
                app.send(Method::DELETE, &path, Some(&admin), None)
                    .await
                    .status
            })
        })
        .collect();
    let mut done = 0;
    for one in undos {
        if one.await.unwrap() == 204 {
            done += 1;
        }
    }
    assert_eq!(done, 1);
    assert_eq!(on_hand(&app, &soap.variant).await, 1);
}

#[sqlx::test]
async fn inventory_is_the_owners(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(3)).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    for path in ["/admin/stock", "/admin/writeoffs"] {
        assert_eq!(app.get(path, None).await.status, 401, "{path}");
        assert_eq!(app.get(path, Some(&cashier)).await.status, 403, "{path}");
    }
    let refused = app
        .post("/admin/writeoffs", Some(&cashier), off(&soap.variant, 1))
        .await;
    assert_eq!(refused.status, 403);
    assert_eq!(
        app.get("/admin/stock?status=gone", Some(&admin))
            .await
            .status,
        400
    );
    assert_eq!(
        app.get("/admin/stock?missing=colour", Some(&admin))
            .await
            .status,
        400
    );
}

#[sqlx::test]
async fn undoing_for_goods_no_longer_counted_does_not_claim_they_are_back(db: PgPool) {
    let (app, admin) = setup(db).await;
    let soap = item(&app, &admin, "Soap", None, Some(5)).await;
    let made = app
        .post("/admin/writeoffs", Some(&admin), off(&soap.variant, 2))
        .await;
    let stopped = app
        .post(
            &format!("/admin/variants/{}/stock", soap.variant),
            Some(&admin),
            json!({ "count": null }),
        )
        .await;
    assert_eq!(stopped.status, 200, "{}", stopped.body);

    let path = format!(
        "/admin/writeoffs/{}",
        made.body["writeoff"]["id"].as_str().unwrap()
    );
    let undone = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(undone.status, 204, "{}", undone.body);

    let line = get(&app, &admin, "/admin/history?q=undone").await["items"][0].clone();
    assert_eq!(
        line["detail"],
        "no longer counted: nothing put back on a shelf"
    );
}
