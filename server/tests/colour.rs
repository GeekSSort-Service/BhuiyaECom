//! The admin's colour: one for the whole shop, violet until the owner picks another (Settings → Appearance). Everyone
//! signed in reads it, so the till wears it too; only the owner changes it, and the change is in History.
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

async fn colour(app: &App, token: &str) -> Value {
    let answer = app.get("/admin/colour", Some(token)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

#[sqlx::test]
async fn the_admin_is_violet_until_the_owner_picks_a_colour(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    assert_eq!(colour(&app, &cashier).await, json!({ "colour": "#5442e0" }));
    assert_eq!(app.get("/admin/colour", None).await.status, 401);

    let set = app
        .post(
            "/admin/colour",
            Some(&owner),
            json!({ "colour": "#0F766E" }),
        )
        .await;
    assert_eq!(set.status, 200, "{}", set.body);
    assert_eq!(set.body, json!({ "colour": "#0f766e" }));
    assert_eq!(colour(&app, &cashier).await["colour"], "#0f766e");

    // the same colour again is not a change: one line in History
    app.post(
        "/admin/colour",
        Some(&owner),
        json!({ "colour": "#0f766e" }),
    )
    .await;
    let history = app
        .get("/admin/history?area=settings&q=colour", Some(&owner))
        .await;
    let lines = history.body["items"].as_array().unwrap();
    assert_eq!(lines.len(), 1, "{}", history.body);
    assert_eq!(lines[0]["detail"], "#5442e0 → #0f766e");
}

#[sqlx::test]
async fn only_a_colour_written_as_six_hex_digits_is_kept_and_only_by_the_owner(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    for wrong in ["red", "#12345", "#1234567", "0f766e", "#gggggg", ""] {
        let refused = app
            .post("/admin/colour", Some(&owner), json!({ "colour": wrong }))
            .await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
        assert_eq!(
            refused.body["fields"][0]["field"], "colour",
            "{}",
            refused.body
        );
    }
    let cashier_try = app
        .post(
            "/admin/colour",
            Some(&cashier),
            json!({ "colour": "#000000" }),
        )
        .await;
    assert_eq!(cashier_try.status, 403, "{}", cashier_try.body);
    assert_eq!(colour(&app, &owner).await["colour"], "#5442e0");
}
