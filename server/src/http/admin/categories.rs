//! Categories, for the owner: names, sub categories, shown or hidden, their order on the website and their pictures
//! (spec/08 §2.21, §3.4, §4.8).

use std::collections::HashMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;
use validator::Validate;

use super::banners::{Picture, picture, uploaded};
use super::{database_refusal, random_suffix, valid_handle};
use crate::db::activity;
use crate::db::catalogue::{self, Category};
use crate::domain::activity::Kind;
use crate::domain::handle::slug;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Category)]
struct Shown {
    id: Uuid,
    parent_id: Option<Uuid>,
    name: String,
    handle: String,
    description: String,
    /// Lower first, among the categories with the same parent.
    position: i32,
    active: bool,
    /// The small picture on the home page.
    image: Option<Picture>,
    /// The big picture in the home banner.
    hero_image: Option<Picture>,
    /// Products in it (drafts too), not counting its subcategories'.
    products: i64,
}

fn shown(c: Category, public_url: &str, counts: &HashMap<Uuid, i64>) -> Shown {
    Shown {
        products: counts.get(&c.id).copied().unwrap_or(0),
        id: c.id,
        parent_id: c.parent_id,
        name: c.name,
        handle: c.handle,
        description: c.description,
        position: c.position,
        active: c.active,
        image: picture(c.image, public_url),
        hero_image: picture(c.hero_image, public_url),
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CategoryOne)]
struct One {
    category: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CategoryList)]
struct Many {
    categories: Vec<Shown>,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = NewCategory)]
pub struct New {
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(min = 1_u64, max = 100_u64))]
    name: String,
    handle: Option<String>,
    parent_id: Option<Uuid>,
    #[serde(default)]
    #[validate(length(max = 2000_u64))]
    description: String,
    /// Left out: after the others with the same parent.
    position: Option<i32>,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = CategoryChange)]
pub struct Change {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(min = 1_u64, max = 100_u64))]
    name: Option<String>,
    handle: Option<String>,
    /// Left out: keep it. `null`: make it a top category.
    #[serde(default, deserialize_with = "extract::present")]
    parent_id: Option<Option<Uuid>>,
    #[validate(length(max = 2000_u64))]
    description: Option<String>,
    position: Option<i32>,
    active: Option<bool>,
    /// An uploaded picture's path; `null` takes it away; left out keeps it.
    #[serde(default, deserialize_with = "extract::present")]
    image: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    hero_image: Option<Option<String>>,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, utoipa::ToSchema)]
#[schema(as = CategoryDirection)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Up,
    Down,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = CategoryMove)]
pub struct Move {
    direction: Direction,
}

#[utoipa::path(
    get,
    operation_id = "categories_list",
    path = "/admin/categories",
    responses((status = 200, body = Many), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(everything(&db, &settings).await?))
}

/// How many products each category has.
async fn counts(db: &PgPool) -> Result<HashMap<Uuid, i64>, ApiError> {
    let rows: Vec<(Uuid, i64)> = sqlx::query_as(
        "SELECT pc.category_id, count(*) FROM product_categories pc
         JOIN products p ON p.id = pc.product_id AND p.deleted_at IS NULL
         GROUP BY pc.category_id",
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().collect())
}

async fn everything(db: &PgPool, settings: &Settings) -> Result<Many, ApiError> {
    let categories = catalogue::categories(db, true).await?;
    let counts = counts(db).await?;
    Ok(Many {
        categories: categories
            .into_iter()
            .map(|c| shown(c, &settings.public_url, &counts))
            .collect(),
    })
}

/// A name is used once among the categories with the same parent, whatever its capitals and spaces. Holds a lock to
/// the end of the transaction, so two at once cannot both pass.
async fn name_free(
    transaction: &mut Transaction<'_, Postgres>,
    parent: Option<Uuid>,
    name: &str,
    except: Option<Uuid>,
) -> Result<(), ApiError> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('categories_names'))")
        .execute(&mut **transaction)
        .await?;
    let taken: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM categories
                        WHERE parent_id IS NOT DISTINCT FROM $1
                          AND lower(regexp_replace(btrim(name), '\\s+', ' ', 'g'))
                            = lower(regexp_replace(btrim($2), '\\s+', ' ', 'g'))
                          AND id IS DISTINCT FROM $3)",
    )
    .bind(parent)
    .bind(name)
    .bind(except)
    .fetch_one(&mut **transaction)
    .await?;
    if taken {
        Err(ApiError::duplicate(if parent.is_some() {
            "That category already has a subcategory with this name"
        } else {
            "A category with this name is already there"
        })
        .at("name"))
    } else {
        Ok(())
    }
}

#[utoipa::path(
    post,
    operation_id = "categories_add",
    path = "/admin/categories",
    request_body = New,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<New>,
) -> Result<impl IntoResponse, ApiError> {
    let typed = new.handle.is_some();
    let mut handle = match new.handle {
        Some(handle) => valid_handle(handle)?,
        None => slug(&new.name),
    };
    // a made-up handle that is taken gets a tail; a typed one is the person's to change
    loop {
        // the category and its History line, together or not at all
        let mut transaction = db.begin().await?;
        name_free(&mut transaction, new.parent_id, &new.name, None).await?;
        let made = sqlx::query_as::<_, Category>(
            "INSERT INTO categories (id, parent_id, name, handle, description, position)
             VALUES ($1, $2, $3, $4, $5, COALESCE($6, (SELECT COALESCE(max(position) + 1, 0) FROM categories
                                                      WHERE parent_id IS NOT DISTINCT FROM $2)))
             RETURNING id, parent_id, name, handle, description, position, active, updated_at, image, hero_image",
        )
        .bind(Uuid::now_v7())
        .bind(new.parent_id)
        .bind(&new.name)
        .bind(&handle)
        .bind(&new.description)
        .bind(new.position)
        .fetch_one(&mut *transaction)
        .await;
        match made {
            Ok(category) => {
                let title = format!("Category added: {}", category.name);
                activity::record(
                    &mut *transaction,
                    Some(by.staff.id),
                    Kind::CategoryAdd,
                    &title,
                    None,
                )
                .await?;
                transaction.commit().await?;
                return Ok(Json(One {
                    category: shown(category, &settings.public_url, &HashMap::new()),
                }));
            }
            Err(error) if !typed && is_taken_handle(&error) => {
                handle = format!("{}-{}", slug(&new.name), random_suffix());
            }
            Err(error) => return Err(database_refusal(error)),
        }
    }
}

fn is_taken_handle(error: &sqlx::Error) -> bool {
    error.as_database_error().and_then(|e| e.constraint()) == Some("categories_handle_unique")
}

#[utoipa::path(
    post,
    operation_id = "categories_change",
    path = "/admin/categories/{id}",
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
    let missing = || ApiError::not_found("No such category");
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let handle = change.handle.map(valid_handle).transpose()?;
    let image = change.image.map(|p| uploaded(p, "image")).transpose()?;
    let hero_image = change
        .hero_image
        .map(|p| uploaded(p, "hero_image"))
        .transpose()?;
    let mut transaction = db.begin().await?;
    let before = sqlx::query_as::<_, Category>(
        "SELECT id, parent_id, name, handle, description, position, active, updated_at, image, hero_image
         FROM categories WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or_else(missing)?;
    if let Some(name) = &change.name {
        let parent = change.parent_id.unwrap_or(before.parent_id);
        name_free(&mut transaction, parent, name, Some(id)).await?;
    }

    let category = sqlx::query_as::<_, Category>(
        "UPDATE categories SET
             name = COALESCE($2, name),
             handle = COALESCE($3, handle),
             parent_id = CASE WHEN $4 THEN $5 ELSE parent_id END,
             description = COALESCE($6, description),
             position = COALESCE($7, position),
             active = COALESCE($8, active),
             image = CASE WHEN $9 THEN $10 ELSE image END,
             hero_image = CASE WHEN $11 THEN $12 ELSE hero_image END,
             updated_at = now()
         WHERE id = $1
         RETURNING id, parent_id, name, handle, description, position, active, updated_at, image, hero_image",
    )
    .bind(id)
    .bind(change.name)
    .bind(handle)
    .bind(change.parent_id.is_some())
    .bind(change.parent_id.flatten())
    .bind(change.description)
    .bind(change.position)
    .bind(change.active)
    .bind(image.is_some())
    .bind(image.flatten())
    .bind(hero_image.is_some())
    .bind(hero_image.flatten())
    .fetch_optional(&mut *transaction)
    .await
    .map_err(database_refusal)?
    .ok_or_else(missing)?;
    // saving what was already there is not a change
    let parts: Vec<&str> = [
        (before.name != category.name, "name"),
        (before.handle != category.handle, "address"),
        (before.parent_id != category.parent_id, "inside"),
        (before.description != category.description, "description"),
        (before.position != category.position, "place"),
        (
            before.active != category.active,
            if category.active { "shown" } else { "hidden" },
        ),
        (before.image != category.image, "home picture"),
        (before.hero_image != category.hero_image, "banner picture"),
    ]
    .into_iter()
    .filter_map(|(changed, what)| changed.then_some(what))
    .collect();
    if !parts.is_empty() {
        let title = format!("Category changed: {}", category.name);
        activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::CategoryChange,
            &title,
            Some(&parts.join(", ")),
        )
        .await?;
    }
    transaction.commit().await?;

    let counts = counts(&db).await?;
    Ok(Json(One {
        category: shown(category, &settings.public_url, &counts),
    }))
}

#[utoipa::path(
    post,
    operation_id = "categories_move",
    path = "/admin/categories/{id}/move",
    params(("id" = String, Path)),
    request_body = Move,
    responses((status = 200, body = Many), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// One place up or down among the categories with the same parent. At the end already: nothing changes. Answers
/// the whole list in its new order.
pub async fn move_one(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(wanted): Body<Move>,
) -> Result<impl IntoResponse, ApiError> {
    let missing = || ApiError::not_found("No such category");
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    // one move at a time: two at once would each renumber from what they read
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('categories_order'))")
        .execute(&mut *transaction)
        .await?;
    let (parent, name): (Option<Uuid>, String) =
        sqlx::query_as("SELECT parent_id, name FROM categories WHERE id = $1")
            .bind(id)
            .fetch_optional(&mut *transaction)
            .await?
            .ok_or_else(missing)?;
    // in the order the website shows them
    let mut row: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM categories WHERE parent_id IS NOT DISTINCT FROM $1 ORDER BY position, name, id",
    )
    .bind(parent)
    .fetch_all(&mut *transaction)
    .await?;
    let at = row.iter().position(|c| *c == id).ok_or_else(missing)?;
    let to = match wanted.direction {
        Direction::Up => at.checked_sub(1),
        Direction::Down => at.checked_add(1).filter(|to| *to < row.len()),
    };
    if let Some(to) = to {
        row.swap(at, to);
        let places: Vec<i32> = (0_i32..).take(row.len()).collect();
        sqlx::query(
            "UPDATE categories c SET position = given.place, updated_at = now()
             FROM unnest($1::uuid[], $2::int[]) AS given(id, place)
             WHERE c.id = given.id AND c.position <> given.place",
        )
        .bind(&row)
        .bind(&places)
        .execute(&mut *transaction)
        .await?;
        let place = to.checked_add(1).unwrap_or(to);
        activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::CategoryChange,
            &format!("Category moved: {name}"),
            Some(&format!(
                "{}, now {place} of {}",
                if wanted.direction == Direction::Up {
                    "up"
                } else {
                    "down"
                },
                row.len()
            )),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(Json(everything(&db, &settings).await?))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CategoryDeleted)]
struct Deleted {
    /// Products that were in it; they stay in the shop.
    products: i64,
}

#[utoipa::path(
    delete,
    operation_id = "categories_delete",
    path = "/admin/categories/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = Deleted), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Deletes a category. Its products stay in the shop, without it. Refused while it has subcategories, or while an
/// automatic sale is for it.
pub async fn delete(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let missing = || ApiError::not_found("No such category");
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    // a subcategory cannot be added under it meanwhile (the one-level rule takes the same lock)
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('categories_one_level'))")
        .execute(&mut *transaction)
        .await?;
    let name: String = sqlx::query_scalar("SELECT name FROM categories WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *transaction)
        .await?
        .ok_or_else(missing)?;
    let children: i64 = sqlx::query_scalar("SELECT count(*) FROM categories WHERE parent_id = $1")
        .bind(id)
        .fetch_one(&mut *transaction)
        .await?;
    if children > 0 {
        return Err(ApiError::not_allowed(
            "It has subcategories: delete them or move them out first",
        ));
    }
    let sales: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM automatic_sale_categories sc JOIN automatic_sales s ON s.id = sc.sale_id
         WHERE sc.category_id = $1",
    )
    .bind(id)
    .fetch_one(&mut *transaction)
    .await?;
    if sales > 0 {
        return Err(ApiError::not_allowed(
            "An automatic sale is for this category: change or delete the sale first",
        ));
    }
    let products = sqlx::query("DELETE FROM product_categories WHERE category_id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await?
        .rows_affected();
    let products = i64::try_from(products).unwrap_or(i64::MAX);
    sqlx::query("DELETE FROM categories WHERE id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await
        .map_err(database_refusal)?;
    activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::CategoryDelete,
        &format!("Category deleted: {name}"),
        Some(&format!(
            "{products} products were in it; they stay in the shop"
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Deleted { products }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = CategoryProductsChange)]
pub struct Choose {
    /// Products to put in it; one already in it is left as it is.
    #[serde(default)]
    #[validate(length(max = 500_u64))]
    add: Vec<Uuid>,
    /// Products to take out of it.
    #[serde(default)]
    #[validate(length(max = 500_u64))]
    remove: Vec<Uuid>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CategoryProductCount)]
struct Chosen {
    /// How many products it has now.
    products: i64,
}

#[utoipa::path(
    post,
    operation_id = "categories_products",
    path = "/admin/categories/{id}/products",
    params(("id" = String, Path)),
    request_body = Choose,
    responses((status = 200, body = Chosen), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Puts products in a category and takes others out, in one go.
pub async fn products(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(choose): Body<Choose>,
) -> Result<impl IntoResponse, ApiError> {
    let missing = || ApiError::not_found("No such category");
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    let name: String = sqlx::query_scalar("SELECT name FROM categories WHERE id = $1 FOR UPDATE")
        .bind(id)
        .fetch_optional(&mut *transaction)
        .await?
        .ok_or_else(missing)?;
    let known: i64 = sqlx::query_scalar(
        "SELECT count(DISTINCT id) FROM products WHERE id = ANY($1) AND deleted_at IS NULL",
    )
    .bind(&choose.add)
    .fetch_one(&mut *transaction)
    .await?;
    let mut wanted = choose.add.clone();
    wanted.sort_unstable();
    wanted.dedup();
    if usize::try_from(known).ok() != Some(wanted.len()) {
        return Err(ApiError::invalid(
            "One of those products is not in the shop",
        ));
    }
    let added = sqlx::query(
        "INSERT INTO product_categories (product_id, category_id)
         SELECT unnest($1::uuid[]), $2 ON CONFLICT DO NOTHING",
    )
    .bind(&wanted)
    .bind(id)
    .execute(&mut *transaction)
    .await?
    .rows_affected();
    let removed = sqlx::query(
        "DELETE FROM product_categories WHERE category_id = $1 AND product_id = ANY($2)",
    )
    .bind(id)
    .bind(&choose.remove)
    .execute(&mut *transaction)
    .await?
    .rows_affected();
    if added > 0 || removed > 0 {
        sqlx::query("UPDATE products SET updated_at = now() WHERE id = ANY($1) OR id = ANY($2)")
            .bind(&wanted)
            .bind(&choose.remove)
            .execute(&mut *transaction)
            .await?;
        activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::CategoryProducts,
            &format!("Products of {name}"),
            Some(&format!("{added} put in, {removed} taken out")),
        )
        .await?;
    }
    let products: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM product_categories pc JOIN products p ON p.id = pc.product_id
         WHERE pc.category_id = $1 AND p.deleted_at IS NULL",
    )
    .bind(id)
    .fetch_one(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(Json(Chosen { products }))
}
