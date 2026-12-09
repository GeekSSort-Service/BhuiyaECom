//! `/health`, `/health/deep` (spec/07, 3.11) and the answers for unknown requests, over a real socket.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use std::time::{Duration, Instant};

use serde::Deserialize;
use sqlx::postgres::PgConnectOptions;
use sqlx::{Connection, PgConnection};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::{JoinHandle, JoinSet};

/// Nothing listens on port 1, so a connection is refused at once.
const REFUSING_DATABASE: &str = "postgres://shop@127.0.0.1:1/shop";

#[derive(Debug, Deserialize, PartialEq)]
struct Deep {
    ok: bool,
    database: String,
}

#[derive(Debug, Deserialize, PartialEq)]
struct ErrorBody {
    r#type: String,
    message: String,
}

/// Starts the app on a free port and returns its address.
async fn serve(database_url: &str) -> String {
    let pool = geekcommerce::db::pool(database_url).expect("database URL is well formed");
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let app = geekcommerce::http::router(pool, geekcommerce::http::Settings::default());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    address
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap()
}

fn real_database() -> String {
    std::env::var("DATABASE_URL")
        .expect("DATABASE_URL must point to a PostgreSQL for tests (scripts/check.sh sets it)")
}

async fn deep(address: &str) -> (u16, String, Deep) {
    let response = client()
        .get(format!("{address}/health/deep"))
        .send()
        .await
        .unwrap();
    let status = response.status().as_u16();
    let cache = response
        .headers()
        .get("cache-control")
        .map(|v| v.to_str().unwrap().to_owned())
        .unwrap_or_default();
    (status, cache, response.json().await.unwrap())
}

fn state(ok: bool, database: &str) -> Deep {
    Deep {
        ok,
        database: database.to_owned(),
    }
}

#[tokio::test]
async fn health_answers_ok_even_when_the_database_is_down() {
    let address = serve(REFUSING_DATABASE).await;

    let response = client()
        .get(format!("{address}/health"))
        .send()
        .await
        .unwrap();

    assert_eq!(response.status().as_u16(), 200);
    assert_eq!(response.text().await.unwrap(), "ok");
}

#[tokio::test]
async fn deep_health_reports_a_working_database() {
    let address = serve(&real_database()).await;

    let (status, cache, body) = deep(&address).await;

    assert_eq!(status, 200);
    assert_eq!(body, state(true, "ok"));
    assert_eq!(cache, "no-store");
}

#[tokio::test]
async fn deep_health_reports_down_when_the_database_refuses() {
    let address = serve(REFUSING_DATABASE).await;

    let (status, cache, body) = deep(&address).await;

    assert_eq!(status, 503);
    assert_eq!(body, state(false, "down"));
    assert_eq!(cache, "no-store");
}

#[tokio::test]
async fn deep_health_reports_slow_when_the_database_never_answers() {
    // accepts the connection (the system does that by itself) and then says nothing
    let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("postgres://shop@{}/shop", silent.local_addr().unwrap());
    let address = serve(&url).await;
    let started = Instant::now();

    let (status, _, body) = deep(&address).await;

    assert_eq!(status, 503);
    assert_eq!(body, state(false, "slow"));
    let waited = started.elapsed();
    assert!(
        waited >= Duration::from_secs(3) && waited < Duration::from_secs(5),
        "the limit is 3 seconds, waited {waited:?}"
    );
}

#[tokio::test]
async fn an_unknown_path_answers_json_with_a_message() {
    let address = serve(REFUSING_DATABASE).await;

    let response = client()
        .get(format!("{address}/not/there"))
        .send()
        .await
        .unwrap();

    assert_eq!(response.status().as_u16(), 404);
    let body: ErrorBody = response.json().await.unwrap();
    assert_eq!(body.r#type, "not_found");
    assert_eq!(body.message, "Not available yet");
}

#[tokio::test]
async fn a_wrong_method_answers_json_with_a_message() {
    let address = serve(REFUSING_DATABASE).await;

    let response = client()
        .post(format!("{address}/health"))
        .send()
        .await
        .unwrap();

    assert_eq!(response.status().as_u16(), 405);
    let body: ErrorBody = response.json().await.unwrap();
    assert_eq!(body.r#type, "not_allowed");
    assert_eq!(body.message, "Method not allowed");
}

/// A database address whose connections carry their own name, so that a test can find them.
fn named_database(name: &str) -> String {
    let url = real_database();
    let separator = if url.contains('?') { '&' } else { '?' };
    format!("{url}{separator}application_name={name}")
}

async fn connections_named(admin: &mut PgConnection, name: &str) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM pg_stat_activity WHERE application_name = $1")
        .bind(name)
        .fetch_one(admin)
        .await
        .unwrap()
}

#[tokio::test]
async fn many_deep_checks_at_once_use_one_database_connection() {
    // the address is public: asking it often must not use up the database's connections
    let name = "deep-check-flood";
    let address = serve(&named_database(name)).await;

    let checks: Vec<_> = (0_u32..40_u32)
        .map(|_| {
            let address = address.clone();
            tokio::spawn(async move { deep(&address).await.0 })
        })
        .collect();
    for check in checks {
        assert_eq!(check.await.unwrap(), 200);
    }

    let mut admin = PgConnection::connect(&real_database()).await.unwrap();
    assert_eq!(connections_named(&mut admin, name).await, 1);
}

#[tokio::test]
async fn deep_health_recovers_after_the_database_drops_its_connection() {
    // what a database restart looks like from the program's side
    let name = "deep-check-restart";
    let address = serve(&named_database(name)).await;
    assert_eq!(deep(&address).await.0, 200);

    let mut admin = PgConnection::connect(&real_database()).await.unwrap();
    let dropped: Vec<bool> = sqlx::query_scalar(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1",
    )
    .bind(name)
    .fetch_all(&mut admin)
    .await
    .unwrap();
    assert_eq!(dropped, vec![true]);

    let (status, _, body) = deep(&address).await;
    assert_eq!(status, 200);
    assert_eq!(body, state(true, "ok"));
}

/// The real database, made distant: every message waits before it is passed on. Stopping the task cuts every
/// connection and refuses new ones.
async fn distant_database(delay: Duration) -> (String, JoinHandle<()>) {
    let real = real_database();
    let options: PgConnectOptions = real.parse().unwrap();
    let there = format!("{}:{}", options.get_host(), options.get_port());
    let road = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = real.replace(&there, &road.local_addr().unwrap().to_string());
    assert_ne!(
        url, real,
        "DATABASE_URL must name the database as host:port"
    );

    let task = tokio::spawn(async move {
        let mut pipes = JoinSet::new();
        loop {
            let (near, _) = road.accept().await.unwrap();
            let far = TcpStream::connect(&there).await.unwrap();
            let (near_read, near_write) = near.into_split();
            let (far_read, far_write) = far.into_split();
            pipes.spawn(carry(near_read, far_write, delay));
            pipes.spawn(carry(far_read, near_write, delay));
        }
    });
    (url, task)
}

async fn carry(
    mut from: tokio::net::tcp::OwnedReadHalf,
    mut to: tokio::net::tcp::OwnedWriteHalf,
    delay: Duration,
) {
    let mut buffer = vec![0; 8192];
    while let Ok(read @ 1..) = from.read(&mut buffer).await {
        tokio::time::sleep(delay).await;
        if to.write_all(&buffer[..read]).await.is_err() {
            break;
        }
    }
}

#[tokio::test]
async fn many_checks_at_once_against_a_distant_database_all_say_ok() {
    let (url, _road) = distant_database(Duration::from_millis(20)).await;
    let address = serve(&url).await;

    let checks: Vec<_> = (0_u32..100_u32)
        .map(|_| {
            let address = address.clone();
            tokio::spawn(async move { deep(&address).await.2.database })
        })
        .collect();
    let mut answers = std::collections::BTreeMap::new();
    for check in checks {
        *answers.entry(check.await.unwrap()).or_insert(0_u32) += 1_u32;
    }

    assert_eq!(
        answers.into_iter().collect::<Vec<_>>(),
        [("ok".to_owned(), 100)]
    );
}

#[tokio::test]
async fn a_caller_who_gives_up_does_not_leave_the_others_waiting() {
    let (url, _road) = distant_database(Duration::from_millis(100)).await;
    let address = serve(&url).await;
    let host = address.trim_start_matches("http://");

    let mut impatient = TcpStream::connect(host).await.unwrap();
    impatient
        .write_all(b"GET /health/deep HTTP/1.1\r\nhost: x\r\n\r\n")
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    drop(impatient); // gone in the middle of the check

    let (status, _, body) = deep(&address).await;
    assert_eq!(status, 200);
    assert_eq!(body, state(true, "ok"));
}

#[tokio::test]
async fn a_later_check_asks_the_database_again() {
    // sharing an answer must not turn into keeping it
    let (url, road) = distant_database(Duration::ZERO).await;
    let address = serve(&url).await;
    assert_eq!(deep(&address).await.0, 200);

    road.abort();
    assert!(road.await.unwrap_err().is_cancelled());

    let (status, _, body) = deep(&address).await;
    assert_eq!(status, 503);
    assert_eq!(body, state(false, "down"));
}
