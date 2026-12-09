//! The Swagger page the server serves itself, for the people who build on this API. Switched on with `API_DOCS=on`;
//! without that these addresses do not exist.
//!
//! Who may call: anyone, and only while it is switched on. It describes the API; it does not open it: every call made
//! from the page needs the same key or sign-in as any other call.

use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::Value;

use crate::http::error::ApiError;

const PAGE: &str = include_str!("docs/page.html");
const SCRIPT: &str = include_str!("docs/page.js");
/// The storefront's description, written by hand; the admin's is generated from the handlers.
const STORE: &str = include_str!("../../openapi/store-phase1.yaml");
/// The hand-written file names a test server. Left in, "Try it out" would call that instead of this server.
const NAMED_SERVER: &str = "servers:\n  - url: http://localhost:9000\n";

/// Only Swagger UI's two files from cdnjs and this server's own may run or style the page, and it may call only here.
const POLICY: &str = "default-src 'none'; script-src 'self' https://cdnjs.cloudflare.com; \
    style-src 'self' https://cdnjs.cloudflare.com 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; \
    connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

fn answer(content_type: &'static str, body: impl IntoResponse) -> Response {
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, content_type),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CONTENT_SECURITY_POLICY, POLICY),
            // a new build may describe new addresses
            (header::CACHE_CONTROL, "no-cache"),
        ],
        body,
    )
        .into_response()
}

pub async fn page() -> Response {
    answer("text/html; charset=utf-8", PAGE)
}

pub async fn script() -> Response {
    answer("text/javascript; charset=utf-8", SCRIPT)
}

/// The generator names each section after the code it came from (`super::admin::counter_books`).
/// A reader gets "Counter books".
fn section(tag: &str) -> String {
    let words = tag.rsplit("::").next().unwrap_or(tag).replace('_', " ");
    let mut letters = words.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => words,
    }
}

fn name_sections(described: &mut Value) {
    let Some(paths) = described.get_mut("paths").and_then(Value::as_object_mut) else {
        return;
    };
    let calls = paths
        .values_mut()
        .filter_map(Value::as_object_mut)
        .flat_map(|path| path.values_mut());
    for call in calls {
        let Some(tags) = call.get_mut("tags").and_then(Value::as_array_mut) else {
            continue;
        };
        for tag in tags {
            if let Some(name) = tag.as_str() {
                *tag = Value::String(section(name));
            }
        }
    }
}

pub async fn admin() -> Result<Response, ApiError> {
    let generated = super::api_doc::admin_openapi().map_err(|error| ApiError::internal(&error))?;
    let mut described: Value =
        serde_json::from_str(&generated).map_err(|error| ApiError::internal(&error))?;
    name_sections(&mut described);
    Ok(answer("application/json", described.to_string()))
}

pub async fn store() -> Response {
    answer(
        "application/yaml; charset=utf-8",
        STORE.replacen(NAMED_SERVER, "", 1),
    )
}
