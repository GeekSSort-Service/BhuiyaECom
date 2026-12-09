//! Reviews for the owner (spec/08 §2.20, spec/06 3.8): what waits for approval, publishing, hiding and the public reply.
//! The owner's alone. A review's words, stars and pictures are never changed here (rule V4).

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::reviews::{Filter, Row};
use crate::domain::activity::Kind;
use crate::domain::review::{self, Status};
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReviewProduct)]
struct Product {
    id: Uuid,
    title: String,
    thumbnail: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Review)]
struct Shown {
    id: Uuid,
    product: Product,
    name: String,
    /// Never shown on the website.
    phone: String,
    /// 1 to 5.
    rating: i32,
    title: Option<String>,
    body: String,
    /// Addresses of the buyer's pictures.
    images: Vec<String>,
    helpful: i32,
    verified: bool,
    /// pending, published or hidden
    status: String,
    /// The shop's public reply.
    reply: Option<String>,
    created_at: DateTime<Utc>,
}

fn shown(row: Row, public_url: &str) -> Shown {
    let review = row.review;
    Shown {
        id: review.id,
        product: Product {
            id: review.product_id,
            title: row.product_title,
            thumbnail: row
                .product_thumbnail
                .map(|path| format!("{public_url}{path}")),
        },
        images: review
            .images
            .iter()
            .map(|path| format!("{public_url}{path}"))
            .collect(),
        name: review.name,
        phone: review.phone,
        rating: review.rating,
        title: review.title,
        body: review.body,
        helpful: review.helpful,
        verified: review.verified,
        status: review.status,
        reply: review.reply,
        created_at: review.created_at,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReviewCounts)]
struct Counts {
    pending: i64,
    published: i64,
    hidden: i64,
    all: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Reviews)]
struct Listed {
    /// Newest first.
    reviews: Vec<Shown>,
    /// How many match the filters.
    count: i64,
    /// How many are in each tab, whatever the filters.
    counts: Counts,
}

#[utoipa::path(
    get,
    operation_id = "reviews_list",
    path = "/admin/reviews",
    params(
        ("status" = Option<String>, Query, description = "pending (the default), published, hidden or all"),
        ("product_id" = Option<Uuid>, Query),
        ("rating" = Option<i32>, Query, description = "1 to 5"),
        ("q" = Option<String>, Query, description = "part of the name, title or words"),
        ("limit" = Option<u32>, Query),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = Listed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(20, 100)?;
    let status = match params.one("status").unwrap_or("pending") {
        "all" => None,
        word => Some(
            Status::parse(word)
                .ok_or_else(|| ApiError::invalid("Invalid request: unknown status"))?
                .as_str()
                .to_owned(),
        ),
    };
    let product = params
        .one("product_id")
        .map(|id| Uuid::parse_str(id).map_err(|_| ApiError::invalid("Invalid request: product_id")))
        .transpose()?;
    let rating = params
        .one("rating")
        .map(|text| {
            text.parse::<i32>()
                .ok()
                .filter(|stars| (1_i32..=5_i32).contains(stars))
                .ok_or_else(|| ApiError::invalid("Invalid request: rating must be 1 to 5"))
        })
        .transpose()?;
    let filter = Filter {
        status,
        product,
        rating,
        words: params
            .one("q")
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_owned),
    };
    let (rows, count) =
        db::reviews::page(&db, &filter, i64::from(limit), i64::from(offset)).await?;
    let mut counts = Counts {
        pending: 0,
        published: 0,
        hidden: 0,
        all: 0,
    };
    for (status, n) in db::reviews::counts(&db).await? {
        match Status::parse(&status) {
            Some(Status::Pending) => counts.pending = n,
            Some(Status::Published) => counts.published = n,
            Some(Status::Hidden) => counts.hidden = n,
            None => {}
        }
        counts.all = counts.all.saturating_add(n);
    }
    Ok(Json(Listed {
        reviews: rows
            .into_iter()
            .map(|row| shown(row, &settings.public_url))
            .collect(),
        count,
        counts,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ReviewChange {
    /// pending, published or hidden
    #[serde(default)]
    status: Option<String>,
    /// The shop's public reply, up to 1000 letters. Empty or `null` takes it away; left out keeps it.
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    reply: Option<Option<String>>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReviewOne)]
struct One {
    review: Shown,
}

#[utoipa::path(
    post,
    operation_id = "reviews_change",
    path = "/admin/reviews/{id}",
    params(("id" = Uuid, Path)),
    request_body = ReviewChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Publishes, hides or sends back to waiting, and sets the public reply. One History line.
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(change): Body<ReviewChange>,
) -> Result<impl IntoResponse, ApiError> {
    let status = change
        .status
        .as_deref()
        .map(|word| {
            Status::parse(word).ok_or_else(|| ApiError::invalid("Invalid request: unknown status"))
        })
        .transpose()?;
    let reply = change
        .reply
        .as_ref()
        .map(|reply| reply.as_deref().filter(|text| !text.is_empty()));
    if let Some(problem) = reply.flatten().and_then(review::reply_problem) {
        return Err(ApiError::invalid(problem));
    }

    let mut transaction = db.begin().await?;
    let before = db::reviews::lock(&mut transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("Review not found"))?;
    let new_status: &str = match status {
        Some(status) => status.as_str(),
        None => &before.status,
    };
    let new_reply = reply.unwrap_or(before.reply.as_deref());

    let mut said: Vec<String> = Vec::new();
    if new_status != before.status
        && let Some(status) = Status::parse(new_status)
    {
        said.push(status.shown().to_owned());
    }
    if new_reply != before.reply.as_deref() {
        said.push(match new_reply {
            Some(text) => format!("Reply: {text}"),
            None => "Reply taken away".to_owned(),
        });
    }
    if !said.is_empty() {
        db::reviews::moderate(&mut transaction, id, new_status, new_reply).await?;
        let product = db::activity::product_title(&mut transaction, before.product_id).await?;
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::ReviewChange,
            &format!("Review of {product} by {}", before.name),
            Some(&said.join(" · ")),
        )
        .await?;
    }
    transaction.commit().await?;

    let row = db::reviews::one(&db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("Review not found"))?;
    Ok(Json(One {
        review: shown(row, &settings.public_url),
    }))
}
