//! What the website reads (openapi/store-phase1.yaml). Anyone with the publishable key may call these.

pub mod analytics;
pub mod blog;
pub mod bundles;
pub mod cart;
pub mod categories;
pub mod checkout;
pub mod collections;
pub mod orders;
pub mod products;
pub mod reviews;
pub mod shop;
pub mod size_guides;
pub mod stock_waits;
pub mod support;

use std::sync::Arc;

use axum::extract::{Query, Request, State};
use axum::middleware::Next;
use axum::response::Response;

use super::Settings;
use super::error::ApiError;

const HEADER: &str = "x-publishable-api-key";

/// Every `/store` address, known or not, asks for the key first. With no key set in the server's settings, nobody gets
/// in. The key only says "this is our website": it is not a secret and opens no personal data.
pub async fn require_key(
    State(settings): State<Arc<Settings>>,
    request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let path = request.uri().path();
    if path == "/store" || path.starts_with("/store/") {
        let given = request.headers().get(HEADER).ok_or_else(|| {
            ApiError::not_allowed(
                "Publishable API key required in the request header: x-publishable-api-key",
            )
        })?;
        let right = settings
            .publishable_key
            .as_ref()
            .is_some_and(|key| given.as_bytes() == key.as_bytes());
        if !right {
            return Err(ApiError::not_allowed(
                "A valid publishable key is required to proceed with the request",
            ));
        }
    }
    Ok(next.run(request).await)
}

/// The query as name and value pairs. The website writes a list as `id[0]=a&id[1]=b`; `id=a&id=b` and `id[]=a` mean
/// the same.
pub struct Params(Vec<(String, String)>);

impl Params {
    pub fn new(Query(pairs): Query<Vec<(String, String)>>) -> Self {
        let named = pairs.into_iter().map(|(name, value)| {
            let plain = name.split('[').next().unwrap_or_default().to_owned();
            (plain, value)
        });
        Params(named.collect())
    }

    pub fn all(&self, name: &str) -> Option<Vec<&str>> {
        let found: Vec<&str> = self
            .0
            .iter()
            .filter(|(n, _)| n == name)
            .map(|(_, value)| value.as_str())
            .collect();
        (!found.is_empty()).then_some(found)
    }

    pub fn one(&self, name: &str) -> Option<&str> {
        self.all(name)?.first().copied().filter(|v| !v.is_empty())
    }

    /// `limit` (1 and up, anything above `most` counts as `most`) and `offset`.
    pub fn page(&self, default: u32, most: u32) -> Result<(u32, u32), ApiError> {
        let number = |name: &str, default: u32| match self.one(name) {
            Some(text) => text.parse::<u32>().map_err(|_| {
                ApiError::invalid(format!("Invalid request: {name} must be a number"))
            }),
            None => Ok(default),
        };
        let limit = number("limit", default)?;
        if limit == 0 {
            return Err(ApiError::invalid(
                "Invalid request: limit must be at least 1",
            ));
        }
        Ok((limit.min(most), number("offset", 0)?))
    }
}
