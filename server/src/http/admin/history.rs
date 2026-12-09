//! Who changed what. The owner's alone; read only.

use axum::Json;
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, NaiveDate, Utc};
use serde::Serialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::db::activity::{self, Filter};
use crate::domain::activity::AREAS;
use crate::http::error::ApiError;
use crate::http::store::Params;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = HistoryLine)]
struct Line {
    id: Uuid,
    /// The person's name; `null` for the program itself.
    by: Option<String>,
    kind: String,
    area: String,
    title: String,
    detail: Option<String>,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = HistoryPerson)]
struct Person {
    id: Uuid,
    name: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = History)]
struct Listed {
    items: Vec<Line>,
    count: i64,
    offset: u32,
    limit: u32,
    people: Vec<Person>,
}

/// A day typed as `2026-11-29`.
pub(crate) fn day(params: &Params, name: &str) -> Result<Option<NaiveDate>, ApiError> {
    params
        .one(name)
        .map(|text| {
            NaiveDate::parse_from_str(text, "%Y-%m-%d").map_err(|_| {
                ApiError::invalid(format!(
                    "Invalid request: {name} must be a day like 2026-11-29"
                ))
            })
        })
        .transpose()
}

#[utoipa::path(
    get,
    operation_id = "history_list",
    path = "/admin/history",
    params(
        ("q" = Option<String>, Query),
        ("area" = Option<String>, Query, description = "sales, stock, buying, customers or settings"),
        ("staff" = Option<String>, Query),
        ("from" = Option<String>, Query),
        ("to" = Option<String>, Query),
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
    let area = params
        .one("area")
        .map(|area| {
            AREAS
                .contains(&area)
                .then(|| area.to_owned())
                .ok_or_else(|| ApiError::invalid("Invalid request: unknown area"))
        })
        .transpose()?;
    let staff = params
        .one("staff")
        .map(|id| Uuid::parse_str(id).map_err(|_| ApiError::invalid("Invalid request: staff")))
        .transpose()?;
    let filter = Filter {
        area,
        words: params
            .one("q")
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_owned),
        staff,
        from: day(&params, "from")?,
        to: day(&params, "to")?,
    };

    let (lines, count) = activity::page(&db, &filter, i64::from(limit), i64::from(offset)).await?;
    let people = activity::people(&db).await?;
    Ok(Json(Listed {
        items: lines
            .into_iter()
            .map(|line| Line {
                id: line.id,
                by: line.by,
                kind: line.kind,
                area: line.area,
                title: line.title,
                detail: line.detail,
                created_at: line.created_at,
            })
            .collect(),
        count,
        offset,
        limit,
        people: people
            .into_iter()
            .map(|(id, name)| Person { id, name })
            .collect(),
    }))
}
