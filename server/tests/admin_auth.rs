//! Staff login and permissions (PHASE-1 step 5).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, PASSWORD, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

const NOBODY: &str = "00000000-0000-0000-0000-000000000000";

/// Every address that needs a login, and whether it is the owner's alone.
fn protected() -> Vec<(Method, String, bool)> {
    vec![
        (Method::GET, "/admin/me".to_owned(), false),
        (Method::POST, "/admin/logout".to_owned(), false),
        (Method::POST, "/admin/logout-everywhere".to_owned(), false),
        (Method::GET, "/admin/settings".to_owned(), false),
        (Method::POST, "/admin/settings".to_owned(), true),
        (Method::GET, "/admin/staff".to_owned(), true),
        (Method::POST, "/admin/staff".to_owned(), true),
        (Method::POST, format!("/admin/staff/{NOBODY}"), true),
        (
            Method::POST,
            format!("/admin/staff/{NOBODY}/password"),
            true,
        ),
    ]
}

#[sqlx::test]
async fn the_right_password_signs_in_and_a_wrong_one_does_not(db: PgPool) {
    let app = app(db).await;
    app.staff("owner@example.test", "owner").await;

    let wrong = app.login("owner@example.test", "something else").await;
    let nobody = app.login("nobody@example.test", PASSWORD).await;
    let right = app.login("  Owner@Example.test ", PASSWORD).await;

    assert_eq!(wrong.status, 401);
    assert_eq!(wrong.message(), "Wrong email or password");
    // the same words: an answer must not say which addresses have an account
    assert_eq!(
        (nobody.status, nobody.message()),
        (401, "Wrong email or password")
    );
    assert_eq!(right.status, 200, "{}", right.body);
    assert_eq!(right.body["staff"]["role"], "owner");
    assert_eq!(right.headers["cache-control"], "no-store");

    let me = app.get("/admin/me", right.body["token"].as_str()).await;
    assert_eq!(me.status, 200);
    assert_eq!(me.body["staff"]["email"], "owner@example.test");
    assert_eq!(me.body["staff"].get("password_hash"), None);
}

#[sqlx::test]
async fn the_database_never_holds_the_token_itself(db: PgPool) {
    let app = app(db).await;
    let token = app.signed_in("owner@example.test", "owner").await;

    let stored: Vec<Vec<u8>> = sqlx::query_scalar("SELECT token_hash FROM sessions")
        .fetch_all(&app.db)
        .await
        .unwrap();

    assert!(token.len() >= 64, "a short token can be guessed");
    assert_eq!(stored.len(), 1);
    assert_eq!(stored[0].len(), 32);
    assert!(!token.as_bytes().windows(32).any(|part| part == stored[0]));
}

#[sqlx::test]
async fn without_a_login_every_admin_address_is_refused(db: PgPool) {
    let app = app(db).await;

    for (method, path, _) in protected() {
        for token in [None, Some("made-up-token")] {
            let refused = app
                .send(method.clone(), &path, token, Some(json!({})))
                .await;
            assert_eq!(refused.status, 401, "{method} {path} with {token:?}");
            assert_eq!(refused.message(), "Please sign in");
        }
    }
}

#[sqlx::test]
async fn a_cashier_gets_403_on_everything_that_is_the_owners(db: PgPool) {
    let app = app(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    for (method, path, owner_only) in protected() {
        if owner_only {
            let refused = app
                .send(method.clone(), &path, Some(&cashier), Some(json!({})))
                .await;
            assert_eq!(refused.status, 403, "{method} {path}");
            assert_eq!(refused.message(), "Only the owner can do this");
        }
    }
    assert_eq!(app.get("/admin/me", Some(&cashier)).await.status, 200);
}

#[sqlx::test]
async fn signing_out_an_old_session_or_a_removed_login_ends_access(db: PgPool) {
    let app = app(db).await;
    let signed_out = app.signed_in("a@example.test", "owner").await;
    let expired = app.signed_in("b@example.test", "owner").await;
    let removed = app.signed_in("c@example.test", "owner").await;

    let logout = app
        .post("/admin/logout", Some(&signed_out), json!({}))
        .await;
    assert_eq!(logout.status, 204);
    sqlx::query(
        "UPDATE sessions SET expires_at = now() - interval '1 second'
         WHERE user_id = (SELECT id FROM staff_users WHERE email = 'b@example.test')",
    )
    .execute(&app.db)
    .await
    .unwrap();
    sqlx::query("UPDATE staff_users SET disabled_at = now() WHERE email = 'c@example.test'")
        .execute(&app.db)
        .await
        .unwrap();

    for token in [signed_out, expired, removed] {
        assert_eq!(app.get("/admin/me", Some(&token)).await.status, 401);
    }
    assert_eq!(app.login("c@example.test", PASSWORD).await.status, 401);
}

#[sqlx::test]
async fn too_many_wrong_passwords_lock_that_account_for_a_while(db: PgPool) {
    let app = app(db).await;
    app.staff("owner@example.test", "owner").await;
    app.staff("other@example.test", "owner").await;

    for attempt in 1..=8_u32 {
        let wrong = app.login("owner@example.test", "wrong").await;
        assert_eq!(wrong.status, 401, "attempt {attempt}");
    }
    // now even the right password waits
    let locked = app.login("OWNER@example.test", PASSWORD).await;

    assert_eq!(locked.status, 429);
    assert_eq!(
        locked.message(),
        "Too many attempts. Please wait a few minutes."
    );
    assert_eq!(app.login("other@example.test", PASSWORD).await.status, 200);
}

#[sqlx::test]
async fn many_guesses_at_the_same_moment_get_no_more_tries(db: PgPool) {
    let app = std::sync::Arc::new(app(db).await);
    app.staff("owner@example.test", "owner").await;

    let guesses: Vec<_> = (0..25_u32)
        .map(|_| {
            let app = app.clone();
            tokio::spawn(async move { app.login("owner@example.test", "wrong").await.status })
        })
        .collect();
    let mut checked = 0_u32;
    for guess in guesses {
        if guess.await.unwrap() == 401 {
            checked += 1;
        }
    }

    assert_eq!(checked, 8);
}

#[sqlx::test]
async fn one_address_cannot_try_account_after_account(db: PgPool) {
    let app = app(db).await;

    let mut statuses = Vec::new();
    for number in 0..31_u32 {
        let answer = app
            .login(&format!("guess{number}@example.test"), "wrong")
            .await;
        statuses.push(answer.status);
    }

    assert_eq!(statuses.iter().filter(|s| **s == 401).count(), 30);
    assert_eq!(statuses.last(), Some(&429));
}

#[sqlx::test]
async fn the_owner_adds_a_cashier_and_the_given_password_works(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;

    let added = app
        .post(
            "/admin/staff",
            Some(&owner),
            json!({ "name": " Till person ", "email": "Till@Example.test" }),
        )
        .await;

    assert_eq!(added.status, 200, "{}", added.body);
    assert_eq!(added.headers["cache-control"], "no-store");
    assert_eq!(added.body["staff"]["email"], "till@example.test");
    assert_eq!(added.body["staff"]["name"], "Till person");
    // the least access unless more is asked for
    assert_eq!(added.body["staff"]["role"], "cashier");
    let password = added.body["password"].as_str().unwrap();
    assert_eq!(password.len(), 10);
    assert_eq!(app.login("till@example.test", password).await.status, 200);

    let list = app.get("/admin/staff", Some(&owner)).await;
    let emails: Vec<&str> = list.body["staff"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|s| s["email"].as_str())
        .collect();
    assert_eq!(emails, ["owner@example.test", "till@example.test"]);

    let again = app
        .post(
            "/admin/staff",
            Some(&owner),
            json!({ "name": "Again", "email": "till@example.test", "role": "owner" }),
        )
        .await;
    assert_eq!(again.status, 422);
    assert_eq!(
        again.message(),
        "This e-mail already signs in here. Use another e-mail."
    );
}

#[sqlx::test]
async fn bad_input_is_refused_with_a_message(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;

    for body in [
        json!({ "name": "", "email": "x@example.test" }),
        json!({ "name": "x".repeat(61), "email": "x@example.test" }),
        json!({ "name": "x", "email": "not an address" }),
        json!({ "name": "x", "email": "x@example.test", "role": "admin" }),
        json!({ "email": "x@example.test" }),
    ] {
        let refused = app.post("/admin/staff", Some(&owner), body.clone()).await;
        assert_eq!(refused.status, 400, "{body}");
        assert_eq!(refused.body["type"], "invalid_data", "{body}");
        assert!(!refused.message().is_empty(), "{body}");
    }

    // not even JSON
    let broken = answer(
        app.raw(Method::POST, "/admin/login")
            .header("content-type", "application/json")
            .body("{"),
    )
    .await;
    assert_eq!(broken.status, 400);
    assert_eq!(broken.body["type"], "invalid_data");

    let unknown = app
        .post(
            &format!("/admin/staff/{NOBODY}"),
            Some(&owner),
            json!({ "role": "owner" }),
        )
        .await;
    assert_eq!((unknown.status, unknown.message()), (404, "No such login"));
    let not_an_id = app
        .post("/admin/staff/abc", Some(&owner), json!({ "role": "owner" }))
        .await;
    assert_eq!(
        (not_an_id.status, not_an_id.message()),
        (404, "No such login")
    );
}

#[sqlx::test]
async fn nobody_can_lock_themselves_out(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let me = app.get("/admin/me", Some(&owner)).await.body["staff"]["id"]
        .as_str()
        .unwrap()
        .to_owned();

    for (path, body, message) in [
        (
            format!("/admin/staff/{me}"),
            json!({ "role": "cashier" }),
            "You cannot take the owner role away from your own login",
        ),
        (
            format!("/admin/staff/{me}"),
            json!({ "disabled": true }),
            "You cannot remove your own login",
        ),
        (
            format!("/admin/staff/{me}/password"),
            json!({}),
            "You cannot set your own password here. Another owner can give you a new one.",
        ),
    ] {
        let refused = app.post(&path, Some(&owner), body).await;
        assert_eq!((refused.status, refused.message()), (400, message));
    }
    assert_eq!(app.get("/admin/staff", Some(&owner)).await.status, 200);
}

#[sqlx::test]
async fn a_new_password_or_removal_ends_the_persons_sessions(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let till = app.signed_in("till@example.test", "cashier").await;
    let id = app.get("/admin/me", Some(&till)).await.body["staff"]["id"]
        .as_str()
        .unwrap()
        .to_owned();

    let reset = app
        .post(
            &format!("/admin/staff/{id}/password"),
            Some(&owner),
            json!({}),
        )
        .await;

    assert_eq!(reset.status, 200, "{}", reset.body);
    assert_eq!(reset.headers["cache-control"], "no-store");
    assert_eq!(app.get("/admin/me", Some(&till)).await.status, 401);
    assert_eq!(app.login("till@example.test", PASSWORD).await.status, 401);
    let password = reset.body["password"].as_str().unwrap().to_owned();
    let again = app.login("till@example.test", &password).await;
    assert_eq!(again.status, 200);
    let till = again.body["token"].as_str().unwrap().to_owned();

    let removed = app
        .post(
            &format!("/admin/staff/{id}"),
            Some(&owner),
            json!({ "disabled": true }),
        )
        .await;

    assert_eq!(removed.status, 200);
    assert_eq!(removed.body["staff"]["disabled"], true);
    assert_eq!(app.get("/admin/me", Some(&till)).await.status, 401);
    // brought back: may sign in again, the old session stays ended
    let back = app
        .post(
            &format!("/admin/staff/{id}"),
            Some(&owner),
            json!({ "disabled": false }),
        )
        .await;
    assert_eq!(back.status, 200);
    assert_eq!(app.get("/admin/me", Some(&till)).await.status, 401);
    assert_eq!(app.login("till@example.test", &password).await.status, 200);
}

#[sqlx::test]
async fn a_role_change_counts_at_once(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let second = app.signed_in("second@example.test", "owner").await;
    let id = app.get("/admin/me", Some(&second)).await.body["staff"]["id"]
        .as_str()
        .unwrap()
        .to_owned();

    let demoted = app
        .post(
            &format!("/admin/staff/{id}"),
            Some(&owner),
            json!({ "role": "cashier" }),
        )
        .await;

    assert_eq!(demoted.status, 200);
    assert_eq!(app.get("/admin/staff", Some(&second)).await.status, 403);
}

#[sqlx::test]
async fn two_owners_removing_each_other_at_once_leave_one(db: PgPool) {
    let app = app(db).await;
    let first = app.signed_in("first@example.test", "owner").await;
    let second = app.signed_in("second@example.test", "owner").await;
    let id = |answer: Value| answer["staff"]["id"].as_str().unwrap().to_owned();
    let first_id = id(app.get("/admin/me", Some(&first)).await.body);
    let second_id = id(app.get("/admin/me", Some(&second)).await.body);
    let remove = |app: &App, target: &str, by: &str| {
        let request = app
            .raw(Method::POST, &format!("/admin/staff/{target}"))
            .header("authorization", format!("Bearer {by}"))
            .json(&json!({ "disabled": true }));
        answer(request)
    };

    let (a, b) = tokio::join!(
        remove(&app, &second_id, &first),
        remove(&app, &first_id, &second)
    );

    let statuses = [a.status, b.status];
    assert_eq!(
        statuses.iter().filter(|s| **s == 200).count(),
        1,
        "{statuses:?}"
    );
    let active: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM staff_users WHERE role = 'owner' AND disabled_at IS NULL",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(active, 1);
}

#[tokio::test]
async fn a_login_while_the_database_is_down_says_so_without_details() {
    // nothing listens on port 1
    let db = geekcommerce::db::pool("postgres://shop@127.0.0.1:1/shop").unwrap();
    let app = app(db).await;

    let failed = app.login("owner@example.test", PASSWORD).await;

    assert_eq!(failed.status, 500);
    assert_eq!(failed.body["type"], "unknown_error");
    assert_eq!(failed.message(), "An unknown error occurred.");
}
