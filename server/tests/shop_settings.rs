//! The Settings screen's server side: the shop's name and fixed facts, when a sign-in runs out, and signing out on
//! every device.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, PASSWORD, app, app_with};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

async fn settings(app: &App, token: &str) -> Value {
    let answer = app.get("/admin/settings", Some(token)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

#[sqlx::test]
async fn every_member_of_staff_reads_the_shop_and_only_the_owner_names_it(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    let fresh = settings(&app, &cashier).await;
    // the name, the 18 details (all unset) and four fixed facts
    assert_eq!(fresh.as_object().unwrap().len(), 23, "{fresh}");
    for unset in [
        "shop_name",
        "phone",
        "address",
        "email",
        "whatsapp",
        "facebook",
    ] {
        assert_eq!(fresh[unset], Value::Null, "{unset}");
    }
    assert_eq!(fresh["currency"], "PGK");
    assert_eq!(fresh["time_zone"], "Pacific/Port_Moresby");
    assert_eq!(fresh["payments"], json!(["cash_on_delivery"]));
    assert_eq!(fresh["website_open"], true);
    assert_eq!(app.get("/admin/settings", None).await.status, 401);

    let named = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({ "shop_name": "  Sample Corner " }),
        )
        .await;
    assert_eq!(named.status, 200, "{}", named.body);
    assert_eq!(named.body["shop_name"], "Sample Corner");
    assert_eq!(settings(&app, &cashier).await["shop_name"], "Sample Corner");

    let refused = app
        .post(
            "/admin/settings",
            Some(&cashier),
            json!({ "shop_name": "Mine" }),
        )
        .await;
    assert_eq!(refused.status, 403);
    for wrong in [
        json!({ "shop_name": "" }),
        json!({ "shop_name": "   " }),
        json!({ "shop_name": "x".repeat(61) }),
        json!({}),
    ] {
        let answer = app
            .post("/admin/settings", Some(&owner), wrong.clone())
            .await;
        assert_eq!(answer.status, 400, "{wrong}: {}", answer.body);
    }

    // the same name again is not a change
    app.post(
        "/admin/settings",
        Some(&owner),
        json!({ "shop_name": "Sample Corner" }),
    )
    .await;
    let cleared = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({ "shop_name": null }),
        )
        .await;
    assert_eq!(cleared.status, 200, "{}", cleared.body);
    assert_eq!(cleared.body["shop_name"], Value::Null);

    let history = app
        .get("/admin/history?area=settings&q=shop%20name", Some(&owner))
        .await
        .body;
    let details: Vec<&str> = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|line| line["detail"].as_str().unwrap())
        .collect();
    assert_eq!(details, ["Sample Corner → none", "none → Sample Corner"]);
}

#[sqlx::test]
async fn the_website_is_shown_closed_without_its_key(db: PgPool) {
    let app = app_with(db, |settings| settings.publishable_key = None).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    assert_eq!(settings(&app, &owner).await["website_open"], false);
}

#[sqlx::test]
async fn a_sign_in_says_when_it_runs_out(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let me = app.get("/admin/me", Some(&owner)).await;
    assert_eq!(me.status, 200, "{}", me.body);
    let minutes: i64 =
        sqlx::query_scalar("SELECT (extract(epoch FROM ($1::timestamptz - now())) / 60)::bigint")
            .bind(me.body["session_ends_at"].as_str().unwrap())
            .fetch_one(&app.db)
            .await
            .unwrap();
    // ten hours, less the moment the test took
    assert!((595..=600).contains(&minutes), "{minutes}");
}

#[sqlx::test]
async fn signing_out_everywhere_ends_only_ones_own_sessions(db: PgPool) {
    let app = app(db).await;
    let here = app.signed_in("owner@example.test", "owner").await;
    let phone = app.login("owner@example.test", PASSWORD).await.body["token"]
        .as_str()
        .unwrap()
        .to_owned();
    let other = app.signed_in("other@example.test", "owner").await;

    let done = app
        .send(Method::POST, "/admin/logout-everywhere", Some(&here), None)
        .await;
    assert_eq!(done.status, 204, "{}", done.body);

    for gone in [&here, &phone] {
        assert_eq!(app.get("/admin/me", Some(gone)).await.status, 401);
    }
    assert_eq!(app.get("/admin/me", Some(&other)).await.status, 200);
    assert_eq!(
        app.send(Method::POST, "/admin/logout-everywhere", None, None)
            .await
            .status,
        401
    );
}

#[sqlx::test]
async fn the_owner_sets_the_details_printed_on_invoices_and_labels(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;

    let saved = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({ "phone": " 01700-000000 ", "address": "House 1, Road 2, Dhaka", "email": "Shop@Example.TEST" }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(saved.body["phone"], "01700-000000");
    assert_eq!(saved.body["address"], "House 1, Road 2, Dhaka");
    assert_eq!(saved.body["email"], "shop@example.test");
    // what was not sent stays as it was
    assert_eq!(saved.body["shop_name"], Value::Null);
    let named = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({ "shop_name": "Corner" }),
        )
        .await;
    assert_eq!(named.body["phone"], "01700-000000");

    let cleared = app
        .post("/admin/settings", Some(&owner), json!({ "email": null }))
        .await;
    assert_eq!(cleared.body["email"], Value::Null);
    for wrong in [
        json!({ "email": "not an address" }),
        json!({ "phone": "x".repeat(41) }),
        json!({ "address": "x".repeat(301) }),
    ] {
        let refused = app
            .post("/admin/settings", Some(&owner), wrong.clone())
            .await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }
    let lines = app
        .get(
            "/admin/history?area=settings&q=shop%20details",
            Some(&owner),
        )
        .await
        .body;
    assert_eq!(lines["count"], 2);
}

#[sqlx::test]
async fn every_detail_is_cleaned_saved_together_and_shown_to_the_website(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;

    let saved = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({
                "whatsapp": "০১৭১১-০০০০০০",
                "facebook": "facebook.com/sample.shop",
                "map_url": "http://maps.example.test/sample",
                "hours_en": "10 am to  8 pm,\n every day",
                "hours_bn": "সকাল ১০টা থেকে রাত ৮টা",
                "about_en": "A made-up shop for testing."
            }),
        )
        .await;
    assert_eq!(saved.status, 200, "{}", saved.body);
    assert_eq!(saved.body["whatsapp"], "01711-000000");
    assert_eq!(saved.body["facebook"], "https://facebook.com/sample.shop");
    assert_eq!(saved.body["map_url"], "https://maps.example.test/sample");
    assert_eq!(saved.body["hours_en"], "10 am to 8 pm, every day");
    assert_eq!(saved.body["instagram"], Value::Null);

    // one wrong box: nothing is saved, and every wrong box is named
    let refused = app
        .post(
            "/admin/settings",
            Some(&owner),
            json!({ "phone": "01800-000000", "instagram": "javascript:alert(1)", "alt_phone": "call me" }),
        )
        .await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    let message = refused.body["message"].as_str().unwrap();
    assert!(
        message.contains("second phone") && message.contains("Instagram"),
        "{message}"
    );
    assert_eq!(settings(&app, &owner).await["phone"], Value::Null);
    // a box the server does not know is not a change
    let unknown = app
        .post("/admin/settings", Some(&owner), json!({ "fax": "123" }))
        .await;
    assert_eq!(unknown.status, 400);

    // the website reads them all, "" for what is not set
    let website = app.store("/store/kc/shop-details").await;
    assert_eq!(website.status, 200, "{}", website.body);
    let details = website.body["shop_details"].as_object().unwrap();
    assert_eq!(details.len(), 18);
    assert_eq!(details["whatsapp"], "01711-000000");
    assert_eq!(details["hours_bn"], "সকাল ১০টা থেকে রাত ৮টা");
    assert_eq!(details["tiktok"], "");
    assert!(!details.contains_key("shop_name"));

    let lines = app
        .get(
            "/admin/history?area=settings&q=shop%20details",
            Some(&owner),
        )
        .await
        .body;
    assert_eq!(lines["count"], 1);
    assert_eq!(
        lines["items"][0]["detail"],
        "WhatsApp, map link, opening hours, opening hours in Bangla, Facebook, about the shop"
    );
}
