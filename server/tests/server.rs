//! The real program, started the way it is started on a server.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

use axum::extract::ConnectInfo;

const PROGRAM: &str = env!("CARGO_BIN_EXE_geekcommerce");

/// Stops the program when the test ends, also when it fails.
struct Running(Child);

impl Drop for Running {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[tokio::test]
async fn starts_and_answers_health_while_the_database_is_down() {
    // ask the system for a free port, then give it to the program
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let _server = Running(
        Command::new(PROGRAM)
            .env("DATABASE_URL", "postgres://shop@127.0.0.1:1/shop")
            .env("BIND_ADDR", format!("127.0.0.1:{port}"))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap(),
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .unwrap();
    let started = Instant::now();
    let answer = loop {
        match client
            .get(format!("http://127.0.0.1:{port}/health"))
            .send()
            .await
        {
            Ok(response) => break response.text().await.unwrap(),
            Err(error) => assert!(
                started.elapsed() < Duration::from_secs(10),
                "the program did not answer: {error}"
            ),
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    };

    assert_eq!(answer, "ok");
}

#[test]
fn refuses_to_start_without_a_database_url_and_says_why() {
    let output = Command::new(PROGRAM)
        .env_remove("DATABASE_URL")
        .output()
        .unwrap();

    assert!(!output.status.success());
    let said = String::from_utf8_lossy(&output.stderr);
    assert!(said.contains("DATABASE_URL is not set"), "{said}");
}

#[test]
fn a_badly_written_database_url_is_refused_without_printing_the_password() {
    for url in [
        "postgres://shop:not-a-real-password@127.0.0.1:port/shop",
        "postgres://shop:not-a-real-password@[broken/shop",
        "not-a-real-password",
        "postgres://shop@127.0.0.1/shop?sslmode=not-a-real-password",
    ] {
        let output = Command::new(PROGRAM)
            .env("DATABASE_URL", url)
            .env("BIND_ADDR", "127.0.0.1:0")
            .output_within(Duration::from_secs(5));

        let said = String::from_utf8_lossy(&output.stderr).into_owned()
            + &String::from_utf8_lossy(&output.stdout);
        assert!(!output.status.success(), "{url} was accepted");
        assert!(said.contains("DATABASE_URL is not valid"), "{said}");
        assert!(!said.contains("not-a-real-password"), "{said}");
    }
}

/// `output()` that cannot hang the tests when the program starts serving instead of refusing.
trait OutputWithin {
    fn output_within(&mut self, limit: Duration) -> std::process::Output;
}

impl OutputWithin for Command {
    fn output_within(&mut self, limit: Duration) -> std::process::Output {
        let mut child = self
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let started = Instant::now();
        while child.try_wait().unwrap().is_none() && started.elapsed() < limit {
            std::thread::sleep(Duration::from_millis(20));
        }
        let _ = child.kill();
        child.wait_with_output().unwrap()
    }
}

/// Another program on the port, listening the ways a web server may: on every address, or on one of the two that
/// `localhost` can mean. The system lets this program start beside some of these, and then the browser reaches the
/// other one.
#[test]
fn refuses_to_start_beside_another_program_on_the_same_port() {
    for held in ["[::]:0", "0.0.0.0:0", "[::1]:0", "127.0.0.1:0"] {
        let other = std::net::TcpListener::bind(held).unwrap();
        let port = other.local_addr().unwrap().port();

        let output = Command::new(PROGRAM)
            .env("DATABASE_URL", "postgres://shop@127.0.0.1:1/shop")
            .env("BIND_ADDR", format!("127.0.0.1:{port}"))
            .output_within(Duration::from_secs(5));

        let said = String::from_utf8_lossy(&output.stderr);
        assert!(
            said.contains(&format!("port {port} is already in use")),
            "another program on {held}: {said:?}"
        );
        assert!(!output.status.success());
    }
}

#[tokio::test]
async fn can_be_started_again_right_after_it_was_stopped() {
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();

    for start in ["first", "second"] {
        let _server = Running(
            Command::new(PROGRAM)
                .env("DATABASE_URL", "postgres://shop@127.0.0.1:1/shop")
                .env("BIND_ADDR", format!("127.0.0.1:{port}"))
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .unwrap(),
        );
        // a request with a fresh connection, so that the system still remembers it when the program is stopped
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .pool_max_idle_per_host(0)
            .build()
            .unwrap();
        let started = Instant::now();
        while client
            .get(format!("http://127.0.0.1:{port}/health"))
            .send()
            .await
            .is_err()
        {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "the {start} start did not answer"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// The address of a test's own database: DATABASE_URL with another database name.
fn url_of(database: &sqlx::PgPool) -> String {
    let real = std::env::var("DATABASE_URL").expect("DATABASE_URL must point to a PostgreSQL");
    let name = database.connect_options();
    let (server, _) = real.rsplit_once('/').unwrap();
    format!("{server}/{}", name.get_database().unwrap())
}

#[sqlx::test(migrations = false)]
async fn the_migrate_command_makes_the_tables_and_can_be_run_again(database: sqlx::PgPool) {
    for run in ["first", "second"] {
        let output = Command::new(PROGRAM)
            .arg("migrate")
            .env("DATABASE_URL", url_of(&database))
            .env("BIND_ADDR", "127.0.0.1:0")
            .output_within(Duration::from_secs(20));
        assert!(
            output.status.success(),
            "{run} run: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    let tables: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name IN ('products', 'carts', 'orders', 'outbox')",
    )
    .fetch_one(&database)
    .await
    .unwrap();
    assert_eq!(tables, 4);
}

#[test]
fn an_unknown_command_is_refused_instead_of_starting_the_server() {
    let output = Command::new(PROGRAM)
        .arg("migrat")
        .env("DATABASE_URL", "postgres://shop@127.0.0.1:1/shop")
        .env("BIND_ADDR", "127.0.0.1:0")
        .output_within(Duration::from_secs(5));

    let said = String::from_utf8_lossy(&output.stderr);
    assert!(said.contains("unknown command `migrat`"), "{said:?}");
    assert!(!output.status.success());
}

/// The password printed by `staff-add` and `staff-password` is the last word of a line.
fn printed_password(output: &std::process::Output) -> String {
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .find(|line| line.contains("shown only"))
        .and_then(|line| line.split_whitespace().last())
        .expect("a password was printed")
        .to_owned()
}

#[sqlx::test]
async fn the_first_owner_is_added_from_the_command_line(database: sqlx::PgPool) {
    let url = url_of(&database);
    let run = |arguments: &[&str]| {
        Command::new(PROGRAM)
            .args(arguments)
            .env("DATABASE_URL", &url)
            .output_within(Duration::from_secs(30))
    };
    let stored = || async {
        sqlx::query_as::<_, (String, String, String, String)>(
            "SELECT email, name, role, password_hash FROM staff_users",
        )
        .fetch_all(&database)
        .await
        .unwrap()
    };

    let added = run(&["staff-add", " Owner@Example.test", "owner", "Shop", "Owner"]);

    assert!(
        added.status.success(),
        "{}",
        String::from_utf8_lossy(&added.stderr)
    );
    let first = printed_password(&added);
    let rows = stored().await;
    assert_eq!(rows.len(), 1);
    let (email, name, role, hash) = &rows[0];
    assert_eq!(
        (email.as_str(), name.as_str(), role.as_str()),
        ("owner@example.test", "Shop Owner", "owner")
    );
    assert!(hash.starts_with("$argon2id$"), "{hash}");
    assert!(
        geekcommerce::secrets::verify_password(first.clone(), Some(hash.clone()))
            .await
            .unwrap()
    );

    let reset = run(&["staff-password", "owner@example.test"]);

    assert!(reset.status.success());
    let second = printed_password(&reset);
    assert_ne!(first, second);
    let hash = stored().await.remove(0).3;
    assert!(
        geekcommerce::secrets::verify_password(second, Some(hash))
            .await
            .unwrap()
    );

    for (arguments, said) in [
        (
            &["staff-add", "owner@example.test", "owner", "Again"][..],
            "already signs in",
        ),
        (
            &["staff-add", "x@example.test", "admin", "X"][..],
            "owner` or `cashier",
        ),
        (
            &["staff-add", "not an address", "owner", "X"][..],
            "not valid",
        ),
        (
            &["staff-password", "nobody@example.test"][..],
            "no login has that e-mail",
        ),
    ] {
        let refused = run(arguments);
        let stderr = String::from_utf8_lossy(&refused.stderr);
        assert!(
            !refused.status.success() && stderr.contains(said),
            "{arguments:?}: {stderr}"
        );
    }
    assert_eq!(stored().await.len(), 1);
}

/// A container is stopped with SIGTERM, a person at the keyboard presses Ctrl+C (SIGINT). Either way the program
/// must end by itself and successfully, not wait to be killed.
#[tokio::test]
async fn stops_by_itself_when_asked_to() {
    for signal in ["-TERM", "-INT"] {
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let mut server = Running(
            Command::new(PROGRAM)
                .env("DATABASE_URL", "postgres://shop@127.0.0.1:1/shop")
                .env("BIND_ADDR", format!("127.0.0.1:{port}"))
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .unwrap(),
        );
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .unwrap();
        let started = Instant::now();
        while client
            .get(format!("http://127.0.0.1:{port}/health"))
            .send()
            .await
            .is_err()
        {
            assert!(
                started.elapsed() < Duration::from_secs(10),
                "the program did not answer"
            );
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        let sent = Command::new("kill")
            .args([signal, &server.0.id().to_string()])
            .status()
            .unwrap();
        assert!(sent.success());

        let asked = Instant::now();
        let ended = loop {
            if let Some(status) = server.0.try_wait().unwrap() {
                break status;
            }
            assert!(
                asked.elapsed() < Duration::from_secs(5),
                "{signal}: still running"
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        assert!(ended.success(), "{signal}: ended with {ended}");
    }
}

/// A server with one address, `/work`, that takes `how_long`; it can be asked to stop while a request is inside.
struct Working {
    address: std::net::SocketAddr,
    request: tokio::task::JoinHandle<Result<String, reqwest::Error>>,
    server: tokio::task::JoinHandle<std::io::Result<()>>,
}

/// Starts it, sends one request, waits until that request is being handled, then asks the server to stop.
async fn asked_to_stop_during_a_request(how_long: Duration, grace: Duration) -> Working {
    let inside = std::sync::Arc::new(tokio::sync::Notify::new());
    let entered = std::sync::Arc::clone(&inside);
    let app = axum::Router::new().route(
        "/work",
        // the answer names the caller's address: the sign-in limit needs the server to know it
        axum::routing::get(
            move |ConnectInfo(caller): ConnectInfo<std::net::SocketAddr>| async move {
                entered.notify_one();
                tokio::time::sleep(how_long).await;
                format!("done for {}", caller.ip())
            },
        ),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let server = tokio::spawn(geekcommerce::server::serve(
        listener,
        app,
        async move {
            let _ = stopped.await;
        },
        grace,
    ));
    let request = tokio::spawn(async move {
        reqwest::get(format!("http://{address}/work"))
            .await?
            .text()
            .await
    });
    inside.notified().await;
    stop.send(()).unwrap();
    Working {
        address,
        request,
        server,
    }
}

#[tokio::test]
async fn a_request_in_progress_is_finished_before_the_server_stops() {
    let working =
        asked_to_stop_during_a_request(Duration::from_millis(500), Duration::from_secs(10)).await;

    assert_eq!(
        working.request.await.unwrap().unwrap(),
        "done for 127.0.0.1"
    );
    tokio::time::timeout(Duration::from_secs(2), working.server)
        .await
        .expect("the server stops once the request is answered")
        .unwrap()
        .unwrap();
    assert!(
        tokio::net::TcpStream::connect(working.address)
            .await
            .is_err(),
        "no new connections are taken"
    );
}

#[tokio::test]
async fn a_request_that_never_ends_does_not_keep_the_server_running() {
    let working =
        asked_to_stop_during_a_request(Duration::from_secs(60), Duration::from_millis(300)).await;

    tokio::time::timeout(Duration::from_secs(3), working.server)
        .await
        .expect("the server stops when the time allowed has passed")
        .unwrap()
        .unwrap();
}
