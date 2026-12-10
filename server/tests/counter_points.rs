//! Loyalty points at the till (spec/03 3.6-3.8, spec/06 L4-L6): the customer lookup shows the points while the
//! programme is on, and a sale can spend them, checked on the server, in the same transaction as the sale. The same
//! press twice spends them once; two sales at once spending the same points spend them once. Held sales keep their
//! line discounts and show what they come to. Amounts are paisa.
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
use uuid::Uuid;

const PHONE: &str = "+67571234567";

async fn item(app: &App, admin: &str, title: &str, price: i64, stock: Option<i32>) -> String {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": price, "cost_paisa": 6_000, "stock": stock }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["product"]["variants"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// Loyalty on (1 point = ৳1, from 500 points) and `points` on the phone.
async fn with_points(app: &App, owner: &str, on: bool, points: i64) {
    let rules = app
        .post(
            "/admin/loyalty",
            Some(owner),
            json!({ "on": on, "earn_per_taka": 100, "point_taka": 1, "min_redeem": 500, "since": null }),
        )
        .await;
    assert_eq!(rules.status, 200, "{}", rules.body);
    if points > 0 {
        let given = app
            .post(
                "/admin/loyalty/adjust",
                Some(owner),
                json!({ "phone": PHONE, "points": points, "note": "Opening balance", "key": Uuid::now_v7() }),
            )
            .await;
        assert_eq!(given.status, 200, "{}", given.body);
    }
}

fn sale(variant: &str, points: i64) -> Value {
    json!({ "key": Uuid::now_v7(), "items": [{ "variant_id": variant, "quantity": 1 }], "payment": "cash",
            "phone": PHONE, "points": points })
}

async fn balance(app: &App) -> i64 {
    sqlx::query_scalar("SELECT COALESCE((SELECT points FROM loyalty_balances WHERE phone = $1), 0)")
        .bind(PHONE)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn count(app: &App, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(&app.db).await.unwrap()
}

#[sqlx::test]
async fn points_come_off_a_till_sale_once(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let fan = item(&app, &owner, "Table fan", 100_000, Some(10)).await;
    with_points(&app, &owner, true, 600).await;

    let who = app
        .get(
            &format!("/admin/counter/customer?phone={PHONE}"),
            Some(&owner),
        )
        .await;
    assert_eq!(who.status, 200, "{}", who.body);
    assert_eq!(
        who.body["loyalty"],
        json!({ "points": 600, "point_taka": 1, "min_redeem": 500 })
    );

    let body = sale(&fan, 600);
    let sold = app
        .post("/admin/counter/sales", Some(&owner), body.clone())
        .await;
    assert_eq!(sold.status, 200, "{}", sold.body);
    assert_eq!(sold.body["created"], true);
    let shown = &sold.body["sale"];
    assert_eq!(shown["total_paisa"], 40_000);
    assert_eq!(shown["points_used"], 600);
    assert_eq!(shown["points_paisa"], 60_000);
    assert_eq!(shown["parts"]["cash_paisa"], 40_000);
    assert_eq!(balance(&app).await, 0);

    // the same press again: the same sale, the points spent once
    let again = app.post("/admin/counter/sales", Some(&owner), body).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["sale"]["id"], shown["id"]);
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM loyalty_entries WHERE kind = 'redeem' AND counter_sale_id IS NOT NULL"
        )
        .await,
        1
    );
    // spending points is not a discount the cashier gave
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'sale.discount'"
        )
        .await,
        0
    );
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'loyalty.redeem'"
        )
        .await,
        1
    );
}

#[sqlx::test]
async fn points_are_checked_on_the_server(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let fan = item(&app, &owner, "Table fan", 100_000, Some(10)).await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(10)).await;
    with_points(&app, &owner, true, 700).await;

    let refused = |body: Value| {
        let app = &app;
        let owner = &owner;
        async move {
            let answer = app.post("/admin/counter/sales", Some(owner), body).await;
            assert_eq!(answer.status, 400, "{}", answer.body);
            answer.body["message"].as_str().unwrap().to_owned()
        }
    };
    // more than the number has
    assert!(refused(sale(&fan, 701)).await.contains("700"));
    // worth more than the sale (৳100 of soap)
    refused(sale(&soap, 600)).await;
    // no number
    let mut walk_in = sale(&fan, 600);
    walk_in["phone"] = Value::Null;
    refused(walk_in).await;
    assert_eq!(balance(&app).await, 700);
    // part of the points is fine
    let some = app
        .post("/admin/counter/sales", Some(&owner), sale(&fan, 550))
        .await;
    assert_eq!(some.status, 200, "{}", some.body);
    assert_eq!(some.body["sale"]["total_paisa"], 45_000);
    assert_eq!(balance(&app).await, 150);
    // 150 left: under the 500 the programme starts at
    refused(sale(&fan, 150)).await;

    // switched off: the lookup shows no points and a sale cannot spend them
    with_points(&app, &owner, true, 500).await;
    with_points(&app, &owner, false, 0).await;
    let who = app
        .get(
            &format!("/admin/counter/customer?phone={PHONE}"),
            Some(&owner),
        )
        .await;
    assert_eq!(who.body["loyalty"], Value::Null);
    refused(sale(&fan, 600)).await;
    assert_eq!(balance(&app).await, 650);
}

#[sqlx::test]
async fn two_sales_at_once_spend_the_same_points_once(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let fan = item(&app, &owner, "Table fan", 100_000, Some(10)).await;
    with_points(&app, &owner, true, 600).await;

    let app = Arc::new(app);
    let tries: Vec<_> = (0..4)
        .map(|_| {
            let (app, owner, body) = (app.clone(), owner.clone(), sale(&fan, 600));
            tokio::spawn(async move { app.post("/admin/counter/sales", Some(&owner), body).await })
        })
        .collect();
    let mut sold = 0;
    for one in tries {
        let answer = one.await.unwrap();
        match answer.status {
            200 => sold += 1,
            400 => {}
            other => panic!("{other}: {}", answer.body),
        }
    }
    assert_eq!(sold, 1);
    assert_eq!(balance(&app).await, 0);
    assert_eq!(count(&app, "SELECT count(*) FROM counter_sales").await, 1);
    let on_hand: i32 = sqlx::query_scalar("SELECT on_hand FROM variants WHERE id = $1::uuid")
        .bind(&fan)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(on_hand, 9);
}

#[sqlx::test]
async fn one_press_sent_five_times_at_once_spends_the_points_once(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let fan = item(&app, &owner, "Table fan", 100_000, Some(10)).await;
    with_points(&app, &owner, true, 600).await;

    let app = Arc::new(app);
    let body = sale(&fan, 600);
    let tries: Vec<_> = (0..5)
        .map(|_| {
            let (app, owner, body) = (app.clone(), owner.clone(), body.clone());
            tokio::spawn(async move { app.post("/admin/counter/sales", Some(&owner), body).await })
        })
        .collect();
    let mut created = 0;
    for one in tries {
        let answer = one.await.unwrap();
        // every repeat answers with the sale, none is refused for the points the first one spent
        assert_eq!(answer.status, 200, "{}", answer.body);
        if answer.body["created"] == true {
            created += 1;
        }
    }
    assert_eq!(created, 1);
    assert_eq!(balance(&app).await, 0);
    assert_eq!(count(&app, "SELECT count(*) FROM counter_sales").await, 1);
}

#[sqlx::test]
async fn a_held_sale_keeps_its_line_discounts_and_shows_its_total(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(5)).await;
    let oil = item(&app, &owner, "Oil", 5_000, None).await;

    let held = app
        .post(
            "/admin/counter/held",
            Some(&owner),
            json!({ "lines": [{ "variant_id": soap, "quantity": 2, "off_paisa": 2_000 },
                              { "variant_id": oil, "quantity": 1 }] }),
        )
        .await;
    assert_eq!(held.status, 200, "{}", held.body);
    let list = app.get("/admin/counter/held", Some(&owner)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    let one = &list.body["held"][0];
    assert_eq!(one["lines"][0]["off_paisa"], 2_000);
    assert_eq!(one["lines"][1]["off_paisa"], 0);
    assert_eq!(one["total_paisa"], 23_000);

    // a discount that is not whole taka, or more than the line, is refused
    for bad in [150, 30_000] {
        let answer = app
            .post(
                "/admin/counter/held",
                Some(&owner),
                json!({ "lines": [{ "variant_id": soap, "quantity": 1, "off_paisa": bad }] }),
            )
            .await;
        assert_eq!(answer.status, 400, "{bad}: {}", answer.body);
    }
}
