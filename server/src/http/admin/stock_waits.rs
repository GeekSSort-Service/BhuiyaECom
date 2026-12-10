//! Who is waiting for a sold-out item: the list, a number typed in by the shop (someone who asked on Messenger), and
//! taking one off. The owner only.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::domain::phone::Phone;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::jobs::stock_waits;

/// The most shown.
const MOST: i64 = 500;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StockWait)]
struct Wait {
    id: Uuid,
    variant_id: Uuid,
    product_title: String,
    variant_title: String,
    phone: String,
    asked_at: DateTime<Utc>,
    /// Typed in by the shop; false: asked on the website.
    typed_in: bool,
    /// Free to sell now; `None`: not counted.
    available: Option<i32>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StockWaits)]
struct List {
    /// The server sends the SMS itself when stock returns. False: SMS is not connected or the message is switched off.
    automatic: bool,
    waits: Vec<Wait>,
}

async fn list_now(db: &PgPool, settings: &Settings) -> Result<List, ApiError> {
    let waits = db::stock_waits::waiting(db, MOST)
        .await?
        .into_iter()
        .map(|wait| Wait {
            id: wait.id,
            variant_id: wait.variant_id,
            product_title: wait.product_title,
            variant_title: wait.variant_title,
            phone: wait.phone,
            asked_at: wait.asked_at,
            typed_in: wait.typed_in,
            available: wait.available,
        })
        .collect();
    Ok(List {
        automatic: stock_waits::automatic(db, &settings.messaging).await?,
        waits,
    })
}

#[utoipa::path(
    get,
    operation_id = "stock_waits_list",
    path = "/admin/stock-waits",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(list_now(&db, &settings).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = StockWaitNew)]
pub struct New {
    variant_id: Uuid,
    #[validate(length(max = 30_u64))]
    phone: String,
}

/// Adding a number already waiting changes nothing.
#[utoipa::path(
    post,
    operation_id = "stock_waits_add",
    path = "/admin/stock-waits",
    request_body = New,
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<New>,
) -> Result<impl IntoResponse, ApiError> {
    let phone = Phone::parse(new.phone.trim()).map_err(|_| {
        ApiError::invalid("Enter a valid mobile number (like 7000 0000)").at("phone")
    })?;
    let out = db::stock_waits::sold_out(&db, new.variant_id)
        .await?
        .ok_or_else(|| ApiError::invalid("An item is not on sale. Publish it first"))?;
    if !out {
        return Err(ApiError::invalid("This item is in stock now"));
    }
    db::stock_waits::add(&db, new.variant_id, phone.as_str(), Some(by.staff.id)).await?;
    Ok(Json(list_now(&db, &settings).await?))
}

#[utoipa::path(
    delete,
    operation_id = "stock_waits_remove",
    path = "/admin/stock-waits/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn remove(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| ApiError::not_found("Not found"))?;
    db::stock_waits::remove(&db, id).await?;
    Ok(Json(list_now(&db, &settings).await?))
}
