//! What may be done to a cart. Adding holds no stock; it only refuses more than there is now.

use chrono::Utc;
use sqlx::{PgConnection, PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::db;
use crate::db::cart::Cart;
use crate::domain::money::Money;
use crate::secrets::{self, SecretError};

/// DATABASE.md and the contract: at most 100 of one item and 50 different items.
pub const MOST_OF_ONE: i32 = 100;
pub const MOST_LINES: i64 = 50;

const PREFIX: &str = "cart_";

#[derive(Debug, thiserror::Error)]
pub enum CartError {
    #[error("Cart not found")]
    NotFound,
    #[error("Cart is already completed.")]
    Completed,
    #[error("This product is not available")]
    Unavailable,
    #[error("Some variant does not have the required inventory")]
    OutOfStock,
    #[error("You can order at most 100 of one item")]
    TooMany,
    #[error("A bag can hold at most 50 different items")]
    TooManyLines,
    #[error("Line item not found")]
    NoSuchLine,
    #[error("This bundle is no longer available")]
    BundleGone,
    #[error("Sorry, an item in this bundle is out of stock")]
    BundleOutOfStock,
    #[error("Bundle items can't be changed one by one. Remove the bundle and add it again.")]
    BundleLocked,
    #[error("This medicine cannot be ordered online. Please call or message the shop.")]
    Restricted,
    #[error(transparent)]
    Secret(#[from] SecretError),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// `cart_` and 64 hex characters: anything else cannot be a cart and is not looked up.
fn well_formed(token: &str) -> bool {
    token
        .strip_prefix(PREFIX)
        .is_some_and(|hex| hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()))
}

pub async fn find(db: &PgPool, token: &str) -> Result<Cart, CartError> {
    if !well_formed(token) {
        return Err(CartError::NotFound);
    }
    db::cart::find(db, token).await?.ok_or(CartError::NotFound)
}

/// A cart that may still be changed, held until the transaction ends.
pub async fn open_for_change<'a>(
    db: &'a PgPool,
    token: &str,
) -> Result<(Transaction<'a, Postgres>, Cart), CartError> {
    if !well_formed(token) {
        return Err(CartError::NotFound);
    }
    let mut transaction = db.begin().await?;
    let cart = db::cart::find_locked(&mut transaction, token)
        .await?
        .ok_or(CartError::NotFound)?;
    if cart.completed_order_id.is_some() {
        return Err(CartError::Completed);
    }
    Ok((transaction, cart))
}

/// A new cart with these items: all of them or none. Returns its secret id.
pub async fn create(db: &PgPool, items: &[(Uuid, i32)]) -> Result<String, CartError> {
    let token = format!("{PREFIX}{}", secrets::token()?);
    let mut transaction = db.begin().await?;
    let cart = db::cart::create(&mut *transaction, &token).await?;
    for (variant, quantity) in items {
        add(&mut transaction, cart, *variant, *quantity).await?;
    }
    transaction.commit().await?;
    Ok(token)
}

/// Whether the variant may be bought, and how many are free if it is counted.
async fn on_offer(transaction: &mut PgConnection, variant: Uuid) -> Result<Option<i32>, CartError> {
    let (tracked, available): (bool, i32) = sqlx::query_as(
        "SELECT v.stock_tracked, GREATEST(v.on_hand - v.reserved, 0)
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = $1 AND v.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'published'",
    )
    .bind(variant)
    .fetch_optional(transaction)
    .await?
    .ok_or(CartError::Unavailable)?;
    Ok(tracked.then_some(available))
}

fn check_quantity(quantity: i32, free: Option<i32>) -> Result<(), CartError> {
    if quantity > MOST_OF_ONE {
        return Err(CartError::TooMany);
    }
    if free.is_some_and(|free| quantity > free) {
        return Err(CartError::OutOfStock);
    }
    Ok(())
}

/// Pieces of the variant in the bag's other lines (bundles), so that what is free counts the whole bag.
async fn elsewhere(
    transaction: &mut PgConnection,
    cart: Uuid,
    variant: Uuid,
    line: Uuid,
) -> Result<i32, CartError> {
    Ok(db::cart::pieces(transaction, cart, variant, Some(line)).await?)
}

async fn not_too_many_lines(transaction: &mut PgConnection, cart: Uuid) -> Result<(), CartError> {
    let lines: i64 = sqlx::query_scalar("SELECT count(*) FROM cart_items WHERE cart_id = $1")
        .bind(cart)
        .fetch_one(transaction)
        .await?;
    if lines > MOST_LINES {
        return Err(CartError::TooManyLines);
    }
    Ok(())
}

/// On an error the caller drops the transaction, so nothing of it stays.
pub async fn add(
    transaction: &mut PgConnection,
    cart: Uuid,
    variant: Uuid,
    quantity: i32,
) -> Result<(), CartError> {
    let free = on_offer(transaction, variant).await?;
    let (line, total): (Uuid, i32) =
        db::cart::add_to_line(transaction, cart, variant, quantity).await?;
    let others = elsewhere(transaction, cart, variant, line).await?;
    check_quantity(total, free.map(|free| free.saturating_sub(others)))?;
    not_too_many_lines(transaction, cart).await
}

/// One bundle into the bag as a new group of lines, at the bundle's price as it is now. Each "add" is a new group, like
/// adding a product again adds to the bag. Returns the group and what the bundle costs.
pub async fn add_bundle(
    transaction: &mut PgConnection,
    cart: Uuid,
    bundle: Uuid,
) -> Result<(Uuid, Money), CartError> {
    let found = db::bundles::one(transaction, bundle)
        .await?
        .ok_or(CartError::BundleGone)?;
    if found.restricted() {
        return Err(CartError::Restricted);
    }
    let priced = found
        .on_offer(Utc::now())
        .map_err(|error| sqlx::Error::Decode(Box::new(error)))?
        .ok_or(CartError::BundleGone)?;
    for part in &found.parts {
        let already = db::cart::pieces(transaction, cart, part.variant_id, None).await?;
        if !part.enough(1, already) {
            return Err(CartError::BundleOutOfStock);
        }
    }
    let group = Uuid::now_v7();
    let parts: Vec<(Uuid, i32)> = found
        .parts
        .iter()
        .map(|part| (part.variant_id, part.quantity))
        .collect();
    db::cart::add_group(transaction, cart, bundle, group, &parts).await?;
    not_too_many_lines(transaction, cart).await?;
    Ok((group, priced.total))
}

/// Zero removes the line.
pub async fn set_quantity(
    transaction: &mut PgConnection,
    cart: Uuid,
    line: Uuid,
    quantity: i32,
) -> Result<(), CartError> {
    let (variant, group): (Uuid, Option<Uuid>) = sqlx::query_as(
        "SELECT variant_id, bundle_group FROM cart_items WHERE id = $1 AND cart_id = $2",
    )
    .bind(line)
    .bind(cart)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(CartError::NoSuchLine)?;
    // a bundle is bought whole: zero takes the whole bundle out (spec/04 8.15), anything else is refused
    if group.is_some() && quantity != 0_i32 {
        return Err(CartError::BundleLocked);
    }
    if quantity == 0_i32 {
        return remove(transaction, cart, line).await;
    }
    let free = on_offer(transaction, variant).await?;
    let others = elsewhere(transaction, cart, variant, line).await?;
    check_quantity(quantity, free.map(|free| free.saturating_sub(others)))?;
    sqlx::query("UPDATE cart_items SET quantity = $2 WHERE id = $1")
        .bind(line)
        .bind(quantity)
        .execute(transaction)
        .await?;
    Ok(())
}

/// Removing what is already gone is not an error: the button may be pressed twice. A bundle's line takes the whole
/// bundle with it.
pub async fn remove(
    transaction: &mut PgConnection,
    cart: Uuid,
    line: Uuid,
) -> Result<(), CartError> {
    sqlx::query(
        "DELETE FROM cart_items
         WHERE cart_id = $2
           AND (id = $1 OR bundle_group = (SELECT bundle_group FROM cart_items WHERE id = $1 AND cart_id = $2))",
    )
        .bind(line)
        .bind(cart)
        .execute(transaction)
        .await?;
    Ok(())
}
