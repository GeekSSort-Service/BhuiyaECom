//! The admin screens are served from their own address: the browser must be told that address may call the admin API,
//! and no other (PHASE-1 step 11).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{PUBLISHABLE_KEY, app_with};
use reqwest::Method;
use sqlx::PgPool;

const SCREENS: &str = "http://admin.test";

async fn asked(app: &common::App, method: Method, path: &str, origin: &str) -> reqwest::Response {
    let preflight = method == Method::OPTIONS;
    let mut request = app
        .raw(method, path)
        .header("origin", origin)
        .header("x-publishable-api-key", PUBLISHABLE_KEY);
    if preflight {
        request = request
            .header("access-control-request-method", "POST")
            .header(
                "access-control-request-headers",
                "authorization,content-type",
            );
    }
    request.send().await.unwrap()
}

fn allowed(response: &reqwest::Response) -> Option<&str> {
    response
        .headers()
        .get("access-control-allow-origin")
        .map(|v| v.to_str().unwrap())
}

#[sqlx::test]
async fn only_the_admin_screens_address_may_call_the_admin_api(db: PgPool) {
    let app = app_with(db, |s| s.admin_origins = vec![SCREENS.to_owned()]).await;
    let id = "00000000-0000-0000-0000-000000000000";

    for path in [
        "/admin/login".to_owned(),
        "/admin/orders".to_owned(),
        "/admin/products".to_owned(),
        format!("/admin/variants/{id}"),
        "/admin/uploads".to_owned(),
    ] {
        let before = asked(&app, Method::OPTIONS, &path, SCREENS).await;
        assert_eq!(before.status().as_u16(), 200, "{path}");
        assert_eq!(allowed(&before), Some(SCREENS), "{path}");
        let headers = before.headers()["access-control-allow-headers"]
            .to_str()
            .unwrap()
            .to_lowercase();
        assert!(
            headers.contains("authorization") && headers.contains("content-type"),
            "{headers}"
        );

        let stranger = asked(&app, Method::OPTIONS, &path, "http://evil.test").await;
        assert_eq!(allowed(&stranger), None, "{path}");
    }
    // a refusal must be readable by the screens too, or they cannot say "sign in again"
    let refused = asked(&app, Method::GET, "/admin/orders", SCREENS).await;
    assert_eq!(
        (refused.status().as_u16(), allowed(&refused)),
        (401, Some(SCREENS))
    );
    // the shop's own addresses are not the screens' business
    let shop = asked(&app, Method::GET, "/store/regions", SCREENS).await;
    assert_eq!((shop.status().as_u16(), allowed(&shop)), (200, None));
}

#[sqlx::test]
async fn with_no_address_set_no_other_page_may_call(db: PgPool) {
    let app = app_with(db, |_| {}).await;

    let before = asked(&app, Method::OPTIONS, "/admin/login", SCREENS).await;

    assert_eq!(allowed(&before), None);
}
