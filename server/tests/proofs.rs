//! PHASE-1's three proofs (steps 8 and 9), against the real server program. `sh scripts/proofs.sh` runs them and
//! prints what happened.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use common::{App, PUBLISHABLE_KEY, Sold};
use sqlx::PgPool;

/// The server program, killed without warning when asked (or when the test ends).
struct Server(Child);

impl Server {
    fn kill(&mut self) {
        // SIGKILL: the program gets no chance to tidy up
        self.0.kill().unwrap();
        self.0.wait().unwrap();
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

async fn start(db: &PgPool) -> (Server, Arc<App>) {
    let url = std::env::var("DATABASE_URL").expect("DATABASE_URL must point to a PostgreSQL");
    let (server_part, _) = url.rsplit_once('/').unwrap();
    let url = format!(
        "{server_part}/{}",
        db.connect_options().get_database().unwrap()
    );
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let child = Command::new(env!("CARGO_BIN_EXE_geekcommerce"))
        .env("DATABASE_URL", url)
        .env("BIND_ADDR", format!("127.0.0.1:{port}"))
        .env("PUBLISHABLE_KEY", PUBLISHABLE_KEY)
        .env("UPLOAD_DIR", env!("CARGO_TARGET_TMPDIR"))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let app = Arc::new(App::external(
        format!("http://127.0.0.1:{port}"),
        db.clone(),
    ));
    let started = Instant::now();
    while app
        .raw(reqwest::Method::GET, "/health")
        .send()
        .await
        .is_err()
    {
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "the server did not start"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    (Server(child), app)
}

/// (orders, pieces held, orders that are missing a part, finished carts without their order)
async fn state(db: &PgPool) -> (i64, i64, i64, i64) {
    sqlx::query_as(
        "SELECT (SELECT count(*) FROM orders),
                (SELECT COALESCE(sum(reserved), 0)::bigint FROM variants),
                (SELECT count(*) FROM orders o WHERE
                     NOT EXISTS (SELECT 1 FROM order_items i WHERE i.order_id = o.id)
                  OR (SELECT count(*) FROM order_items i WHERE i.order_id = o.id)
                       <> (SELECT count(*) FROM cart_items c WHERE c.cart_id = o.cart_id)
                  OR NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id)
                  OR NOT EXISTS (SELECT 1 FROM outbox m WHERE m.payload ->> 'order_id' = o.id::text)
                  OR NOT EXISTS (SELECT 1 FROM carts c WHERE c.id = o.cart_id AND c.completed_order_id = o.id)),
                (SELECT count(*) FROM carts c WHERE c.completed_order_id IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = c.completed_order_id))",
    )
    .fetch_one(db)
    .await
    .unwrap()
}

/// What is held must be exactly what the orders and the stock history say.
async fn held_matches_the_books(db: &PgPool) {
    let (held, in_orders, in_history): (i64, i64, i64) = sqlx::query_as(
        "SELECT (SELECT COALESCE(sum(reserved), 0)::bigint FROM variants),
                (SELECT COALESCE(sum(reserved_quantity), 0)::bigint FROM order_items),
                (SELECT COALESCE(sum(reserved_delta), 0)::bigint FROM stock_movements)",
    )
    .fetch_one(db)
    .await
    .unwrap();
    assert_eq!(
        (held, in_orders),
        (in_history, in_history),
        "stuck or lost stock"
    );
}

/// Waits until nobody else is in the middle of a database transaction.
async fn quiet(db: &PgPool) {
    let started = Instant::now();
    loop {
        let busy: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_stat_activity
             WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle'",
        )
        .fetch_one(db)
        .await
        .unwrap();
        if busy == 0 {
            return;
        }
        assert!(
            started.elapsed() < Duration::from_secs(20),
            "the database did not settle"
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

/// Orders all the carts at the same moment; each from its own address. Returns each answer's status and body.
async fn all_at_once(app: &Arc<App>, carts: &[String]) -> Vec<(u16, serde_json::Value)> {
    let orders: Vec<_> = carts
        .iter()
        .enumerate()
        .map(|(n, cart)| {
            let (app, cart) = (app.clone(), cart.clone());
            let address = format!("198.51.{}.{}", n / 250, n % 250 + 1);
            tokio::spawn(async move {
                let answer = app.complete_from(&cart, &address).await;
                (answer.status, answer.body)
            })
        })
        .collect();
    let mut answers = Vec::new();
    for order in orders {
        answers.push(order.await.unwrap());
    }
    answers
}

#[sqlx::test]
async fn proof_1_the_last_piece(db: PgPool) {
    let (_server, app) = start(&db).await;
    let sold = app.on_sale("Last piece", 100, Some(1)).await;
    let mut carts = Vec::new();
    for _ in 0..10 {
        carts.push(app.ready_cart(&sold.variant, 1).await);
    }

    let answers = all_at_once(&app, &carts).await;

    let placed = answers.iter().filter(|(status, _)| *status == 200).count();
    let out_of_stock = answers
        .iter()
        .filter(|(status, body)| {
            *status == 400
                && body["message"]
                    .as_str()
                    .unwrap()
                    .contains("required inventory")
        })
        .count();
    println!(
        "PROOF 1: 1 piece in stock, 10 orders at the same moment -> {placed} order, {out_of_stock} told 'out of stock'"
    );
    assert_eq!((placed, out_of_stock), (1, 9), "{answers:?}");
    assert_eq!(state(&db).await, (1, 1, 0, 0));
    held_matches_the_books(&db).await;
}

/// Ten products and `orders` carts that each hold one of every product, so that an order takes many steps.
async fn many_step_carts(app: &Arc<App>, orders: usize) -> (Vec<Sold>, Vec<String>) {
    let first = app.on_sale("Item 0", 100, Some(1000)).await;
    let admin = first.admin.clone();
    let mut products = vec![first];
    for n in 1..10 {
        products.push(
            app.product_of(&admin, &format!("Item {n}"), 100, Some(1000))
                .await,
        );
    }
    let mut carts = Vec::new();
    for _ in 0..orders {
        let cart = app.new_cart().await;
        for product in &products {
            assert_eq!(app.add_line(&cart, &product.variant, 1).await.status, 200);
        }
        app.fill(&cart).await;
        carts.push(cart);
    }
    (products, carts)
}

#[sqlx::test]
async fn proof_2_killed_in_the_middle_of_writing_an_order(db: PgPool) {
    let (mut server, app) = start(&db).await;
    let (_, carts) = many_step_carts(&app, 1).await;
    // hold the last product the order will reach, so that the order stops half-way with nine already written
    let mut holding = db.begin().await.unwrap();
    sqlx::query("SELECT id FROM variants ORDER BY id DESC LIMIT 1 FOR UPDATE")
        .execute(&mut *holding)
        .await
        .unwrap();
    let ordering = tokio::spawn({
        let (app, cart) = (app.clone(), carts[0].clone());
        async move {
            app.raw(
                reqwest::Method::POST,
                &format!("/store/carts/{cart}/complete"),
            )
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .send()
            .await
            .map(|response| response.status().as_u16())
        }
    });
    let started = Instant::now();
    loop {
        let waiting: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE 'UPDATE variants SET reserved%'",
        )
        .fetch_one(&db)
        .await
        .unwrap();
        if waiting == 1 {
            break;
        }
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "the order never got half-way"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    server.kill();
    holding.rollback().await.unwrap();
    assert!(
        ordering.await.unwrap().is_err(),
        "the shopper got no answer"
    );
    quiet(&db).await;

    let (orders, held, half, dangling) = state(&db).await;
    println!(
        "PROOF 2a: server killed with an order half written -> {orders} orders, {held} pieces held, {half} half orders"
    );
    assert_eq!((orders, held, half, dangling), (0, 0, 0, 0));
    held_matches_the_books(&db).await;

    // the same cart can then be ordered on the restarted server
    let (_server, app) = start(&db).await;
    let again = app.complete(&carts[0]).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(state(&db).await, (1, 10, 0, 0));
    println!(
        "PROOF 2a: after a restart the same cart was ordered normally -> 1 order, 10 pieces held"
    );
}

#[sqlx::test]
async fn proof_2_killed_while_many_orders_are_going_through(db: PgPool) {
    let (mut server, app) = start(&db).await;
    let (_, carts) = many_step_carts(&app, 40).await;

    let sending = tokio::spawn({
        let (app, carts) = (app.clone(), carts.clone());
        async move {
            let orders: Vec<_> = carts
                .iter()
                .enumerate()
                .map(|(n, cart)| {
                    app.raw(
                        reqwest::Method::POST,
                        &format!("/store/carts/{cart}/complete"),
                    )
                    .header("x-publishable-api-key", PUBLISHABLE_KEY)
                    .header("x-forwarded-for", format!("203.0.113.{n}"))
                    .send()
                })
                .map(tokio::spawn)
                .collect();
            for order in orders {
                let _ = order.await;
            }
        }
    });
    // pull the plug once some, but not all, are in
    let started = Instant::now();
    while state(&db).await.0 < 5 {
        assert!(
            started.elapsed() < Duration::from_secs(20),
            "no orders arrived"
        );
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    server.kill();
    sending.await.unwrap();
    quiet(&db).await;

    let (orders, held, half, dangling) = state(&db).await;
    println!(
        "PROOF 2b: server killed during 40 orders -> {orders} complete orders, {} not placed, {half} half orders, {held} pieces held (10 per order)",
        40 - orders
    );
    assert_eq!((held, half, dangling), (orders * 10, 0, 0));
    assert!(orders < 40, "the kill came too late to prove anything");
    held_matches_the_books(&db).await;
}

#[sqlx::test]
async fn proof_3_pressed_twice(db: PgPool) {
    let (_server, app) = start(&db).await;
    let sold = app.on_sale("Soap", 100, Some(5)).await;
    let cart = app.ready_cart(&sold.variant, 1).await;

    let together = all_at_once(&app, &vec![cart.clone(); 10]).await;
    let later = app.complete(&cart).await;

    let numbers: std::collections::BTreeSet<i64> = together
        .iter()
        .map(|(status, body)| {
            assert_eq!(*status, 200, "{body}");
            body["order"]["display_id"].as_i64().unwrap()
        })
        .chain([later.body["order"]["display_id"].as_i64().unwrap()])
        .collect();
    let (orders, held, _, _) = state(&db).await;
    println!(
        "PROOF 3: one cart ordered 11 times (10 at the same moment) -> {orders} order, every answer says number {numbers:?}, {held} piece held"
    );
    assert_eq!((numbers.len(), orders, held), (1, 1, 1));
    held_matches_the_books(&db).await;
}
