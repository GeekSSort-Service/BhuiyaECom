//! Running costs (spec/05 E3-E6 and 4.13): whole taka, a Dhaka day, one of nine kinds. A money record, so the repeat
//! and the race are tested.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{App, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

fn spent(day: &str, category: &str, paisa: i64) -> Value {
    json!({ "spent_on": day, "category": category, "amount_paisa": paisa, "key": Uuid::now_v7() })
}

async fn month(app: &App, admin: &str, month: &str) -> Value {
    let answer = app
        .get(&format!("/admin/expenses?month={month}"), Some(admin))
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

async fn add(app: &App, admin: &str, body: Value) -> String {
    let answer = app.post("/admin/expenses", Some(admin), body).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body["expense"]["id"].as_str().unwrap().to_owned()
}

#[sqlx::test]
async fn a_months_costs_are_listed_and_added_up(db: PgPool) {
    let (app, admin) = setup(db).await;
    add(&app, &admin, spent("2026-10-01", "rent", 1_000_000)).await;
    add(&app, &admin, spent("2026-10-31", "packaging", 25_000)).await;
    add(&app, &admin, spent("2026-10-15", "packaging", 35_000)).await;
    add(&app, &admin, spent("2026-09-30", "salaries", 500_000)).await;

    let october = month(&app, &admin, "2026-10").await;

    assert_eq!(october["month"], "2026-10");
    assert_eq!(october["total_paisa"], 1_060_000);
    let days: Vec<&str> = october["expenses"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["spent_on"].as_str().unwrap())
        .collect();
    assert_eq!(days, ["2026-10-31", "2026-10-15", "2026-10-01"]);
    // biggest kind first
    assert_eq!(
        october["by_category"],
        json!([{ "category": "rent", "amount_paisa": 1_000_000 },
               { "category": "packaging", "amount_paisa": 60_000 }])
    );
    // what was paid last time, from any month: the latest day of each kind
    let last = october["last"].as_array().unwrap();
    let of = |kind: &str| {
        last.iter()
            .find(|l| l["category"] == kind)
            .map(|l| l["amount_paisa"].as_i64().unwrap())
    };
    assert_eq!(of("packaging"), Some(25_000));
    assert_eq!(of("salaries"), Some(500_000));
    assert_eq!(of("ads"), None);

    // no month asked for: this Dhaka month
    let now: String =
        sqlx::query_scalar("SELECT to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM')")
            .fetch_one(&app.db)
            .await
            .unwrap();
    let this = app.get("/admin/expenses", Some(&admin)).await;
    assert_eq!(this.body["month"], now.as_str());
}

#[sqlx::test]
async fn what_is_not_a_cost_is_refused(db: PgPool) {
    let (app, admin) = setup(db).await;
    let tomorrow: String =
        sqlx::query_scalar("SELECT ((now() AT TIME ZONE 'Asia/Dhaka')::date + 1)::text")
            .fetch_one(&app.db)
            .await
            .unwrap();
    for body in [
        spent("2026-10-01", "rent", 0),
        spent("2026-10-01", "rent", -100),
        // whole taka only
        spent("2026-10-01", "rent", 150),
        spent("2026-10-01", "rent", 10_000_000_100),
        spent("2026-10-01", "holiday", 100),
        spent("2026-13-01", "rent", 100),
        spent(&tomorrow, "rent", 100),
        json!({ "spent_on": "2026-10-01", "category": "rent", "amount_paisa": 100 }),
    ] {
        let refused = app
            .post("/admin/expenses", Some(&admin), body.clone())
            .await;
        assert_eq!(refused.status, 400, "{body}: {}", refused.body);
    }
    for wrong in ["2026-13", "2026-1", "october"] {
        let refused = app
            .get(&format!("/admin/expenses?month={wrong}"), Some(&admin))
            .await;
        assert_eq!(refused.status, 400, "{wrong}");
    }
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    assert_eq!(app.get("/admin/expenses", None).await.status, 401);
    assert_eq!(app.get("/admin/expenses", Some(&cashier)).await.status, 403);
    let body = spent("2026-10-01", "rent", 100);
    assert_eq!(
        app.post("/admin/expenses", Some(&cashier), body)
            .await
            .status,
        403
    );
}

#[sqlx::test]
async fn one_press_saves_once_even_sent_ten_times_at_once(db: PgPool) {
    let (app, admin) = setup(db).await;
    let app = Arc::new(app);
    let body = spent("2026-10-01", "rent", 1_000_000);

    let tries: Vec<_> = (0..10)
        .map(|_| {
            let (app, admin, body) = (app.clone(), admin.clone(), body.clone());
            tokio::spawn(async move { app.post("/admin/expenses", Some(&admin), body).await })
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
    assert_eq!(
        month(&app, &admin, "2026-10").await["total_paisa"],
        1_000_000
    );
}

#[sqlx::test]
async fn a_cost_can_be_corrected_and_deleted_and_history_says_so(db: PgPool) {
    let (app, admin) = setup(db).await;
    let id = add(&app, &admin, spent("2026-10-01", "rent", 1_000_000)).await;
    let path = format!("/admin/expenses/{id}");

    let corrected = app
        .post(
            &path,
            Some(&admin),
            json!({ "spent_on": "2026-10-02", "category": "utilities", "amount_paisa": 90_000, "note": "  July bill " }),
        )
        .await;
    assert_eq!(corrected.status, 200, "{}", corrected.body);
    assert_eq!(corrected.body["expense"]["note"], "July bill");
    assert_eq!(month(&app, &admin, "2026-10").await["total_paisa"], 90_000);

    let gone = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(gone.status, 204, "{}", gone.body);
    let twice = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(twice.status, 404);
    let late = app
        .post(
            &path,
            Some(&admin),
            json!({ "spent_on": "2026-10-02", "category": "rent", "amount_paisa": 100 }),
        )
        .await;
    assert_eq!(late.status, 404);
    assert_eq!(month(&app, &admin, "2026-10").await["expenses"], json!([]));

    let history = app
        .get("/admin/history?area=buying", Some(&admin))
        .await
        .body;
    let details: Vec<&str> = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|line| line["detail"].as_str().unwrap())
        .collect();
    assert_eq!(
        details,
        [
            "utilities ৳900 on 2026-10-02",
            "rent ৳10,000 on 2026-10-01 → utilities ৳900 on 2026-10-02",
            "rent ৳10,000 on 2026-10-01"
        ]
    );
}
