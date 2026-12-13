//! The database itself refuses bad data (DATABASE.md). Each test gets its own fresh database with the migrations applied
//! (`sqlx::test`; DATABASE_URL must be allowed to create databases).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use geekcommerce::domain::order::Status;
use geekcommerce::domain::phone::Phone;
use sqlx::PgPool;

/// The name of the rule that refused the statement.
async fn refused_by(pool: &PgPool, sql: &'static str) -> String {
    let error = sqlx::query(sql)
        .execute(pool)
        .await
        .expect_err(&format!("the database accepted: {sql}"));
    rule(&error)
}

fn rule(error: &sqlx::Error) -> String {
    let database = error.as_database_error().expect("a database refusal");
    database
        .constraint()
        .map_or_else(|| database.message().to_owned(), str::to_owned)
}

async fn run(pool: &PgPool, sql: &'static str) {
    sqlx::query(sql)
        .execute(pool)
        .await
        .unwrap_or_else(|error| panic!("{sql}: {error}"));
}

/// One product `p1` with a counted variant (5 on the shelf) and an uncounted one, one category, one member of staff.
async fn shop(pool: &PgPool) {
    sqlx::raw_sql(
        "INSERT INTO staff_users (id, email, name, password_hash, role)
             VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test', 'Owner', 'hash', 'owner');
         INSERT INTO categories (id, name, handle)
             VALUES ('00000000-0000-0000-0000-0000000000c1', 'Sample category', 'sample');
         INSERT INTO products (id, handle, title)
             VALUES ('00000000-0000-0000-0000-0000000000b1', 'p1', 'Sample product');
         INSERT INTO variants (id, product_id, title, sku, price_paisa, stock_tracked, on_hand)
             VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1',
                     'Small', 'SKU-1', 45000, true, 5),
                    ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b1',
                     'Large', NULL, 90000, false, 0);",
    )
    .execute(pool)
    .await
    .unwrap();
}

async fn new_cart(pool: &PgPool) -> String {
    sqlx::query_scalar(
        "INSERT INTO carts (id, token_hash, expires_at)
         VALUES (gen_random_uuid(), sha256(gen_random_uuid()::text::bytea), now() + interval '7 days')
         RETURNING id::text",
    )
    .fetch_one(pool)
    .await
    .unwrap()
}

struct Order<'a> {
    phone: &'a str,
    status: &'a str,
    subtotal: i64,
    discount: i64,
    delivery: i64,
    total: i64,
}

const GOOD: Order<'static> = Order {
    phone: "+67571234567",
    status: "pending",
    subtotal: 90_000,
    discount: 0,
    delivery: 6_000,
    total: 96_000,
};

async fn order(pool: &PgPool, order: Order<'_>) -> Result<String, sqlx::Error> {
    let cart = new_cart(pool).await;
    sqlx::query_scalar(
        "INSERT INTO orders (id, idempotency_key, cart_id, first_name, phone, address, district,
                             status, subtotal_paisa, discount_paisa, delivery_paisa, total_paisa)
         VALUES (gen_random_uuid(), $1::uuid, $1::uuid, 'Buyer', $2, 'House 1', 'National Capital District', $3, $4, $5, $6, $7)
         RETURNING id::text",
    )
    .bind(cart)
    .bind(order.phone)
    .bind(order.status)
    .bind(order.subtotal)
    .bind(order.discount)
    .bind(order.delivery)
    .bind(order.total)
    .fetch_one(pool)
    .await
}

#[sqlx::test]
async fn stock_can_never_go_below_zero(pool: PgPool) {
    shop(&pool).await;

    assert_eq!(
        refused_by(&pool, "UPDATE variants SET on_hand = -1").await,
        "variants_on_hand_not_negative"
    );
    assert_eq!(
        refused_by(&pool, "UPDATE variants SET reserved = -1").await,
        "variants_reserved_not_negative"
    );
}

#[sqlx::test]
async fn counted_stock_cannot_be_held_beyond_what_is_on_the_shelf(pool: PgPool) {
    shop(&pool).await;

    run(
        &pool,
        "UPDATE variants SET reserved = 5 WHERE title = 'Small'",
    )
    .await;
    assert_eq!(
        refused_by(
            &pool,
            "UPDATE variants SET reserved = 6 WHERE title = 'Small'"
        )
        .await,
        "variants_reserved_within_on_hand"
    );
    // not counted: no limit
    run(
        &pool,
        "UPDATE variants SET reserved = 6 WHERE title = 'Large'",
    )
    .await;
}

#[sqlx::test]
async fn prices_and_costs_cannot_be_negative(pool: PgPool) {
    shop(&pool).await;

    for (sql, name) in [
        (
            "UPDATE variants SET price_paisa = -1",
            "variants_price_not_negative",
        ),
        (
            "UPDATE variants SET compare_at_paisa = -1",
            "variants_compare_at_not_negative",
        ),
        (
            "UPDATE variants SET cost_paisa = -1",
            "variants_cost_not_negative",
        ),
    ] {
        assert_eq!(refused_by(&pool, sql).await, name);
    }
}

#[sqlx::test]
async fn things_that_must_be_unique(pool: PgPool) {
    shop(&pool).await;

    for (sql, name) in [
        (
            "INSERT INTO products (id, handle, title) VALUES (gen_random_uuid(), 'p1', 'x')",
            "products_handle_unique",
        ),
        (
            "INSERT INTO categories (id, name, handle) VALUES (gen_random_uuid(), 'x', 'sample')",
            "categories_handle_unique",
        ),
        (
            "INSERT INTO staff_users (id, email, name, password_hash, role)
             VALUES (gen_random_uuid(), 'owner@example.test', 'x', 'h', 'cashier')",
            "staff_users_email_unique",
        ),
        (
            "UPDATE variants SET sku = 'SKU-1' WHERE title = 'Large'",
            "variants_sku_unique",
        ),
        (
            "UPDATE variants SET title = 'Small' WHERE title = 'Large'",
            "variants_title_unique_in_product",
        ),
    ] {
        assert_eq!(refused_by(&pool, sql).await, name);
    }
    // two variants without a code are fine
    run(&pool, "UPDATE variants SET sku = NULL").await;
    // a removed variant's name can be used again
    run(
        &pool,
        "UPDATE variants SET deleted_at = now() WHERE title = 'Small'",
    )
    .await;
    run(
        &pool,
        "UPDATE variants SET title = 'Small' WHERE title = 'Large'",
    )
    .await;
}

#[sqlx::test]
async fn staff_have_a_known_role_and_a_lower_case_email(pool: PgPool) {
    shop(&pool).await;

    assert_eq!(
        refused_by(&pool, "UPDATE staff_users SET role = 'admin'").await,
        "staff_users_role_known"
    );
    assert_eq!(
        refused_by(&pool, "UPDATE staff_users SET email = 'Owner@example.test'").await,
        "staff_users_email_lower_case"
    );
}

#[sqlx::test]
async fn cart_rules(pool: PgPool) {
    shop(&pool).await;
    new_cart(&pool).await;
    run(
        &pool,
        "INSERT INTO cart_items (id, cart_id, variant_id, quantity)
         SELECT gen_random_uuid(), id, '00000000-0000-0000-0000-0000000000d1', 1 FROM carts",
    )
    .await;

    for (sql, name) in [
        (
            "UPDATE cart_items SET quantity = 0",
            "cart_items_quantity_positive",
        ),
        (
            "INSERT INTO cart_items (id, cart_id, variant_id, quantity)
             SELECT gen_random_uuid(), cart_id, variant_id, 1 FROM cart_items",
            "cart_items_one_line_per_variant",
        ),
        (
            "INSERT INTO carts (id, token_hash, expires_at)
             SELECT gen_random_uuid(), token_hash, now() FROM carts",
            "carts_token_hash_unique",
        ),
        ("UPDATE carts SET source = 'counter'", "carts_source_known"),
        (
            "UPDATE carts SET delivery_zone = 'abroad'",
            "carts_delivery_zone_known",
        ),
    ] {
        assert_eq!(refused_by(&pool, sql).await, name);
    }
}

#[sqlx::test]
async fn one_cart_makes_one_order(pool: PgPool) {
    order(&pool, GOOD).await.unwrap();

    assert_eq!(
        refused_by(
            &pool,
            "INSERT INTO orders (id, idempotency_key, cart_id, first_name, phone, address, district,
                                 subtotal_paisa, delivery_paisa, total_paisa)
             SELECT gen_random_uuid(), gen_random_uuid(), cart_id, 'x', phone, 'x', 'x', 0, 0, 0 FROM orders"
        )
        .await,
        "orders_one_per_cart"
    );
    let second_cart = new_cart(&pool).await;
    let error = sqlx::query(
        "INSERT INTO orders (id, idempotency_key, cart_id, first_name, phone, address, district,
                             subtotal_paisa, delivery_paisa, total_paisa)
         SELECT gen_random_uuid(), idempotency_key, $1::uuid, 'x', phone, 'x', 'x', 0, 0, 0 FROM orders",
    )
    .bind(second_cart)
    .execute(&pool)
    .await
    .expect_err("the same key twice");
    assert_eq!(rule(&error), "orders_idempotency_key_unique");
}

#[sqlx::test]
async fn order_numbers_are_given_by_the_database(pool: PgPool) {
    order(&pool, GOOD).await.unwrap();
    order(&pool, GOOD).await.unwrap();

    let numbers: Vec<i64> = sqlx::query_scalar("SELECT number FROM orders ORDER BY number")
        .fetch_all(&pool)
        .await
        .unwrap();

    assert_eq!(numbers, [1, 2]);
}

#[sqlx::test]
async fn an_order_takes_exactly_the_numbers_the_phone_rule_produces(pool: PgPool) {
    for typed in ["+67574234567", "+675 7323-4567", "7523 4567"] {
        let stored = Phone::parse(typed).unwrap();
        order(
            &pool,
            Order {
                phone: stored.as_str(),
                ..GOOD
            },
        )
        .await
        .unwrap();
    }
    for phone in [
        "01212345678",
        "0171234567",
        "67571234567",
        "০১৭১২৩৪৫৬৭৮",
        "",
    ] {
        let error = order(&pool, Order { phone, ..GOOD })
            .await
            .expect_err(phone);
        assert_eq!(rule(&error), "orders_phone_is_e164", "{phone}");
    }
}

#[sqlx::test]
async fn an_order_takes_exactly_the_statuses_the_code_knows(pool: PgPool) {
    for status in Status::ALL {
        order(
            &pool,
            Order {
                status: status.as_str(),
                ..GOOD
            },
        )
        .await
        .unwrap();
    }
    for status in ["canceled", "shipped", ""] {
        let error = order(&pool, Order { status, ..GOOD })
            .await
            .expect_err(status);
        assert_eq!(rule(&error), "orders_status_known", "{status}");
    }
}

#[sqlx::test]
async fn an_order_total_must_add_up(pool: PgPool) {
    for (bad, name) in [
        (
            Order {
                total: 96_001,
                ..GOOD
            },
            "orders_total_adds_up",
        ),
        (
            Order {
                subtotal: -1,
                total: 5_999,
                ..GOOD
            },
            "orders_amounts_not_negative",
        ),
        (
            Order {
                discount: 90_001,
                total: 5_999,
                ..GOOD
            },
            "orders_discount_within_subtotal",
        ),
    ] {
        let error = order(&pool, bad).await.expect_err(name);
        assert_eq!(rule(&error), name);
    }
    order(&pool, GOOD).await.unwrap();
    assert_eq!(
        refused_by(&pool, "UPDATE orders SET payment_method = 'card'").await,
        "orders_payment_is_cod"
    );
}

#[sqlx::test]
async fn order_lines_and_history(pool: PgPool) {
    shop(&pool).await;
    order(&pool, GOOD).await.unwrap();
    run(
        &pool,
        "INSERT INTO order_items (id, order_id, variant_id, product_id, product_handle, title, variant_title,
                                  quantity, reserved_quantity, unit_price_paisa)
         SELECT gen_random_uuid(), id, '00000000-0000-0000-0000-0000000000d1',
                '00000000-0000-0000-0000-0000000000b1', 'p1', 'Sample product', 'Small', 2, 2, 45000 FROM orders",
    )
    .await;
    run(
        &pool,
        "INSERT INTO order_events (id, order_id, to_status, actor)
         SELECT gen_random_uuid(), id, 'pending', 'shopper' FROM orders",
    )
    .await;
    run(
        &pool,
        "INSERT INTO stock_movements (id, variant_id, on_hand_delta, reserved_delta, reason)
         VALUES (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d1', 5, 0, 'count')",
    )
    .await;

    for (sql, name) in [
        (
            "UPDATE order_items SET quantity = 0",
            "order_items_quantity_positive",
        ),
        (
            "UPDATE order_items SET reserved_quantity = 3",
            "order_items_reserved_within_quantity",
        ),
        (
            "UPDATE order_items SET unit_price_paisa = -1",
            "order_items_amounts_not_negative",
        ),
        // history is only ever added to
        (
            "UPDATE order_events SET note = 'x'",
            "order_events_append_only",
        ),
        ("DELETE FROM order_events", "order_events_append_only"),
        ("TRUNCATE order_events", "order_events_append_only"),
        (
            "UPDATE stock_movements SET reserved_delta = 1",
            "stock_movements_append_only",
        ),
        ("DELETE FROM stock_movements", "stock_movements_append_only"),
        (
            "INSERT INTO stock_movements (id, variant_id, on_hand_delta, reserved_delta, reason)
             VALUES (gen_random_uuid(), '00000000-0000-0000-0000-0000000000d1', 1, 0, 'gift')",
            "stock_movements_reason_known",
        ),
        (
            "INSERT INTO order_events (id, order_id, to_status, actor)
             SELECT gen_random_uuid(), id, 'shipped', 'x' FROM orders",
            "order_events_status_known",
        ),
    ] {
        assert_eq!(refused_by(&pool, sql).await, name, "{sql}");
    }
}

#[sqlx::test]
async fn categories_are_one_level_deep(pool: PgPool) {
    shop(&pool).await;
    run(
        &pool,
        "INSERT INTO categories (id, parent_id, name, handle)
         VALUES ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c1', 'Child', 'child')",
    )
    .await;

    for sql in [
        // a grandchild
        "INSERT INTO categories (id, parent_id, name, handle)
         VALUES (gen_random_uuid(), '00000000-0000-0000-0000-0000000000c2', 'x', 'grandchild')",
        // a parent put under another category
        "INSERT INTO categories (id, name, handle)
             VALUES ('00000000-0000-0000-0000-0000000000c3', 'Other', 'other');
         UPDATE categories SET parent_id = '00000000-0000-0000-0000-0000000000c3'
             WHERE handle = 'sample'",
        // its own parent
        "UPDATE categories SET parent_id = id WHERE handle = 'sample'",
    ] {
        let error = sqlx::raw_sql(sql).execute(&pool).await.expect_err(sql);
        assert_eq!(rule(&error), "categories_one_level", "{sql}");
    }
}

#[sqlx::test]
async fn nothing_points_at_something_that_is_not_there(pool: PgPool) {
    shop(&pool).await;

    for sql in [
        "INSERT INTO variants (id, product_id, title, price_paisa) VALUES (gen_random_uuid(), gen_random_uuid(), 'x', 1)",
        "INSERT INTO cart_items (id, cart_id, variant_id, quantity)
         VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 1)",
        "INSERT INTO order_events (id, order_id, to_status, actor)
         VALUES (gen_random_uuid(), gen_random_uuid(), 'pending', 'x')",
        "INSERT INTO sessions (id, user_id, token_hash, expires_at)
         VALUES (gen_random_uuid(), gen_random_uuid(), sha256('x'), now())",
    ] {
        let error = sqlx::query(sql).execute(&pool).await.expect_err(sql);
        assert!(
            error
                .as_database_error()
                .is_some_and(sqlx::error::DatabaseError::is_foreign_key_violation),
            "{sql}: {error}"
        );
    }
}

#[sqlx::test]
async fn money_is_whole_paisa_and_every_time_has_a_zone(pool: PgPool) {
    let wrong: Vec<String> = sqlx::query_scalar(
        "SELECT table_name || '.' || column_name || ' is ' || data_type
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name NOT LIKE '\\_sqlx%'
           AND (data_type IN ('real', 'double precision', 'numeric', 'money', 'timestamp without time zone')
                OR (column_name LIKE '%\\_paisa' AND data_type <> 'bigint'))
         ORDER BY 1",
    )
    .fetch_all(&pool)
    .await
    .unwrap();

    assert_eq!(wrong, Vec::<String>::new());
}
