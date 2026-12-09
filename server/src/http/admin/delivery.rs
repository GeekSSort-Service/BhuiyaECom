//! The delivery charges, the owner's. Paisa like every admin amount, but whole taka only: the website prints them
//! without decimals.

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use crate::db;
use crate::db::settings::{FREE_OVER, INSIDE_FEE, OUTSIDE_FEE};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::http::wire::Taka;

/// 10,000 taka for a fee, a million for free delivery.
const MOST_FEE: i64 = 1_000_000;
const MOST_FREE_OVER: i64 = 100_000_000;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DeliveryCharges)]
struct Charges {
    inside_fee_paisa: i64,
    outside_fee_paisa: i64,
    free_over_paisa: i64,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = DeliveryChange)]
pub struct Change {
    inside_fee_paisa: Option<i64>,
    outside_fee_paisa: Option<i64>,
    free_over_paisa: Option<i64>,
}

async fn current(db: &PgPool) -> Result<Charges, ApiError> {
    let charges = db::settings::delivery(db).await?;
    Ok(Charges {
        inside_fee_paisa: charges.inside.paisa(),
        outside_fee_paisa: charges.outside.paisa(),
        free_over_paisa: charges.free_over.paisa(),
    })
}

#[utoipa::path(
    get,
    operation_id = "delivery_read",
    path = "/admin/delivery",
    responses((status = 200, body = Charges), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(current(&db).await?))
}

#[utoipa::path(
    post,
    operation_id = "delivery_change",
    path = "/admin/delivery",
    request_body = Change,
    responses((status = 200, body = Charges), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let mut values = Vec::new();
    for (key, field, value, most) in [
        (
            INSIDE_FEE,
            "inside_fee_paisa",
            change.inside_fee_paisa,
            MOST_FEE,
        ),
        (
            OUTSIDE_FEE,
            "outside_fee_paisa",
            change.outside_fee_paisa,
            MOST_FEE,
        ),
        (
            FREE_OVER,
            "free_over_paisa",
            change.free_over_paisa,
            MOST_FREE_OVER,
        ),
    ] {
        let Some(value) = value else { continue };
        let whole_taka = value.checked_rem(100) == Some(0);
        if !(0_i64..=most).contains(&value) || !whole_taka {
            return Err(
                ApiError::invalid("Delivery amounts must be whole taka, 0 or more").at(field),
            );
        }
        values.push((key, value));
    }
    db::settings::save(&db, &values, by.staff.id).await?;
    Ok(Json(current(&db).await?))
}

/// `GET /store/kc/delivery`: what the website prints, read from the same settings the checkout charges.
pub async fn printed(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    #[derive(Serialize)]
    struct Fees {
        inside_fee: Taka,
        outside_fee: Taka,
        free_over: Taka,
    }
    #[derive(Serialize)]
    struct Delivery {
        delivery: Fees,
    }
    let charges = db::settings::delivery(&db).await?;
    Ok(Json(Delivery {
        delivery: Fees {
            inside_fee: Taka(charges.inside),
            outside_fee: Taka(charges.outside),
            free_over: Taka(charges.free_over),
        },
    }))
}
