//! Bundles (spec/04 4.12). A bundle is a rule; what its lines cost is worked out when it is read
//! (`domain::bundle::price`), from each part's price at that moment.

use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::db;
use crate::domain::bundle::{self, Deal, NotOffered, Part as PricedPart, Priced};
use crate::domain::money::{Money, MoneyError};
use crate::domain::sale;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Bundle {
    pub id: Uuid,
    pub title: String,
    pub handle: String,
    pub description: Option<String>,
    pub image: Option<String>,
    pub badge: Option<String>,
    pub theme: String,
    /// `percent` or `fixed_price`.
    pub deal: String,
    pub percent: Option<i32>,
    pub price_paisa: Option<i64>,
    pub active: bool,
    pub rank: i32,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    #[sqlx(skip)]
    pub parts: Vec<Part>,
}

/// One part with its product and variant as they are now.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Part {
    pub bundle_id: Uuid,
    pub variant_id: Uuid,
    pub quantity: i32,
    pub product_id: Uuid,
    pub product_title: String,
    pub product_handle: String,
    pub variant_title: String,
    pub thumbnail: Option<String>,
    pub regular_paisa: i64,
    /// What one piece costs bought on its own now (the lowest live sale's price, or the regular price).
    pub today_paisa: i64,
    /// Published, and neither the product nor the variant removed.
    pub sellable: bool,
    /// A medicine that may not be sold online (spec/04 4.13.1).
    pub restricted: bool,
    pub stock_tracked: bool,
    /// Free pieces now (on hand less held), for a counted variant.
    pub available: i32,
}

impl Part {
    /// Whether `times` bundles' worth of it can be had, with `already` pieces of it in the bag besides.
    pub fn enough(&self, times: i32, already: i32) -> bool {
        !self.stock_tracked
            || self
                .quantity
                .checked_mul(times)
                .and_then(|wanted| wanted.checked_add(already))
                .is_some_and(|wanted| wanted <= self.available)
    }
}

impl Bundle {
    pub fn deal_rule(&self) -> Option<Deal> {
        deal_of(&self.deal, self.percent, self.price_paisa)
    }

    pub fn status(&self, now: DateTime<Utc>) -> sale::Status {
        sale::status(self.active, self.starts_at, self.ends_at, now)
    }

    pub fn live(&self, now: DateTime<Utc>) -> bool {
        self.status(now) == sale::Status::Live
    }

    pub fn restricted(&self) -> bool {
        self.parts.iter().any(|part| part.restricted)
    }

    /// Every part can be had for one bundle now.
    pub fn in_stock(&self) -> bool {
        self.parts.iter().all(|part| part.enough(1, 0))
    }

    /// Its prices now, or why it is not offered. A part removed or unpublished leaves it incomplete.
    pub fn priced(&self) -> Result<Result<Priced, NotOffered>, MoneyError> {
        let Some(deal) = self.deal_rule() else {
            return Ok(Err(NotOffered::Incomplete));
        };
        if self.parts.iter().any(|part| !part.sellable) {
            return Ok(Err(NotOffered::Incomplete));
        }
        let parts: Vec<PricedPart> = self
            .parts
            .iter()
            .map(|part| PricedPart {
                regular: Money::from_paisa(part.regular_paisa),
                today: Money::from_paisa(part.today_paisa),
                quantity: u32::try_from(part.quantity).unwrap_or_default(),
            })
            .collect();
        bundle::price(deal, &parts)
    }

    /// The price of one piece of each part, when the bundle can be sold on the website now: live, every part there and
    /// none restricted, and cheaper than its parts. `(variant, quantity)` in the order of its parts.
    pub fn on_offer(&self, now: DateTime<Utc>) -> Result<Option<Priced>, MoneyError> {
        if !self.live(now) || self.restricted() {
            return Ok(None);
        }
        Ok(self.priced()?.ok())
    }

    /// The parts as `(variant, quantity)`, sorted, to compare a bag's group with the bundle as it is now.
    pub fn recipe(&self) -> Vec<(Uuid, i32)> {
        let mut recipe: Vec<(Uuid, i32)> = self
            .parts
            .iter()
            .map(|part| (part.variant_id, part.quantity))
            .collect();
        recipe.sort_unstable();
        recipe
    }
}

pub fn deal_of(deal: &str, percent: Option<i32>, price_paisa: Option<i64>) -> Option<Deal> {
    match deal {
        "percent" => percent
            .and_then(|p| u32::try_from(p).ok())
            .map(Deal::Percent),
        "fixed_price" => price_paisa.map(|p| Deal::Price(Money::from_paisa(p))),
        _ => None,
    }
}

/// Which bundles to read; deleted ones never.
pub enum Which<'a> {
    All,
    Ids(&'a [Uuid]),
}

/// The bundles with their parts, smallest rank first, then newest.
pub async fn read(db: &mut PgConnection, which: Which<'_>) -> sqlx::Result<Vec<Bundle>> {
    let ids: Option<&[Uuid]> = match which {
        Which::All => None,
        Which::Ids(ids) => Some(ids),
    };
    let mut bundles: Vec<Bundle> = sqlx::query_as(
        "SELECT id, title, handle, description, image, badge, theme, deal, percent, price_paisa, active, rank, starts_at,
                ends_at, created_at
         FROM bundles
         WHERE deleted_at IS NULL AND ($1::uuid[] IS NULL OR id = ANY($1))
         ORDER BY rank, created_at DESC, id DESC",
    )
    .bind(ids)
    .fetch_all(&mut *db)
    .await?;
    if bundles.is_empty() {
        return Ok(bundles);
    }
    let found: Vec<Uuid> = bundles.iter().map(|b| b.id).collect();
    let mut parts: Vec<Part> = sqlx::query_as(
        "SELECT i.bundle_id, i.variant_id, i.quantity, p.id AS product_id, p.title AS product_title,
                p.handle AS product_handle, v.title AS variant_title,
                (SELECT url FROM product_images WHERE product_id = p.id ORDER BY position, id LIMIT 1) AS thumbnail,
                v.price_paisa AS regular_paisa, v.price_paisa AS today_paisa,
                p.deleted_at IS NULL AND p.status = 'published' AND v.deleted_at IS NULL AS sellable,
                p.restricted, v.stock_tracked, GREATEST(v.on_hand - v.reserved, 0) AS available
         FROM bundle_items i
         JOIN variants v ON v.id = i.variant_id
         JOIN products p ON p.id = v.product_id
         WHERE i.bundle_id = ANY($1)
         ORDER BY i.bundle_id, i.position, i.variant_id",
    )
    .bind(&found)
    .fetch_all(&mut *db)
    .await?;
    let products: Vec<Uuid> = parts.iter().map(|part| part.product_id).collect();
    let offers = db::sales::offers(&mut *db, &products).await?;
    for part in &mut parts {
        let priced = offers
            .price(part.product_id, Money::from_paisa(part.regular_paisa))
            .map_err(|error| sqlx::Error::Decode(Box::new(error)))?;
        part.today_paisa = priced.price.paisa();
    }
    for bundle in &mut bundles {
        bundle.parts = parts
            .iter()
            .filter(|part| part.bundle_id == bundle.id)
            .cloned()
            .collect();
    }
    Ok(bundles)
}

pub async fn one(db: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Bundle>> {
    Ok(read(db, Which::Ids(&[id])).await?.into_iter().next())
}

/// The bundle, held until the transaction ends: a change waits for an order being placed with it, and the other way
/// round.
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Bundle>> {
    let found: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM bundles WHERE id = $1 AND deleted_at IS NULL FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *transaction)
    .await?;
    match found {
        Some(id) => one(transaction, id).await,
        None => Ok(None),
    }
}

/// Holds the bundles in this bag while an order is placed, so the owner switching one off or changing it waits until
/// the order is written.
pub async fn hold_for_cart(transaction: &mut PgConnection, cart: Uuid) -> sqlx::Result<()> {
    sqlx::query(
        "SELECT id FROM bundles WHERE id IN (SELECT bundle_id FROM cart_items WHERE cart_id = $1) ORDER BY id FOR SHARE",
    )
    .bind(cart)
    .execute(transaction)
    .await?;
    Ok(())
}

pub async fn by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM bundles WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

/// What a new bundle or a change holds, checked.
pub struct Fields {
    pub title: String,
    pub description: Option<String>,
    pub image: Option<String>,
    pub badge: Option<String>,
    pub theme: String,
    pub deal: Deal,
    pub active: bool,
    pub rank: i32,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    /// `(variant, quantity)`, in the order shown.
    pub items: Vec<(Uuid, i32)>,
}

fn deal_columns(deal: Deal) -> (&'static str, Option<i32>, Option<i64>) {
    match deal {
        Deal::Percent(p) => ("percent", i32::try_from(p).ok(), None),
        Deal::Price(price) => ("fixed_price", None, Some(price.paisa())),
    }
}

/// `wanted`, or `wanted-2`, `wanted-3`… when another bundle has it.
pub async fn free_handle(
    transaction: &mut PgConnection,
    wanted: &str,
    except: Option<Uuid>,
) -> sqlx::Result<String> {
    let taken: Vec<String> = sqlx::query_scalar(
        "SELECT handle FROM bundles
         WHERE deleted_at IS NULL AND (handle = $1 OR handle LIKE $1 || '-%') AND ($2::uuid IS NULL OR id <> $2)",
    )
    .bind(wanted)
    .bind(except)
    .fetch_all(transaction)
    .await?;
    if !taken.iter().any(|t| t == wanted) {
        return Ok(wanted.to_owned());
    }
    let mut number = 2_u32;
    loop {
        let candidate = format!("{wanted}-{number}");
        if !taken.contains(&candidate) {
            return Ok(candidate);
        }
        number = number.saturating_add(1);
    }
}

/// `Ok(false)`: this key was used before; nothing was saved.
pub async fn insert(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    handle: &str,
    fields: &Fields,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let (deal, percent, price) = deal_columns(fields.deal);
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO bundles (id, idempotency_key, title, handle, description, image, badge, theme, deal, percent,
                              price_paisa, active, rank, starts_at, ends_at, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(id)
    .bind(key)
    .bind(&fields.title)
    .bind(handle)
    .bind(&fields.description)
    .bind(&fields.image)
    .bind(&fields.badge)
    .bind(&fields.theme)
    .bind(deal)
    .bind(percent)
    .bind(price)
    .bind(fields.active)
    .bind(fields.rank)
    .bind(fields.starts_at)
    .bind(fields.ends_at)
    .bind(staff)
    .fetch_optional(&mut *transaction)
    .await?;
    if made.is_none() {
        return Ok(false);
    }
    set_items(transaction, id, &fields.items).await?;
    Ok(true)
}

pub async fn update(transaction: &mut PgConnection, id: Uuid, fields: &Fields) -> sqlx::Result<()> {
    let (deal, percent, price) = deal_columns(fields.deal);
    sqlx::query(
        "UPDATE bundles SET title = $2, description = $3, image = $4, badge = $5, theme = $6, deal = $7, percent = $8,
                            price_paisa = $9, active = $10, rank = $11, starts_at = $12, ends_at = $13, updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(&fields.title)
    .bind(&fields.description)
    .bind(&fields.image)
    .bind(&fields.badge)
    .bind(&fields.theme)
    .bind(deal)
    .bind(percent)
    .bind(price)
    .bind(fields.active)
    .bind(fields.rank)
    .bind(fields.starts_at)
    .bind(fields.ends_at)
    .execute(&mut *transaction)
    .await?;
    set_items(transaction, id, &fields.items).await
}

async fn set_items(
    transaction: &mut PgConnection,
    id: Uuid,
    items: &[(Uuid, i32)],
) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM bundle_items WHERE bundle_id = $1")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    let variants: Vec<Uuid> = items.iter().map(|(variant, _)| *variant).collect();
    let quantities: Vec<i32> = items.iter().map(|(_, quantity)| *quantity).collect();
    sqlx::query(
        "INSERT INTO bundle_items (bundle_id, variant_id, quantity, position)
         SELECT $1, variant, quantity, (place - 1)::integer
         FROM unnest($2::uuid[], $3::integer[]) WITH ORDINALITY AS item (variant, quantity, place)",
    )
    .bind(id)
    .bind(&variants)
    .bind(&quantities)
    .execute(transaction)
    .await?;
    Ok(())
}

/// Kept for the orders that had it; it is no longer listed, sold or changed.
pub async fn delete(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE bundles SET deleted_at = now(), updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(transaction)
        .await?;
    Ok(())
}

/// How many of these variants are there and not removed.
pub async fn variants_there(db: &mut PgConnection, variants: &[Uuid]) -> sqlx::Result<i64> {
    sqlx::query_scalar("SELECT count(*) FROM variants WHERE id = ANY($1) AND deleted_at IS NULL")
        .bind(variants)
        .fetch_one(db)
        .await
}
