//! The earlier counter sales, for the owner: the days asked (the last 30 when none), or a search through all of them
//! by receipt number, mobile number or name. Only reads.

use axum::Json;
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Days, NaiveDate, Utc};
use serde::Serialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::db::counter::PastFilter;
use crate::domain::counter::{SalesSearch, sales_search};
use crate::http::admin::history::day;
use crate::http::error::ApiError;
use crate::http::store::Params;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PastSale)]
struct Sale {
    id: Uuid,
    /// `KC-<number>`
    receipt: String,
    created_at: DateTime<Utc>,
    name: Option<String>,
    phone: Option<String>,
    /// `2 × Fan, 1 × Brush`
    items: String,
    pieces: i64,
    cash_paisa: i64,
    bkash_paisa: i64,
    card_paisa: i64,
    /// Sold on credit.
    due_paisa: i64,
    total_paisa: i64,
    /// Given back since, or taken off what was owed.
    returned_paisa: i64,
    sold_by: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PastSales)]
struct Listed {
    /// The days asked, both included. Not used by a search.
    from: NaiveDate,
    to: NaiveDate,
    /// A search looks through every day.
    searched: bool,
    /// Of everything found, not of this page.
    count: i64,
    /// Less what was given back.
    total_paisa: i64,
    sales: Vec<Sale>,
}

#[utoipa::path(
    get,
    operation_id = "counter_past_sales",
    path = "/admin/counter-sales",
    params(
        ("from" = Option<String>, Query, description = "2026-11-01; 29 days before `to` if left out"),
        ("to" = Option<String>, Query, description = "today if left out"),
        ("q" = Option<String>, Query, description = "receipt (KC-209 or 209), mobile number or name; looks through every day"),
        ("limit" = Option<u32>, Query),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = Listed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(50, 200)?;
    let to = match day(&params, "to")? {
        Some(to) => to,
        None => db::dashboard::today(&db).await?,
    };
    let from = match day(&params, "from")? {
        Some(from) => from,
        None => to
            .checked_sub_days(Days::new(29))
            .ok_or_else(|| ApiError::invalid("Invalid request: to is too early"))?,
    };
    if from > to {
        return Err(ApiError::invalid("Invalid request: from is after to"));
    }
    let search = params.one("q").and_then(sales_search);
    let searched = search.is_some();
    let filter = match search {
        None => PastFilter {
            from: Some(from),
            to: Some(to),
            ..PastFilter::default()
        },
        Some(SalesSearch::Receipt(number)) => PastFilter {
            number: Some(number),
            ..PastFilter::default()
        },
        Some(SalesSearch::Phone(phone)) => PastFilter {
            phone: Some(phone),
            ..PastFilter::default()
        },
        Some(SalesSearch::Name(name)) => PastFilter {
            name: Some(name),
            ..PastFilter::default()
        },
    };
    let (found, count, total_paisa) =
        db::counter::past(&db, &filter, i64::from(limit), i64::from(offset)).await?;
    Ok(Json(Listed {
        from,
        to,
        searched,
        count,
        total_paisa,
        sales: found
            .into_iter()
            .map(|s| Sale {
                id: s.id,
                receipt: format!("KC-{}", s.number),
                created_at: s.created_at,
                name: s.name,
                phone: s.phone,
                items: s.items,
                pieces: s.pieces,
                cash_paisa: s.cash_paisa,
                bkash_paisa: s.bkash_paisa,
                card_paisa: s.card_paisa,
                due_paisa: s.due_paisa,
                total_paisa: s.total_paisa,
                returned_paisa: s.returned_paisa,
                sold_by: s.sold_by,
            })
            .collect(),
    }))
}
