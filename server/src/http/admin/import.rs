//! Import products from a Shopify products file (spec/04 4.11, spec/08 §2.13). The owner's. The file is checked
//! first and nothing is saved but the check; pressing Import adds the new products in one transaction, once.

use std::collections::BTreeMap;

use axum::Json;
use axum::body::{Body, to_bytes};
use axum::extract::{Extension, Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::import::{Failed, Stored};
use crate::domain::import::{self, Check, Planned, Shop, State as RowState};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body as JsonBody;
use crate::http::store::Params;

/// Shopify's own limit for a products file is 15 MB.
const LARGEST: usize = 20 * 1024 * 1024;
const LONGEST_FILE_NAME: usize = 200;
/// How many added products the answer names.
const ADDED_SHOWN: i64 = 20;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ImportSummary)]
struct Summary {
    id: Uuid,
    file_name: String,
    /// `checked`: looked at, nothing added yet. `imported`: done.
    status: String,
    /// Products in the file.
    total: i32,
    /// Marked new at the check.
    to_create: i32,
    /// In the shop already at the check: left as they are.
    in_shop: i32,
    /// Rows with a problem: not imported.
    problems: i32,
    /// After the import: how many were added, and how many not.
    created: Option<i32>,
    skipped: Option<i32>,
    /// Whether priced products went straight onto the website.
    published: Option<bool>,
    /// Who checked the file.
    by: String,
    created_at: DateTime<Utc>,
    imported_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ImportCategoryCount)]
struct CategoryCount {
    /// "No category" for none.
    name: String,
    count: i32,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ImportAdded)]
struct Added {
    id: Uuid,
    title: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ImportRead)]
struct Read {
    import: Summary,
    /// Every product of the file, in the file's order.
    rows: Vec<Planned>,
    checks: Vec<Check>,
    /// Where the new products go, the most first.
    categories: Vec<CategoryCount>,
    /// After the import: the products not added, and why.
    failed: Vec<Failed>,
    /// After the import: the first products added.
    added: Vec<Added>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ImportList)]
struct List {
    /// The newest first.
    imports: Vec<Summary>,
}

fn small(n: usize) -> i32 {
    i32::try_from(n).unwrap_or(i32::MAX)
}

fn rows_of(stored: &Stored) -> Result<Vec<Planned>, ApiError> {
    serde_json::from_value(stored.plan.clone()).map_err(|error| ApiError::internal(&error))
}

fn summary(stored: &Stored, rows: &[Planned]) -> Summary {
    let counted = |state: RowState| small(rows.iter().filter(|r| r.state == state).count());
    Summary {
        id: stored.id,
        file_name: stored.file_name.clone(),
        status: stored.status.clone(),
        total: stored.total,
        to_create: counted(RowState::New),
        in_shop: counted(RowState::InShop),
        problems: counted(RowState::Problem),
        created: stored.created,
        skipped: stored.skipped,
        published: stored.published,
        by: stored.by.clone(),
        created_at: stored.created_at,
        imported_at: stored.imported_at,
    }
}

async fn read(db: &PgPool, id: Uuid) -> Result<Read, ApiError> {
    let stored = db::import::one(db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("No such import"))?;
    let rows = rows_of(&stored)?;
    let mut by_category: BTreeMap<String, i32> = BTreeMap::new();
    for row in rows.iter().filter(|r| r.state == RowState::New) {
        let name = row
            .category
            .clone()
            .unwrap_or_else(|| "No category".to_owned());
        let count = by_category.entry(name).or_insert(0_i32);
        *count = count.saturating_add(1);
    }
    let mut categories: Vec<CategoryCount> = by_category
        .into_iter()
        .map(|(name, count)| CategoryCount { name, count })
        .collect();
    categories.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
    let failed = match &stored.failed {
        Some(value) => {
            serde_json::from_value(value.clone()).map_err(|error| ApiError::internal(&error))?
        }
        None => Vec::new(),
    };
    let added = db::import::added(db, id, ADDED_SHOWN)
        .await?
        .into_iter()
        .map(|(id, title)| Added { id, title })
        .collect();
    Ok(Read {
        import: summary(&stored, &rows),
        checks: import::checks(&rows),
        rows,
        categories,
        failed,
        added,
    })
}

#[utoipa::path(
    post,
    operation_id = "import_check",
    path = "/admin/imports",
    params(
        ("key" = String, Query, description = "A new random id per press of Check: the same key again gives the same check"),
        ("file" = String, Query, description = "The file's name, for the list and History")
    ),
    request_body(content = String, content_type = "text/csv"),
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Reads the file and says what importing it would do. Adds no product.
pub async fn check(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    query: Query<Vec<(String, String)>>,
    body: Body,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let key = params
        .one("key")
        .and_then(|key| Uuid::parse_str(key).ok())
        .ok_or_else(|| ApiError::invalid("Invalid request: send key, a new id for this check"))?;
    let file_name: String = params
        .one("file")
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or("products.csv")
        .chars()
        .take(LONGEST_FILE_NAME)
        .collect();
    let bytes = to_bytes(body, LARGEST).await.map_err(|_| {
        ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "invalid_data",
            "The file can be at most 20 MB. Split it into smaller files.",
        )
    })?;
    let text = String::from_utf8(bytes.to_vec())
        .map_err(|_| ApiError::invalid("Save the file as CSV (UTF-8) and choose it again"))?;
    let items = import::items(&import::read_csv(&text))
        .map_err(|problem| ApiError::invalid(problem.words()))?;
    let now = db::import::shop_now(&db).await?;
    let plan = import::plan(
        &items,
        &Shop {
            products: &now.products,
            skus: &now.skus,
            categories: &now.categories,
        },
    );
    let id = db::import::keep(&db, key, &file_name, &plan, by.staff.id).await?;
    Ok(Json(read(&db, id).await?))
}

#[utoipa::path(
    get,
    operation_id = "import_list",
    path = "/admin/imports",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The last 20 files checked or imported.
pub async fn list(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let stored = db::import::latest(&db, 20).await?;
    let imports = stored
        .iter()
        .map(|s| rows_of(s).map(|rows| summary(s, &rows)))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(List { imports }))
}

fn id_of(text: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(text).map_err(|_| ApiError::not_found("No such import"))
}

#[utoipa::path(
    get,
    operation_id = "import_one",
    path = "/admin/imports/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(read(&db, id_of(&id)?).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = ImportStart)]
pub struct Start {
    /// Put the priced products on the website straight away. Products without a price always come in hidden.
    publish: bool,
}

#[utoipa::path(
    post,
    operation_id = "import_start",
    path = "/admin/imports/{id}/start",
    params(("id" = String, Path)),
    request_body = Start,
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Adds the products the check marked new, all in one go. Again: nothing more is added, the same result comes back.
pub async fn start(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    JsonBody(start): JsonBody<Start>,
) -> Result<impl IntoResponse, ApiError> {
    let id = id_of(&id)?;
    if !db::import::run(&db, id, start.publish, by.staff.id).await? {
        return Err(ApiError::not_found("No such import"));
    }
    Ok(Json(read(&db, id).await?))
}
