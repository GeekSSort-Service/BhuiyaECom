//! Product imports (spec/04 4.11): the checked file is kept, and importing it is one transaction that runs once.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::import::{Planned, ShopProduct, State};

/// What the shop has now, as far as an import cares (see `domain::import::Shop`).
pub struct ShopNow {
    pub products: HashMap<String, ShopProduct>,
    pub skus: HashSet<String>,
    pub categories: Vec<String>,
}

pub async fn shop_now(db: &PgPool) -> sqlx::Result<ShopNow> {
    // every handle ever used: a removed product keeps its handle
    let products: Vec<(String, String, Option<i64>, bool)> = sqlx::query_as(
        "SELECT p.handle, p.title,
                (SELECT v.price_paisa FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL
                 ORDER BY v.position, v.created_at, v.id LIMIT 1),
                p.deleted_at IS NOT NULL
         FROM products p",
    )
    .fetch_all(db)
    .await?;
    let skus: Vec<String> = sqlx::query_scalar("SELECT sku FROM variants WHERE sku IS NOT NULL")
        .fetch_all(db)
        .await?;
    let categories: Vec<String> =
        sqlx::query_scalar("SELECT name FROM categories ORDER BY position, name, id")
            .fetch_all(db)
            .await?;
    Ok(ShopNow {
        products: products
            .into_iter()
            .map(|(handle, title, price_paisa, removed)| {
                (
                    handle,
                    ShopProduct {
                        title,
                        price_paisa,
                        removed,
                    },
                )
            })
            .collect(),
        skus: skus.into_iter().collect(),
        categories,
    })
}

/// A product the import could not add, and why.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = ImportFailed)]
pub struct Failed {
    pub title: String,
    pub reason: String,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Stored {
    pub id: Uuid,
    pub file_name: String,
    pub status: String,
    pub plan: Value,
    pub total: i32,
    pub created: Option<i32>,
    pub skipped: Option<i32>,
    pub failed: Option<Value>,
    pub published: Option<bool>,
    pub by: String,
    pub created_at: DateTime<Utc>,
    pub imported_at: Option<DateTime<Utc>>,
}

macro_rules! stored {
    () => {
        "SELECT i.id, i.file_name, i.status, i.plan, i.total, i.created, i.skipped, i.failed, i.published,
                s.name AS by, i.created_at, i.imported_at
         FROM product_imports i JOIN staff_users s ON s.id = i.staff_id"
    };
}

pub async fn one(db: &PgPool, id: Uuid) -> sqlx::Result<Option<Stored>> {
    sqlx::query_as(concat!(stored!(), " WHERE i.id = $1"))
        .bind(id)
        .fetch_optional(db)
        .await
}

/// The newest first.
pub async fn latest(db: &PgPool, limit: i64) -> sqlx::Result<Vec<Stored>> {
    sqlx::query_as(concat!(
        stored!(),
        " ORDER BY i.created_at DESC, i.id DESC LIMIT $1"
    ))
    .bind(limit)
    .fetch_all(db)
    .await
}

/// Keeps a checked file. The same key again gives the import already kept for it.
pub async fn keep(
    db: &PgPool,
    key: Uuid,
    file_name: &str,
    plan: &[Planned],
    by: Uuid,
) -> sqlx::Result<Uuid> {
    let value = serde_json::to_value(plan).map_err(|error| sqlx::Error::Encode(error.into()))?;
    let total = i32::try_from(plan.len()).unwrap_or(i32::MAX);
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO product_imports (id, idempotency_key, file_name, staff_id, plan, total)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ON CONSTRAINT product_imports_once DO NOTHING RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(file_name)
    .bind(by)
    .bind(value)
    .bind(total)
    .fetch_optional(db)
    .await?;
    match made {
        Some(id) => Ok(id),
        None => {
            sqlx::query_scalar("SELECT id FROM product_imports WHERE idempotency_key = $1")
                .bind(key)
                .fetch_one(db)
                .await
        }
    }
}

/// The products an import added, in the file's order.
pub async fn added(db: &PgPool, import: Uuid, limit: i64) -> sqlx::Result<Vec<(Uuid, String)>> {
    sqlx::query_as("SELECT id, title FROM products WHERE import_id = $1 ORDER BY id LIMIT $2")
        .bind(import)
        .bind(limit)
        .fetch_all(db)
        .await
}

fn count(n: usize) -> i32 {
    i32::try_from(n).unwrap_or(i32::MAX)
}

/// Adds the products the preview marked new, once. `false` when there is no such import. Pressing it again, or
/// twice at once, adds nothing more: the import row is locked and marked done in the same transaction.
pub async fn run(db: &PgPool, id: Uuid, publish: bool, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    let found: Option<(String, Value, String)> = sqlx::query_as(
        "SELECT status, plan, file_name FROM product_imports WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some((status, plan, file_name)) = found else {
        return Ok(false);
    };
    if status == "imported" {
        transaction.rollback().await?;
        return Ok(true);
    }
    let plan: Vec<Planned> =
        serde_json::from_value(plan).map_err(|error| sqlx::Error::Decode(error.into()))?;

    let mut failed: Vec<Failed> = plan
        .iter()
        .filter(|row| row.state == State::Problem)
        .map(|row| Failed {
            title: row.title.clone(),
            reason: row.notes.last().cloned().unwrap_or_default(),
        })
        .collect();
    let in_shop = plan.iter().filter(|row| row.state == State::InShop).count();
    let wanted: Vec<&Planned> = plan.iter().filter(|row| row.state == State::New).collect();

    // the shop may have changed since the check
    let handles: Vec<String> = wanted.iter().map(|row| row.handle.clone()).collect();
    let taken: HashSet<String> =
        sqlx::query_scalar("SELECT handle FROM products WHERE handle = ANY($1)")
            .bind(&handles)
            .fetch_all(&mut *transaction)
            .await?
            .into_iter()
            .collect();
    let skus: Vec<String> = wanted.iter().filter_map(|row| row.sku.clone()).collect();
    let used_skus: HashSet<String> =
        sqlx::query_scalar("SELECT sku FROM variants WHERE sku = ANY($1)")
            .bind(&skus)
            .fetch_all(&mut *transaction)
            .await?
            .into_iter()
            .collect();
    let categories: Vec<(Uuid, String)> =
        sqlx::query_as("SELECT id, name FROM categories ORDER BY position, name, id")
            .fetch_all(&mut *transaction)
            .await?;
    let category_id = |name: &Option<String>| {
        name.as_ref().and_then(|name| {
            categories
                .iter()
                .find(|(_, have)| have.to_lowercase() == name.to_lowercase())
                .map(|(id, _)| *id)
        })
    };

    let mut ids = Vec::new();
    let mut variant_ids = Vec::new();
    let mut made_handles = Vec::new();
    let mut titles = Vec::new();
    let mut descriptions = Vec::new();
    let mut statuses = Vec::new();
    let mut pictures = Vec::new();
    let mut variants = Vec::new();
    let mut variant_skus = Vec::new();
    let mut prices = Vec::new();
    let mut category_ids = Vec::new();
    for row in wanted {
        if taken.contains(&row.handle) {
            failed.push(Failed {
                title: row.title.clone(),
                reason: "A product with this web address was added since the check".to_owned(),
            });
            continue;
        }
        ids.push(Uuid::now_v7());
        variant_ids.push(Uuid::now_v7());
        made_handles.push(row.handle.clone());
        titles.push(row.title.clone());
        descriptions.push(row.description.clone());
        statuses.push(if publish && row.price_paisa > 0 {
            "published"
        } else {
            "draft"
        });
        pictures.push(serde_json::json!(row.pictures));
        variants.push(row.variant.clone());
        variant_skus.push(row.sku.clone().filter(|sku| !used_skus.contains(sku)));
        prices.push(row.price_paisa);
        category_ids.push(category_id(&row.category));
    }

    // a handle taken in the moment between the check above and this is left out, not an error
    let made: Vec<Uuid> = sqlx::query_scalar(
        "INSERT INTO products (id, handle, title, description, status, pictures_to_fetch, import_id)
         SELECT t.id, t.handle, t.title, t.description, t.status,
                ARRAY(SELECT jsonb_array_elements_text(t.pictures)), $7
         FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[], $5::text[], $6::jsonb[])
              AS t(id, handle, title, description, status, pictures)
         ON CONFLICT ON CONSTRAINT products_handle_unique DO NOTHING
         RETURNING id",
    )
    .bind(&ids)
    .bind(&made_handles)
    .bind(&titles)
    .bind(&descriptions)
    .bind(&statuses)
    .bind(&pictures)
    .bind(id)
    .fetch_all(&mut *transaction)
    .await?;
    for (product, title) in ids.iter().zip(&titles) {
        if !made.contains(product) {
            failed.push(Failed {
                title: title.clone(),
                reason: "A product with this web address was added since the check".to_owned(),
            });
        }
    }
    sqlx::query(
        "INSERT INTO variants (id, product_id, title, sku, price_paisa, position)
         SELECT v.id, v.product_id, v.title, v.sku, v.price, 0
         FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::bigint[])
              AS v(id, product_id, title, sku, price)
         WHERE v.product_id = ANY($6)",
    )
    .bind(&variant_ids)
    .bind(&ids)
    .bind(&variants)
    .bind(&variant_skus)
    .bind(&prices)
    .bind(&made)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO product_categories (product_id, category_id)
         SELECT c.product_id, c.category_id FROM unnest($1::uuid[], $2::uuid[]) AS c(product_id, category_id)
         WHERE c.category_id IS NOT NULL AND c.product_id = ANY($3)",
    )
    .bind(&ids)
    .bind(&category_ids)
    .bind(&made)
    .execute(&mut *transaction)
    .await?;

    let shown = ids
        .iter()
        .zip(&statuses)
        .filter(|(product, status)| made.contains(product) && **status == "published")
        .count();
    let created = made.len();
    let skipped = plan.len().saturating_sub(created);
    let failed_value =
        serde_json::to_value(&failed).map_err(|error| sqlx::Error::Encode(error.into()))?;
    sqlx::query(
        "UPDATE product_imports SET status = 'imported', created = $2, skipped = $3, failed = $4, published = $5,
                imported_by = $6, imported_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(count(created))
    .bind(count(skipped))
    .bind(failed_value)
    .bind(publish)
    .bind(by)
    .execute(&mut *transaction)
    .await?;

    let mut parts = vec![format!(
        "{created} added ({shown} shown on the website, {} hidden)",
        created.saturating_sub(shown)
    )];
    if in_shop > 0 {
        parts.push(format!("{in_shop} already in the shop"));
    }
    if !failed.is_empty() {
        parts.push(format!("{} not imported", failed.len()));
    }
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::ProductImport,
        &format!("Products imported from {file_name}"),
        Some(&parts.join("; ")),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}
