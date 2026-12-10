//! Messages from the website's contact form (spec/06 2.6, 3.7, rule T; spec/08 §2.23): a number for the customer, a reply
//! promised within 72 hours, the owner's notes, status and replies. Replies and receipts wait in the outbox for an SMS or
//! e-mail provider.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{Answer, App, PUBLISHABLE_KEY, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// A contact-form message from the customer at `ip`.
async fn send_from(app: &App, ip: &str, body: Value) -> Answer {
    answer(
        app.raw(Method::POST, "/store/support-tickets")
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .header("x-forwarded-for", ip)
            .json(&body),
    )
    .await
}

fn message(phone: &str, text: &str) -> Value {
    json!({ "name": "Sample Buyer", "phone": phone, "email": "", "order_number": " #1042 ", "topic": "delivery",
            "message": text })
}

/// Sends a message and gives back its number.
async fn ticket(app: &App, ip: &str, body: Value) -> String {
    let sent = send_from(app, ip, body).await;
    assert_eq!(sent.status, 200, "{}", sent.body);
    sent.body["number"].as_str().unwrap().to_owned()
}

async fn list(app: &App, admin: &str, query: &str) -> Value {
    let got = app
        .get(&format!("/admin/support-tickets{query}"), Some(admin))
        .await;
    assert_eq!(got.status, 200, "{}", got.body);
    got.body
}

async fn id_of(app: &App, number: &str) -> Uuid {
    sqlx::query_scalar("SELECT id FROM support_tickets WHERE number = $1")
        .bind(number)
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn count(app: &App, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(&app.db).await.unwrap()
}

async fn owner(app: &App) -> String {
    app.signed_in("owner@example.test", "owner").await
}

#[sqlx::test]
async fn a_message_gets_a_number_and_waits_for_a_reply(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;

    let sent = send_from(
        &app,
        "198.51.100.1",
        message("+675 7123-4567", "  Where is my parcel? It is late.  "),
    )
    .await;

    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body["reply_hours"], 72);
    let number = sent.body["number"].as_str().unwrap();
    let today: String =
        sqlx::query_scalar("SELECT to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYMMDD')")
            .fetch_one(&app.db)
            .await
            .unwrap();
    assert!(number.starts_with(&format!("T-{today}-")), "{number}");
    assert_eq!(number.len(), "T-261130-0A1F".len());

    let open = list(&app, &admin, "").await;
    assert_eq!(
        open["counts"],
        json!({ "open": 1, "overdue": 0, "resolved": 0, "all": 1 })
    );
    let row = &open["tickets"][0];
    assert_eq!(row["number"], number);
    assert_eq!(row["phone"], "+67571234567");
    assert_eq!(row["email"], Value::Null);
    assert_eq!(row["order_number"], "1042");
    assert_eq!(row["topic"], "delivery");
    assert_eq!(row["message"], "Where is my parcel? It is late.");
    assert_eq!(row["status"], "open");
    assert_eq!(row["replies"], json!([]));
    let hours: i64 = sqlx::query_scalar(
        "SELECT round(extract(epoch FROM due_at - created_at) / 3600)::bigint FROM support_tickets",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(hours, 72);

    // the receipt waits in the outbox for an SMS provider
    let receipts: Vec<(String, String)> =
        sqlx::query_as("SELECT kind, payload ->> 'ticket_id' FROM outbox")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        receipts,
        [(
            "support_received".to_owned(),
            id_of(&app, number).await.to_string()
        )]
    );
}

#[sqlx::test]
async fn a_robot_that_fills_the_hidden_box_is_answered_but_nothing_is_kept(db: PgPool) {
    let app = app(db).await;
    let mut body = message("+67571234567", "Buy cheap things at my site now");
    body["website"] = json!("http://spam.test");

    let sent = send_from(&app, "198.51.100.1", body).await;

    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(
        sent.body,
        json!({ "number": "T-000000-0000", "reply_hours": 72 })
    );
    assert_eq!(count(&app, "SELECT count(*) FROM support_tickets").await, 0);
    assert_eq!(count(&app, "SELECT count(*) FROM outbox").await, 0);
}

#[sqlx::test]
async fn the_customer_is_told_what_is_wrong(db: PgPool) {
    let app = app(db).await;
    let good = || message("+67571234567", "Where is my parcel? It is late.");
    let with = |name: &str, value: Value| {
        let mut body = good();
        body[name] = value;
        body
    };

    for (body, text) in [
        (
            with("phone", json!("12345")),
            "Please enter a valid Papua New Guinea mobile number",
        ),
        (
            with("message", json!(" Hello ")),
            "Please tell us a little more",
        ),
        (
            with("name", json!("R")),
            "Please write your name (2 to 80 letters)",
        ),
        (
            with("email", json!("not an address")),
            "Please enter a valid e-mail address, or leave it empty",
        ),
        (
            with("topic", json!("billing")),
            "Invalid request: choose a topic",
        ),
    ] {
        let refused = send_from(&app, "198.51.100.1", body).await;
        assert_eq!((refused.status, refused.message()), (400, text));
    }
    // no topic is "something else"
    let mut plain = good();
    plain.as_object_mut().unwrap().remove("topic");
    let number = ticket(&app, "198.51.100.2", plain).await;
    let topic: String = sqlx::query_scalar("SELECT topic FROM support_tickets WHERE number = $1")
        .bind(&number)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(topic, "other");
}

#[sqlx::test]
async fn the_same_message_sent_twice_is_one_ticket(db: PgPool) {
    let app = Arc::new(app(db).await);
    let first = ticket(
        &app,
        "198.51.100.1",
        message("+67571234567", "Where is my parcel? It is late."),
    )
    .await;

    let tries: Vec<_> = (0..4)
        .map(|n| {
            let app = app.clone();
            tokio::spawn(async move {
                ticket(
                    &app,
                    &format!("198.51.100.{}", 10 + n),
                    message("+67571234567", "Where is my parcel? It is late."),
                )
                .await
            })
        })
        .collect();
    for again in tries {
        assert_eq!(again.await.unwrap(), first);
    }
    assert_eq!(count(&app, "SELECT count(*) FROM support_tickets").await, 1);
    assert_eq!(count(&app, "SELECT count(*) FROM outbox").await, 1);
}

#[sqlx::test]
async fn a_phone_gets_at_most_two_receipts_a_day(db: PgPool) {
    let app = app(db).await;
    for n in 0..3 {
        ticket(
            &app,
            &format!("198.51.100.{n}"),
            message("+67571234567", &format!("Question number {n} about soap.")),
        )
        .await;
    }
    ticket(
        &app,
        "198.51.100.9",
        message("+67572234567", "A question about soap."),
    )
    .await;

    assert_eq!(count(&app, "SELECT count(*) FROM support_tickets").await, 4);
    // every ticket is queued (the shop is told); only the first two of a phone carry a receipt SMS
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM outbox WHERE kind = 'support_received'"
        )
        .await,
        4
    );
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM outbox WHERE kind = 'support_received' AND (payload ->> 'sms')::boolean"
        )
        .await,
        3
    );
}

#[sqlx::test]
async fn one_address_can_send_five_messages_in_half_an_hour(db: PgPool) {
    let app = app(db).await;
    for n in 0..5 {
        ticket(
            &app,
            "198.51.100.1",
            message(
                &format!("+6757123456{n}"),
                "Where is my parcel? It is late.",
            ),
        )
        .await;
    }

    let sixth = send_from(
        &app,
        "198.51.100.1",
        message("+67571234569", "Where is my parcel? It is late."),
    )
    .await;
    let elsewhere = send_from(
        &app,
        "198.51.100.2",
        message("+67571234569", "Where is my parcel? It is late."),
    )
    .await;

    assert_eq!(sixth.status, 429, "{}", sixth.body);
    assert_eq!(elsewhere.status, 200, "{}", elsewhere.body);
}

#[sqlx::test]
async fn the_owner_sees_what_is_overdue_and_can_search(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let late = ticket(
        &app,
        "198.51.100.1",
        message("+67571234567", "Where is my parcel? It is late."),
    )
    .await;
    let mut other = message("+67572234567", "Is the large soap back in stock?");
    other["name"] = json!("Another Buyer");
    other["order_number"] = json!(null);
    ticket(&app, "198.51.100.2", other).await;
    sqlx::query("UPDATE support_tickets SET due_at = now() - interval '1 hour' WHERE number = $1")
        .bind(&late)
        .execute(&app.db)
        .await
        .unwrap();

    let overdue = list(&app, &admin, "?status=overdue").await;
    assert_eq!(overdue["count"], 1);
    assert_eq!(overdue["tickets"][0]["number"], late);
    assert_eq!(
        overdue["counts"],
        json!({ "open": 2, "overdue": 1, "resolved": 0, "all": 2 })
    );
    // the open list puts the most urgent first
    assert_eq!(
        list(&app, &admin, "?status=open").await["tickets"][0]["number"],
        late
    );
    let by_number = format!("?status=all&q={late}");
    for (query, found) in [
        ("?status=all&q=large+soap", 1),
        ("?status=all&q=72234", 1),
        ("?status=all&q=1042", 1),
        ("?status=all&q=another", 1),
        (by_number.as_str(), 1),
        ("?status=all&q=nothing+like+it", 0),
    ] {
        assert_eq!(list(&app, &admin, query).await["count"], found, "{query}");
    }
    assert_eq!(
        app.get("/admin/support-tickets?status=lost", Some(&admin))
            .await
            .status,
        400
    );
}

#[sqlx::test]
async fn the_owner_resolves_reopens_and_keeps_notes(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let number = ticket(
        &app,
        "198.51.100.1",
        message("+67571234567", "Where is my parcel? It is late."),
    )
    .await;
    let path = format!("/admin/support-tickets/{}", id_of(&app, &number).await);

    let resolved = app
        .post(
            &path,
            Some(&admin),
            json!({ "status": "resolved", "staff_note": " Courier called, delivered today. " }),
        )
        .await;
    assert_eq!(resolved.status, 200, "{}", resolved.body);
    let shown = &resolved.body["ticket"];
    assert_eq!(shown["status"], "resolved");
    assert_eq!(shown["staff_note"], "Courier called, delivered today.");
    assert!(shown["resolved_at"].is_string());

    let reopened = app
        .post(&path, Some(&admin), json!({ "status": "open" }))
        .await;
    assert_eq!(reopened.body["ticket"]["status"], "open");
    assert_eq!(reopened.body["ticket"]["resolved_at"], Value::Null);
    assert_eq!(
        reopened.body["ticket"]["staff_note"],
        "Courier called, delivered today."
    );

    let cleared = app
        .post(&path, Some(&admin), json!({ "staff_note": "" }))
        .await;
    assert_eq!(cleared.body["ticket"]["staff_note"], Value::Null);

    for wrong in [
        json!({ "status": "answered" }),
        json!({ "staff_note": "n".repeat(3001) }),
    ] {
        let refused = app.post(&path, Some(&admin), wrong.clone()).await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }
    let missing = app
        .post(
            "/admin/support-tickets/0198f3a0-0000-7000-8000-000000000000",
            Some(&admin),
            json!({ "status": "open" }),
        )
        .await;
    assert_eq!(missing.status, 404);

    let history: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT kind, title, detail FROM activity WHERE area = 'customers' ORDER BY created_at",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    let title = format!("Support {number} from Sample Buyer");
    assert_eq!(
        history,
        [
            (
                "ticket.change".to_owned(),
                title.clone(),
                "Resolved · Note: Courier called, delivered today.".to_owned()
            ),
            (
                "ticket.change".to_owned(),
                title.clone(),
                "Reopened".to_owned()
            ),
            (
                "ticket.change".to_owned(),
                title,
                "Note taken away".to_owned()
            ),
        ]
    );
}

#[sqlx::test]
async fn a_reply_is_kept_and_queued_once_however_often_it_is_sent(db: PgPool) {
    let app = app(db).await;
    let admin = owner(&app).await;
    let number = ticket(
        &app,
        "198.51.100.1",
        message("+67571234567", "Where is my parcel? It is late."),
    )
    .await;
    let path = format!(
        "/admin/support-tickets/{}/reply",
        id_of(&app, &number).await
    );
    let key = Uuid::now_v7();
    let body = json!({ "message": "It leaves today; the courier will call you.", "channel": "sms",
                       "resolve": true, "key": key });

    let app = Arc::new(app);
    let sends: Vec<_> = (0..5)
        .map(|_| {
            let (app, path, admin, body) = (app.clone(), path.clone(), admin.clone(), body.clone());
            tokio::spawn(async move { app.post(&path, Some(&admin), body).await })
        })
        .collect();
    let mut created = Vec::new();
    for send in sends {
        let sent = send.await.unwrap();
        assert_eq!(sent.status, 200, "{}", sent.body);
        assert_eq!(sent.body["ticket"]["status"], "resolved");
        let replies = sent.body["ticket"]["replies"].as_array().unwrap().clone();
        assert_eq!(replies.len(), 1, "{}", sent.body);
        assert_eq!(replies[0]["channel"], "sms");
        assert_eq!(replies[0]["by"], "Test person");
        created.push(sent.body["created"].as_bool().unwrap());
    }
    created.sort_unstable();
    assert_eq!(created, [false, false, false, false, true]);

    assert_eq!(count(&app, "SELECT count(*) FROM support_replies").await, 1);
    let queued: Vec<(String, String)> = sqlx::query_as(
        "SELECT payload ->> 'channel', payload ->> 'reply_id' FROM outbox WHERE kind = 'support_reply'",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    let reply: Uuid = sqlx::query_scalar("SELECT id FROM support_replies")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(queued, [("sms".to_owned(), reply.to_string())]);
    assert_eq!(
        count(
            &app,
            "SELECT count(*) FROM activity WHERE kind = 'ticket.reply'"
        )
        .await,
        1
    );

    // an e-mail needs an address
    let refused = app
        .post(
            &path,
            Some(&admin),
            json!({ "message": "Hello", "channel": "email", "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(
        (refused.status, refused.message()),
        (400, "This customer gave no e-mail address")
    );
    for wrong in [
        json!({ "message": "", "channel": "sms", "key": Uuid::now_v7() }),
        json!({ "message": "Hello", "channel": "pigeon", "key": Uuid::now_v7() }),
        json!({ "message": "Hello", "channel": "sms" }),
    ] {
        let refused = app.post(&path, Some(&admin), wrong.clone()).await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }
    assert_eq!(count(&app, "SELECT count(*) FROM support_replies").await, 1);
}

#[sqlx::test]
async fn only_the_owner_reads_and_answers_messages(db: PgPool) {
    let app = app(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let some = "/admin/support-tickets/0198f3a0-0000-7000-8000-000000000000";
    let reply = format!("{some}/reply");

    for (method, path) in [
        (Method::GET, "/admin/support-tickets"),
        (Method::POST, some),
        (Method::POST, reply.as_str()),
    ] {
        let body = (method == Method::POST).then(|| json!({}));
        let nobody = app.send(method.clone(), path, None, body.clone()).await;
        let staff = app.send(method, path, Some(&cashier), body).await;
        assert_eq!(nobody.status, 401, "{path}");
        assert_eq!(staff.status, 403, "{path}");
    }
    let refused = answer(
        app.raw(Method::POST, "/store/support-tickets")
            .json(&json!({})),
    )
    .await;
    assert_eq!(refused.status, 400);
    assert_eq!(
        refused.message(),
        "Publishable API key required in the request header: x-publishable-api-key"
    );
}
