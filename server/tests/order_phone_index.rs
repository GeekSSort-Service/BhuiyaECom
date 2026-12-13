//! Looking an order up by mobile number must not read every order in the shop. Two screens do it: the order desk filtered
//! by a phone, and the "earlier orders" figures beside each order. Each test gets its own fresh database with the
//! migrations applied (`sqlx::test`; DATABASE_URL must be allowed to create databases).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use sqlx::PgPool;

/// The plan the database picks for this `EXPLAIN` when reading the whole table is made as costly as it can be.
async fn plan(pool: &PgPool, explain: &'static str) -> String {
    let mut connection = pool.acquire().await.unwrap();
    sqlx::query("SET enable_seqscan = off")
        .execute(&mut *connection)
        .await
        .unwrap();
    let lines: Vec<String> = sqlx::query_scalar(explain)
        .fetch_all(&mut *connection)
        .await
        .unwrap();
    lines.join("\n")
}

/// Whether an index is searched for the phone (`Index Cond`), as against every row it returns being checked for the
/// phone afterwards (`Filter`): the second still reads the whole table, just in another order.
fn searches_by_phone(plan: &str) -> bool {
    plan.lines()
        .any(|line| line.contains("Index Cond") && line.contains("phone"))
}

#[sqlx::test]
async fn an_order_filtered_by_phone_uses_an_index(pool: PgPool) {
    let plan = plan(
        &pool,
        "EXPLAIN SELECT o.id FROM orders o WHERE o.phone = '+67571234567' ORDER BY o.number DESC LIMIT 20",
    )
    .await;
    assert!(
        searches_by_phone(&plan),
        "the phone filter reads every order:\n{plan}"
    );
}

#[sqlx::test]
async fn earlier_orders_of_the_same_phone_use_an_index(pool: PgPool) {
    // the shape of `db::order::earlier`: each order against the earlier orders of its mobile number
    let plan = plan(
        &pool,
        "EXPLAIN SELECT o.id, count(*) FROM orders o JOIN orders p ON p.phone = o.phone AND p.number < o.number
         WHERE o.id = ANY (ARRAY['00000000-0000-0000-0000-000000000001'::uuid]) GROUP BY o.id",
    )
    .await;
    assert!(
        searches_by_phone(&plan),
        "the earlier orders of a phone read every order:\n{plan}"
    );
}
