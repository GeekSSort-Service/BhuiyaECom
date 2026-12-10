//! The dashboard's daily figures add up every order of the last half year, and the pieces on each. They must do it from the
//! indexes alone, without opening each order and each line one by one. The test asks the database how it would run the
//! real query (`db::dashboard::DAILY`) with every other way of reading closed (whole table, plain index scan, bitmap), so
//! only an index that holds all the figures needed is left. A few thousand orders are put in first and the database is
//! asked to look at them (`VACUUM ANALYZE`, which a running shop does by itself), because on empty tables its choices
//! mean nothing. Each test gets its own fresh database with the migrations applied (`sqlx::test`; DATABASE_URL must
//! be allowed to create databases).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use chrono::NaiveDate;
use geekcommerce::db::dashboard::DAILY;
use sqlx::{AssertSqlSafe, PgPool};

#[sqlx::test]
async fn the_daily_figures_are_read_from_the_indexes_alone(pool: PgPool) {
    sqlx::raw_sql(
        "INSERT INTO products (id, handle, title) VALUES ('00000000-0000-0000-0000-0000000000b1', 'p1', 'Sample product');
         INSERT INTO variants (id, product_id, title, price_paisa)
             VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', 'Small', 45000);
         INSERT INTO carts (id, token_hash, expires_at)
             SELECT ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, sha256(g::text::bytea), now() + interval '7 days'
             FROM generate_series(1, 3000) g;
         INSERT INTO orders (id, idempotency_key, cart_id, first_name, phone, address, district,
                             subtotal_paisa, delivery_paisa, total_paisa, created_at)
             SELECT ('00000000-0000-0000-0002-' || lpad(g::text, 12, '0'))::uuid, gen_random_uuid(),
                    ('00000000-0000-0000-0001-' || lpad(g::text, 12, '0'))::uuid, 'Sample', '+67571234567', 'House 1', 'Dhaka',
                    45000, 6000, 51000, now() - (g * 8 || ' hours')::interval
             FROM generate_series(1, 3000) g;
         INSERT INTO order_items (id, order_id, variant_id, product_id, product_handle, title, variant_title, quantity,
                                  reserved_quantity, unit_price_paisa, position)
             SELECT gen_random_uuid(), o.id, '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1',
                    'p1', 'Sample product', 'Small', 1, 0, 45000, n
             FROM orders o CROSS JOIN generate_series(0, 2) n",
    )
    .execute(&pool)
    .await
    .unwrap();
    for vacuum in ["VACUUM (ANALYZE) orders", "VACUUM (ANALYZE) order_items"] {
        sqlx::query(vacuum).execute(&pool).await.unwrap();
    }

    let mut connection = pool.acquire().await.unwrap();
    sqlx::raw_sql(
        "SET enable_seqscan = off; SET enable_indexscan = off; SET enable_bitmapscan = off",
    )
    .execute(&mut *connection)
    .await
    .unwrap();
    let explain = format!("EXPLAIN {DAILY}");
    let lines: Vec<String> = sqlx::query_scalar(AssertSqlSafe(explain))
        .bind(NaiveDate::from_ymd_opt(2026, 12, 2).unwrap())
        .bind(182_i32)
        .bind(vec![
            "pending",
            "confirmed",
            "booked",
            "in_transit",
            "delivered",
        ])
        .fetch_all(&mut *connection)
        .await
        .unwrap();
    let plan = lines.join("\n");
    assert!(
        plan.contains("Index Only Scan using orders_calendar"),
        "the orders of the half year are read one by one from the table:\n{plan}"
    );
    assert!(
        plan.contains("Index Only Scan using order_items_pieces"),
        "the pieces on each order are read one by one from the table:\n{plan}"
    );
}
