//! Collections: the owner's hand-picked lists of products. A deleted one is only marked.

use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Collection {
    pub id: Uuid,
    pub handle: String,
    pub title: String,
    pub description: String,
    pub position: i32,
    pub in_menu: bool,
    pub active: bool,
}

/// One product of a collection, as the owner's screen shows it. Removed products are left out.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Member {
    pub collection_id: Uuid,
    pub product_id: Uuid,
    pub title: String,
    pub thumbnail: Option<String>,
    pub published: bool,
}

/// What a new collection or a change holds, checked.
pub struct Fields {
    pub handle: String,
    pub title: String,
    pub description: String,
    /// `None` on a new one: after the others.
    pub position: Option<i32>,
    pub in_menu: bool,
    pub active: bool,
    /// In the order shown.
    pub products: Vec<Uuid>,
}

/// The website's page of active collections and how many there are: smallest position first, then by title.
pub async fn shown(
    db: &PgPool,
    handles: Option<&[String]>,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Collection>, i64)> {
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM collections
         WHERE deleted_at IS NULL AND active AND ($1::text[] IS NULL OR handle = ANY($1))",
    )
    .bind(handles)
    .fetch_one(db)
    .await?;
    let page = sqlx::query_as(
        "SELECT id, handle, title, description, position, in_menu, active FROM collections
         WHERE deleted_at IS NULL AND active AND ($1::text[] IS NULL OR handle = ANY($1))
         ORDER BY position, title, id LIMIT $2 OFFSET $3",
    )
    .bind(handles)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((page, count))
}

/// Every collection that is not deleted, or only the one with this id.
pub async fn read(db: &mut PgConnection, id: Option<Uuid>) -> sqlx::Result<Vec<Collection>> {
    sqlx::query_as(
        "SELECT id, handle, title, description, position, in_menu, active FROM collections
         WHERE deleted_at IS NULL AND ($1::uuid IS NULL OR id = $1)
         ORDER BY position, title, id",
    )
    .bind(id)
    .fetch_all(db)
    .await
}

pub async fn members(db: &mut PgConnection, collections: &[Uuid]) -> sqlx::Result<Vec<Member>> {
    sqlx::query_as(
        "SELECT cp.collection_id, p.id AS product_id, p.title, p.status = 'published' AS published,
                (SELECT url FROM product_images WHERE product_id = p.id ORDER BY position, id LIMIT 1) AS thumbnail
         FROM collection_products cp JOIN products p ON p.id = cp.product_id AND p.deleted_at IS NULL
         WHERE cp.collection_id = ANY($1)
         ORDER BY cp.collection_id, cp.position, p.id",
    )
    .bind(collections)
    .fetch_all(db)
    .await
}

/// Held to the end of the transaction, so two saves at once cannot take the same address or the same key.
pub async fn one_save_at_a_time(transaction: &mut PgConnection) -> sqlx::Result<()> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('collections_save'))")
        .execute(transaction)
        .await?;
    Ok(())
}

pub async fn by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM collections WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

async fn is_taken(db: &mut PgConnection, handle: &str, except: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM collections WHERE handle = $1 AND deleted_at IS NULL AND id <> $2)",
    )
    .bind(handle)
    .bind(except)
    .fetch_one(db)
    .await
}

/// Whether `handle` is free for the collection `except`. Call after [`one_save_at_a_time`].
pub async fn handle_free(
    transaction: &mut PgConnection,
    handle: &str,
    except: Uuid,
) -> sqlx::Result<bool> {
    Ok(!is_taken(transaction, handle, except).await?)
}

/// `wanted`, or `wanted-2`, `wanted-3`… when another collection has it. Call after [`one_save_at_a_time`].
pub async fn free_handle(
    transaction: &mut PgConnection,
    wanted: &str,
    except: Uuid,
) -> sqlx::Result<String> {
    let mut candidate = wanted.to_owned();
    let mut number = 1_u32;
    while is_taken(transaction, &candidate, except).await? {
        number = number.saturating_add(1);
        candidate = format!("{wanted}-{number}");
    }
    Ok(candidate)
}

/// How many of these products are there and not removed.
pub async fn products_there(db: &mut PgConnection, products: &[Uuid]) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT count(*) FROM products WHERE id = ANY($1) AND deleted_at IS NULL")
        .bind(products)
        .fetch_one(db)
        .await
}

pub async fn insert(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    fields: &Fields,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO collections (id, idempotency_key, handle, title, description, position, in_menu, active)
         VALUES ($1, $2, $3, $4, $5,
                 COALESCE($6, (SELECT LEAST(COALESCE(max(position) + 1, 0), 9999)
                               FROM collections WHERE deleted_at IS NULL)),
                 $7, $8)",
    )
    .bind(id)
    .bind(key)
    .bind(&fields.handle)
    .bind(&fields.title)
    .bind(&fields.description)
    .bind(fields.position)
    .bind(fields.in_menu)
    .bind(fields.active)
    .execute(&mut *transaction)
    .await?;
    set_products(transaction, id, &fields.products).await
}

pub async fn update(transaction: &mut PgConnection, id: Uuid, fields: &Fields) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE collections SET handle = $2, title = $3, description = $4, position = COALESCE($5, position),
                                in_menu = $6, active = $7, updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(&fields.handle)
    .bind(&fields.title)
    .bind(&fields.description)
    .bind(fields.position)
    .bind(fields.in_menu)
    .bind(fields.active)
    .execute(&mut *transaction)
    .await?;
    set_products(transaction, id, &fields.products).await
}

async fn set_products(
    transaction: &mut PgConnection,
    id: Uuid,
    products: &[Uuid],
) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM collection_products WHERE collection_id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query(
        "INSERT INTO collection_products (collection_id, product_id, position)
         SELECT $1, product, (place - 1)::integer
         FROM unnest($2::uuid[]) WITH ORDINALITY AS picked (product, place)",
    )
    .bind(id)
    .bind(products)
    .execute(transaction)
    .await?;
    Ok(())
}

pub async fn delete(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE collections SET deleted_at = now(), updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(transaction)
        .await?;
    Ok(())
}
