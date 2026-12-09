//! Ads (spec/05 4.10-4.12, spec/08 §2.24): which advertisements brought orders that stayed, from what the website
//! saved with each order; the ad spend from Expenses › Ads, or from Meta when its keys are on the server. Meta is a
//! tiny server started inside the test: nothing here calls the internet. Amounts are paisa.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Json;
use axum::extract::{RawQuery, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::routing::get;
use common::{App, Sold, app, app_with};
use geekcommerce::meta::Meta;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// Places an order of one piece with what the website saved about the visit, and gives back its id.
async fn order_from(app: &App, sold: &Sold, attr: Option<Value>) -> String {
    let cart = app.ready_cart(&sold.variant, 1).await;
    if let Some(attr) = attr {
        let saved = app
            .store_post(
                &format!("/store/carts/{cart}"),
                json!({ "metadata": { "kc_attr": attr } }),
            )
            .await;
        assert_eq!(saved.status, 200, "{}", saved.body);
    }
    let done = app.complete(&cart).await;
    assert_eq!(done.status, 200, "{}", done.body);
    sqlx::query_scalar("SELECT id::text FROM orders WHERE number = $1")
        .bind(done.body["order"]["display_id"].as_i64().unwrap())
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn report(app: &App, admin: &str, query: &str) -> Value {
    let answer = app.get(&format!("/admin/ads{query}"), Some(admin)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

fn row<'a>(list: &'a Value, field: &str, value: &str) -> &'a Value {
    list.as_array()
        .unwrap()
        .iter()
        .find(|r| r[field] == value)
        .unwrap_or_else(|| panic!("no {field} {value} in {list}"))
}

async fn add_ad_expense(app: &App, admin: &str, day: &str, paisa: i64) {
    let added = app
        .post(
            "/admin/expenses",
            Some(admin),
            json!({ "spent_on": day, "category": "ads", "amount_paisa": paisa, "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(added.status, 200, "{}", added.body);
}

async fn today(app: &App) -> String {
    sqlx::query_scalar("SELECT ((now() AT TIME ZONE 'Asia/Dhaka')::date)::text")
        .fetch_one(&app.db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn orders_are_counted_by_the_advert_that_brought_them(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 100_000, None).await;
    let eid = json!({ "utm_source": "facebook", "utm_medium": "paid", "utm_campaign": "Eid Sale", "fbclid": "abc" });
    order_from(&app, &soap, Some(eid.clone())).await;
    // the same campaign typed in another case is the same campaign
    order_from(
        &app,
        &soap,
        Some(json!({ "utm_source": "fb", "utm_campaign": "eid sale " })),
    )
    .await;
    let cancelled = order_from(&app, &soap, Some(eid)).await;
    order_from(
        &app,
        &soap,
        Some(json!({ "utm_source": "google", "utm_medium": "cpc" })),
    )
    .await;
    order_from(&app, &soap, Some(json!({ "ref": "www.google.com" }))).await;
    order_from(&app, &soap, None).await;
    let refused = app
        .post(
            &format!("/admin/orders/{cancelled}/cancel"),
            Some(&soap.admin),
            json!({}),
        )
        .await;
    assert_eq!(refused.status, 200, "{}", refused.body);

    let got = report(&app, &soap.admin, "").await;

    // an order is ৳1,000 and ৳60 delivery
    assert_eq!(
        (got["total"].as_i64(), got["tagged"].as_i64()),
        (Some(6), Some(5))
    );
    let facebook = row(&got["channels"], "channel", "facebook");
    assert_eq!(
        (
            &facebook["orders"],
            &facebook["kept"],
            &facebook["cancelled"],
            &facebook["sales_paisa"]
        ),
        (&json!(3), &json!(2), &json!(1), &json!(212_000))
    );
    assert_eq!(facebook["cancel_percent"], 33);
    assert_eq!(facebook["average_paisa"], 106_000);
    assert_eq!(facebook["paid"], true);
    assert_eq!(facebook["label"], "Facebook / Instagram ads");
    assert_eq!(row(&got["channels"], "channel", "google_ads")["kept"], 1);
    assert_eq!(row(&got["channels"], "channel", "search")["kept"], 1);
    assert_eq!(row(&got["channels"], "channel", "direct")["orders"], 1);
    // most sales first
    assert_eq!(got["channels"][0]["channel"], "facebook");

    let campaigns = got["campaigns"].as_array().unwrap();
    assert_eq!(campaigns.len(), 1, "{campaigns:?}");
    assert_eq!(campaigns[0]["campaign"], "Eid Sale");
    assert_eq!(campaigns[0]["channel"], "facebook");
    assert_eq!(
        (&campaigns[0]["orders"], &campaigns[0]["kept"]),
        (&json!(3), &json!(2))
    );

    // the paid channels together; no spend recorded yet
    let ads = &got["ads"];
    assert_eq!(
        (&ads["kept"], &ads["sales_paisa"]),
        (&json!(3), &json!(318_000))
    );
    assert_eq!(ads["spend_paisa"], 0);
    assert_eq!(ads["spend_from"], "expenses");
    assert_eq!(ads["cost_per_order_paisa"], 0);
    assert_eq!(ads["return_tenths"], Value::Null);
}

#[sqlx::test]
async fn ad_spend_comes_from_expenses_while_meta_is_not_connected(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 100_000, None).await;
    order_from(
        &app,
        &soap,
        Some(json!({ "fbclid": "x", "utm_campaign": "Winter" })),
    )
    .await;
    order_from(&app, &soap, Some(json!({ "gclid": "y" }))).await;
    let day = today(&app).await;
    add_ad_expense(&app, &soap.admin, &day, 30_000).await;
    add_ad_expense(&app, &soap.admin, &day, 50_000).await;
    // another kind of cost is not ad spend
    let rent = app
        .post(
            "/admin/expenses",
            Some(&soap.admin),
            json!({ "spent_on": day, "category": "rent", "amount_paisa": 999_900, "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(rent.status, 200, "{}", rent.body);

    let got = report(&app, &soap.admin, "").await;

    let ads = &got["ads"];
    assert_eq!(ads["spend_paisa"], 80_000);
    assert_eq!(ads["spend_from"], "expenses");
    // ৳800 for two orders that stayed
    assert_eq!(ads["cost_per_order_paisa"], 40_000);
    // ৳2,120 of sales for ৳800: 2.65 times, shown as 2.7
    assert_eq!(ads["return_tenths"], 27);
    assert_eq!(got["meta"]["connected"], false);
    assert_eq!(
        got["meta"]["missing"],
        json!(["META_ADS_TOKEN", "META_AD_ACCOUNT_ID"])
    );
    assert_eq!(got["meta"]["campaigns"], json!([]));
}

#[sqlx::test]
async fn the_range_is_dhaka_days_both_included(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 100_000, None).await;
    let early = order_from(&app, &soap, Some(json!({ "fbclid": "a" }))).await;
    let late = order_from(&app, &soap, Some(json!({ "fbclid": "b" }))).await;
    // 1 Nov 00:00 and 30 Nov 23:59 in Dhaka; 31 Oct 23:59 Dhaka is outside
    for (id, at) in [
        (&early, "2026-10-31 18:00:00+00"),
        (&late, "2026-11-30 17:59:00+00"),
    ] {
        sqlx::query("UPDATE orders SET created_at = $2::timestamptz WHERE id = $1::uuid")
            .bind(id)
            .bind(at)
            .execute(&app.db)
            .await
            .unwrap();
    }
    let outside = order_from(&app, &soap, Some(json!({ "fbclid": "c" }))).await;
    sqlx::query("UPDATE orders SET created_at = '2026-10-31 17:59:00+00' WHERE id = $1::uuid")
        .bind(&outside)
        .execute(&app.db)
        .await
        .unwrap();
    add_ad_expense(&app, &soap.admin, "2026-11-01", 10_000).await;
    add_ad_expense(&app, &soap.admin, "2026-10-31", 77_700).await;

    let got = report(&app, &soap.admin, "?from=2026-11-01&to=2026-11-30").await;

    assert_eq!(
        (&got["from"], &got["to"], &got["days"]),
        (&json!("2026-11-01"), &json!("2026-11-30"), &json!(30))
    );
    assert_eq!(got["total"], 2);
    assert_eq!(got["ads"]["spend_paisa"], 10_000);

    let owner = &soap.admin;
    for bad in [
        "?from=2026-11-30&to=2026-11-01",
        "?from=2026-13-01&to=2026-11-30",
        "?from=2024-01-01&to=2026-11-30",
        "?from=2026-11-01",
    ] {
        let refused = app.get(&format!("/admin/ads{bad}"), Some(owner)).await;
        assert_eq!(refused.status, 400, "{bad}: {}", refused.body);
        assert!(!refused.message().is_empty());
    }
}

/// What the stand-in for Meta was asked: (address with its query, authorization header).
type Asked = Arc<Mutex<Vec<(String, String)>>>;

#[derive(Clone)]
struct Stub {
    asked: Asked,
    base: String,
    /// `None`: answer normally; `Some(status)`: refuse with Meta's error body.
    refuse: Option<u16>,
    slow: bool,
    /// `bad_spend`: a spend that cannot be read; `elsewhere`: the next page is on another host.
    odd: &'static str,
}

fn remember(stub: &Stub, path: &str, query: Option<String>, headers: &HeaderMap) {
    let auth = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    stub.asked
        .lock()
        .unwrap()
        .push((format!("{path}?{}", query.unwrap_or_default()), auth));
}

async fn account(
    State(stub): State<Stub>,
    RawQuery(q): RawQuery,
    headers: HeaderMap,
) -> impl IntoResponse {
    remember(&stub, "/act_123", q, &headers);
    if stub.slow {
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
    if let Some(status) = stub.refuse {
        return (
            StatusCode::from_u16(status).unwrap(),
            Json(json!({ "error": { "message": "Invalid OAuth access token", "code": 190 } })),
        );
    }
    (
        StatusCode::OK,
        Json(
            json!({ "name": "Sample Shop ads", "currency": "USD", "account_status": 1, "id": "act_123" }),
        ),
    )
}

async fn insights(
    State(stub): State<Stub>,
    RawQuery(q): RawQuery,
    headers: HeaderMap,
) -> Json<Value> {
    let second = q.as_deref().unwrap_or_default().contains("after=page2");
    remember(&stub, "/act_123/insights", q, &headers);
    if stub.odd == "bad_spend" {
        return Json(json!({ "data": [{ "campaign_name": "Odd", "spend": "1,000.00" }] }));
    }
    let next = if stub.odd == "elsewhere" {
        "http://127.0.0.1:9/v25.0/act_123/insights?after=page2".to_owned()
    } else {
        format!("{}/act_123/insights?after=page2", stub.base)
    };
    if second {
        return Json(json!({ "data": [
            { "campaign_name": "Winter", "spend": "5.50", "impressions": "400", "clicks": "8", "reach": "300" }
        ] }));
    }
    Json(json!({
        "data": [
            { "campaign_name": " Eid Sale ", "spend": "10.00", "impressions": "1000", "clicks": "20", "reach": "900",
              "actions": [{ "action_type": "purchase", "value": "1" }, { "action_type": "omni_purchase", "value": "3" }] }
        ],
        "paging": { "next": next }
    }))
}

/// Starts the stand-in on a free port and gives back its base address and what it was asked.
async fn meta_stub(refuse: Option<u16>, slow: bool) -> (String, Asked) {
    odd_stub(refuse, slow, "").await
}

async fn odd_stub(refuse: Option<u16>, slow: bool, odd: &'static str) -> (String, Asked) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}/v25.0", listener.local_addr().unwrap());
    let asked: Asked = Arc::default();
    let stub = Stub {
        asked: Arc::clone(&asked),
        base: base.clone(),
        refuse,
        slow,
        odd,
    };
    let router = axum::Router::new()
        .route("/v25.0/act_123", get(account))
        .route("/v25.0/act_123/insights", get(insights))
        .with_state(stub);
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (base, asked)
}

async fn connected_app(db: PgPool, base: String, timeout: Duration) -> App {
    let meta = Meta::real(&base, "test-token", "act_123", timeout).unwrap();
    app_with(db, |settings| settings.meta = Arc::new(meta)).await
}

#[sqlx::test]
async fn metas_spend_per_campaign_is_joined_to_the_real_orders(db: PgPool) {
    let (base, asked) = meta_stub(None, false).await;
    let app = connected_app(db, base, Duration::from_secs(5)).await;
    let soap = app.on_sale("Soap", 100_000, None).await;
    order_from(
        &app,
        &soap,
        Some(json!({ "fbclid": "x", "utm_campaign": "eid sale" })),
    )
    .await;
    order_from(
        &app,
        &soap,
        Some(json!({ "gclid": "y", "utm_campaign": "Winter" })),
    )
    .await;
    let day = today(&app).await;
    add_ad_expense(&app, &soap.admin, &day, 99_900).await;

    // a dollar account without the owner's rate: Meta's own figures, no taka
    let got = report(&app, &soap.admin, "").await;
    let meta = &got["meta"];
    assert_eq!(meta["connected"], true, "{meta}");
    assert_eq!(meta["error"], Value::Null);
    assert_eq!(
        (&meta["account_name"], &meta["currency"]),
        (&json!("Sample Shop ads"), &json!("USD"))
    );
    assert_eq!(meta["needs_rate"], true);
    assert_eq!(meta["spend_paisa"], Value::Null);
    assert_eq!(meta["spend_hundredths"], 1_550);
    assert_eq!(
        (&meta["clicks"], &meta["impressions"], &meta["purchases"]),
        (&json!(28), &json!(1_400), &json!(3))
    );
    assert_eq!(meta["cut_off"], false);
    // without a rate the expenses still give the spend
    assert_eq!(got["ads"]["spend_from"], "expenses");
    assert_eq!(got["ads"]["spend_paisa"], 99_900);

    let rate = app
        .post(
            "/admin/ads/rate",
            Some(&soap.admin),
            json!({ "rate_paisa": 12_250 }),
        )
        .await;
    assert_eq!(rate.status, 200, "{}", rate.body);
    let got = report(&app, &soap.admin, "").await;
    let meta = &got["meta"];
    assert_eq!(meta["needs_rate"], false);
    assert_eq!(meta["rate_paisa"], 12_250);
    // $15.50 at ৳122.50
    assert_eq!(meta["spend_paisa"], 189_875);
    let eid = row(&meta["campaigns"], "campaign", "Eid Sale");
    assert_eq!(
        (&eid["spend_paisa"], &eid["clicks"], &eid["purchases"]),
        (&json!(122_500), &json!(20), &json!(3))
    );
    assert_eq!(
        (&eid["real"]["kept"], &eid["real"]["sales_paisa"]),
        (&json!(1), &json!(106_000))
    );
    // ৳1,060 of sales for ৳1,225: 0.9 times
    assert_eq!(eid["return_tenths"], 9);
    // only orders from Facebook are matched to Meta's campaigns
    let winter = row(&meta["campaigns"], "campaign", "Winter");
    assert_eq!(winter["real"], Value::Null);
    assert_eq!(winter["return_tenths"], Value::Null);
    // Meta's sales against Meta's spend: facebook orders only
    assert_eq!(meta["return_tenths"], 6);
    // one figure for the spend: Meta's, now that it is in taka
    assert_eq!(got["ads"]["spend_from"], "meta");
    assert_eq!(got["ads"]["spend_paisa"], 189_875);
    assert_eq!(got["ads"]["expenses_paisa"], 99_900);

    let asked = asked.lock().unwrap().clone();
    assert!(!asked.is_empty());
    for (address, auth) in &asked {
        assert_eq!(auth, "Bearer test-token");
        assert!(!address.contains("test-token"), "{address}");
    }
    let first = asked
        .iter()
        .find(|(a, _)| a.starts_with("/act_123/insights"))
        .unwrap();
    assert!(first.0.contains("level=campaign"), "{}", first.0);
    assert!(first.0.contains("time_range="), "{}", first.0);
    // the second page was read too
    assert!(asked.iter().any(|(a, _)| a.contains("after=page2")));
}

#[sqlx::test]
async fn metas_refusal_is_shown_in_its_own_words(db: PgPool) {
    let (base, _) = meta_stub(Some(400), false).await;
    let app = connected_app(db, base, Duration::from_secs(5)).await;
    let admin = app.signed_in("owner@example.test", "owner").await;

    let got = report(&app, &admin, "").await;

    assert_eq!(got["meta"]["connected"], true);
    assert_eq!(got["meta"]["error"], "Invalid OAuth access token");
    assert_eq!(got["ads"]["spend_from"], "expenses");
}

#[sqlx::test]
async fn a_spend_that_cannot_be_read_is_not_taken_as_nothing(db: PgPool) {
    let (base, _) = odd_stub(None, false, "bad_spend").await;
    let app = connected_app(db, base, Duration::from_secs(5)).await;
    let admin = app.signed_in("owner@example.test", "owner").await;

    let got = report(&app, &admin, "").await;

    assert_eq!(
        got["meta"]["error"],
        "Meta sent a spend this shop could not read"
    );
    assert_eq!(got["ads"]["spend_from"], "expenses");
}

#[sqlx::test]
async fn the_token_is_never_sent_to_another_host(db: PgPool) {
    let (base, asked) = odd_stub(None, false, "elsewhere").await;
    let app = connected_app(db, base, Duration::from_secs(5)).await;
    let admin = app.signed_in("owner@example.test", "owner").await;

    let got = report(&app, &admin, "").await;

    // the first page is shown, and the screen says more were not read
    assert_eq!(got["meta"]["error"], Value::Null, "{}", got["meta"]);
    assert_eq!(got["meta"]["cut_off"], true);
    assert_eq!(got["meta"]["campaigns"].as_array().unwrap().len(), 1);
    assert!(
        !asked
            .lock()
            .unwrap()
            .iter()
            .any(|(a, _)| a.contains("after=page2"))
    );
}

#[sqlx::test]
async fn a_meta_that_does_not_answer_in_time_is_given_up(db: PgPool) {
    let (base, _) = meta_stub(None, true).await;
    let app = connected_app(db, base, Duration::from_millis(300)).await;
    let admin = app.signed_in("owner@example.test", "owner").await;

    let started = std::time::Instant::now();
    let got = report(&app, &admin, "").await;

    assert!(started.elapsed() < Duration::from_secs(3));
    assert_eq!(got["meta"]["error"], "Could not reach Meta");
}

#[sqlx::test]
async fn the_rate_is_saved_with_history_and_only_by_the_owner(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("till@example.test", "cashier").await;

    for _ in 0..2 {
        let saved = app
            .post(
                "/admin/ads/rate",
                Some(&owner),
                json!({ "rate_paisa": 12_250 }),
            )
            .await;
        assert_eq!(saved.status, 200, "{}", saved.body);
        assert_eq!(saved.body["rate_paisa"], 12_250);
    }
    let lines: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT title, detail FROM activity WHERE kind = 'ads.rate'")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        lines,
        [(
            "Ad exchange rate".to_owned(),
            Some("none → ৳122.50 a unit".to_owned())
        )],
        "a repeat writes no second line"
    );
    let cleared = app
        .post(
            "/admin/ads/rate",
            Some(&owner),
            json!({ "rate_paisa": null }),
        )
        .await;
    assert_eq!(cleared.body["rate_paisa"], Value::Null);

    for bad in [
        json!({ "rate_paisa": 0 }),
        json!({ "rate_paisa": 1_000_001 }),
        json!({ "rate_paisa": "1" }),
    ] {
        let refused = app.post("/admin/ads/rate", Some(&owner), bad.clone()).await;
        assert_eq!(refused.status, 400, "{bad}");
    }
    for path in ["/admin/ads", "/admin/visits"] {
        let refused = app.get(path, Some(&cashier)).await;
        assert_eq!(refused.status, 403, "{path}");
    }
    let refused = app
        .post(
            "/admin/ads/rate",
            Some(&cashier),
            json!({ "rate_paisa": 1 }),
        )
        .await;
    assert_eq!(refused.status, 403);
}
