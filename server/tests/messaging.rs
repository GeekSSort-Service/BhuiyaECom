//! What the shop sends (spec/02 R55–R61, spec/07 §6.3–6.5, spec/08 §2.12): the outbox worker turns events into SMS,
//! e-mails and Telegram lines, sends them through the real clients (tested against small local stand-ins, never the
//! internet) or records them as "not connected", retries with longer waits, gives up with the reason, and never sends
//! one message twice even with two workers. The owner edits the wording, sees a preview and the send log.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::extract::{Form, Json as AxumJson, State};
use axum::http::HeaderMap;
use axum::routing::post;
use common::{App, app, app_with};
use geekcommerce::jobs::send::{Email, Messaging, Sms, Telegram};
use geekcommerce::jobs::{self, send};
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::net::TcpListener;
use uuid::Uuid;

/// What a stand-in service received.
#[derive(Clone, Default)]
struct Seen(Arc<Mutex<Vec<Value>>>);

impl Seen {
    fn all(&self) -> Vec<Value> {
        self.0.lock().unwrap().clone()
    }
    fn push(&self, value: Value) {
        self.0.lock().unwrap().push(value);
    }
}

/// A tiny server on this machine standing in for an outside service.
async fn stand_in(router: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    address
}

/// BulkSMSBD: answers 202 unless the text says FAIL; waits `pause` first.
async fn bulksmsbd(seen: Seen, pause: Duration) -> String {
    let router = Router::new()
        .route(
            "/api/smsapi",
            post(
                |State((seen, pause)): State<(Seen, Duration)>,
                 Form(form): Form<std::collections::HashMap<String, String>>| async move {
                    tokio::time::sleep(pause).await;
                    let fail = form.get("message").is_some_and(|m| m.contains("FAIL"));
                    seen.push(serde_json::to_value(&form).unwrap());
                    if fail {
                        AxumJson(json!({ "response_code": 1007, "error_message": "Balance too low" }))
                    } else {
                        AxumJson(json!({ "response_code": 202, "message_id": "m-1", "success_message": "ok" }))
                    }
                },
            ),
        )
        .with_state((seen, pause));
    stand_in(router).await
}

fn with_sms(base: &str) -> Messaging {
    Messaging {
        sms: Sms::BulkSmsBd {
            base: base.to_owned(),
            api_key: "test-key-not-real".to_owned(),
            sender_id: "SAMPLE".to_owned(),
        },
        ..Messaging::default()
    }
}

async fn owner(app: &App) -> String {
    app.signed_in("owner@example.test", "owner").await
}

/// A website order of one soap; its id.
async fn order(app: &App, admin: &str) -> Uuid {
    let soap = app.product_of(admin, "Sample soap", 25_000, None).await;
    let cart = app.ready_cart(&soap.variant, 2).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    sqlx::query_scalar("SELECT id FROM orders ORDER BY created_at DESC LIMIT 1")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn name_the_shop(db: &PgPool) {
    sqlx::query("INSERT INTO settings (key, value) VALUES ('shop.name', '\"Sample Shop\"'), ('shop.phone', '\"01700-000000\"')")
        .execute(db)
        .await
        .unwrap();
}

async fn messages(db: &PgPool) -> Vec<(String, String, String, String)> {
    // Meta's purchase event rides the same queue; it has its own tests (tests/conversions.rs)
    sqlx::query_as("SELECT template, recipient, status, body_text FROM messages WHERE channel <> 'meta' ORDER BY template")
        .fetch_all(db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn a_placed_order_becomes_an_sms_and_an_owner_alert_recorded_as_not_connected(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;
    order(&app, &admin).await;
    let none = Messaging::default();

    assert_eq!(jobs::write_waiting(&app.db, &none, 10).await.unwrap(), 1);
    // the phone-only customer has no real e-mail: no e-mail is written
    let written = messages(&app.db).await;
    assert_eq!(written.len(), 2, "{written:?}");
    assert_eq!(written[0].0, "sms.order_placed");
    assert_eq!(written[0].1, "01712345678");
    assert_eq!(
        written[0].3,
        "Sample Shop: অর্ডার #1 পেয়েছি, মোট ৳560। শীঘ্রই কল করে নিশ্চিত করব।"
    );
    assert_eq!(written[1].0, "telegram.order_placed");
    assert!(
        written[1].3.contains("<b>New order #1</b>"),
        "{}",
        written[1].3
    );
    // writing again finds nothing new
    assert_eq!(jobs::write_waiting(&app.db, &none, 10).await.unwrap(), 0);

    let http = send::client().unwrap();
    // and Meta's purchase event
    assert_eq!(
        jobs::send_waiting(&app.db, &none, &http, 10).await.unwrap(),
        3
    );
    let after = messages(&app.db).await;
    assert!(after.iter().all(|m| m.2 == "not_connected"), "{after:?}");

    // the screen says so, and what to add
    let read = app.get("/admin/messages", Some(&admin)).await;
    assert_eq!(read.status, 200, "{}", read.body);
    assert_eq!(read.body["channels"][0]["connected"], false);
    assert_eq!(read.body["channels"][0]["needs"], "SMS_API_KEY");
    assert_eq!(read.body["counts"]["not_connected"], 3);
}

#[sqlx::test]
async fn a_real_email_address_gets_the_order_email_with_its_text_alternative(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;
    let id = order(&app, &admin).await;
    sqlx::query(
        "UPDATE orders SET email = 'buyer@example.test', first_name = 'Rina <b>' WHERE id = $1",
    )
    .bind(id)
    .execute(&app.db)
    .await
    .unwrap();

    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let (subject, text, html): (String, String, String) = sqlx::query_as(
        "SELECT subject, body_text, body_html FROM messages WHERE channel = 'email'",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(subject, "Order #1 received. Thank you, Rina <b> Buyer!");
    assert!(html.contains("Hello Rina &lt;b&gt; Buyer,"), "{html}");
    assert!(html.contains("2 × Sample soap"));
    assert!(text.contains("2 × Sample soap, ৳500"), "{text}");
    assert!(text.contains("Total: ৳560 (Cash on delivery)"), "{text}");
}

#[sqlx::test]
async fn the_sms_gateway_gets_the_message_and_its_id_is_kept(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;
    order(&app, &admin).await;
    let seen = Seen::default();
    let messaging = with_sms(&bulksmsbd(seen.clone(), Duration::ZERO).await);

    jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
    jobs::send_waiting(&app.db, &messaging, &send::client().unwrap(), 10)
        .await
        .unwrap();

    let got = seen.all();
    assert_eq!(got.len(), 1);
    assert_eq!(got[0]["number"], "8801712345678");
    assert_eq!(got[0]["api_key"], "test-key-not-real");
    assert_eq!(got[0]["senderid"], "SAMPLE");
    assert_eq!(got[0]["type"], "text");
    let (status, via, id): (String, String, String) =
        sqlx::query_as("SELECT status, sent_via, provider_id FROM messages WHERE channel = 'sms'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(
        (status.as_str(), via.as_str(), id.as_str()),
        ("sent", "bulksmsbd", "m-1")
    );
}

/// Closes the day with the owner's number in Shop rules, pressing twice.
async fn close_the_day(app: &App, admin: &str) {
    let rules = app
        .post(
            "/admin/shop-rules",
            Some(admin),
            json!({ "owner_phone": "01712345678" }),
        )
        .await;
    assert_eq!(rules.status, 200, "{}", rules.body);
    let press =
        json!({ "key": Uuid::now_v7(), "counted_paisa": 0, "carried_paisa": 0, "note": null });
    for created in [true, false] {
        let closed = app
            .post("/admin/counter/closing", Some(admin), press.clone())
            .await;
        assert_eq!(closed.status, 200, "{}", closed.body);
        assert_eq!(closed.body["created"], created);
    }
}

#[sqlx::test]
async fn the_owner_is_sent_the_day_closed_sms_once(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let seen = Seen::default();
    let messaging = with_sms(&bulksmsbd(seen.clone(), Duration::ZERO).await);
    close_the_day(&app, &admin).await;

    let http = send::client().unwrap();
    for _ in 0..2 {
        jobs::write_waiting(&app.db, &messaging, 10).await.unwrap();
        jobs::send_waiting(&app.db, &messaging, &http, 10)
            .await
            .unwrap();
    }

    let got = seen.all();
    assert_eq!(got.len(), 1, "{got:?}");
    assert_eq!(got[0]["number"], "8801712345678");
    assert_eq!(
        got[0]["message"],
        "Day closed. Counter: 0 sale(s), ৳0. Cash counted ৳0, expected ৳0: matched."
    );
    let failed: i64 = sqlx::query_scalar("SELECT count(*) FROM outbox WHERE failed_at IS NOT NULL")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(failed, 0);
}

#[sqlx::test]
async fn without_an_sms_provider_the_day_closed_sms_is_kept_and_can_be_sent_later(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let none = Messaging::default();
    close_the_day(&app, &admin).await;
    let http = send::client().unwrap();
    jobs::write_waiting(&app.db, &none, 10).await.unwrap();
    jobs::send_waiting(&app.db, &none, &http, 10).await.unwrap();

    let kept = messages(&app.db).await;
    assert_eq!(kept.len(), 1, "{kept:?}");
    assert_eq!(kept[0].0, "sms.day_closed");
    assert_eq!(kept[0].1, "01712345678");
    assert_eq!(kept[0].2, "not_connected");

    // a provider is added, and the owner presses "Try again" in the message log
    let seen = Seen::default();
    let messaging = with_sms(&bulksmsbd(seen.clone(), Duration::ZERO).await);
    let id: Uuid = sqlx::query_scalar("SELECT id FROM messages WHERE template = 'sms.day_closed'")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let again = app
        .post(
            &format!("/admin/messages/log/{id}/retry"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(again.status, 200, "{}", again.body);
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();
    assert_eq!(seen.all().len(), 1);
    assert_eq!(messages(&app.db).await[0].2, "sent");
}

/// Puts a message straight in the queue; its id.
async fn queued(db: &PgPool, channel: &str, to: &str, text: &str) -> Uuid {
    let event = Uuid::now_v7();
    sqlx::query("INSERT INTO outbox (id, kind, payload, done_at) VALUES ($1, 'test', '{}', now())")
        .bind(event)
        .execute(db)
        .await
        .unwrap();
    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO messages (id, outbox_id, template, channel, recipient, subject, body_text, body_html)
         VALUES ($1, $2, 'test', $3, $4, 'Subject', $5, '<p>Hi</p>')",
    )
    .bind(id)
    .bind(event)
    .bind(channel)
    .bind(to)
    .bind(text)
    .execute(db)
    .await
    .unwrap();
    id
}

async fn state_of(db: &PgPool, id: Uuid) -> (String, i32, Option<String>, bool) {
    sqlx::query_as(
        "SELECT status, attempts, last_error, run_at > now() FROM messages WHERE id = $1",
    )
    .bind(id)
    .fetch_one(db)
    .await
    .unwrap()
}

async fn due_now(db: &PgPool, id: Uuid) {
    sqlx::query("UPDATE messages SET run_at = now() WHERE id = $1")
        .bind(id)
        .execute(db)
        .await
        .unwrap();
}

#[sqlx::test]
async fn a_failure_waits_longer_each_time_and_is_given_up_with_the_reason(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let seen = Seen::default();
    let messaging = with_sms(&bulksmsbd(seen.clone(), Duration::ZERO).await);
    let http = send::client().unwrap();
    let id = queued(&app.db, "sms", "01712345678", "FAIL please").await;

    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();
    let (status, attempts, error, later) = state_of(&app.db, id).await;
    assert_eq!((status.as_str(), attempts, later), ("waiting", 1, true));
    assert_eq!(error.as_deref(), Some("Balance too low (1007)"));
    // not due yet: nothing is sent
    jobs::send_waiting(&app.db, &messaging, &http, 10)
        .await
        .unwrap();
    assert_eq!(seen.all().len(), 1);

    for _ in 0..4 {
        due_now(&app.db, id).await;
        jobs::send_waiting(&app.db, &messaging, &http, 10)
            .await
            .unwrap();
    }
    let (status, attempts, error, _) = state_of(&app.db, id).await;
    assert_eq!((status.as_str(), attempts), ("failed", 5));
    assert_eq!(error.as_deref(), Some("Balance too low (1007)"));
    assert_eq!(seen.all().len(), 5);

    // the owner sees it in the log and tries it again
    let log = app
        .get("/admin/messages/log?status=failed", Some(&admin))
        .await;
    assert_eq!(log.status, 200, "{}", log.body);
    assert_eq!(log.body["count"], 1);
    assert_eq!(log.body["rows"][0]["last_error"], "Balance too low (1007)");
    let again = app
        .post(
            &format!("/admin/messages/log/{id}/retry"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["message"]["status"], "waiting");
    assert_eq!(again.body["message"]["attempts"], 0);
    let twice = app
        .post(
            &format!("/admin/messages/log/{id}/retry"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(twice.status, 400, "{}", twice.body);
    let history: i64 =
        sqlx::query_scalar("SELECT count(*) FROM activity WHERE kind = 'message.retry'")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert_eq!(history, 1);
}

#[sqlx::test]
async fn a_service_that_does_not_answer_is_not_waited_for_forever(db: PgPool) {
    // accepts the connection and never answers
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let mut held = Vec::new();
        loop {
            let (socket, _) = listener.accept().await.unwrap();
            held.push(socket);
        }
    });
    let http = reqwest::Client::builder()
        .timeout(Duration::from_millis(300))
        .build()
        .unwrap();
    let messaging = with_sms(&base);
    let id = queued(&db, "sms", "01712345678", "Hello").await;
    jobs::send_waiting(&db, &messaging, &http, 10)
        .await
        .unwrap();
    let (status, attempts, error, _) = state_of(&db, id).await;
    assert_eq!((status.as_str(), attempts), ("waiting", 1));
    assert_eq!(error.as_deref(), Some("No answer in time"));
    // the client the server uses has the 20 s limit of spec/07 rule 53
    assert_eq!(send::PROVIDER_TIMEOUT, Duration::from_secs(20));
}

#[sqlx::test]
async fn two_workers_never_send_one_message_twice(db: PgPool) {
    let seen = Seen::default();
    // each send takes a while, so the two workers really overlap
    let messaging = Arc::new(with_sms(
        &bulksmsbd(seen.clone(), Duration::from_millis(40)).await,
    ));
    let mut ids = Vec::new();
    for n in 0..30 {
        ids.push(
            queued(
                &db,
                "sms",
                &format!("0171234{n:04}"),
                &format!("Message {n}"),
            )
            .await,
        );
    }
    let http = send::client().unwrap();
    let work = |db: PgPool, messaging: Arc<Messaging>, http: reqwest::Client| async move {
        let mut total = 0;
        loop {
            let done = jobs::send_waiting(&db, &messaging, &http, 4).await.unwrap();
            if done == 0 {
                break total;
            }
            total += done;
        }
    };
    let (a, b) = tokio::join!(
        tokio::spawn(work(db.clone(), Arc::clone(&messaging), http.clone())),
        tokio::spawn(work(db.clone(), Arc::clone(&messaging), http.clone())),
    );
    let (a, b) = (a.unwrap(), b.unwrap());
    assert_eq!(a + b, 30);
    assert!(a > 0 && b > 0, "both workers worked: {a} and {b}");
    let mut numbers: Vec<String> = seen
        .all()
        .iter()
        .map(|form| form["number"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(numbers.len(), 30);
    numbers.sort();
    numbers.dedup();
    assert_eq!(numbers.len(), 30, "a number got two messages");
    let sent: i64 =
        sqlx::query_scalar("SELECT count(*) FROM messages WHERE status = 'sent' AND attempts = 1")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(sent, 30);
}

#[sqlx::test]
async fn the_days_sms_are_capped_and_the_rest_wait_for_tomorrow(db: PgPool) {
    let seen = Seen::default();
    let mut messaging = with_sms(&bulksmsbd(seen.clone(), Duration::ZERO).await);
    messaging.sms_daily_cap = 1;
    let first = queued(&db, "sms", "01712345678", "One").await;
    let second = queued(&db, "sms", "01712345679", "Two").await;
    jobs::send_waiting(&db, &messaging, &send::client().unwrap(), 1)
        .await
        .unwrap();
    jobs::send_waiting(&db, &messaging, &send::client().unwrap(), 1)
        .await
        .unwrap();
    assert_eq!(state_of(&db, first).await.0, "sent");
    let (status, attempts, error, later) = state_of(&db, second).await;
    assert_eq!((status.as_str(), attempts, later), ("waiting", 0, true));
    assert!(error.unwrap().contains("SMS_DAILY_CAP"));
    assert_eq!(seen.all().len(), 1);
}

#[sqlx::test]
async fn e_mail_and_telegram_clients_send_what_the_services_expect(db: PgPool) {
    let seen = Seen::default();
    let router =
        Router::new()
            .route(
                "/emails",
                post(
                    |State(seen): State<Seen>,
                     headers: HeaderMap,
                     AxumJson(body): AxumJson<Value>| async move {
                        seen.push(json!({
                            "auth": headers["authorization"].to_str().unwrap(),
                            "key": headers["idempotency-key"].to_str().unwrap(),
                            "body": body,
                        }));
                        AxumJson(json!({ "id": "e-1" }))
                    },
                ),
            )
            .route(
                "/botTOKEN/sendMessage",
                post(
                    |State(seen): State<Seen>, AxumJson(body): AxumJson<Value>| async move {
                        seen.push(body);
                        AxumJson(json!({ "ok": true }))
                    },
                ),
            )
            .with_state(seen.clone());
    let base = stand_in(router).await;
    let messaging = Messaging {
        email: Email::Resend {
            url: format!("{base}/emails"),
            api_key: "re_test_not_real".to_owned(),
            from: "Sample Shop <shop@example.test>".to_owned(),
            reply_to: Some("help@example.test".to_owned()),
        },
        telegram: Telegram::Bot {
            base: base.clone(),
            token: "TOKEN".to_owned(),
            chats: vec!["11".to_owned(), "22".to_owned()],
        },
        ..Messaging::default()
    };
    let mail = queued(&db, "email", "buyer@example.test", "Hello").await;
    queued(&db, "telegram", "owner", "<b>New order</b>").await;
    jobs::send_waiting(&db, &messaging, &send::client().unwrap(), 10)
        .await
        .unwrap();

    let got = seen.all();
    assert_eq!(got.len(), 3, "{got:?}");
    let email = got.iter().find(|v| v.get("auth").is_some()).unwrap();
    assert_eq!(email["auth"], "Bearer re_test_not_real");
    assert_eq!(email["key"], mail.to_string());
    assert_eq!(email["body"]["to"], json!(["buyer@example.test"]));
    assert_eq!(email["body"]["from"], "Sample Shop <shop@example.test>");
    assert_eq!(email["body"]["reply_to"], "help@example.test");
    assert_eq!(email["body"]["text"], "Hello");
    assert_eq!(email["body"]["html"], "<p>Hi</p>");
    let chats: Vec<&Value> = got.iter().filter(|v| v.get("chat_id").is_some()).collect();
    assert_eq!(chats.len(), 2);
    assert_eq!(chats[0]["parse_mode"], "HTML");
    let statuses: Vec<String> = sqlx::query_scalar("SELECT status FROM messages")
        .fetch_all(&db)
        .await
        .unwrap();
    assert_eq!(statuses, vec!["sent", "sent"]);
}

#[sqlx::test]
async fn an_email_service_refusal_is_not_tried_again(db: PgPool) {
    let router = Router::new().route(
        "/emails",
        post(|| async {
            (
                axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                AxumJson(json!({ "message": "Invalid `to` field" })),
            )
        }),
    );
    let base = stand_in(router).await;
    let messaging = Messaging {
        email: Email::Resend {
            url: format!("{base}/emails"),
            api_key: "re_test_not_real".to_owned(),
            from: "shop@example.test".to_owned(),
            reply_to: None,
        },
        ..Messaging::default()
    };
    let id = queued(&db, "email", "buyer@example.test", "Hello").await;
    jobs::send_waiting(&db, &messaging, &send::client().unwrap(), 10)
        .await
        .unwrap();
    let (status, _, error, _) = state_of(&db, id).await;
    assert_eq!(status, "failed");
    assert_eq!(error.as_deref(), Some("Invalid `to` field (422)"));
}

#[sqlx::test]
async fn an_event_nobody_writes_for_is_closed_with_the_reason(db: PgPool) {
    sqlx::query(
        "INSERT INTO outbox (id, kind, payload) VALUES ($1, 'something_new', '{}'), ($2, 'order_in_transit', '{}')",
    )
    .bind(Uuid::now_v7())
    .bind(Uuid::now_v7())
    .execute(&db)
    .await
    .unwrap();
    assert_eq!(
        jobs::write_waiting(&db, &Messaging::default(), 10)
            .await
            .unwrap(),
        2
    );
    let rows: Vec<(String, Option<String>, bool)> = sqlx::query_as(
        "SELECT kind, last_error, failed_at IS NOT NULL FROM outbox WHERE done_at IS NOT NULL ORDER BY kind",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(
        rows,
        vec![
            ("order_in_transit".to_owned(), None, false),
            (
                "something_new".to_owned(),
                Some("No message is written for `something_new`".to_owned()),
                true
            ),
        ]
    );
    assert_eq!(messages(&db).await.len(), 0);
}

#[sqlx::test]
async fn confirming_and_cancelling_tell_the_customer(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let first = order(&app, &admin).await;
    let second = order(&app, &admin).await;
    for (id, what) in [(first, "confirm"), (second, "cancel")] {
        let done = app
            .post(
                &format!("/admin/orders/{id}/{what}"),
                Some(&admin),
                json!({}),
            )
            .await;
        assert_eq!(done.status, 200, "{}", done.body);
    }
    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let sms: Vec<String> = messages(&app.db)
        .await
        .into_iter()
        .filter(|m| m.0 == "sms.order_confirmed" || m.0 == "sms.order_cancelled")
        .map(|m| m.3)
        .collect();
    assert_eq!(
        sms,
        vec![
            "Our shop: অর্ডার #2 বাতিল করা হয়েছে। প্রশ্ন থাকলে কল করুন।".to_owned(),
            "Our shop: অর্ডার #1 নিশ্চিত হয়েছে। প্যাক করে কুরিয়ারে দেওয়া হবে।".to_owned(),
        ]
    );
}

#[sqlx::test]
async fn the_owner_changes_the_wording_and_the_next_message_uses_it(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;

    let listed = app.get("/admin/messages", Some(&admin)).await;
    assert_eq!(listed.status, 200, "{}", listed.body);
    let templates = listed.body["templates"].as_array().unwrap();
    assert_eq!(templates.len(), 16);
    let sms = templates
        .iter()
        .find(|t| t["key"] == "sms.order_placed")
        .unwrap();
    assert_eq!(sms["changed"], false);
    assert!(
        sms["preview"]["text"]
            .as_str()
            .unwrap()
            .starts_with("Sample Shop: অর্ডার #1042")
    );
    assert_eq!(sms["preview"]["unicode"], true);
    assert_eq!(sms["preview"]["parts"], 2);

    // a placeholder this message cannot fill is refused
    let wrong = app
        .post(
            "/admin/messages/templates/sms.order_placed",
            Some(&admin),
            json!({ "body": "{shop_name}: order {order_number}, tracking {tracking}", "enabled": true }),
        )
        .await;
    assert_eq!(wrong.status, 400, "{}", wrong.body);
    assert!(
        wrong
            .message()
            .starts_with("{tracking} is not a placeholder"),
        "{}",
        wrong.message()
    );

    let saved = app
        .post(
            "/admin/messages/templates/sms.order_placed",
            Some(&admin),
            json!({ "body": "{shop_name}: thanks! Order {order_number}, {total}.", "enabled": true }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(saved.body["changed"], true);
    assert_eq!(
        saved.body["preview"]["text"],
        "Sample Shop: thanks! Order 1042, ৳1,250."
    );
    assert_eq!(saved.body["preview"]["parts"], 1);

    order(&app, &admin).await;
    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let sms = messages(&app.db)
        .await
        .into_iter()
        .find(|m| m.0 == "sms.order_placed")
        .unwrap();
    assert_eq!(sms.3, "Sample Shop: thanks! Order 1, ৳560.");

    // back to the standard wording
    let back = app
        .send(
            reqwest::Method::DELETE,
            "/admin/messages/templates/sms.order_placed",
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(back.status, 200, "{}", back.body);
    assert_eq!(back.body["changed"], false);
    assert_eq!(back.body["body"], back.body["standard_body"]);
    let history: Vec<(String, String)> = sqlx::query_as(
        "SELECT title, detail FROM activity WHERE kind = 'message.wording' ORDER BY created_at",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        history,
        vec![
            (
                "Message wording: SMS · Order received".to_owned(),
                "own wording".to_owned()
            ),
            (
                "Message wording: SMS · Order received".to_owned(),
                "back to the standard wording".to_owned()
            ),
        ]
    );
}

#[sqlx::test]
async fn a_switched_off_message_is_not_written_and_a_broken_saved_wording_falls_back(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;
    let off = app
        .post(
            "/admin/messages/templates/sms.order_placed",
            Some(&admin),
            json!({ "body": "{shop_name}", "enabled": false }),
        )
        .await;
    assert_eq!(off.status, 200, "{}", off.body);
    // a wording saved some other way that no longer fits
    sqlx::query("INSERT INTO message_templates (key, subject, body) VALUES ('email.order_placed', 'Hi {nonsense}', 'x')")
        .execute(&app.db)
        .await
        .unwrap();
    let id = order(&app, &admin).await;
    sqlx::query("UPDATE orders SET email = 'buyer@example.test' WHERE id = $1")
        .bind(id)
        .execute(&app.db)
        .await
        .unwrap();
    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let written: Vec<(String, String)> = sqlx::query_as(
        "SELECT template, subject FROM messages WHERE channel <> 'meta' ORDER BY template",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        written,
        vec![
            (
                "email.order_placed".to_owned(),
                "Order #1 received. Thank you, Sample Buyer!".to_owned()
            ),
            ("telegram.order_placed".to_owned(), String::new()),
        ]
    );
}

#[sqlx::test]
async fn the_preview_escapes_what_is_typed(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let shown = app
        .post(
            "/admin/messages/preview",
            Some(&admin),
            json!({ "key": "email.order_placed", "subject": "Hi\n{customer_name}",
                    "body": "<script>alert(1)</script>\n\n{items}" }),
        )
        .await;
    assert_eq!(shown.status, 200, "{}", shown.body);
    let html = shown.body["html"].as_str().unwrap();
    assert!(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert!(!html.contains("<script>"));
    assert!(html.contains("Sample towel"));
    assert_eq!(shown.body["subject"], "Hi Sample Buyer");
    let unknown = app
        .post(
            "/admin/messages/preview",
            Some(&admin),
            json!({ "key": "nope", "body": "x" }),
        )
        .await;
    assert_eq!(unknown.status, 404);
    let design = |colour: &str| json!({ "style": "band", "colour": colour, "footer": ["phone"] });
    let colour = app
        .post("/admin/messages/design", Some(&admin), design("red;}"))
        .await;
    assert_eq!(colour.status, 400);
    let colour = app
        .post("/admin/messages/design", Some(&admin), design("#AA3300"))
        .await;
    assert_eq!(colour.status, 200, "{}", colour.body);
    let read = app.get("/admin/messages", Some(&admin)).await;
    assert_eq!(read.body["design"]["colour"], "#aa3300");
}

#[sqlx::test]
async fn a_test_goes_to_the_person_asking_once_per_press(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let key = Uuid::now_v7();
    let first = app
        .post(
            "/admin/messages/templates/email.order_shipped/test",
            Some(&admin),
            json!({ "key": key }),
        )
        .await;
    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(first.body["to"], "owner@example.test");
    assert_eq!(first.body["created"], true);
    assert_eq!(first.body["connected"], false);
    let again = app
        .post(
            "/admin/messages/templates/email.order_shipped/test",
            Some(&admin),
            json!({ "key": key }),
        )
        .await;
    assert_eq!(again.body["created"], false);
    // an SMS test needs the shop's mobile number
    let sms = app
        .post(
            "/admin/messages/templates/sms.order_shipped/test",
            Some(&admin),
            json!({ "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(sms.status, 400, "{}", sms.body);

    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let written: Vec<(String, String)> = sqlx::query_as("SELECT recipient, subject FROM messages")
        .fetch_all(&app.db)
        .await
        .unwrap();
    assert_eq!(
        written,
        vec![(
            "owner@example.test".to_owned(),
            "[Test] Your Our shop order #1042 is on the way".to_owned()
        )]
    );
}

#[sqlx::test]
async fn only_the_owner_sees_the_messages(db: PgPool) {
    let app = app(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    for path in ["/admin/messages", "/admin/messages/log", "/admin/reminders"] {
        assert_eq!(app.get(path, Some(&cashier)).await.status, 403, "{path}");
        assert_eq!(app.get(path, None).await.status, 401, "{path}");
    }
}

#[test]
fn keys_come_from_the_environment_and_are_never_printed() {
    let none = Messaging::from_lookup(|_| None).unwrap();
    assert_eq!(none, Messaging::default());
    assert!(!none.sms_connection().connected);
    let keys = |name: &str| match name {
        "SMS_API_KEY" => Some("secret-sms".to_owned()),
        "SMS_PROVIDER" => Some("alpha".to_owned()),
        "EMAIL_API_KEY" => Some("secret-mail".to_owned()),
        "EMAIL_FROM" => Some("shop@example.test".to_owned()),
        "TELEGRAM_BOT_TOKEN" => Some("secret-bot".to_owned()),
        "TELEGRAM_CHAT_ID" => Some("1, 2".to_owned()),
        "SMS_DAILY_CAP" => Some("50".to_owned()),
        _ => None,
    };
    let set = Messaging::from_lookup(keys).unwrap();
    assert!(set.sms_connection().connected);
    assert_eq!(set.sms_connection().via, "alpha");
    assert!(set.email_connection().connected);
    assert!(set.telegram_connection().connected);
    assert_eq!(set.sms_daily_cap, 50);
    let printed = format!("{set:?}");
    assert!(!printed.contains("secret"), "{printed}");
    // an e-mail key without a sender is a mistake, said at start
    assert!(Messaging::from_lookup(|n| (n == "EMAIL_API_KEY").then(|| "k".to_owned())).is_err());
    assert!(Messaging::from_lookup(|n| (n == "SMS_DAILY_CAP").then(|| "lots".to_owned())).is_err());
}

#[sqlx::test]
async fn the_server_with_connected_sms_says_so(db: PgPool) {
    let app = app_with(db, |s| s.messaging = with_sms("http://127.0.0.1:9")).await;
    let admin = owner(&app).await;
    let read = app.get("/admin/messages", Some(&admin)).await;
    assert_eq!(read.body["channels"][0]["connected"], true);
    assert_eq!(read.body["channels"][0]["via"], "bulksmsbd");
}

#[sqlx::test]
async fn alpha_sms_gets_its_own_fields(db: PgPool) {
    let seen = Seen::default();
    let router = Router::new()
        .route(
            "/sendsms",
            post(
                |State(seen): State<Seen>,
                 Form(form): Form<std::collections::HashMap<String, String>>| async move {
                    let fail = form.get("msg").is_some_and(|m| m.contains("FAIL"));
                    seen.push(serde_json::to_value(&form).unwrap());
                    if fail {
                        AxumJson(json!({ "error": 405, "msg": "Invalid sender" }))
                    } else {
                        AxumJson(json!({ "error": 0, "msg": "ok", "data": { "request_id": 77 } }))
                    }
                },
            ),
        )
        .with_state(seen.clone());
    let base = stand_in(router).await;
    let alpha = |sender: Option<&str>| Messaging {
        sms: Sms::Alpha {
            base: base.clone(),
            api_key: "test-key-not-real".to_owned(),
            sender_id: sender.map(str::to_owned),
        },
        ..Messaging::default()
    };
    let http = send::client().unwrap();
    let first = queued(&db, "sms", "01712345678", "Hello").await;
    jobs::send_waiting(&db, &alpha(None), &http, 10)
        .await
        .unwrap();
    let second = queued(&db, "sms", "01812345678", "FAIL").await;
    jobs::send_waiting(&db, &alpha(Some("SAMPLE")), &http, 10)
        .await
        .unwrap();

    let got = seen.all();
    assert_eq!(
        got[0],
        json!({ "api_key": "test-key-not-real", "msg": "Hello", "to": "8801712345678" })
    );
    assert_eq!(got[1]["sender_id"], "SAMPLE");
    let (status, via, id): (String, String, String) =
        sqlx::query_as("SELECT status, sent_via, provider_id FROM messages WHERE id = $1")
            .bind(first)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(
        (status.as_str(), via.as_str(), id.as_str()),
        ("sent", "alpha", "77")
    );
    let (status, _, error, _) = state_of(&db, second).await;
    assert_eq!(status, "waiting");
    assert_eq!(error.as_deref(), Some("Invalid sender (405)"));
}

#[sqlx::test]
async fn two_workers_never_write_one_event_twice(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    for _ in 0..6 {
        order(&app, &admin).await;
    }
    let none = Messaging::default();
    let (a, b) = tokio::join!(
        jobs::write_waiting(&app.db, &none, 10),
        jobs::write_waiting(&app.db, &none, 10)
    );
    assert_eq!(a.unwrap() + b.unwrap(), 6);
    // an SMS and a Telegram line for each order, once
    assert_eq!(messages(&app.db).await.len(), 12);
    // and one purchase event for Meta each
    let meta: i64 = sqlx::query_scalar("SELECT count(*) FROM messages WHERE channel = 'meta'")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(meta, 6);
}

#[sqlx::test]
async fn events_too_old_are_closed_not_sent(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    order(&app, &admin).await;
    sqlx::query("UPDATE outbox SET created_at = now() - interval '3 days'")
        .execute(&app.db)
        .await
        .unwrap();
    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let error: String = sqlx::query_scalar("SELECT last_error FROM outbox")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(error, "Too old to send: waited more than 48 hours");
    assert_eq!(messages(&app.db).await.len(), 0);
}

#[sqlx::test]
async fn messages_sent_on_request_cannot_be_switched_off(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let off = app
        .post(
            "/admin/messages/templates/sms.refill",
            Some(&admin),
            json!({ "body": "{shop_name}: {product}", "enabled": false }),
        )
        .await;
    assert_eq!(off.status, 400, "{}", off.body);
    // a switched-off message has no test
    let switched = app
        .post(
            "/admin/messages/templates/email.order_placed",
            Some(&admin),
            json!({ "subject": "Order {order_number}", "body": "Thanks", "enabled": false }),
        )
        .await;
    assert_eq!(switched.status, 200, "{}", switched.body);
    let test = app
        .post(
            "/admin/messages/templates/email.order_placed/test",
            Some(&admin),
            json!({ "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(test.status, 400, "{}", test.body);
}

#[sqlx::test]
async fn the_preview_uses_the_newest_real_order_when_there_is_one(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;
    let ask = json!({ "key": "email.order_placed", "subject": "Order {order_number}", "body": "{customer_name}\n\n{items}\n\n{total}" });

    // no order yet: made-up values
    let sample = app
        .post("/admin/messages/preview", Some(&admin), ask.clone())
        .await;
    assert_eq!(sample.status, 200, "{}", sample.body);
    assert_eq!(sample.body["order_number"], Value::Null);
    assert_eq!(sample.body["subject"], "Order 1042");

    let lamp = app.product_of(&admin, "Reading lamp", 12_000, None).await;
    let cart = app.ready_cart(&lamp.variant, 3).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let number = placed.body["order"]["display_id"].as_i64().unwrap();

    let real = app.post("/admin/messages/preview", Some(&admin), ask).await;
    assert_eq!(real.status, 200, "{}", real.body);
    assert_eq!(real.body["order_number"], number);
    assert_eq!(real.body["subject"], format!("Order {number}"));
    let html = real.body["html"].as_str().unwrap();
    assert!(html.contains("Reading lamp"), "{html}");
    assert!(!html.contains("Sample towel"), "{html}");

    // the list's previews too; a message about something an order does not have keeps its made-up value
    let listed = app.get("/admin/messages", Some(&admin)).await.body;
    let shipped = listed["templates"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["key"] == "sms.order_shipped")
        .unwrap();
    assert_eq!(shipped["preview"]["order_number"], number);
    assert!(
        shipped["preview"]["text"]
            .as_str()
            .unwrap()
            .contains(&number.to_string())
    );
}

#[sqlx::test]
async fn after_an_advance_the_buyer_is_told_to_keep_only_what_is_left(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    name_the_shop(&app.db).await;
    let id = order(&app, &admin).await;
    sqlx::query("UPDATE orders SET email = 'buyer@example.test' WHERE id = $1")
        .bind(id)
        .execute(&app.db)
        .await
        .unwrap();
    for (what, body) in [
        (
            "advance",
            json!({ "request_id": Uuid::now_v7(), "method": "bkash", "trx_id": "AB12CD34EF" }),
        ),
        ("confirm", json!({})),
        ("book", json!({ "courier": "carrybee" })),
    ] {
        let done = app
            .post(&format!("/admin/orders/{id}/{what}"), Some(&admin), body)
            .await;
        assert_eq!(done.status, 200, "{what}: {}", done.body);
    }
    jobs::write_waiting(&app.db, &Messaging::default(), 10)
        .await
        .unwrap();
    let body_of = async |template: &str| -> String {
        sqlx::query_scalar("SELECT body_text FROM messages WHERE template = $1")
            .bind(template)
            .fetch_one(&app.db)
            .await
            .unwrap()
    };
    // ৳560, less the ৳60 delivery charge already paid
    let shipped = body_of("email.order_shipped").await;
    assert!(shipped.contains("please keep ৳500 ready"), "{shipped}");
    let confirmed = body_of("email.order_confirmed").await;
    assert!(
        confirmed.contains("Total: ৳560 (Cash on delivery; ৳60 paid in advance, ৳500 to pay)"),
        "{confirmed}"
    );
}
