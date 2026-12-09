//! Searching the order desk for words (a name, an address, a product) must not read every order in the shop. The test asks
//! the database how it would run the order list's real filter (`db::order::MATCHING`), with reading the whole table made
//! as costly as it can be, and wants the search to go through the word indexes. Each test gets its own fresh database with
//! the migrations applied (`sqlx::test`; DATABASE_URL must be allowed to create databases).
//!
//! The tables are empty here, and on an empty table the database would rather walk the orders by number and look at each
//! one. So that choice is closed too (plain index scans off, like whole-table reads): what is left is to go through the
//! word indexes, or to read everything anyway.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use geekcommerce::db::order::MATCHING;
use sqlx::{AssertSqlSafe, PgPool};

/// How the database would run the list's filter for these words.
async fn plan(pool: &PgPool, words: &str) -> String {
    let mut connection = pool.acquire().await.unwrap();
    sqlx::raw_sql("SET enable_seqscan = off; SET enable_indexscan = off")
        .execute(&mut *connection)
        .await
        .unwrap();
    // the filter is this crate's own constant; only the words are bound
    let explain = format!("EXPLAIN SELECT o.id {MATCHING} ORDER BY o.number DESC LIMIT 20");
    let lines: Vec<String> = sqlx::query_scalar(AssertSqlSafe(explain))
        .bind(None::<Vec<String>>)
        .bind(None::<i64>)
        .bind(None::<String>)
        .bind(words)
        .bind(None::<bool>)
        .bind("Dhaka")
        .fetch_all(&mut *connection)
        .await
        .unwrap();
    lines.join("\n")
}

#[sqlx::test]
async fn searching_words_goes_through_the_word_indexes(pool: PgPool) {
    let plan = plan(&pool, "zindabazar").await;
    assert!(
        plan.contains("orders_words"),
        "the buyer's name and address are not searched through an index:\n{plan}"
    );
    assert!(
        plan.contains("order_items_words"),
        "the products on an order are not searched through an index:\n{plan}"
    );
}
