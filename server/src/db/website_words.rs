//! The words on every product page and the shop window's switches (spec/07 §2.5): one settings row each, saved
//! whole under a row lock, with History only when something changed.

use serde_json::{Value, json};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::website_words::{Display, LONGEST_PICTURE, ProductPage};

const PRODUCT_PAGE: &str = "product_page";
const DISPLAY: &str = "display";

async fn stored(db: impl PgExecutor<'_>, key: &str) -> sqlx::Result<Option<Value>> {
    sqlx::query_scalar("SELECT value FROM settings WHERE key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

/// A broken or older stored value reads as a complete one, never as an error.
pub async fn product_page(db: impl PgExecutor<'_>) -> sqlx::Result<ProductPage> {
    Ok(stored(db, PRODUCT_PAGE)
        .await?
        .and_then(|value| serde_json::from_value::<ProductPage>(value).ok())
        .map_or_else(ProductPage::default, |page| page.normalized()))
}

pub async fn display(db: impl PgExecutor<'_>) -> sqlx::Result<Display> {
    let Some(value) = stored(db, DISPLAY).await? else {
        return Ok(Display::default());
    };
    Ok(Display {
        // only a real `true` switches the sticker on
        discount_pill: value.get("discount_pill").and_then(Value::as_bool) == Some(true),
        hero_image: value
            .get("hero_image")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|path| !path.is_empty() && path.chars().count() <= LONGEST_PICTURE)
            .map(str::to_owned),
    })
}

async fn lock(transaction: &mut PgConnection, key: &str) -> sqlx::Result<()> {
    // a row that is not there yet cannot be locked: make it first, with what reading it would give anyway
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES ($1, 'null'::jsonb) ON CONFLICT (key) DO NOTHING",
    )
    .bind(key)
    .execute(&mut *transaction)
    .await?;
    sqlx::query("SELECT key FROM settings WHERE key = $1 FOR UPDATE")
        .bind(key)
        .execute(&mut *transaction)
        .await?;
    Ok(())
}

async fn write(
    transaction: &mut PgConnection,
    key: &str,
    value: Value,
    by: Uuid,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE settings SET value = $2, updated_by = $3, updated_at = now() WHERE key = $1",
    )
    .bind(key)
    .bind(value)
    .bind(by)
    .execute(transaction)
    .await?;
    Ok(())
}

/// Applies `change` to what is saved now (each block it sends replaces that block) and saves the result. Gives back
/// what is saved afterwards.
pub async fn change_product_page(
    db: &PgPool,
    change: impl FnOnce(&ProductPage) -> ProductPage,
    by: Uuid,
) -> sqlx::Result<ProductPage> {
    let mut transaction = db.begin().await?;
    lock(&mut transaction, PRODUCT_PAGE).await?;
    let before = product_page(&mut *transaction).await?;
    let after = change(&before).normalized();
    let changed = before.changed_blocks(&after);
    if changed.is_empty() {
        transaction.rollback().await?;
        return Ok(before);
    }
    let value = serde_json::to_value(&after).map_err(|error| sqlx::Error::Encode(error.into()))?;
    write(&mut transaction, PRODUCT_PAGE, value, by).await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::DisplayChange,
        "Product page words changed",
        Some(&format!("changed: {}", changed.join(", "))),
    )
    .await?;
    transaction.commit().await?;
    Ok(after)
}

pub async fn change_display(
    db: &PgPool,
    change: impl FnOnce(&Display) -> Display,
    by: Uuid,
) -> sqlx::Result<Display> {
    let mut transaction = db.begin().await?;
    lock(&mut transaction, DISPLAY).await?;
    let before = display(&mut *transaction).await?;
    let after = change(&before);
    let changed = before.differences(&after);
    if changed.is_empty() {
        transaction.rollback().await?;
        return Ok(before);
    }
    let value = json!({
        "discount_pill": after.discount_pill,
        "hero_image": after.hero_image.clone().unwrap_or_default(),
    });
    write(&mut transaction, DISPLAY, value, by).await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::DisplayChange,
        "Shop window changed",
        Some(&changed.join("; ")),
    )
    .await?;
    transaction.commit().await?;
    Ok(after)
}
