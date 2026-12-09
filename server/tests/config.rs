//! Settings come from the environment (CLAUDE.md rule 10).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

use std::collections::HashMap;

use geekcommerce::config::{Config, ConfigError};

const URL: &str = "postgres://shop:not-a-real-password@127.0.0.1:5433/shop";

fn read(pairs: &[(&str, &str)]) -> Result<Config, ConfigError> {
    let values: HashMap<String, String> = pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
        .collect();
    Config::from_lookup(|name| values.get(name).cloned())
}

#[test]
fn reads_the_database_url_and_listens_on_port_9000_by_default() {
    let config = read(&[("DATABASE_URL", URL)]).unwrap();

    assert_eq!(config.database_url, URL);
    assert_eq!(config.bind_addr.to_string(), "127.0.0.1:9000");
}

#[test]
fn the_listening_address_can_be_changed() {
    let config = read(&[("DATABASE_URL", URL), ("BIND_ADDR", "0.0.0.0:8080")]).unwrap();

    assert_eq!(config.bind_addr.to_string(), "0.0.0.0:8080");
}

#[test]
fn refuses_to_start_without_a_database_url() {
    for pairs in [&[][..], &[("DATABASE_URL", "   ")][..]] {
        let error = read(pairs).expect_err("must fail");
        assert_eq!(error.to_string(), "DATABASE_URL is not set");
    }
}

#[test]
fn names_a_bad_listening_address() {
    let error =
        read(&[("DATABASE_URL", URL), ("BIND_ADDR", "nine thousand")]).expect_err("must fail");

    assert_eq!(error.to_string(), "BIND_ADDR is not valid");
}

#[test]
fn printing_the_settings_never_shows_the_password() {
    let config = read(&[("DATABASE_URL", URL)]).unwrap();

    let printed = format!("{config:?}");

    assert!(!printed.contains("not-a-real-password"), "{printed}");
}

#[test]
fn the_store_settings_have_defaults_for_a_developers_computer() {
    let config = read(&[("DATABASE_URL", URL)]).unwrap();

    // no key: the store addresses stay closed
    assert_eq!(config.publishable_key, None);
    assert_eq!(config.upload_dir.to_str(), Some("uploads"));
    assert_eq!(config.public_url, "http://localhost:9000");
}

#[test]
fn the_store_settings_can_be_set() {
    let config = read(&[
        ("DATABASE_URL", URL),
        ("PUBLISHABLE_KEY", "pk_live_x"),
        ("UPLOAD_DIR", "/var/shop/pictures"),
        ("PUBLIC_URL", "https://api.example.test/"),
    ])
    .unwrap();

    assert_eq!(config.publishable_key.as_deref(), Some("pk_live_x"));
    assert_eq!(config.upload_dir.to_str(), Some("/var/shop/pictures"));
    // picture addresses are built by adding "/static/..." to this
    assert_eq!(config.public_url, "https://api.example.test");

    let error =
        read(&[("DATABASE_URL", URL), ("PUBLIC_URL", "api.example.test")]).expect_err("must fail");
    assert_eq!(error.to_string(), "PUBLIC_URL is not valid");
}

#[test]
fn the_admin_screens_addresses() {
    assert!(
        read(&[("DATABASE_URL", URL)])
            .unwrap()
            .admin_origins
            .is_empty()
    );

    let config = read(&[
        ("DATABASE_URL", URL),
        (
            "ADMIN_ORIGIN",
            "http://localhost:5173, http://192.168.1.5:5173/",
        ),
    ])
    .unwrap();
    assert_eq!(
        config.admin_origins,
        ["http://localhost:5173", "http://192.168.1.5:5173"]
    );

    for bad in ["localhost:5173", "*", "http://a.test/admin"] {
        let error = read(&[("DATABASE_URL", URL), ("ADMIN_ORIGIN", bad)]).expect_err(bad);
        assert_eq!(error.to_string(), "ADMIN_ORIGIN is not valid");
    }
}

#[test]
fn printing_the_settings_names_the_courier_keys_but_never_shows_them() {
    let config = read(&[
        ("DATABASE_URL", URL),
        ("CARRYBEE_CLIENT_SECRET", "not-a-real-courier-secret"),
        ("STEADFAST_API_KEY", "  "),
    ])
    .unwrap();

    let printed = format!("{config:?}");

    assert!(!printed.contains("not-a-real-courier-secret"), "{printed}");
    assert!(printed.contains("CARRYBEE_CLIENT_SECRET"), "{printed}");
    // blank is not set
    assert!(!printed.contains("STEADFAST_API_KEY"), "{printed}");
}

#[test]
fn the_api_page_is_off_unless_switched_on() {
    assert!(!read(&[("DATABASE_URL", URL)]).unwrap().api_docs);
    for other in ["", "off", "no", "1", "true"] {
        let config = read(&[("DATABASE_URL", URL), ("API_DOCS", other)]);
        assert!(
            config.map_or(true, |c| !c.api_docs),
            "{other:?} must not switch it on"
        );
    }
    assert!(
        read(&[("DATABASE_URL", URL), ("API_DOCS", "on")])
            .unwrap()
            .api_docs
    );
}
