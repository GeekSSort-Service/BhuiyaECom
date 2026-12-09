//! Products and their variants, for the owner. Amounts are whole paisa, as integers.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;
use validator::{Validate, ValidationError};

use super::{database_refusal, random_suffix, uploads, valid_handle};
use crate::db::activity;
use crate::db::catalogue::{self, Filter, Whole};
use crate::db::stock::{self, CountError};
use crate::domain::activity::Kind;
use crate::domain::handle::slug;
use crate::domain::inventory::is_month;
use crate::domain::money::Money;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

/// A thousand million taka: far above any real price, far below where sums could overflow.
const MOST_PAISA: i64 = 100_000_000_000;
const MOST_PIECES: i32 = 1_000_000;

// ---- what goes out ----

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Product)]
struct Shown {
    id: Uuid,
    handle: String,
    title: String,
    subtitle: Option<String>,
    description: Option<String>,
    status: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    categories: Vec<CategoryRef>,
    images: Vec<Image>,
    videos: Vec<Video>,
    variants: Vec<Variant>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductCategoryRef)]
struct CategoryRef {
    id: Uuid,
    name: String,
    handle: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductImage)]
struct Image {
    id: Uuid,
    path: String,
    url: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductVideo)]
struct Video {
    id: Uuid,
    path: String,
    url: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Variant)]
struct Variant {
    id: Uuid,
    title: String,
    sku: Option<String>,
    barcode: Option<String>,
    price_paisa: i64,
    compare_at_paisa: Option<i64>,
    cost_paisa: Option<i64>,
    counted: bool,
    on_hand: i32,
    reserved: i32,
}

impl From<catalogue::Variant> for Variant {
    fn from(v: catalogue::Variant) -> Self {
        Variant {
            id: v.id,
            title: v.title,
            sku: v.sku,
            barcode: v.barcode,
            price_paisa: v.price_paisa,
            compare_at_paisa: v.compare_at_paisa,
            cost_paisa: v.cost_paisa,
            counted: v.stock_tracked,
            on_hand: v.on_hand,
            reserved: v.reserved,
        }
    }
}

fn shown(whole: Whole, public_url: &str) -> Shown {
    let p = whole.product;
    Shown {
        id: p.id,
        handle: p.handle,
        title: p.title,
        subtitle: p.subtitle,
        description: p.description,
        status: p.status,
        created_at: p.created_at,
        updated_at: p.updated_at,
        categories: whole
            .categories
            .into_iter()
            .map(|c| CategoryRef {
                id: c.id,
                name: c.name,
                handle: c.handle,
            })
            .collect(),
        images: whole
            .images
            .into_iter()
            .map(|i| Image {
                id: i.id,
                url: format!("{public_url}{}", i.url),
                path: i.url,
            })
            .collect(),
        videos: whole
            .videos
            .into_iter()
            .map(|v| Video {
                id: v.id,
                url: format!("{public_url}{}", v.url),
                path: v.url,
            })
            .collect(),
        variants: whole.variants.into_iter().map(Variant::from).collect(),
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductOne)]
struct One {
    product: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = VariantOne)]
struct OneVariant {
    variant: Variant,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductList)]
struct Many {
    products: Vec<Shown>,
    count: i64,
    offset: u32,
    limit: u32,
}

// ---- what comes in ----

#[derive(Deserialize, Clone, Copy, utoipa::ToSchema)]
#[schema(as = ProductStatus)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Draft,
    Published,
}

impl Status {
    fn as_str(self) -> &'static str {
        match self {
            Status::Draft => "draft",
            Status::Published => "published",
        }
    }
}

// `Serialize` because the validator reports the refused value
#[derive(Deserialize, Serialize, Validate, utoipa::ToSchema)]
pub struct NewVariant {
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(min = 1_u64, max = 100_u64))]
    title: String,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(min = 1_u64, max = 100_u64))]
    sku: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    // 4 to 64, the till's own rule
    #[validate(length(min = 4_u64, max = 64_u64))]
    barcode: Option<String>,
    #[validate(range(min = 0_i64, max = MOST_PAISA))]
    price_paisa: i64,
    #[validate(range(min = 0_i64, max = MOST_PAISA))]
    compare_at_paisa: Option<i64>,
    #[validate(range(min = 0_i64, max = MOST_PAISA))]
    cost_paisa: Option<i64>,
    /// Pieces on the shelf. Left out: this variant is not counted and sells without limit.
    #[validate(range(min = 0_i32, max = MOST_PIECES))]
    stock: Option<i32>,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = NewProduct)]
pub struct New {
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(min = 1_u64, max = 200_u64))]
    title: String,
    handle: Option<String>,
    #[validate(length(max = 200_u64))]
    subtitle: Option<String>,
    #[validate(length(max = 20_000_u64))]
    description: Option<String>,
    /// A draft until the owner says otherwise.
    status: Option<Status>,
    #[serde(default)]
    #[validate(length(max = 20_u64))]
    category_ids: Vec<Uuid>,
    #[serde(default)]
    #[validate(length(max = 20_u64), custom(function = "uploaded_pictures"))]
    images: Vec<String>,
    /// Up to 10 videos, as the paths `POST /admin/uploads/video` gave.
    #[serde(default)]
    #[validate(length(max = 10_u64), custom(function = "uploaded_videos"))]
    videos: Vec<String>,
    #[validate(length(min = 1_u64, max = 100_u64), nested)]
    variants: Vec<NewVariant>,
    /// The month printed on the pack, like `2027-03`. Left out: none yet.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(custom(function = "a_month"))]
    expiry: Option<String>,
}

fn a_month(text: &str) -> Result<(), ValidationError> {
    if is_month(text) {
        Ok(())
    } else {
        Err(ValidationError::new("a_month")
            .with_message("Choose the month and year printed on the pack".into()))
    }
}

// the validator hands over a reference to the field as it is
#[allow(clippy::ptr_arg)]
fn uploaded_pictures(paths: &Vec<String>) -> Result<(), ValidationError> {
    if paths.iter().all(|path| uploads::is_uploaded_path(path)) {
        Ok(())
    } else {
        Err(ValidationError::new("only_uploaded_pictures"))
    }
}

// the validator hands over a reference to the field as it is
#[allow(clippy::ptr_arg)]
fn uploaded_videos(paths: &Vec<String>) -> Result<(), ValidationError> {
    if paths
        .iter()
        .all(|path| uploads::is_uploaded_video_path(path))
    {
        Ok(())
    } else {
        Err(ValidationError::new("only_uploaded_videos"))
    }
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = ProductChange)]
pub struct Change {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(min = 1_u64, max = 200_u64))]
    title: Option<String>,
    handle: Option<String>,
    #[serde(default, deserialize_with = "extract::present")]
    subtitle: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    description: Option<Option<String>>,
    status: Option<Status>,
    #[validate(length(max = 20_u64))]
    category_ids: Option<Vec<Uuid>>,
    #[validate(length(max = 20_u64), custom(function = "uploaded_pictures"))]
    images: Option<Vec<String>>,
    /// Left out: the videos stay. An empty list takes them all off.
    #[validate(length(max = 10_u64), custom(function = "uploaded_videos"))]
    videos: Option<Vec<String>>,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct VariantChange {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(min = 1_u64, max = 100_u64))]
    title: Option<String>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    #[validate(length(min = 1_u64, max = 100_u64))]
    sku: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    // 4 to 64, the till's own rule
    #[validate(length(min = 4_u64, max = 64_u64))]
    barcode: Option<Option<String>>,
    #[validate(range(min = 0_i64, max = MOST_PAISA))]
    price_paisa: Option<i64>,
    #[serde(default, deserialize_with = "extract::present")]
    compare_at_paisa: Option<Option<i64>>,
    #[serde(default, deserialize_with = "extract::present")]
    cost_paisa: Option<Option<i64>>,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = StockCount)]
pub struct Count {
    /// Must be sent: a number, or `null` to stop counting.
    #[serde(default, deserialize_with = "extract::present")]
    count: Option<Option<i32>>,
}

// ---- handlers ----

fn id_of(text: &str, missing: &'static str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(text).map_err(|_| ApiError::not_found(missing))
}

async fn read(db: &PgPool, settings: &Settings, id: Uuid) -> Result<Json<One>, ApiError> {
    let whole = catalogue::one(db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("No such product"))?;
    Ok(Json(One {
        product: shown(whole, &settings.public_url),
    }))
}

#[utoipa::path(
    get,
    operation_id = "products_list",
    path = "/admin/products",
    params(("q" = Option<String>, Query), ("status" = Option<String>, Query), ("has_video" = Option<bool>, Query), ("limit" = Option<u32>, Query), ("offset" = Option<u32>, Query)),
    responses((status = 200, body = Many), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(20, 100)?;
    let filter = Filter {
        admin: true,
        status: params.one("status").map(str::to_owned),
        search: params.one("q").map(str::to_owned),
        has_video: params.one("has_video") == Some("true"),
        ..Filter::default()
    };
    let (found, count) = catalogue::page(&db, &filter, i64::from(limit), i64::from(offset)).await?;
    Ok(Json(Many {
        products: found
            .into_iter()
            .map(|whole| shown(whole, &settings.public_url))
            .collect(),
        count,
        offset,
        limit,
    }))
}

#[utoipa::path(
    get,
    operation_id = "products_one",
    path = "/admin/products/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    read(&db, &settings, id_of(&id, "No such product")?).await
}

#[utoipa::path(
    post,
    operation_id = "products_add",
    path = "/admin/products",
    request_body = New,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The product, its categories, pictures, variants and first counts: all of it or nothing.
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<New>,
) -> Result<impl IntoResponse, ApiError> {
    let handle = match new.handle {
        Some(handle) => valid_handle(handle)?,
        None => format!("{}-{}", slug(&new.title), random_suffix()),
    };
    let id = Uuid::now_v7();
    let mut transaction = db.begin().await?;

    sqlx::query(
        "INSERT INTO products (id, handle, title, subtitle, description, status, expiry, expiry_set_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7::text IS NULL THEN NULL ELSE now() END)",
    )
    .bind(id)
    .bind(handle)
    .bind(&new.title)
    .bind(&new.subtitle)
    .bind(&new.description)
    .bind(new.status.unwrap_or(Status::Draft).as_str())
    .bind(&new.expiry)
    .execute(&mut *transaction)
    .await
    .map_err(database_refusal)?;
    set_categories(&mut transaction, id, &new.category_ids).await?;
    set_images(&mut transaction, id, &new.images).await?;
    set_videos(&mut transaction, id, &new.videos).await?;
    for (n, variant) in new.variants.iter().enumerate() {
        add_one_variant(&mut transaction, id, variant, by.staff.id)
            .await
            .map_err(|error| match error {
                Refused::Barcode(owner) => {
                    taken_barcode(&owner).at(format!("variants[{n}].barcode"))
                }
                Refused::Other(error) => error,
            })?;
    }
    let title = format!("Product added: {}", new.title);
    activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ProductAdd,
        &title,
        None,
    )
    .await?;
    transaction.commit().await?;

    read(&db, &settings, id).await
}

async fn set_categories(
    transaction: &mut PgConnection,
    product: Uuid,
    categories: &[Uuid],
) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM product_categories WHERE product_id = $1")
        .bind(product)
        .execute(&mut *transaction)
        .await?;
    sqlx::query(
        "INSERT INTO product_categories (product_id, category_id)
         SELECT $1, id FROM unnest($2::uuid[]) AS given(id) GROUP BY id",
    )
    .bind(product)
    .bind(categories)
    .execute(transaction)
    .await
    .map_err(database_refusal)?;
    Ok(())
}

async fn set_images(
    transaction: &mut PgConnection,
    product: Uuid,
    paths: &[String],
) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM product_images WHERE product_id = $1")
        .bind(product)
        .execute(&mut *transaction)
        .await?;
    for (position, path) in (0_i32..).zip(paths) {
        sqlx::query(
            "INSERT INTO product_images (id, product_id, url, position) VALUES ($1, $2, $3, $4)",
        )
        .bind(Uuid::now_v7())
        .bind(product)
        .bind(path)
        .bind(position)
        .execute(&mut *transaction)
        .await?;
    }
    Ok(())
}

async fn set_videos(
    transaction: &mut PgConnection,
    product: Uuid,
    paths: &[String],
) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM product_videos WHERE product_id = $1")
        .bind(product)
        .execute(&mut *transaction)
        .await?;
    for (position, path) in (0_i32..).zip(paths) {
        sqlx::query(
            "INSERT INTO product_videos (id, product_id, url, position) VALUES ($1, $2, $3, $4)",
        )
        .bind(Uuid::now_v7())
        .bind(product)
        .bind(path)
        .bind(position)
        .execute(&mut *transaction)
        .await?;
    }
    Ok(())
}

/// Why a variant was not added: a barcode another product has (its title), or anything else.
enum Refused {
    Barcode(String),
    Other(ApiError),
}

impl<E: Into<ApiError>> From<E> for Refused {
    fn from(error: E) -> Self {
        Refused::Other(error.into())
    }
}

/// The words under the barcode box; the field is named by the caller.
fn taken_barcode(owner: &str) -> ApiError {
    ApiError::duplicate(format!("This barcode is already on \"{owner}\""))
}

/// The title of the product (and size) that has this barcode on another variant, if any. Two requests with the same
/// code wait for each other here until the first one's transaction ends, so only one of them can take it.
async fn barcode_owner(
    transaction: &mut PgConnection,
    code: &str,
    except: Option<Uuid>,
) -> Result<Option<String>, ApiError> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('variant_barcode:' || $1))")
        .bind(code)
        .execute(&mut *transaction)
        .await?;
    Ok(sqlx::query_scalar(
        "SELECT p.title || CASE WHEN v.title = 'Default' THEN '' ELSE ' (' || v.title || ')' END
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.barcode = $1 AND v.deleted_at IS NULL AND p.deleted_at IS NULL
           AND ($2::uuid IS NULL OR v.id <> $2)
         ORDER BY v.created_at LIMIT 1",
    )
    .bind(code)
    .bind(except)
    .fetch_optional(transaction)
    .await?)
}

async fn add_one_variant(
    transaction: &mut PgConnection,
    product: Uuid,
    new: &NewVariant,
    staff: Uuid,
) -> Result<Uuid, Refused> {
    if let Some(code) = &new.barcode
        && let Some(owner) = barcode_owner(transaction, code, None).await?
    {
        return Err(Refused::Barcode(owner));
    }
    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO variants (id, product_id, title, sku, barcode, price_paisa, compare_at_paisa, cost_paisa, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                 (SELECT COALESCE(max(position) + 1, 0) FROM variants WHERE product_id = $2))",
    )
    .bind(id)
    .bind(product)
    .bind(&new.title)
    .bind(&new.sku)
    .bind(&new.barcode)
    .bind(new.price_paisa)
    .bind(new.compare_at_paisa)
    .bind(new.cost_paisa)
    .execute(&mut *transaction)
    .await
    .map_err(database_refusal)?;
    if let Some(count) = new.stock {
        stock::set_count(transaction, id, Some(count), staff).await?;
    }
    Ok(id)
}

/// Locks the product while it is changed. `None` if there is no such product.
async fn lock(transaction: &mut PgConnection, product: Uuid) -> Result<(), ApiError> {
    sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(product)
    .fetch_optional(transaction)
    .await?
    .map(|_| ())
    .ok_or_else(|| ApiError::not_found("No such product"))
}

#[utoipa::path(
    post,
    operation_id = "products_change",
    path = "/admin/products/{id}",
    params(("id" = String, Path)),
    request_body = Change,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let id = id_of(&id, "No such product")?;
    let handle = change.handle.map(valid_handle).transpose()?;
    let touched: Vec<&str> = [
        (change.title.is_some(), "name"),
        (handle.is_some(), "address"),
        (
            change.subtitle.is_some() || change.description.is_some(),
            "text",
        ),
        (change.status.is_some(), "shown or hidden"),
        (change.category_ids.is_some(), "categories"),
        (change.images.is_some(), "photos"),
        (change.videos.is_some(), "videos"),
    ]
    .into_iter()
    .filter_map(|(sent, what)| sent.then_some(what))
    .collect();
    let mut transaction = db.begin().await?;
    lock(&mut transaction, id).await?;

    sqlx::query(
        "UPDATE products SET
             title = COALESCE($2, title),
             handle = COALESCE($3, handle),
             subtitle = CASE WHEN $4 THEN $5 ELSE subtitle END,
             description = CASE WHEN $6 THEN $7 ELSE description END,
             status = COALESCE($8, status),
             updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(change.title)
    .bind(handle)
    .bind(change.subtitle.is_some())
    .bind(change.subtitle.flatten())
    .bind(change.description.is_some())
    .bind(change.description.flatten())
    .bind(change.status.map(Status::as_str))
    .execute(&mut *transaction)
    .await
    .map_err(database_refusal)?;
    if let Some(categories) = change.category_ids {
        set_categories(&mut transaction, id, &categories).await?;
    }
    if let Some(images) = change.images {
        set_images(&mut transaction, id, &images).await?;
    }
    if let Some(videos) = change.videos {
        set_videos(&mut transaction, id, &videos).await?;
    }
    if !touched.is_empty() {
        let title = format!(
            "Product changed: {}",
            activity::product_title(&mut transaction, id).await?
        );
        activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::ProductChange,
            &title,
            Some(&touched.join(", ")),
        )
        .await?;
    }
    transaction.commit().await?;

    read(&db, &settings, id).await
}

#[utoipa::path(
    delete,
    operation_id = "products_remove",
    path = "/admin/products/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Old orders point at products, so nothing is really deleted. The codes (SKU) become free again.
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = id_of(&id, "No such product")?;
    let mut transaction = db.begin().await?;
    lock(&mut transaction, id).await?;
    sqlx::query("UPDATE products SET deleted_at = now(), status = 'draft', updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query("UPDATE variants SET deleted_at = now(), sku = NULL WHERE product_id = $1 AND deleted_at IS NULL")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    let title = format!(
        "Product removed: {}",
        activity::product_title(&mut transaction, id).await?
    );
    activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ProductRemove,
        &title,
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    post,
    operation_id = "products_add_variant",
    path = "/admin/products/{id}/variants",
    params(("id" = String, Path)),
    request_body = NewVariant,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add_variant(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(new): Body<NewVariant>,
) -> Result<impl IntoResponse, ApiError> {
    let id = id_of(&id, "No such product")?;
    let mut transaction = db.begin().await?;
    lock(&mut transaction, id).await?;
    add_one_variant(&mut transaction, id, &new, by.staff.id)
        .await
        .map_err(|error| match error {
            Refused::Barcode(owner) => taken_barcode(&owner).at("barcode"),
            Refused::Other(error) => error,
        })?;
    let title = format!(
        "Variant added: {}",
        activity::product_title(&mut transaction, id).await?
    );
    activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::VariantAdd,
        &title,
        Some(&new.title),
    )
    .await?;
    transaction.commit().await?;
    read(&db, &settings, id).await
}

#[utoipa::path(
    post,
    operation_id = "products_change_variant",
    path = "/admin/variants/{id}",
    params(("id" = String, Path)),
    request_body = VariantChange,
    responses((status = 200, body = OneVariant), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change_variant(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<VariantChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = id_of(&id, "No such variant")?;
    let amounts = [
        ("compare_at_paisa", change.compare_at_paisa.flatten()),
        ("cost_paisa", change.cost_paisa.flatten()),
    ];
    if let Some((field, _)) = amounts
        .iter()
        .find(|(_, a)| a.is_some_and(|a| !(0_i64..=MOST_PAISA).contains(&a)))
    {
        return Err(ApiError::invalid("Invalid request: an amount is out of range").at(*field));
    }

    let mut transaction = db.begin().await?;
    let before: Option<Priced> = sqlx::query_as(
        "SELECT title, sku, barcode, price_paisa, compare_at_paisa, cost_paisa FROM variants
         WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await?;
    let before = before.ok_or_else(|| ApiError::not_found("No such variant"))?;
    if let Some(Some(code)) = &change.barcode
        && before.barcode.as_ref() != Some(code)
        && let Some(owner) = barcode_owner(&mut transaction, code, Some(id)).await?
    {
        return Err(taken_barcode(&owner).at("barcode"));
    }

    let after: Priced = sqlx::query_as(
        "UPDATE variants SET
             title = COALESCE($2, title),
             sku = CASE WHEN $3 THEN $4 ELSE sku END,
             barcode = CASE WHEN $5 THEN $6 ELSE barcode END,
             price_paisa = COALESCE($7, price_paisa),
             compare_at_paisa = CASE WHEN $8 THEN $9 ELSE compare_at_paisa END,
             cost_paisa = CASE WHEN $10 THEN $11 ELSE cost_paisa END,
             updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING title, sku, barcode, price_paisa, compare_at_paisa, cost_paisa",
    )
    .bind(id)
    .bind(change.title)
    .bind(change.sku.is_some())
    .bind(change.sku.flatten())
    .bind(change.barcode.is_some())
    .bind(change.barcode.flatten())
    .bind(change.price_paisa)
    .bind(change.compare_at_paisa.is_some())
    .bind(change.compare_at_paisa.flatten())
    .bind(change.cost_paisa.is_some())
    .bind(change.cost_paisa.flatten())
    .fetch_one(&mut *transaction)
    .await
    .map_err(database_refusal)?;

    let changed = before.differences(&after);
    if !changed.is_empty() {
        let label = activity::variant_label(&mut transaction, id)
            .await?
            .unwrap_or_default();
        let title = format!("Price or code changed: {label}");
        activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::VariantChange,
            &title,
            Some(&changed),
        )
        .await?;
    }
    transaction.commit().await?;

    one_variant(&db, id).await
}

/// What History compares when a variant is changed.
#[derive(sqlx::FromRow)]
struct Priced {
    title: String,
    sku: Option<String>,
    barcode: Option<String>,
    price_paisa: i64,
    compare_at_paisa: Option<i64>,
    cost_paisa: Option<i64>,
}

impl Priced {
    /// `price ৳100 → ৳120; barcode`, or nothing.
    fn differences(&self, after: &Priced) -> String {
        let money = |amount: Option<i64>| {
            amount.map_or_else(|| "none".to_owned(), |a| Money::from_paisa(a).shown())
        };
        let mut changed = Vec::new();
        for (what, was, now) in [
            ("price", Some(self.price_paisa), Some(after.price_paisa)),
            ("old price", self.compare_at_paisa, after.compare_at_paisa),
            ("cost", self.cost_paisa, after.cost_paisa),
        ] {
            if was != now {
                changed.push(format!("{what} {} → {}", money(was), money(now)));
            }
        }
        if self.title != after.title {
            changed.push(format!("name {} → {}", self.title, after.title));
        }
        if self.sku != after.sku {
            changed.push("SKU".to_owned());
        }
        if self.barcode != after.barcode {
            changed.push("barcode".to_owned());
        }
        changed.join("; ")
    }
}

async fn one_variant(db: &PgPool, id: Uuid) -> Result<Json<OneVariant>, ApiError> {
    let variant = catalogue::variant(db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("No such variant"))?;
    Ok(Json(OneVariant {
        variant: variant.into(),
    }))
}

#[utoipa::path(
    delete,
    operation_id = "products_remove_variant",
    path = "/admin/variants/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn remove_variant(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = id_of(&id, "No such variant")?;
    let missing = || ApiError::not_found("No such variant");
    let mut transaction = db.begin().await?;
    let product = catalogue::variant(&mut *transaction, id)
        .await?
        .ok_or_else(missing)?
        .product_id;
    // two removals at once must not take the last two
    lock(&mut transaction, product).await?;
    let removed = sqlx::query(
        "UPDATE variants SET deleted_at = now(), sku = NULL WHERE id = $1 AND deleted_at IS NULL
         AND (SELECT count(*) FROM variants WHERE product_id = $2 AND deleted_at IS NULL) > 1",
    )
    .bind(id)
    .bind(product)
    .execute(&mut *transaction)
    .await?;
    if removed.rows_affected() == 0 {
        return Err(ApiError::invalid("A product needs at least one variant"));
    }
    let label = activity::variant_label(&mut transaction, id)
        .await?
        .unwrap_or_default();
    let title = format!("Variant removed: {label}");
    activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::VariantRemove,
        &title,
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    post,
    operation_id = "products_count",
    path = "/admin/variants/{id}/stock",
    params(("id" = String, Path)),
    request_body = Count,
    responses((status = 200, body = OneVariant), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn count(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(body): Body<Count>,
) -> Result<impl IntoResponse, ApiError> {
    let id = id_of(&id, "No such variant")?;
    let count = body
        .count
        .ok_or_else(|| ApiError::invalid("Invalid request: send count, a number or null"))?;
    if count.is_some_and(|n| !(0_i32..=MOST_PIECES).contains(&n)) {
        return Err(ApiError::invalid("Invalid request: count is out of range").at("count"));
    }
    let mut transaction = db.begin().await?;
    stock::set_count(&mut transaction, id, count, by.staff.id).await?;
    let label = activity::variant_label(&mut transaction, id)
        .await?
        .unwrap_or_default();
    let title = format!("Stock counted: {label}");
    let detail = match count {
        Some(1_i32) => "1 piece".to_owned(),
        Some(n) => format!("{n} pieces"),
        None => "no longer counted".to_owned(),
    };
    activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::StockCount,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    one_variant(&db, id).await
}

impl From<CountError> for ApiError {
    fn from(error: CountError) -> Self {
        match error {
            CountError::Held => ApiError::invalid(error.to_string()),
            CountError::NoSuchVariant => ApiError::not_found("No such variant"),
            CountError::Database(error) => error.into(),
        }
    }
}
