//! The language of the admin screens (spec/08 §1.7): one for the whole shop, English until the owner picks Bangla.
//! Everyone signed in reads it, so the till follows too; only the owner changes it, and the change is in History.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app};
use serde_json::{Value, json};
use sqlx::PgPool;

async fn language(app: &App, token: &str) -> Value {
    let answer = app.get("/admin/language", Some(token)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

async fn history(app: &App, owner: &str) -> Vec<(String, String)> {
    let answer = app
        .get("/admin/history?area=settings&q=language", Some(owner))
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|line| {
            (
                line["title"].as_str().unwrap().to_owned(),
                line["detail"].as_str().unwrap_or_default().to_owned(),
            )
        })
        .collect()
}

#[sqlx::test]
async fn the_screens_are_in_english_until_the_owner_picks_bangla(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    assert_eq!(language(&app, &cashier).await, json!({ "language": "en" }));
    assert_eq!(app.get("/admin/language", None).await.status, 401);

    let set = app
        .post("/admin/language", Some(&owner), json!({ "language": "bn" }))
        .await;
    assert_eq!(set.status, 200, "{}", set.body);
    assert_eq!(set.body, json!({ "language": "bn" }));
    // every member of staff follows the shop's choice
    assert_eq!(language(&app, &cashier).await["language"], "bn");
    assert_eq!(language(&app, &owner).await["language"], "bn");

    // the same choice again is not a change: one line in History
    let again = app
        .post("/admin/language", Some(&owner), json!({ "language": "bn" }))
        .await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(
        history(&app, &owner).await,
        [(
            "Language of the admin screens changed".to_owned(),
            "English → Bangla".to_owned()
        )]
    );

    let back = app
        .post("/admin/language", Some(&owner), json!({ "language": "en" }))
        .await;
    assert_eq!(back.status, 200, "{}", back.body);
    assert_eq!(language(&app, &cashier).await["language"], "en");
    assert_eq!(history(&app, &owner).await.len(), 2);
}

#[sqlx::test]
async fn only_the_owner_changes_it_and_only_to_a_known_language(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    let refused = app
        .post(
            "/admin/language",
            Some(&cashier),
            json!({ "language": "bn" }),
        )
        .await;
    assert_eq!(refused.status, 403, "{}", refused.body);
    assert_eq!(
        app.post("/admin/language", None, json!({ "language": "bn" }))
            .await
            .status,
        401
    );
    for wrong in [
        json!({ "language": "fr" }),
        json!({ "language": "" }),
        json!({ "language": 1 }),
        json!({}),
    ] {
        let answer = app
            .post("/admin/language", Some(&owner), wrong.clone())
            .await;
        assert_eq!(answer.status, 400, "{wrong}: {}", answer.body);
    }
    assert_eq!(language(&app, &owner).await["language"], "en");
    assert!(history(&app, &owner).await.is_empty());
}

#[sqlx::test]
async fn two_owners_switching_at_once_leave_one_language_and_matching_history(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let body = json!({ "language": "bn" });
    let (one, two) = tokio::join!(
        app.post("/admin/language", Some(&owner), body.clone()),
        app.post("/admin/language", Some(&owner), body.clone()),
    );
    assert_eq!(one.status, 200, "{}", one.body);
    assert_eq!(two.status, 200, "{}", two.body);
    assert_eq!(language(&app, &owner).await["language"], "bn");
    // the row is locked while it changes: the second sees Bangla already and writes no line
    assert_eq!(history(&app, &owner).await.len(), 1);
}
