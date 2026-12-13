//! Collections, for the owner only: hand-picked lists of products the website shows in its top menu row. Each change is
//! one transaction with its History line.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;
use validator::Validate;

use super::valid_handle;
use crate::db::activity;
use crate::db::collections::{self as store, Collection, Fields, Member};
use crate::domain::activity::Kind;
use crate::domain::handle::slug;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

const TITLE_LETTERS: std::ops::RangeInclusive<usize> = 2..=60;
const LONGEST_DESCRIPTION: usize = 1000;
const LAST_POSITION: i32 = 9999;
/// More than this is a category, not a hand-picked list.
const MOST_PRODUCTS: usize = 500;

fn missing() -> ApiError {
    ApiError::not_found("That collection is not there")
}

fn parse(id: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(id).map_err(|_| missing())
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CollectionProduct)]
struct ShownProduct {
    id: Uuid,
    title: String,
    thumbnail: Option<String>,
    /// A draft is not shown on the website.
    published: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Collection)]
struct Shown {
    id: Uuid,
    /// The website's address: `/collections/<handle>`.
    handle: String,
    title: String,
    description: String,
    /// Smaller first on the website, then by title.
    position: i32,
    /// In the website's top menu row.
    in_menu: bool,
    /// Off: not on the website at all.
    active: bool,
    product_count: usize,
    /// In the order they were picked.
    products: Vec<ShownProduct>,
}

fn shown(collection: Collection, members: &[Member], public_url: &str) -> Shown {
    let products: Vec<ShownProduct> = members
        .iter()
        .filter(|member| member.collection_id == collection.id)
        .map(|member| ShownProduct {
            id: member.product_id,
            title: member.title.clone(),
            thumbnail: member
                .thumbnail
                .as_ref()
                .map(|path| format!("{public_url}{path}")),
            published: member.published,
        })
        .collect();
    Shown {
        product_count: products.len(),
        products,
        id: collection.id,
        handle: collection.handle,
        title: collection.title,
        description: collection.description,
        position: collection.position,
        in_menu: collection.in_menu,
        active: collection.active,
    }
}

async fn read_all(
    db: &mut PgConnection,
    id: Option<Uuid>,
    public_url: &str,
) -> Result<Vec<Shown>, ApiError> {
    let found = store::read(db, id).await?;
    let ids: Vec<Uuid> = found.iter().map(|collection| collection.id).collect();
    let members = store::members(db, &ids).await?;
    Ok(found
        .into_iter()
        .map(|collection| shown(collection, &members, public_url))
        .collect())
}

async fn read_one(db: &mut PgConnection, id: Uuid, public_url: &str) -> Result<Shown, ApiError> {
    read_all(db, Some(id), public_url)
        .await?
        .pop()
        .ok_or_else(missing)
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CollectionList)]
struct Many {
    /// Smallest position first, then by title; deleted ones are not listed.
    collections: Vec<Shown>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CollectionOne)]
struct One {
    collection: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CollectionAdded)]
struct Added {
    /// False when this key had already been used: nothing new was saved.
    created: bool,
    collection: Shown,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = NewCollection)]
pub struct New {
    #[serde(deserialize_with = "extract::trimmed")]
    title: String,
    /// Left out or empty: made from the title.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    handle: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed")]
    description: String,
    /// Left out: after the others.
    #[serde(default)]
    position: Option<i32>,
    /// On when not sent.
    #[serde(default)]
    in_menu: Option<bool>,
    /// On when not sent.
    #[serde(default)]
    active: Option<bool>,
    #[serde(default)]
    product_ids: Vec<Uuid>,
    /// Made by the screen for one press of "Save" on a new collection.
    key: Uuid,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = CollectionChange)]
pub struct Change {
    /// Only what is sent changes.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    title: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    handle: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    description: Option<String>,
    #[serde(default)]
    position: Option<i32>,
    #[serde(default)]
    in_menu: Option<bool>,
    #[serde(default)]
    active: Option<bool>,
    /// The whole list, replacing the old one.
    #[serde(default)]
    product_ids: Option<Vec<Uuid>>,
}

/// Everything a collection holds, checked together. The address and the products are checked in the transaction.
fn checked(fields: Fields) -> Result<Fields, ApiError> {
    if !TITLE_LETTERS.contains(&fields.title.chars().count()) {
        return Err(ApiError::invalid("A name is 2 to 60 letters").at("title"));
    }
    if fields.description.chars().count() > LONGEST_DESCRIPTION {
        return Err(ApiError::invalid("The description is at most 1000 letters").at("description"));
    }
    if fields
        .position
        .is_some_and(|position| !(0_i32..=LAST_POSITION).contains(&position))
    {
        return Err(ApiError::invalid("The position is a number from 0 to 9999").at("position"));
    }
    if fields.products.len() > MOST_PRODUCTS {
        return Err(ApiError::invalid("A collection has at most 500 products"));
    }
    let mut products = fields.products.clone();
    products.sort_unstable();
    products.dedup();
    if products.len() != fields.products.len() {
        return Err(ApiError::invalid("A product is in the collection twice"));
    }
    Ok(fields)
}

async fn products_there(transaction: &mut PgConnection, products: &[Uuid]) -> Result<(), ApiError> {
    let there = store::products_there(transaction, products).await?;
    if usize::try_from(there).ok() != Some(products.len()) {
        return Err(ApiError::invalid("A chosen product is not there"));
    }
    Ok(())
}

async fn typed_handle(
    transaction: &mut PgConnection,
    handle: String,
    id: Uuid,
) -> Result<String, ApiError> {
    let handle = valid_handle(handle)?;
    if !store::handle_free(transaction, &handle, id).await? {
        return Err(ApiError::duplicate("That address (handle) is already used").at("handle"));
    }
    Ok(handle)
}

async fn history(
    transaction: &mut PgConnection,
    by: &SignedIn,
    kind: Kind,
    title: &str,
    detail: Option<&str>,
) -> Result<(), ApiError> {
    activity::record(&mut *transaction, Some(by.staff.id), kind, title, detail).await?;
    Ok(())
}

#[utoipa::path(
    get,
    operation_id = "collections_list",
    path = "/admin/collections",
    responses((status = 200, body = Many), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let mut connection = db.acquire().await?;
    let collections = read_all(&mut connection, None, &settings.public_url).await?;
    Ok(Json(Many { collections }))
}

#[utoipa::path(
    post,
    operation_id = "collections_add",
    path = "/admin/collections",
    request_body = New,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<New>,
) -> Result<impl IntoResponse, ApiError> {
    let typed = new.handle.filter(|handle| !handle.is_empty());
    let mut fields = checked(Fields {
        handle: String::new(),
        title: new.title,
        description: new.description,
        position: new.position,
        in_menu: new.in_menu.unwrap_or(true),
        active: new.active.unwrap_or(true),
        products: new.product_ids,
    })?;

    let mut transaction = db.begin().await?;
    // before the key is looked up: the second of two same presses waits, then finds the first one's collection
    store::one_save_at_a_time(&mut transaction).await?;
    if let Some(earlier) = store::by_key(&mut transaction, new.key).await? {
        let collection = read_one(&mut transaction, earlier, &settings.public_url).await?;
        return Ok(Json(Added {
            created: false,
            collection,
        }));
    }
    let id = Uuid::now_v7();
    products_there(&mut transaction, &fields.products).await?;
    fields.handle = match typed {
        Some(handle) => typed_handle(&mut transaction, handle, id).await?,
        None => store::free_handle(&mut transaction, &slug(&fields.title), id).await?,
    };
    store::insert(&mut transaction, id, new.key, &fields).await?;
    let collection = read_one(&mut transaction, id, &settings.public_url).await?;
    history(
        &mut transaction,
        &by,
        Kind::CollectionAdd,
        &format!("Collection {} made", collection.title),
        Some(&format!("{} products", collection.product_count)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        collection,
    }))
}

#[utoipa::path(
    post,
    operation_id = "collections_change",
    path = "/admin/collections/{id}",
    params(("id" = String, Path)),
    request_body = Change,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Takes effect at once. The website address only changes when a new one is sent, so links do not break by themselves.
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let id = parse(&id)?;
    let mut transaction = db.begin().await?;
    store::one_save_at_a_time(&mut transaction).await?;
    let before = read_one(&mut transaction, id, &settings.public_url).await?;
    let before_products: Vec<Uuid> = before.products.iter().map(|product| product.id).collect();
    let mut fields = checked(Fields {
        handle: before.handle.clone(),
        title: change.title.unwrap_or_else(|| before.title.clone()),
        description: change
            .description
            .unwrap_or_else(|| before.description.clone()),
        position: Some(change.position.unwrap_or(before.position)),
        in_menu: change.in_menu.unwrap_or(before.in_menu),
        active: change.active.unwrap_or(before.active),
        products: change
            .product_ids
            .unwrap_or_else(|| before_products.clone()),
    })?;
    if let Some(handle) = change.handle.filter(|handle| *handle != before.handle) {
        fields.handle = typed_handle(&mut transaction, handle, id).await?;
    }
    let same = fields.handle == before.handle
        && fields.title == before.title
        && fields.description == before.description
        && fields.position == Some(before.position)
        && fields.in_menu == before.in_menu
        && fields.active == before.active
        && fields.products == before_products;
    // asking for what is already so writes nothing
    if same {
        return Ok(Json(One { collection: before }));
    }
    if fields.products != before_products {
        products_there(&mut transaction, &fields.products).await?;
    }
    store::update(&mut transaction, id, &fields).await?;
    let collection = read_one(&mut transaction, id, &settings.public_url).await?;
    history(
        &mut transaction,
        &by,
        Kind::CollectionChange,
        &format!("Collection {} changed", collection.title),
        Some(&format!("{} products", collection.product_count)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(One { collection }))
}

#[utoipa::path(
    delete,
    operation_id = "collections_remove",
    path = "/admin/collections/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Off the website at once. The products stay as they are.
pub async fn remove(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = parse(&id)?;
    let mut transaction = db.begin().await?;
    store::one_save_at_a_time(&mut transaction).await?;
    let before = read_one(&mut transaction, id, &settings.public_url).await?;
    store::delete(&mut transaction, id).await?;
    history(
        &mut transaction,
        &by,
        Kind::CollectionDelete,
        &format!("Collection {} deleted", before.title),
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
