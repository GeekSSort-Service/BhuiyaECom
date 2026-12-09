//! Is the program up, and is the database up (spec/07, 3.11).

use crate::http::error::ApiError;
use std::sync::Arc;
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use serde::Serialize;

use crate::db::{Health, HealthCheck};

/// How long the database gets to answer.
pub const LIMIT: Duration = Duration::from_secs(3);

#[utoipa::path(
    get,
    operation_id = "health_alive",
    path = "/health",
    responses((status = 200, body = String), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError))
)]
/// Does not touch the database: a database blip must not make the server be restarted.
pub async fn alive() -> &'static str {
    "ok"
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DatabaseHealth)]
struct Deep {
    ok: bool,
    database: &'static str,
}

#[utoipa::path(
    get,
    operation_id = "health_deep",
    path = "/health/deep",
    responses((status = 200, body = Deep), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError))
)]
pub async fn deep(State(check): State<Arc<HealthCheck>>) -> impl IntoResponse {
    let health = check.check().await;
    let database = match health {
        Health::Ok => "ok",
        Health::Down => "down",
        Health::Slow => "slow",
    };
    let ok = health == Health::Ok;
    let status = if ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };

    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(Deep { ok, database }),
    )
}
