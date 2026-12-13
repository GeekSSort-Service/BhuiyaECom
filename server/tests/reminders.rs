//! Reminders (spec/06 3.6 and rule M, spec/08 §2.9): from delivered orders and how long a product lasts, who is about
//! to run out; reminding by SMS (through the outbox), WhatsApp or a call; notes, follow-ups, stopping; the daily
//! automatic SMS, once per customer and once per day even when two workers run it.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app, app_with};
use geekcommerce::jobs::reminders;
use geekcommerce::jobs::send::{Messaging, Sms};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

fn connected() -> Messaging {
    Messaging {
        sms: Sms::BulkSmsBd {
            // never called here: these tests stop at the outbox
            base: "http://127.0.0.1:9".to_owned(),
            api_key: "test-key-not-real".to_owned(),
            sender_id: String::new(),
        },
        ..Messaging::default()
    }
}

struct Shop {
    app: App,
    admin: String,
    product: String,
}

/// A shop with one product that lasts 30 days, and one delivered order of it, delivered `days_ago`.
async fn shop(app: App, days_ago: i32, sms_ok: bool) -> Shop {
    let admin = app.signed_in("owner@example.test", "owner").await;
    let soap = app.product_of(&admin, "Sample soap", 25_000, None).await;
    let set = app
        .post(
            "/admin/reminders/lasts",
            Some(&admin),
            json!({ "product_id": soap.product, "days": 30 }),
        )
        .await;
    assert_eq!(set.status, 200, "{}", set.body);
    let cart = app.ready_cart(&soap.variant, 1).await;
    assert_eq!(app.complete(&cart).await.status, 200);
    deliver(&app.db, days_ago, sms_ok).await;
    Shop {
        app,
        admin,
        product: soap.product,
    }
}

/// Marks the newest order delivered `days_ago` (no address can do that yet: the couriers come later).
async fn deliver(db: &PgPool, days_ago: i32, sms_ok: bool) {
    let order: Uuid = sqlx::query_scalar("SELECT id FROM orders ORDER BY created_at DESC LIMIT 1")
        .fetch_one(db)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE orders SET status = 'delivered', sms_ok = $2,
             created_at = now() - make_interval(days => $3 + 2) WHERE id = $1",
    )
    .bind(order)
    .bind(sms_ok)
    .bind(days_ago)
    .execute(db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO order_events (id, order_id, from_status, to_status, actor, created_at)
         VALUES ($1, $2, 'in_transit', 'delivered', 'courier', now() - make_interval(days => $3))",
    )
    .bind(Uuid::now_v7())
    .bind(order)
    .bind(days_ago)
    .execute(db)
    .await
    .unwrap();
}

async fn read(shop: &Shop, query: &str) -> Value {
    let got = shop
        .app
        .get(&format!("/admin/reminders{query}"), Some(&shop.admin))
        .await;
    assert_eq!(got.status, 200, "{}", got.body);
    got.body
}

async fn count(db: &PgPool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(db).await.unwrap()
}

#[sqlx::test]
async fn a_product_about_to_run_out_is_on_the_remind_now_list(db: PgPool) {
    let shop = shop(app(db).await, 27, true).await;
    let now = read(&shop, "").await;
    assert_eq!(now["counts"]["now"], 1);
    assert_eq!(now["counts"]["later"], 0);
    assert_eq!(now["counts"]["customers"], 1);
    let line = &now["lines"][0];
    assert_eq!(line["phone"], "+67571234567");
    assert_eq!(line["name"], "Sample Buyer");
    assert_eq!(line["title"], "Sample soap");
    assert_eq!(line["days_left"], 3);
    assert_eq!(line["can_sms"], true);
    assert_eq!(line["contacted"], Value::Null);
    assert!(
        line["message"]
            .as_str()
            .unwrap()
            .contains("\"Sample soap\" শেষের দিকে?"),
        "{}",
        line["message"]
    );
    assert_eq!(
        now["settings"],
        json!({ "auto": true, "days_before": 5, "counter_sms": false })
    );
    assert_eq!(now["sms"]["connected"], false);
    // search
    assert_eq!(read(&shop, "?q=nothing").await["count"], 0);
    assert_eq!(read(&shop, "?q=SOAP").await["count"], 1);
    // the History line of "lasts about"
    let detail: String =
        sqlx::query_scalar("SELECT detail FROM activity WHERE kind = 'product.lasts'")
            .fetch_one(&shop.app.db)
            .await
            .unwrap();
    assert_eq!(detail, "Lasts about not set → 30 days");
}

#[sqlx::test]
async fn plenty_left_is_later_and_ordering_again_takes_it_off(db: PgPool) {
    let shop = shop(app(db).await, 5, true).await;
    let now = read(&shop, "").await;
    assert_eq!(now["counts"]["now"], 0);
    assert_eq!(now["counts"]["later"], 1);
    assert_eq!(read(&shop, "?tab=later").await["lines"][0]["days_left"], 25);

    // a new order of the same product (not delivered yet) means they bought again
    let variant: String =
        sqlx::query_scalar("SELECT 'variant_' || replace(id::text, '-', '') FROM variants LIMIT 1")
            .fetch_one(&shop.app.db)
            .await
            .unwrap();
    let cart = shop.app.ready_cart(&variant, 1).await;
    assert_eq!(shop.app.complete(&cart).await.status, 200);
    assert_eq!(read(&shop, "?tab=later").await["count"], 0);
}

#[sqlx::test]
async fn sending_a_reminder_sms_queues_it_once(db: PgPool) {
    let shop = shop(app_with(db, |s| s.messaging = connected()).await, 27, true).await;
    let line = read(&shop, "").await["lines"][0].clone();
    let key = Uuid::now_v7();
    let body = json!({ "key": key, "phone": "+67571234567", "how": "sms",
                       "product_id": line["product_id"], "order_id": line["order_id"] });
    let sent = shop
        .app
        .post("/admin/reminders", Some(&shop.admin), body.clone())
        .await;
    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body["created"], true);
    assert_eq!(sent.body["said"], "Reminder SMS queued");
    // the same press again
    let again = shop
        .app
        .post("/admin/reminders", Some(&shop.admin), body)
        .await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    // a second press
    let other = shop
        .app
        .post(
            "/admin/reminders",
            Some(&shop.admin),
            json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "sms",
                    "product_id": line["product_id"], "order_id": line["order_id"] }),
        )
        .await;
    assert_eq!(other.status, 422, "{}", other.body);
    assert_eq!(
        count(&shop.app.db, "SELECT count(*) FROM crm_contacts").await,
        1
    );
    assert_eq!(
        count(
            &shop.app.db,
            "SELECT count(*) FROM outbox WHERE kind = 'crm_reminder'"
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &shop.app.db,
            "SELECT count(*) FROM activity WHERE kind = 'crm.sms'"
        )
        .await,
        1
    );

    let reminded = read(&shop, "?tab=reminded").await;
    assert_eq!(reminded["counts"]["now"], 0);
    assert_eq!(reminded["lines"][0]["contacted"]["how"], "sms");
    assert_eq!(reminded["lines"][0]["contacted"]["by"], "Test person");

    // the worker writes the SMS in the shop's wording
    geekcommerce::jobs::write_waiting(&shop.app.db, &connected(), 10)
        .await
        .unwrap();
    let text: String =
        sqlx::query_scalar("SELECT body_text FROM messages WHERE template = 'sms.refill'")
            .fetch_one(&shop.app.db)
            .await
            .unwrap();
    assert!(
        text.starts_with("Our shop: \"Sample soap\" শেষের দিকে? আবার অর্ডার করুন:"),
        "{text}"
    );
}

#[sqlx::test]
async fn two_presses_at_the_same_moment_send_one_sms(db: PgPool) {
    let shop = shop(app_with(db, |s| s.messaging = connected()).await, 27, true).await;
    let line = read(&shop, "").await["lines"][0].clone();
    let press = |key: Uuid| {
        shop.app.post(
            "/admin/reminders",
            Some(&shop.admin),
            json!({ "key": key, "phone": "+67571234567", "how": "sms",
                    "product_id": line["product_id"], "order_id": line["order_id"] }),
        )
    };
    let (a, b) = tokio::join!(press(Uuid::now_v7()), press(Uuid::now_v7()));
    let mut statuses = vec![a.status, b.status];
    statuses.sort_unstable();
    assert_eq!(statuses, vec![200, 422]);
    assert_eq!(
        count(
            &shop.app.db,
            "SELECT count(*) FROM outbox WHERE kind = 'crm_reminder'"
        )
        .await,
        1
    );
}

#[sqlx::test]
async fn an_sms_is_refused_when_not_connected_or_not_agreed(db: PgPool) {
    let shop = shop(app(db).await, 27, false).await;
    let line = read(&shop, "").await["lines"][0].clone();
    let ask = |how: &str| {
        json!({ "key": Uuid::now_v7(), "phone": "+675 7123-4567", "how": how,
                "product_id": line["product_id"], "order_id": line["order_id"] })
    };
    let refused = shop
        .app
        .post("/admin/reminders", Some(&shop.admin), ask("sms"))
        .await;
    assert_eq!(refused.status, 400);
    assert_eq!(
        refused.message(),
        "SMS is not connected: add SMS_API_KEY on the server"
    );
    // a call is fine
    let called = shop
        .app
        .post("/admin/reminders", Some(&shop.admin), ask("call"))
        .await;
    assert_eq!(called.status, 200, "{}", called.body);
    assert_eq!(
        read(&shop, "?tab=reminded").await["lines"][0]["contacted"]["how"],
        "call"
    );

    let other = app_with(shop.app.db.clone(), |s| s.messaging = connected()).await;
    let fresh = other.signed_in("second@example.test", "owner").await;
    sqlx::query("INSERT INTO crm_contacts (id, phone, how, staff_id) SELECT $1, '+67571234567', 'resume', NULL")
        .bind(Uuid::now_v7())
        .execute(&other.db)
        .await
        .unwrap();
    // the line is now reminded (called): a fresh line is needed to test consent; use a second delivered order
    let variant: String =
        sqlx::query_scalar("SELECT 'variant_' || replace(id::text, '-', '') FROM variants LIMIT 1")
            .fetch_one(&other.db)
            .await
            .unwrap();
    let cart = other.ready_cart(&variant, 1).await;
    assert_eq!(other.complete(&cart).await.status, 200);
    deliver(&other.db, 26, false).await;
    let line = other.get("/admin/reminders", Some(&fresh)).await.body["lines"][0].clone();
    assert_eq!(line["can_sms"], false);
    let no = other
        .post(
            "/admin/reminders",
            Some(&fresh),
            json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "sms",
                    "product_id": line["product_id"], "order_id": line["order_id"] }),
        )
        .await;
    assert_eq!(no.status, 400);
    assert_eq!(
        no.message(),
        "This customer did not agree to SMS. Call or use WhatsApp instead."
    );
    // a line that is not there
    let gone = other
        .post(
            "/admin/reminders",
            Some(&fresh),
            json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "call",
                    "product_id": Uuid::now_v7(), "order_id": line["order_id"] }),
        )
        .await;
    assert_eq!(gone.status, 404);
}

#[sqlx::test]
async fn notes_follow_ups_and_stopping(db: PgPool) {
    let shop = shop(app(db).await, 27, true).await;
    let say = |body: Value| shop.app.post("/admin/reminders", Some(&shop.admin), body);
    let empty =
        say(json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "note", "note": "  " }))
            .await;
    assert_eq!(empty.status, 400);
    assert_eq!(empty.message(), "Write the note first");
    let bad =
        say(json!({ "key": Uuid::now_v7(), "phone": "12345", "how": "note", "note": "x" })).await;
    assert_eq!(
        bad.message(),
        "That mobile number is not valid (like 7000 0000)"
    );
    assert_eq!(
        say(json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "note", "note": "Prefers evenings" }))
            .await
            .status,
        200
    );
    let today: String = sqlx::query_scalar("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text")
        .fetch_one(&shop.app.db)
        .await
        .unwrap();
    let follow = say(json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "followup", "due_on": today })).await;
    assert_eq!(follow.status, 200, "{}", follow.body);
    assert_eq!(follow.body["said"], format!("Follow-up set for {today}"));
    let customers = read(&shop, "?tab=customers").await;
    assert_eq!(customers["counts"]["due"], 1);
    assert_eq!(customers["customers"][0]["status"], "due");
    assert_eq!(customers["customers"][0]["orders"], 1);
    assert_eq!(customers["customers"][0]["spent_paisa"], 31_000);
    assert_eq!(read(&shop, "?tab=customers&where=due").await["count"], 1);
    assert_eq!(read(&shop, "?tab=customers&where=repeat").await["count"], 0);

    assert_eq!(
        say(json!({ "key": Uuid::now_v7(), "phone": "+67571234567", "how": "stop" }))
            .await
            .status,
        200
    );
    let stopped = read(&shop, "").await;
    assert_eq!(stopped["counts"]["now"], 0);
    assert_eq!(
        read(&shop, "?tab=customers").await["customers"][0]["status"],
        "stopped"
    );

    let card = shop
        .app
        .get(
            "/admin/reminders/customer?phone=+67571234567",
            Some(&shop.admin),
        )
        .await;
    assert_eq!(card.status, 200, "{}", card.body);
    assert_eq!(card.body["customer"]["stopped"], true);
    assert_eq!(card.body["shelf"][0]["title"], "Sample soap");
    assert_eq!(card.body["recent"][0]["status"], "delivered");
    let log: Vec<&str> = card.body["log"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["how"].as_str().unwrap())
        .collect();
    assert_eq!(log, vec!["stop", "followup", "note"]);
    let nobody = shop
        .app
        .get(
            "/admin/reminders/customer?phone=+67572234567",
            Some(&shop.admin),
        )
        .await;
    assert_eq!(nobody.status, 404);
    assert_eq!(
        count(
            &shop.app.db,
            "SELECT count(*) FROM activity WHERE kind LIKE 'crm.%'"
        )
        .await,
        3
    );
}

#[sqlx::test]
async fn the_daily_sms_goes_once_even_with_two_workers(db: PgPool) {
    let shop = shop(app(db).await, 27, true).await;
    // not connected: nothing, and nobody is marked as reminded
    assert_eq!(
        reminders::daily_from(&shop.app.db, &Messaging::default(), 0)
            .await
            .unwrap(),
        0
    );
    assert_eq!(
        count(&shop.app.db, "SELECT count(*) FROM crm_contacts").await,
        0
    );

    let messaging = connected();
    let (a, b) = tokio::join!(
        reminders::daily_from(&shop.app.db, &messaging, 0),
        reminders::daily_from(&shop.app.db, &messaging, 0),
    );
    assert_eq!(a.unwrap() + b.unwrap(), 1);
    assert_eq!(
        count(
            &shop.app.db,
            "SELECT count(*) FROM crm_contacts WHERE staff_id IS NULL"
        )
        .await,
        1
    );
    assert_eq!(
        count(
            &shop.app.db,
            "SELECT count(*) FROM outbox WHERE kind = 'crm_reminder'"
        )
        .await,
        1
    );
    // the same day again: nothing
    assert_eq!(
        reminders::daily_from(&shop.app.db, &messaging, 0)
            .await
            .unwrap(),
        0
    );
    let reminded = read(&shop, "?tab=reminded").await;
    assert_eq!(reminded["lines"][0]["contacted"]["by"], Value::Null);
}

#[sqlx::test]
async fn the_daily_sms_respects_the_settings(db: PgPool) {
    let shop = shop(app(db).await, 27, true).await;
    let off = shop
        .app
        .post(
            "/admin/reminders/settings",
            Some(&shop.admin),
            json!({ "auto": false, "days_before": 2, "counter_sms": false }),
        )
        .await;
    assert_eq!(off.status, 200, "{}", off.body);
    assert_eq!(
        reminders::daily_from(&shop.app.db, &connected(), 0)
            .await
            .unwrap(),
        0
    );
    // 3 days left is more than 2 days before: later
    assert_eq!(read(&shop, "").await["counts"]["later"], 1);
    let detail: String =
        sqlx::query_scalar("SELECT detail FROM activity WHERE kind = 'crm.settings'")
            .fetch_one(&shop.app.db)
            .await
            .unwrap();
    assert_eq!(
        detail,
        "automatic, 5 days before, counter customers not texted → by hand, 2 days before, counter customers not texted"
    );
    let wrong = shop
        .app
        .post(
            "/admin/reminders/settings",
            Some(&shop.admin),
            json!({ "auto": true, "days_before": 31, "counter_sms": false }),
        )
        .await;
    assert_eq!(wrong.status, 400);
}

#[sqlx::test]
async fn how_long_products_last(db: PgPool) {
    let shop = shop(app(db).await, 27, true).await;
    let towel = shop
        .app
        .product_of(&shop.admin, "Sample towel", 50_000, None)
        .await;
    let missing = shop
        .app
        .get("/admin/reminders/lasts", Some(&shop.admin))
        .await;
    assert_eq!(missing.status, 200, "{}", missing.body);
    assert_eq!(missing.body["filled"], 1);
    // the towel was never sold: it is listed but not counted as missing
    assert_eq!(missing.body["missing"], 0);
    assert_eq!(missing.body["items"][0]["title"], "Sample towel");
    let all = shop
        .app
        .get("/admin/reminders/lasts?q=soap", Some(&shop.admin))
        .await;
    assert_eq!(all.body["items"][0]["days"], 30);
    assert_eq!(all.body["items"][0]["sold"], 1);
    let wrong = shop
        .app
        .post(
            "/admin/reminders/lasts",
            Some(&shop.admin),
            json!({ "product_id": towel.product, "days": 0 }),
        )
        .await;
    assert_eq!(wrong.status, 400);
    let cleared = shop
        .app
        .post(
            "/admin/reminders/lasts",
            Some(&shop.admin),
            json!({ "product_id": shop.product, "days": null }),
        )
        .await;
    assert_eq!(cleared.status, 200, "{}", cleared.body);
    assert_eq!(cleared.body["before"], 30);
    assert_eq!(read(&shop, "").await["counts"]["now"], 0);
    let unknown = shop
        .app
        .post(
            "/admin/reminders/lasts",
            Some(&shop.admin),
            json!({ "product_id": Uuid::now_v7(), "days": 5 }),
        )
        .await;
    assert_eq!(unknown.status, 404);
}

/// A counter sale of ৳300 written straight into the table (the till has its own tests), with `phone`.
async fn counter_sale(db: &PgPool, phone: &str, name: Option<&str>) {
    sqlx::query(
        "INSERT INTO counter_sales (id, idempotency_key, staff_id, phone, name, items_paisa, discount_paisa, tax_paisa,
                                    tax_included, total_paisa, payment, cash_paisa)
         VALUES ($1, $1, (SELECT id FROM staff_users LIMIT 1), $2, $3, 30000, 0, 0, true, 30000, 'cash', 30000)",
    )
    .bind(Uuid::now_v7())
    .bind(phone)
    .bind(name)
    .execute(db)
    .await
    .unwrap();
}

#[sqlx::test]
async fn customers_can_be_shown_by_where_they_bought(db: PgPool) {
    let shop = shop(app(db).await, 10, true).await;
    // the website buyer also bought at the counter, and a second customer only at the counter
    counter_sale(&shop.app.db, "+67571234567", None).await;
    counter_sale(&shop.app.db, "+67579876543", Some("Counter Customer")).await;
    // a sale without a phone is nobody to remind
    sqlx::query(
        "INSERT INTO counter_sales (id, idempotency_key, staff_id, items_paisa, discount_paisa, tax_paisa,
                                    tax_included, total_paisa, payment, cash_paisa)
         VALUES ($1, $1, (SELECT id FROM staff_users LIMIT 1), 100, 0, 0, true, 100, 'cash', 100)",
    )
    .bind(Uuid::now_v7())
    .execute(&shop.app.db)
    .await
    .unwrap();

    let all = read(&shop, "?tab=customers").await;
    assert_eq!(all["count"], 2, "{all}");
    let both = all["customers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["phone"] == "+67571234567")
        .unwrap();
    assert_eq!(both["orders"], 2);
    assert_eq!(both["web_orders"], 1);
    assert_eq!(both["counter_sales"], 1);
    assert_eq!(
        both["name"], "Sample Buyer",
        "the name typed on the website is kept"
    );

    let website = read(&shop, "?tab=customers&bought=website").await;
    assert_eq!(website["count"], 1);
    assert_eq!(website["customers"][0]["phone"], "+67571234567");

    let counter = read(&shop, "?tab=customers&bought=counter").await;
    assert_eq!(counter["count"], 2);
    let only = read(&shop, "?tab=customers&bought=counter&q=counter").await;
    assert_eq!(only["count"], 1);
    assert_eq!(only["customers"][0]["name"], "Counter Customer");
    assert_eq!(only["customers"][0]["web_orders"], 0);
    assert_eq!(only["customers"][0]["spent_paisa"], 30_000);
}
