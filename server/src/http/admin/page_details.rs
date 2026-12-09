//! A product's page details (spec/08 §3.3, §4.4): benefits, how to use, facts, questions, videos, and the
//! prescription-medicine switch. The owner's. The website reads them as the product's `metadata` (`kc_*` keys).

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::page_details::Page;
use crate::domain::page_details::{CHECKLIST, PageDetails};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductPageDetails)]
struct Read {
    title: String,
    details: PageDetails,
    /// A prescription medicine: shown on the website, not sold online.
    restricted: bool,
    /// How many of the nine parts of a complete page are filled in.
    filled: u8,
    /// The parts still empty, in plain words.
    missing: Vec<&'static str>,
    /// Shown for information: the old price is set on the variant, the expiry on the Inventory screen.
    mrp_paisa: Option<i64>,
    expiry: Option<String>,
}

fn read(page: Page) -> Read {
    let missing = page.details.missing(page.description.as_deref());
    let filled = u8::try_from(CHECKLIST.len().saturating_sub(missing.len())).unwrap_or(0);
    Read {
        title: page.title,
        details: page.details,
        restricted: page.restricted,
        filled,
        missing,
        mrp_paisa: page.mrp_paisa,
        expiry: page.expiry,
    }
}

fn id_of(text: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(text).map_err(|_| ApiError::not_found("No such product"))
}

async fn answer(db: &PgPool, id: Uuid) -> Result<Json<Read>, ApiError> {
    let page = db::page_details::read(db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("No such product"))?;
    Ok(Json(read(page)))
}

#[utoipa::path(
    get,
    operation_id = "page_details_read",
    path = "/admin/products/{id}/page",
    params(("id" = String, Path)),
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    answer(&db, id_of(&id)?).await
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = ProductPageDetailsChange)]
pub struct Change {
    /// Replaces every detail: an empty box empties that part.
    details: PageDetails,
    restricted: bool,
}

#[utoipa::path(
    post,
    operation_id = "page_details_change",
    path = "/admin/products/{id}/page",
    params(("id" = String, Path)),
    request_body = Change,
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let id = id_of(&id)?;
    change
        .details
        .check()
        .map_err(|problem| ApiError::invalid(problem.words()))?;
    let details = change.details.normalized();
    if !db::page_details::save(&db, id, &details, change.restricted, by.staff.id).await? {
        return Err(ApiError::not_found("No such product"));
    }
    answer(&db, id).await
}

/// The details as the website reads them in a product's `metadata`: only the parts with something in them, and
/// `kc_restricted` only when it is on.
pub fn metadata(details: &PageDetails, restricted: bool) -> Map<String, Value> {
    let mut map = Map::new();
    for (key, text) in [
        ("kc_highlights", &details.highlights),
        ("kc_who", &details.who),
        ("kc_how_to_use", &details.how_to_use),
        ("kc_ingredients", &details.ingredients),
        ("kc_warnings", &details.warnings),
        ("kc_origin", &details.origin),
        ("kc_importer", &details.importer),
        ("kc_net_qty", &details.net_qty),
        ("kc_batch", &details.batch),
    ] {
        if !text.is_empty() {
            map.insert(key.to_owned(), text.clone().into());
        }
    }
    if let Some(days) = details.refill_days {
        map.insert("kc_refill_days".to_owned(), days.into());
    }
    if !details.faq.is_empty() {
        map.insert(
            "kc_faq".to_owned(),
            serde_json::to_value(&details.faq).unwrap_or_default(),
        );
    }
    if !details.videos.is_empty() {
        map.insert(
            "kc_videos".to_owned(),
            serde_json::to_value(&details.videos).unwrap_or_default(),
        );
    }
    if restricted {
        map.insert("kc_restricted".to_owned(), true.into());
    }
    map
}
