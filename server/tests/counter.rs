//! The till (spec/03): sales, returns, credit and its collection, held sales and closing the day, for the owner and
//! for a cashier. Money and stock flows: the repeat and the race are tried. Amounts are paisa.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{Answer, App, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// A published product with one variant; returns the variant's id.
async fn item(app: &App, admin: &str, title: &str, price: i64, stock: Option<i32>) -> String {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": price, "cost_paisa": 6_000, "stock": stock,
                                   "barcode": format!("890{}", price) }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["product"]["variants"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    (app, owner)
}

fn sale(lines: &[(&str, i64)], payment: &str) -> Value {
    let items: Vec<Value> = lines
        .iter()
        .map(|(variant, quantity)| json!({ "variant_id": variant, "quantity": quantity }))
        .collect();
    json!({ "key": Uuid::now_v7(), "items": items, "payment": payment })
}

async fn sell(app: &App, token: &str, body: Value) -> Value {
    let answer = app.post("/admin/counter/sales", Some(token), body).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

async fn read(app: &App, token: &str, path: &str) -> Value {
    let answer = app.get(path, Some(token)).await;
    assert_eq!(answer.status, 200, "{path}: {}", answer.body);
    answer.body
}

async fn shelf(app: &App, variant: &str) -> i32 {
    sqlx::query_scalar("SELECT on_hand FROM variants WHERE id = $1::uuid")
        .bind(variant)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn rows(app: &App, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(&app.db).await.unwrap()
}

#[sqlx::test]
async fn a_cash_sale_takes_the_pieces_off_the_shelf_and_counts_in_the_day(db: PgPool) {
    let (app, owner) = setup(db).await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(5)).await;
    let oil = item(&app, &owner, "Oil", 5_050, None).await;

    let mut body = sale(&[(&soap, 2), (&oil, 1)], "cash");
    body["received_paisa"] = json!(30_000);
    let done = sell(&app, &owner, body).await;
    assert_eq!(done["created"], true);
    let sold = &done["sale"];
    assert_eq!(sold["total_paisa"], 25_050);
    assert_eq!(sold["parts"]["cash_paisa"], 25_050);
    assert_eq!(sold["change_paisa"], 4_950);
    assert!(sold["receipt"].as_str().unwrap().starts_with("KC-"));
    assert_eq!(shelf(&app, &soap).await, 3);
    // a product that is not counted sells without a shelf
    assert_eq!(shelf(&app, &oil).await, 0);
    assert_eq!(
        rows(
            &app,
            "SELECT count(*) FROM stock_movements WHERE reason = 'counter_sale'"
        )
        .await,
        1
    );

    let day = read(&app, &owner, "/admin/counter").await;
    assert_eq!(day["count"], 1);
    assert_eq!(day["taken"]["cash_paisa"], 25_050);
    assert_eq!(day["total_paisa"], 25_050);
    assert_eq!(day["recent"][0]["receipt"], sold["receipt"]);
    assert_eq!(day["discount_max"], Value::Null);

    // the till's finder: by barcode exactly, and by name
    let found = read(&app, &owner, "/admin/counter/items?q=89010000").await;
    assert_eq!(found["exact"], true);
    assert_eq!(found["items"][0]["variant_id"], soap.as_str());
    assert_eq!(found["items"][0]["available"], 3);
    let named = read(&app, &owner, "/admin/counter/items?q=oi").await;
    assert_eq!(named["exact"], false);
    assert_eq!(named["items"][0]["available"], Value::Null);

    // the receipt reads it back
    let id = sold["id"].as_str().unwrap();
    let receipt = read(&app, &owner, &format!("/admin/counter/sales/{id}")).await;
    assert_eq!(receipt["items"].as_array().unwrap().len(), 2);
}

#[sqlx::test]
async fn one_press_sells_once_however_often_it_is_sent(db: PgPool) {
    let (app, owner) = setup(db).await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(20)).await;

    let body = sale(&[(&soap, 2)], "cash");
    let first = sell(&app, &owner, body.clone()).await;
    let again = sell(&app, &owner, body.clone()).await;
    assert_eq!(first["created"], true);
    assert_eq!(again["created"], false);
    assert_eq!(again["sale"]["id"], first["sale"]["id"]);
    assert_eq!(shelf(&app, &soap).await, 18);

    // ten at the same moment with one key
    let app = Arc::new(app);
    let same = sale(&[(&soap, 1)], "cash");
    let tries: Vec<_> = (0..10)
        .map(|_| {
            let (app, owner, body) = (app.clone(), owner.clone(), same.clone());
            tokio::spawn(async move { app.post("/admin/counter/sales", Some(&owner), body).await })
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
    assert_eq!(shelf(&app, &soap).await, 17);
    assert_eq!(rows(&app, "SELECT count(*) FROM counter_sales").await, 2);
}

#[sqlx::test]
async fn two_tills_selling_the_last_piece_at_once_sell_it_once(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(1)).await;
    let app = Arc::new(app);

    let tries: Vec<_> = [owner.clone(), cashier.clone()]
        .into_iter()
        .map(|token| {
            let (app, body) = (app.clone(), sale(&[(&soap, 1)], "cash"));
            tokio::spawn(async move { app.post("/admin/counter/sales", Some(&token), body).await })
        })
        .collect();
    let mut statuses = Vec::new();
    for one in tries {
        let answer: Answer = one.await.unwrap();
        if answer.status != 200 {
            assert!(
                answer.message().contains("not enough stock"),
                "{}",
                answer.body
            );
        }
        statuses.push(answer.status);
    }
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400]);
    assert_eq!(shelf(&app, &soap).await, 0);
    assert_eq!(rows(&app, "SELECT count(*) FROM counter_sales").await, 1);
}

#[sqlx::test]
async fn a_bkash_payment_pays_for_one_sale_only(db: PgPool) {
    let (app, owner) = setup(db).await;
    let soap = item(&app, &owner, "Soap", 10_000, None).await;

    let mut first = sale(&[(&soap, 1)], "bkash");
    let missing = app
        .post("/admin/counter/sales", Some(&owner), first.clone())
        .await;
    assert_eq!(missing.status, 400, "{}", missing.body);
    first["bkash_trx"] = json!("ab12cd34ef");
    let done = sell(&app, &owner, first.clone()).await;
    assert_eq!(done["sale"]["bkash_trx"], "AB12CD34EF");
    // the same press again is the same sale, not a used ID
    assert_eq!(sell(&app, &owner, first).await["created"], false);

    let mut second = sale(&[(&soap, 1)], "cash");
    second["also"] = json!({ "method": "bkash", "amount_paisa": 2_000 });
    second["bkash_trx"] = json!("AB12CD34EF");
    let used = app.post("/admin/counter/sales", Some(&owner), second).await;
    assert_eq!(used.status, 422, "{}", used.body);
    assert!(used.message().contains("already used"), "{}", used.body);
}

#[sqlx::test]
async fn a_split_payment_and_a_discount_within_the_cashier_limit(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let lamp = item(&app, &owner, "Lamp", 100_000, None).await;
    let rules = app
        .post(
            "/admin/shop-rules",
            Some(&owner),
            json!({ "cashier_discount_max": 10, "owner_phone": "+675 7123-4567" }),
        )
        .await;
    assert_eq!(rules.status, 200, "{}", rules.body);
    assert_eq!(rules.body["owner_phone"], "+67571234567");
    assert_eq!(
        read(&app, &cashier, "/admin/counter").await["discount_max"],
        10
    );

    let mut too_much = sale(&[(&lamp, 1)], "cash");
    too_much["discount_paisa"] = json!(10_100);
    let refused = app
        .post("/admin/counter/sales", Some(&cashier), too_much)
        .await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert!(refused.message().contains("10%"), "{}", refused.body);
    // a line discount counts toward the same limit
    let mut by_line = sale(&[], "cash");
    by_line["items"] = json!([{ "variant_id": lamp, "quantity": 1, "off_paisa": 6_000 }]);
    by_line["discount_paisa"] = json!(5_000);
    let refused = app
        .post("/admin/counter/sales", Some(&cashier), by_line)
        .await;
    assert_eq!(refused.status, 400, "{}", refused.body);

    let mut fine = sale(&[(&lamp, 1)], "cash");
    fine["discount_paisa"] = json!(10_000);
    fine["also"] = json!({ "method": "card", "amount_paisa": 50_000 });
    let done = sell(&app, &cashier, fine).await;
    assert_eq!(done["sale"]["total_paisa"], 90_000);
    assert_eq!(done["sale"]["parts"]["cash_paisa"], 40_000);
    assert_eq!(done["sale"]["parts"]["card_paisa"], 50_000);
    // the owner has no limit; paisa in a discount are refused
    let mut owners = sale(&[(&lamp, 1)], "cash");
    owners["discount_paisa"] = json!(50_000);
    sell(&app, &owner, owners).await;
    let mut paisa = sale(&[(&lamp, 1)], "cash");
    paisa["discount_paisa"] = json!(50);
    let refused = app.post("/admin/counter/sales", Some(&owner), paisa).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert_eq!(
        rows(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'sale.discount'"
        )
        .await,
        2
    );
}

#[sqlx::test]
async fn tax_follows_the_shops_setting_like_the_website(db: PgPool) {
    let (app, owner) = setup(db).await;
    let soap = item(&app, &owner, "Soap", 10_000, None).await;
    let on = app
        .post(
            "/admin/tax",
            Some(&owner),
            json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": false, "number": "" }),
        )
        .await;
    assert_eq!(on.status, 200, "{}", on.body);

    let mut body = sale(&[(&soap, 1)], "cash");
    body["discount_paisa"] = json!(1_500);
    let done = sell(&app, &owner, body).await;
    // ৳100 + 15% = ৳115, and ৳15 off makes it ৳100
    assert_eq!(done["sale"]["total_paisa"], 10_000);
    assert_eq!(done["sale"]["tax_included"], false);
    assert_eq!(done["sale"]["tax_paisa"], 1_304);

    let month = read(&app, &owner, "/admin/tax").await;
    assert_eq!(month["this_month"]["collected_paisa"], 1_304);
}

#[sqlx::test]
async fn credit_needs_a_number_and_is_collected_oldest_first(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let soap = item(&app, &owner, "Soap", 20_000, Some(10)).await;

    let refused = app
        .post(
            "/admin/counter/sales",
            Some(&cashier),
            sale(&[(&soap, 1)], "due"),
        )
        .await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert!(
        refused.message().contains("mobile number"),
        "{}",
        refused.body
    );

    let mut first = sale(&[(&soap, 1)], "due");
    first["phone"] = json!("7223 4567");
    first["name"] = json!("Sample Buyer");
    let first = sell(&app, &cashier, first).await;
    assert_eq!(first["sale"]["phone"], "+67572234567");
    let mut second = sale(&[(&soap, 1)], "due");
    second["phone"] = json!("+67572234567");
    sell(&app, &cashier, second).await;

    let dues = read(&app, &cashier, "/admin/counter/dues").await;
    assert_eq!(dues["total_paisa"], 40_000);
    assert_eq!(dues["customers"][0]["name"], "Sample Buyer");
    let customer = read(&app, &cashier, "/admin/counter/customer?phone=+67572234567").await;
    assert_eq!(customer["due_paisa"], 40_000);
    assert_eq!(customer["sales"], 2);

    let pay = |amount: i64, key: Uuid| json!({ "key": key, "phone": "+67572234567", "amount_paisa": amount, "method": "cash" });
    let too_much = app
        .post(
            "/admin/counter/dues",
            Some(&cashier),
            pay(40_100, Uuid::now_v7()),
        )
        .await;
    assert_eq!(too_much.status, 400, "{}", too_much.body);
    let key = Uuid::now_v7();
    let paid = app
        .post("/admin/counter/dues", Some(&cashier), pay(25_000, key))
        .await;
    assert_eq!(paid.status, 200, "{}", paid.body);
    assert_eq!(paid.body["still_owed_paisa"], 15_000);
    let again = app
        .post("/admin/counter/dues", Some(&cashier), pay(25_000, key))
        .await;
    assert_eq!(again.body["created"], false);
    let dues = read(&app, &cashier, "/admin/counter/dues").await;
    // the oldest sale is paid first
    let sales = dues["customers"][0]["sales"].as_array().unwrap();
    assert_eq!(sales.len(), 1);
    assert_eq!(sales[0]["left_paisa"], 15_000);

    // the second sale comes back whole: what is still owed comes off first, the rest goes back as cash
    let second_id = dues["customers"][0]["sales"][0]["sale_id"]
        .as_str()
        .unwrap()
        .to_owned();
    let receipt = read(&app, &cashier, &format!("/admin/counter/sales/{second_id}")).await;
    let line = receipt["items"][0]["id"].as_str().unwrap();
    let all_by_due = app
        .post(
            "/admin/counter/returns",
            Some(&cashier),
            json!({ "key": Uuid::now_v7(), "sale_id": second_id, "items": [{ "item_id": line, "quantity": 1 }],
                    "refund_by": "due" }),
        )
        .await;
    // ৳200 is more than the ৳150 still owed: the rest must go back as money
    assert_eq!(all_by_due.status, 400, "{}", all_by_due.body);
    assert!(all_by_due.message().contains("owed"), "{}", all_by_due.body);
    let back = app
        .post(
            "/admin/counter/returns",
            Some(&cashier),
            json!({ "key": Uuid::now_v7(), "sale_id": second_id, "items": [{ "item_id": line, "quantity": 1 }],
                    "refund_by": "cash" }),
        )
        .await;
    assert_eq!(back.status, 200, "{}", back.body);
    assert_eq!(back.body["refunded_paisa"], 20_000);
    assert_eq!(back.body["off_due_paisa"], 15_000);
    assert_eq!(back.body["given_back_paisa"], 5_000);
    assert_eq!(
        read(&app, &cashier, "/admin/counter/dues").await["total_paisa"],
        0
    );

    // cash ৳100 and ৳100 on credit for one piece, brought back: ৳100 off the debt, ৳100 in cash
    let mut split = sale(&[(&soap, 1)], "due");
    split["phone"] = json!("+67572234567");
    split["also"] = json!({ "method": "cash", "amount_paisa": 10_000 });
    let split = sell(&app, &cashier, split).await;
    assert_eq!(split["sale"]["parts"]["due_paisa"], 10_000);
    let back = give_back(
        &app,
        &cashier,
        split["sale"]["id"].as_str().unwrap(),
        split["sale"]["items"][0]["id"].as_str().unwrap(),
        1,
        "cash",
    )
    .await;
    assert_eq!(back.status, 200, "{}", back.body);
    assert_eq!(back.body["off_due_paisa"], 10_000);
    assert_eq!(back.body["given_back_paisa"], 10_000);
    let drawer = read(&app, &cashier, "/admin/counter/closing").await;
    // cash in: ৳100 sale + ৳250 collected; cash out: ৳50 + ৳100
    assert_eq!(drawer["cash_refunds_paisa"], 15_000);
    assert_eq!(drawer["expected_paisa"], 20_000);
    let day = read(&app, &cashier, "/admin/counter").await;
    assert_eq!(day["refunds"]["cash_paisa"], 15_000);
    assert_eq!(day["refunds"]["due_paisa"], 25_000);
}

async fn give_back(
    app: &App,
    token: &str,
    sale: &str,
    item: &str,
    quantity: i64,
    by: &str,
) -> Answer {
    app.post(
        "/admin/counter/returns",
        Some(token),
        json!({ "key": Uuid::now_v7(), "sale_id": sale, "items": [{ "item_id": item, "quantity": quantity }],
                "refund_by": by }),
    )
    .await
}

#[sqlx::test]
async fn a_return_puts_pieces_back_and_two_returns_at_once_never_give_back_more(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(5)).await;
    let mut body = sale(&[(&soap, 3)], "cash");
    body["discount_paisa"] = json!(1_000);
    let done = sell(&app, &cashier, body).await;
    let sale_id = done["sale"]["id"].as_str().unwrap().to_owned();
    let receipt = done["sale"]["receipt"].as_str().unwrap().to_owned();
    let line = done["sale"]["items"][0]["id"].as_str().unwrap().to_owned();
    assert_eq!(shelf(&app, &soap).await, 2);

    let found = read(
        &app,
        &cashier,
        &format!("/admin/counter/returns?code={}", receipt.to_lowercase()),
    )
    .await;
    assert_eq!(found["id"], sale_id.as_str());
    assert_eq!(found["items"][0]["returnable"], 3);
    let none = app
        .get("/admin/counter/returns?code=KC-99999", Some(&cashier))
        .await;
    assert_eq!(none.status, 404, "{}", none.body);

    let first = give_back(&app, &cashier, &sale_id, &line, 1, "cash").await;
    assert_eq!(first.status, 200, "{}", first.body);
    // ৳290 for three: ৳96.67 for the first
    assert_eq!(first.body["refunded_paisa"], 9_667);
    assert_eq!(shelf(&app, &soap).await, 3);
    let too_many = give_back(&app, &cashier, &sale_id, &line, 3, "cash").await;
    assert_eq!(too_many.status, 400, "{}", too_many.body);

    // two returns of the last two pieces at the same moment: both can be taken back once, never more
    let app = Arc::new(app);
    let tries: Vec<_> = (0..4)
        .map(|_| {
            let (app, token, sale_id, line) =
                (app.clone(), cashier.clone(), sale_id.clone(), line.clone());
            tokio::spawn(async move { give_back(&app, &token, &sale_id, &line, 2, "cash").await })
        })
        .collect();
    let mut ok = 0;
    for one in tries {
        let answer = one.await.unwrap();
        if answer.status == 200 {
            ok += 1;
            assert_eq!(answer.body["refunded_paisa"], 19_333);
        } else {
            assert_eq!(answer.status, 400, "{}", answer.body);
        }
    }
    assert_eq!(ok, 1);
    assert_eq!(shelf(&app, &soap).await, 5);
    let refunded: i64 = sqlx::query_scalar("SELECT sum(amount_paisa)::bigint FROM counter_returns")
        .fetch_one(&app.db)
        .await
        .unwrap();
    // exactly what was paid, and the dashboard no longer counts it
    assert_eq!(refunded, 29_000);
    let day = read(&app, &owner, "/admin/counter").await;
    assert_eq!(day["refunds"]["cash_paisa"], 29_000);
    assert_eq!(day["total_paisa"], 0);
}

#[sqlx::test]
async fn closing_the_day_counts_the_cash_once_and_the_owner_can_correct_it(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let soap = item(&app, &owner, "Soap", 10_050, None).await;
    app.post(
        "/admin/shop-rules",
        Some(&owner),
        json!({ "cashier_discount_max": null, "owner_phone": "+67571234567" }),
    )
    .await;
    sell(&app, &cashier, sale(&[(&soap, 2)], "cash")).await;
    sell(&app, &cashier, sale(&[(&soap, 1)], "card")).await;

    let drawer = read(&app, &cashier, "/admin/counter/closing").await;
    assert_eq!(drawer["sales"], 1);
    assert_eq!(drawer["cash_sales_paisa"], 20_100);
    assert_eq!(drawer["expected_paisa"], 20_100);

    let press = json!({ "key": Uuid::now_v7(), "counted_paisa": 20_000, "carried_paisa": 5_000, "note": "Sample" });
    let closed = app
        .post("/admin/counter/closing", Some(&cashier), press.clone())
        .await;
    assert_eq!(closed.status, 200, "{}", closed.body);
    assert_eq!(closed.body["created"], true);
    assert_eq!(closed.body["closing"]["difference_paisa"], -100);
    let again = app
        .post("/admin/counter/closing", Some(&cashier), press)
        .await;
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["closing"]["id"], closed.body["closing"]["id"]);
    // the owner's message waits in the outbox; nothing is sent from here
    assert_eq!(
        rows(
            &app,
            "SELECT count(*) FROM outbox WHERE kind = 'sms_day_closed'"
        )
        .await,
        1
    );

    // the next window starts with what was left, and does not count the same sale again
    let next = read(&app, &cashier, "/admin/counter/closing").await;
    assert_eq!(next["opening_paisa"], 5_000);
    assert_eq!(next["cash_sales_paisa"], 0);
    assert_eq!(next["expected_paisa"], 5_000);

    let id = closed.body["closing"]["id"].as_str().unwrap();
    let fix = json!({ "counted_paisa": 20_100, "carried_paisa": 0, "note": null });
    let refused = app
        .post(
            &format!("/admin/counter/closing/{id}"),
            Some(&cashier),
            fix.clone(),
        )
        .await;
    assert_eq!(refused.status, 403, "{}", refused.body);
    let fixed = app
        .post(&format!("/admin/counter/closing/{id}"), Some(&owner), fix)
        .await;
    assert_eq!(fixed.status, 200, "{}", fixed.body);
    assert_eq!(fixed.body["closing"]["difference_paisa"], 0);
    assert_eq!(
        read(&app, &cashier, "/admin/counter/closing").await["opening_paisa"],
        0
    );
}

#[sqlx::test]
async fn a_cashier_has_the_till_and_nothing_else(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let soap = item(&app, &owner, "Soap", 10_000, None).await;

    for path in [
        "/admin/counter",
        "/admin/counter/items",
        "/admin/counter/dues",
        "/admin/counter/held",
        "/admin/counter/closing",
    ] {
        read(&app, &cashier, path).await;
    }
    for path in [
        "/admin/products",
        "/admin/dashboard",
        "/admin/shop-rules",
        "/admin/orders",
        "/admin/history",
    ] {
        let refused = app.get(path, Some(&cashier)).await;
        assert_eq!(refused.status, 403, "{path}: {}", refused.body);
    }
    let nobody = app.get("/admin/counter", None).await;
    assert_eq!(nobody.status, 401, "{}", nobody.body);

    let done = sell(&app, &cashier, sale(&[(&soap, 1)], "cash")).await;
    let id = done["sale"]["id"].as_str().unwrap();
    let change = json!({ "payment": "card" });
    let refused = app
        .post(
            &format!("/admin/counter/sales/{id}/payment"),
            Some(&cashier),
            change.clone(),
        )
        .await;
    assert_eq!(refused.status, 403, "{}", refused.body);
    let changed = app
        .post(
            &format!("/admin/counter/sales/{id}/payment"),
            Some(&owner),
            change,
        )
        .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["parts"]["card_paisa"], 10_000);

    // a barcode is remembered from the till
    let saved = app
        .post(
            "/admin/counter/barcode",
            Some(&cashier),
            json!({ "variant_id": soap, "barcode": "1234567890123" }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    let found = read(&app, &cashier, "/admin/counter/items?q=1234567890123").await;
    assert_eq!(found["exact"], true);
}

#[sqlx::test]
async fn a_held_sale_waits_on_the_server_until_it_is_taken_back(db: PgPool) {
    let (app, owner) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let soap = item(&app, &owner, "Soap", 10_000, Some(1)).await;

    let held = app
        .post(
            "/admin/counter/held",
            Some(&cashier),
            json!({ "lines": [{ "variant_id": soap, "quantity": 1 }], "phone": "", "discount": "" }),
        )
        .await;
    assert_eq!(held.status, 200, "{}", held.body);
    let list = read(&app, &owner, "/admin/counter/held").await;
    assert_eq!(list["held"][0]["lines"][0]["quantity"], 1);
    // holding takes nothing off the shelf
    assert_eq!(shelf(&app, &soap).await, 1);
    let id = held.body["id"].as_str().unwrap();
    let gone = app
        .send(
            Method::DELETE,
            &format!("/admin/counter/held/{id}"),
            Some(&cashier),
            None,
        )
        .await;
    assert_eq!(gone.status, 200, "{}", gone.body);
    assert_eq!(
        read(&app, &owner, "/admin/counter/held").await["held"],
        json!([])
    );
}

#[sqlx::test]
async fn the_till_shows_the_products_before_anything_is_typed(db: PgPool) {
    let (app, admin) = setup(db).await;
    for (title, price) in [
        ("Sample soap", 9_900),
        ("Sample oil", 42_000),
        ("Sample lamp", 99_900),
    ] {
        item(&app, &admin, title, price, Some(5)).await;
    }
    let first = read(&app, &admin, "/admin/counter/items").await;
    assert_eq!(first["count"], 3);
    let titles: Vec<&str> = first["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Sample lamp", "Sample oil", "Sample soap"]);
    // a page of two, then the rest
    let page = read(&app, &admin, "/admin/counter/items?limit=2&offset=2").await;
    assert_eq!(page["items"].as_array().unwrap().len(), 1);
}
