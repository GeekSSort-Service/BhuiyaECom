//! Delivery options and the payment steps before an order.

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::response::IntoResponse;
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use super::Params;
use super::cart::{code, option_id, option_name, sums};
use crate::carts;
use crate::db;
use crate::domain::totals::{Zone, delivery_fee};
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::http::wire::{self, Taka};

pub const CASH_ON_DELIVERY: &str = "pp_system_default";
const COLLECTION: &str = "pay_col";

/// What each delivery choice costs for this cart now. The same sum the order will use.
pub async fn shipping_options(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let token = params
        .one("cart_id")
        .ok_or_else(|| ApiError::invalid("Invalid request: cart_id is needed"))?;
    let cart = carts::find(&db, token).await?;
    let lines = {
        let mut connection = db.acquire().await?;
        db::cart::lines(&mut connection, cart.id).await?
    };
    let charges = db::settings::delivery(&db).await?;
    let tax = db::settings::tax(&db).await?;
    let off = code(&db, &cart, &lines).await?.map(|(_, off)| off);
    let sums = sums(&cart, &lines, charges, &tax, off)?.totals;
    // free delivery counts the items after the discount, like the order (`totals::priced`)
    let items = sums
        .items
        .checked_sub(sums.discount)
        .map_err(|error| ApiError::internal(&error))?;

    #[derive(serde::Serialize)]
    struct Choice {
        id: &'static str,
        name: &'static str,
        amount: Taka,
    }
    let choices: Vec<Choice> = [Zone::InsideDhaka, Zone::OutsideDhaka]
        .into_iter()
        .map(|zone| Choice {
            id: option_id(zone),
            name: option_name(zone),
            amount: Taka(delivery_fee(zone, items, charges)),
        })
        .collect();
    #[derive(serde::Serialize)]
    struct List {
        shipping_options: Vec<Choice>,
        count: u32,
        offset: u32,
        limit: u32,
    }
    Ok(Json(List {
        shipping_options: choices,
        count: 2,
        offset: 0,
        limit: 2,
    }))
}

pub async fn payment_providers() -> Json<Value> {
    Json(
        json!({ "payment_providers": [{ "id": CASH_ON_DELIVERY }], "count": 1_u32, "offset": 0_u32, "limit": 20_u32 }),
    )
}

#[derive(Deserialize, Validate)]
pub struct ForCart {
    cart_id: String,
}

fn collection(id: Uuid) -> Json<Value> {
    Json(json!({ "payment_collection": { "id": wire::id(COLLECTION, id) } }))
}

/// Cash on delivery is the only way to pay, so nothing is stored. The same cart always gets the same collection id, and
/// that id does not give away the cart's.
pub async fn payment_collection(
    State(db): State<PgPool>,
    Body(body): Body<ForCart>,
) -> Result<impl IntoResponse, ApiError> {
    let cart = carts::find(&db, &body.cart_id).await?;
    Ok(collection(cart.id))
}

#[derive(Deserialize, Validate)]
pub struct Session {
    provider_id: String,
}

pub async fn payment_session(
    State(db): State<PgPool>,
    Path(id): Path<String>,
    Body(body): Body<Session>,
) -> Result<impl IntoResponse, ApiError> {
    if body.provider_id != CASH_ON_DELIVERY {
        return Err(ApiError::invalid(
            "Invalid request: only cash on delivery is available",
        ));
    }
    let missing = || ApiError::not_found("Payment collection not found");
    let cart = wire::parse_id(COLLECTION, &id).ok_or_else(missing)?;
    let there: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM carts WHERE id = $1)")
        .bind(cart)
        .fetch_one(&db)
        .await?;
    if there {
        Ok(collection(cart))
    } else {
        Err(missing())
    }
}
