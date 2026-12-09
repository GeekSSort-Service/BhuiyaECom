//! The connections the program serves with give up a statement that runs too long; the ones used to migrate do not,
//! because an index on a big table can legitimately take minutes (RULES.md section 4).

use geekcommerce::db;
use sqlx::PgPool;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};

async fn setting(pool: &PgPool, name: &str) -> String {
    sqlx::query_scalar::<_, String>("SELECT current_setting($1)")
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[sqlx::test]
async fn the_serving_pool_stops_a_statement_after_fifteen_seconds(
    _: PgPoolOptions,
    options: PgConnectOptions,
) {
    let pool = db::serving_pool_with(options);
    assert_eq!(setting(&pool, "statement_timeout").await, "15s");
}

#[sqlx::test]
async fn the_serving_pool_ends_a_transaction_left_idle_for_a_minute(
    _: PgPoolOptions,
    options: PgConnectOptions,
) {
    let pool = db::serving_pool_with(options);
    assert_eq!(
        setting(&pool, "idle_in_transaction_session_timeout").await,
        "1min"
    );
}

#[sqlx::test]
async fn the_serving_pool_really_cancels_a_statement_that_runs_too_long(
    _: PgPoolOptions,
    options: PgConnectOptions,
) {
    let pool = db::serving_pool_with(options);
    // a 20 second sleep must be cancelled at 15 seconds, with PostgreSQL's own "statement timeout" error
    let started = std::time::Instant::now();
    let error = sqlx::query("SELECT pg_sleep(20)")
        .execute(&pool)
        .await
        .unwrap_err();
    assert!(error.to_string().contains("statement timeout"), "{error}");
    assert!(started.elapsed().as_secs() < 18);
}

#[sqlx::test]
async fn the_migrating_pool_has_no_statement_limit(_: PgPoolOptions, options: PgConnectOptions) {
    // `pool()` takes an address; the options of the test database give the same connection
    let pool = db::pool_with(options);
    assert_eq!(setting(&pool, "statement_timeout").await, "0");
}
