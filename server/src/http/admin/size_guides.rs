//! The owner's size guides: a measurement table and the categories whose products show it. The owner only.

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::size_guides::Table;
use crate::domain::activity::Kind;
use crate::domain::size_guide;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SizeGuide)]
struct Guide {
    id: Uuid,
    title: String,
    columns: Vec<String>,
    rows: Vec<Vec<String>>,
    note: String,
    category_ids: Vec<Uuid>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SizeGuideCategory)]
struct Category {
    id: Uuid,
    /// With the parent's name first: "Clothes › Men".
    name: String,
    size_guide_id: Option<Uuid>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SizeGuides)]
struct List {
    guides: Vec<Guide>,
    categories: Vec<Category>,
}

async fn list_now(db: &PgPool) -> Result<List, ApiError> {
    let guides = db::size_guides::all(db)
        .await?
        .into_iter()
        .map(|guide| Guide {
            id: guide.id,
            title: guide.title,
            columns: guide.columns.0,
            rows: guide.rows.0,
            note: guide.note,
            category_ids: guide.category_ids,
        })
        .collect();
    let categories = db::size_guides::categories(db)
        .await?
        .into_iter()
        .map(|(id, name, size_guide_id)| Category {
            id,
            name,
            size_guide_id,
        })
        .collect();
    Ok(List { guides, categories })
}

#[utoipa::path(
    get,
    operation_id = "size_guides_list",
    path = "/admin/size-guides",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(list_now(&db).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = SizeGuideSave)]
pub struct Save {
    /// One press of Save when making a guide; ignored when changing one.
    request_id: Uuid,
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(max = 80_u64))]
    title: String,
    columns: Vec<String>,
    rows: Vec<Vec<String>>,
    #[serde(default, deserialize_with = "extract::trimmed")]
    #[validate(length(max = 500_u64))]
    note: String,
    /// The categories whose products show it; each category has one guide.
    #[validate(length(max = 500_u64))]
    category_ids: Vec<Uuid>,
}

/// Saves the table and its categories together. `id`: the guide to change; `None`: a new one.
async fn save(db: &PgPool, by: Uuid, id: Option<Uuid>, mut sent: Save) -> Result<List, ApiError> {
    for cell in sent
        .columns
        .iter_mut()
        .chain(sent.rows.iter_mut().flatten())
    {
        *cell = cell.trim().to_owned();
    }
    if let Some(problem) = size_guide::problem(&sent.title, &sent.columns, &sent.rows) {
        return Err(ApiError::invalid(problem.to_string()));
    }
    let table = Table {
        title: &sent.title,
        columns: &sent.columns,
        rows: &sent.rows,
        note: &sent.note,
    };
    let mut transaction = db.begin().await?;
    let guide = match id {
        Some(id) => {
            if !db::size_guides::update(&mut transaction, id, &table).await? {
                return Err(ApiError::not_found("Size guide not found"));
            }
            id
        }
        None => match db::size_guides::insert(&mut transaction, sent.request_id, &table).await? {
            Some(id) => id,
            // saved already by an earlier press
            None => return list_now(db).await,
        },
    };
    if !db::size_guides::assign(&mut transaction, guide, &sent.category_ids).await? {
        return Err(ApiError::invalid(
            "A category is not there any more. Refresh the page.",
        ));
    }
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::SizeGuideChange,
        &format!("Size guide: {}", sent.title),
        Some("saved"),
    )
    .await?;
    transaction.commit().await?;
    list_now(db).await
}

#[utoipa::path(
    post,
    operation_id = "size_guides_add",
    path = "/admin/size-guides",
    request_body = Save,
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(sent): Body<Save>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(save(&db, by.staff.id, None, sent).await?))
}

fn guide_id(text: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(text).map_err(|_| ApiError::not_found("Size guide not found"))
}

#[utoipa::path(
    post,
    operation_id = "size_guides_change",
    path = "/admin/size-guides/{id}",
    params(("id" = String, Path)),
    request_body = Save,
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(sent): Body<Save>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(
        save(&db, by.staff.id, Some(guide_id(&id)?), sent).await?,
    ))
}

#[utoipa::path(
    delete,
    operation_id = "size_guides_remove",
    path = "/admin/size-guides/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let id = guide_id(&id)?;
    let mut transaction = db.begin().await?;
    if let Some(title) = db::size_guides::remove(&mut transaction, id).await? {
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::SizeGuideChange,
            &format!("Size guide: {title}"),
            Some("removed"),
        )
        .await?;
        transaction.commit().await?;
    }
    Ok(Json(list_now(&db).await?))
}
