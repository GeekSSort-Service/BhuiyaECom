//! The Swagger page the server can serve itself: `/docs`. Off unless the owner switches it on (nobody may call it by
//! default); on, it shows the admin and the storefront descriptions from this very build.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app, app_with};
use reqwest::Method;
use sqlx::PgPool;

const ADDRESSES: [&str; 4] = [
    "/docs",
    "/docs/page.js",
    "/docs/admin.json",
    "/docs/store.yaml",
];

async fn on(db: PgPool) -> App {
    app_with(db, |settings| settings.api_docs = true).await
}

async fn read(app: &App, path: &str) -> (u16, reqwest::header::HeaderMap, String) {
    let answer = app.raw(Method::GET, path).send().await.unwrap();
    let status = answer.status().as_u16();
    let headers = answer.headers().clone();
    (status, headers, answer.text().await.unwrap())
}

#[sqlx::test]
async fn there_is_no_api_page_unless_it_is_switched_on(db: PgPool) {
    let app = app(db).await;
    for path in ADDRESSES {
        assert_eq!(read(&app, path).await.0, 404, "{path}");
    }
}

#[sqlx::test]
async fn the_page_loads_swagger_ui_pinned_and_checked(db: PgPool) {
    let app = on(db).await;
    let (status, headers, page) = read(&app, "/docs").await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "text/html; charset=utf-8");
    // every file from elsewhere is one exact version, and the browser checks it is the file we chose
    let outside: Vec<&str> = page
        .lines()
        .filter(|line| line.contains("https://cdnjs.cloudflare.com/"))
        .collect();
    assert_eq!(outside.len(), 2, "{page}");
    for line in outside {
        assert!(
            line.contains("/swagger-ui/5.36.0/")
                && line.contains("integrity=\"sha512-")
                && line.contains("crossorigin=\"anonymous\""),
            "{line}"
        );
    }
    // nothing else may run on this page
    let policy = headers["content-security-policy"].to_str().unwrap();
    assert!(
        policy.contains("default-src 'none'")
            && policy.contains("script-src 'self' https://cdnjs.cloudflare.com")
            && policy.contains("frame-ancestors 'none'"),
        "{policy}"
    );
    assert_eq!(headers["x-content-type-options"], "nosniff");

    let (status, headers, script) = read(&app, "/docs/page.js").await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "text/javascript; charset=utf-8");
    assert!(script.contains("SwaggerUIBundle"));
}

#[sqlx::test]
async fn it_describes_this_build_and_calls_this_server(db: PgPool) {
    let app = on(db).await;

    let (status, headers, admin) = read(&app, "/docs/admin.json").await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "application/json");
    let admin: serde_json::Value = serde_json::from_str(&admin).unwrap();
    assert!(admin["paths"]["/admin/uploads/video"]["post"].is_object());
    assert!(admin["paths"]["/admin/orders"]["get"].is_object());
    // no server address written in: "Try it out" then calls the server that served the page
    assert!(admin["servers"].is_null());
    // the sections are named for a reader, not after the code
    assert_eq!(admin["paths"]["/admin/orders"]["get"]["tags"][0], "Orders");
    assert_eq!(
        admin["paths"]["/admin/uploads/video"]["post"]["tags"][0],
        "Uploads"
    );
    assert!(!admin.to_string().contains("super::"), "code names showing");

    let (status, headers, store) = read(&app, "/docs/store.yaml").await;
    assert_eq!(status, 200);
    assert_eq!(headers["content-type"], "application/yaml; charset=utf-8");
    for expected in [
        "openapi: 3.1.0",
        "  /store/products:",
        "  /store/kc/tax:",
        "has_video",
        "x-publishable-api-key",
    ] {
        assert!(store.contains(expected), "{expected}");
    }
    assert!(
        !store.lines().any(|line| line == "servers:")
            && !store.contains("- url: http://localhost:9000"),
        "no fixed server address"
    );
    // videos have a section of their own: where a product's videos come from, and where the file is played from
    for expected in [
        "\n  - name: videos\n",
        "tags: [catalogue, videos]",
        "\n  /static/{file}:\n",
    ] {
        assert!(store.contains(expected), "{expected}");
    }
    // the rest of the file is untouched
    assert!(store.contains("\nsecurity:\n  - publishableKey: []\n"));
}
