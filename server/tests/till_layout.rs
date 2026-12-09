//! Which screen the till shows: the owner chooses it for the shop, every till reads it. Nothing here moves money
//! or stock.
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

async fn read(app: &App, token: &str, path: &str) -> Value {
    let answer = app.get(path, Some(token)).await;
    assert_eq!(answer.status, 200, "{path}: {}", answer.body);
    answer.body
}

#[sqlx::test]
async fn the_owner_chooses_the_tills_screen_and_the_cashiers_till_reads_it(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let cashier = app.signed_in("till@example.test", "cashier").await;

    // a shop that never chose has the picture tiles
    assert_eq!(
        read(&app, &cashier, "/admin/counter").await["till_layout"],
        "tiles"
    );
    assert_eq!(
        read(&app, &owner, "/admin/shop-rules").await["till_layout"],
        "tiles"
    );

    for chosen in ["list", "one_screen", "tiles", "one_screen"] {
        let saved = app
            .post(
                "/admin/shop-rules",
                Some(&owner),
                json!({ "till_layout": chosen }),
            )
            .await;
        assert_eq!(saved.status, 200, "{}", saved.body);
        assert_eq!(saved.body["till_layout"], chosen);
        assert_eq!(
            read(&app, &cashier, "/admin/counter").await["till_layout"],
            chosen
        );
    }

    // saving the other rules without naming a screen keeps the one chosen
    let other = app
        .post(
            "/admin/shop-rules",
            Some(&owner),
            json!({ "cashier_discount_max": 10 }),
        )
        .await;
    assert_eq!(other.body["till_layout"], "one_screen", "{}", other.body);
    assert_eq!(other.body["cashier_discount_max"], 10);

    // a word that is no screen is refused, and nothing changes
    let wrong = app
        .post(
            "/admin/shop-rules",
            Some(&owner),
            json!({ "till_layout": "grid", "cashier_discount_max": 50 }),
        )
        .await;
    assert_eq!(wrong.status, 400, "{}", wrong.body);
    let now = read(&app, &owner, "/admin/shop-rules").await;
    assert_eq!(now["till_layout"], "one_screen");
    assert_eq!(now["cashier_discount_max"], 10);

    let refused = app
        .post(
            "/admin/shop-rules",
            Some(&cashier),
            json!({ "till_layout": "tiles" }),
        )
        .await;
    assert_eq!(refused.status, 403);

    // something odd left in the database never leaves a till without a screen
    sqlx::query(
        "UPDATE settings SET value = to_jsonb('holograms'::text) WHERE key = 'rules.till_layout'",
    )
    .execute(&app.db)
    .await
    .unwrap();
    assert_eq!(
        read(&app, &cashier, "/admin/counter").await["till_layout"],
        "tiles"
    );
}
