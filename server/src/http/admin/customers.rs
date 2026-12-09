//! Customers, the owner's. Read only: a customer is a mobile number that has ordered.

use axum::Json;
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;

use crate::db::customers;
use crate::domain::messages::is_real_email;
use crate::domain::order::Status;
use crate::http::error::ApiError;
use crate::http::store::Params;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Customer)]
struct Shown {
    phone: String,
    /// As on their latest order, like `district`.
    name: String,
    district: String,
    /// Their latest real e-mail address, when they gave one.
    email: Option<String>,
    /// Every order, cancelled ones too.
    orders: i64,
    /// Orders that are not cancelled or returned, delivery included.
    sales_paisa: i64,
    first_at: DateTime<Utc>,
    last_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CustomerList)]
struct Listed {
    items: Vec<Shown>,
    count: i64,
    offset: u32,
    limit: u32,
}

#[utoipa::path(
    get,
    operation_id = "customers_list",
    path = "/admin/customers",
    params(("q" = Option<String>, Query, description = "part of a name or mobile number"), ("limit" = Option<u32>, Query), ("offset" = Option<u32>, Query)),
    responses((status = 200, body = Listed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(50, 200)?;
    let words = params
        .one("q")
        .map(str::trim)
        .filter(|text| !text.is_empty());
    let sales: Vec<&str> = Status::ALL
        .into_iter()
        .filter(|status| status.counts_as_sale())
        .map(Status::as_str)
        .collect();
    let (people, count) =
        customers::page(&db, &sales, words, i64::from(limit), i64::from(offset)).await?;
    Ok(Json(Listed {
        items: people
            .into_iter()
            .map(|c| Shown {
                phone: c.phone,
                name: c.name,
                district: c.district,
                email: c.email.filter(|e| is_real_email(e)),
                orders: c.orders,
                sales_paisa: c.sales_paisa,
                first_at: c.first_at,
                last_at: c.last_at,
            })
            .collect(),
        count,
        offset,
        limit,
    }))
}
