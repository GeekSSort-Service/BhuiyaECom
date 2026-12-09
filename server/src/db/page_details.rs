//! A product's page details and its "prescription medicine" switch (spec/08 §3.3).

use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::page_details::PageDetails;

#[derive(Debug, Clone)]
pub struct Page {
    pub title: String,
    pub description: Option<String>,
    pub details: PageDetails,
    pub restricted: bool,
    /// The first variant's old price, shown as MRP.
    pub mrp_paisa: Option<i64>,
    /// `2027-03`, set on the Inventory screen.
    pub expiry: Option<String>,
}

/// A stored value of another shape reads as empty details, never as an error.
pub fn details_of(value: Value) -> PageDetails {
    serde_json::from_value::<PageDetails>(value)
        .map(|details| details.normalized())
        .unwrap_or_default()
}

/// title, description, details, restricted, MRP, expiry
type PageRow = (
    String,
    Option<String>,
    Value,
    bool,
    Option<i64>,
    Option<String>,
);

pub async fn read(db: &PgPool, product: Uuid) -> sqlx::Result<Option<Page>> {
    let row: Option<PageRow> = sqlx::query_as(
        "SELECT p.title, p.description, p.page_details, p.restricted,
                (SELECT v.compare_at_paisa FROM variants v WHERE v.product_id = p.id AND v.deleted_at IS NULL
                 ORDER BY v.position, v.created_at, v.id LIMIT 1),
                p.expiry
         FROM products p WHERE p.id = $1 AND p.deleted_at IS NULL",
    )
    .bind(product)
    .fetch_optional(db)
    .await?;
    Ok(row.map(
        |(title, description, details, restricted, mrp_paisa, expiry)| Page {
            title,
            description,
            details: details_of(details),
            restricted,
            mrp_paisa,
            expiry,
        },
    ))
}

/// Saves the details whole, with History when something changed. `false` when there is no such product.
pub async fn save(
    db: &PgPool,
    product: Uuid,
    details: &PageDetails,
    restricted: bool,
    by: Uuid,
) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    let before: Option<(String, Value, bool)> = sqlx::query_as(
        "SELECT title, page_details, restricted FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(product)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some((title, before_details, before_restricted)) = before else {
        return Ok(false);
    };
    let before_details = details_of(before_details);
    let mut parts: Vec<String> = before_details
        .differences(details)
        .into_iter()
        .map(str::to_owned)
        .collect();
    if before_restricted != restricted {
        parts.push(if restricted {
            "prescription medicine: not sold online".to_owned()
        } else {
            "sold online again".to_owned()
        });
    }
    if parts.is_empty() {
        transaction.rollback().await?;
        return Ok(true);
    }
    let value = serde_json::to_value(details).map_err(|error| sqlx::Error::Encode(error.into()))?;
    sqlx::query(
        "UPDATE products SET page_details = $2, restricted = $3, updated_at = now() WHERE id = $1",
    )
    .bind(product)
    .bind(value)
    .bind(restricted)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::ProductPageDetails,
        &format!("Product page details: {title}"),
        Some(&parts.join(", ")),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// Whether any of these variants belongs to a product that may not be sold online.
pub async fn any_restricted(db: &PgPool, variants: &[Uuid]) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM variants v JOIN products p ON p.id = v.product_id
                        WHERE v.id = ANY($1) AND p.restricted)",
    )
    .bind(variants)
    .fetch_one(db)
    .await
}
