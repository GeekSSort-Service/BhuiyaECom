//! Carts. The id the website holds is a secret; only its hash is stored.

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::money::Money;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Cart {
    pub id: Uuid,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub area: Option<String>,
    pub district: Option<String>,
    pub division: Option<String>,
    pub email: Option<String>,
    pub note: Option<String>,
    pub sms_ok: bool,
    pub source: String,
    /// JSON text.
    pub attribution: Option<String>,
    pub delivery_zone: Option<String>,
    /// The discount code typed for it; whether it still applies is checked each time.
    pub discount_code_id: Option<Uuid>,
    pub completed_order_id: Option<Uuid>,
    pub completed_at: Option<DateTime<Utc>>,
}

/// A line with the product and variant as they are now.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Line {
    pub id: Uuid,
    pub quantity: i32,
    pub created_at: DateTime<Utc>,
    pub variant_id: Uuid,
    pub variant_title: String,
    pub sku: Option<String>,
    /// What the customer pays for one now: the variant's price, or the lowest live sale's (`lines`).
    pub price_paisa: i64,
    /// The variant's own price.
    pub regular_paisa: i64,
    /// The automatic sale that gave `price_paisa`, if one did.
    pub sale_id: Option<Uuid>,
    pub compare_at_paisa: Option<i64>,
    pub cost_paisa: Option<i64>,
    pub stock_tracked: bool,
    pub available: i32,
    pub product_id: Uuid,
    pub product_title: String,
    pub product_handle: String,
    pub thumbnail: Option<String>,
    /// Published, and neither the product nor the variant removed.
    pub sellable: bool,
    /// The product's own tax rate, when it differs from the shop's (hundredths of a percent).
    pub product_tax_bp: Option<i32>,
    /// The bundle this line came in, and which "add bundle" it was: the lines of one group are bought together.
    pub bundle_id: Option<Uuid>,
    pub bundle_group: Option<Uuid>,
    pub bundle_title: Option<String>,
    /// The bundle was switched off, changed, deleted or can no longer be sold since it was put in the bag. The line
    /// cannot be ordered (`sellable` is false) until the bundle is taken out.
    pub bundle_gone: bool,
}

impl Line {
    /// The price shown crossed out: the regular price while a sale gives a lower one, else the old price when it is
    /// higher than what is paid.
    pub fn was_paisa(&self) -> Option<i64> {
        if self.sale_id.is_some() || (self.bundle_group.is_some() && !self.bundle_gone) {
            Some(self.regular_paisa).filter(|was| *was > self.price_paisa)
        } else {
            self.compare_at_paisa.filter(|was| *was > self.price_paisa)
        }
    }
}

macro_rules! cart_row {
    () => {
        "SELECT c.id, c.first_name, c.last_name, c.phone, c.address, c.area, c.district, c.division, c.email, c.note,
                c.sms_ok, c.source, c.attribution::text AS attribution, c.delivery_zone, c.discount_code_id,
                c.completed_order_id,
                (SELECT o.created_at FROM orders o WHERE o.id = c.completed_order_id) AS completed_at
         FROM carts c
         WHERE c.token_hash = sha256($1) AND (c.expires_at > now() OR c.completed_order_id IS NOT NULL)"
    };
}

pub async fn find(db: &PgPool, token: &str) -> sqlx::Result<Option<Cart>> {
    sqlx::query_as(cart_row!())
        .bind(token.as_bytes())
        .fetch_optional(db)
        .await
}

/// The same, holding the cart until the transaction ends: changes to one cart happen one at a time.
pub async fn find_locked(
    transaction: &mut PgConnection,
    token: &str,
) -> sqlx::Result<Option<Cart>> {
    sqlx::query_as(concat!(cart_row!(), " FOR UPDATE OF c"))
        .bind(token.as_bytes())
        .fetch_optional(transaction)
        .await
}

pub async fn create(db: impl PgExecutor<'_>, token: &str) -> sqlx::Result<Uuid> {
    let id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO carts (id, token_hash, expires_at) VALUES ($1, sha256($2), now() + interval '7 days')",
    )
    .bind(id)
    .bind(token.as_bytes())
    .execute(db)
    .await?;
    Ok(id)
}

/// The cart behind an order the shop types in. One already there (the same save sent again) is left as it is; a save
/// still being written is waited for.
pub async fn create_typed(
    transaction: &mut PgConnection,
    token: &str,
    source: &str,
    note: &str,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO carts (id, token_hash, source, note, expires_at)
         VALUES ($1, sha256($2), $3, $4, now() + interval '7 days')
         ON CONFLICT (token_hash) DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(token.as_bytes())
    .bind(source)
    .bind(note)
    .execute(transaction)
    .await?;
    Ok(())
}

/// A cart lives 7 days after its last change.
pub async fn touch(db: impl PgExecutor<'_>, cart: Uuid) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE carts SET updated_at = now(), expires_at = now() + interval '7 days' WHERE id = $1",
    )
    .bind(cart)
    .execute(db)
    .await?;
    Ok(())
}

/// The cart's lines at today's prices: each line's price is the lowest of its regular price and the live automatic
/// sales (`domain::sale`), worked out here so that the bag, the delivery options and the order all charge the same.
pub async fn lines(db: &mut PgConnection, cart: Uuid) -> sqlx::Result<Vec<Line>> {
    let mut lines: Vec<Line> = sqlx::query_as(
        "SELECT i.id, i.quantity, i.created_at, v.id AS variant_id, v.title AS variant_title, v.sku, v.price_paisa,
                v.price_paisa AS regular_paisa, NULL::uuid AS sale_id,
                v.compare_at_paisa, v.cost_paisa, v.stock_tracked, GREATEST(v.on_hand - v.reserved, 0) AS available,
                p.id AS product_id, p.title AS product_title, p.handle AS product_handle,
                (SELECT url FROM product_images WHERE product_id = p.id ORDER BY position, id LIMIT 1) AS thumbnail,
                p.deleted_at IS NULL AND p.status = 'published' AND v.deleted_at IS NULL AS sellable,
                (SELECT rate_bp FROM product_tax_rates WHERE product_id = p.id) AS product_tax_bp,
                i.bundle_id, i.bundle_group, b.title AS bundle_title, false AS bundle_gone
         FROM cart_items i
         JOIN variants v ON v.id = i.variant_id
         JOIN products p ON p.id = v.product_id
         LEFT JOIN bundles b ON b.id = i.bundle_id
         WHERE i.cart_id = $1
         ORDER BY i.created_at, i.id",
    )
    .bind(cart)
    .fetch_all(&mut *db)
    .await?;
    let products: Vec<Uuid> = lines.iter().map(|line| line.product_id).collect();
    let offers = db::sales::offers(&mut *db, &products).await?;
    for line in &mut lines {
        let priced = offers
            .price(line.product_id, Money::from_paisa(line.regular_paisa))
            .map_err(|error| sqlx::Error::Decode(Box::new(error)))?;
        line.price_paisa = priced.price.paisa();
        line.sale_id = priced.sale;
    }
    bundle_prices(db, &mut lines).await?;
    Ok(lines)
}

/// A bundle's lines cost the bundle's price, shared over them (`domain::bundle`); for them it wins over any sale. A
/// group whose bundle can no longer be sold as it was put in the bag (switched off, out of its dates, deleted, its parts
/// changed, a part removed or restricted, or no longer cheaper) is marked gone and cannot be ordered.
async fn bundle_prices(db: &mut PgConnection, lines: &mut [Line]) -> sqlx::Result<()> {
    let mut ids: Vec<Uuid> = lines.iter().filter_map(|line| line.bundle_id).collect();
    if ids.is_empty() {
        return Ok(());
    }
    ids.sort_unstable();
    ids.dedup();
    let bundles = db::bundles::read(&mut *db, db::bundles::Which::Ids(&ids)).await?;
    let now = Utc::now();
    let mut groups: Vec<(Uuid, Uuid)> = lines
        .iter()
        .filter_map(|line| line.bundle_group.zip(line.bundle_id))
        .collect();
    groups.sort_unstable();
    groups.dedup();
    for (group, bundle_id) in groups {
        let bundle = bundles.iter().find(|bundle| bundle.id == bundle_id);
        let mut recipe: Vec<(Uuid, i32)> = lines
            .iter()
            .filter(|line| line.bundle_group == Some(group))
            .map(|line| (line.variant_id, line.quantity))
            .collect();
        recipe.sort_unstable();
        let offer = match bundle {
            Some(bundle) if bundle.recipe() == recipe => bundle
                .on_offer(now)
                .map_err(|error| sqlx::Error::Decode(Box::new(error)))?
                .map(|priced| (bundle, priced)),
            _ => None,
        };
        for line in lines
            .iter_mut()
            .filter(|line| line.bundle_group == Some(group))
        {
            let unit = offer.as_ref().and_then(|(bundle, priced)| {
                bundle
                    .parts
                    .iter()
                    .zip(&priced.units)
                    .find(|(part, _)| part.variant_id == line.variant_id)
                    .map(|(_, unit)| *unit)
            });
            match unit {
                Some(unit) => {
                    line.price_paisa = unit.paisa();
                    line.sale_id = None;
                }
                None => {
                    line.bundle_gone = true;
                    line.sellable = false;
                }
            }
        }
    }
    Ok(())
}

/// Adds to the line of this variant on its own (not in a bundle), or makes one. Returns the line and its new quantity.
pub async fn add_to_line(
    transaction: &mut PgConnection,
    cart: Uuid,
    variant: Uuid,
    quantity: i32,
) -> sqlx::Result<(Uuid, i32)> {
    sqlx::query_as(
        "INSERT INTO cart_items (id, cart_id, variant_id, quantity) VALUES ($1, $2, $3, $4)
         ON CONFLICT (cart_id, variant_id) WHERE bundle_group IS NULL
         DO UPDATE SET quantity = cart_items.quantity + excluded.quantity
         RETURNING id, quantity",
    )
    .bind(Uuid::now_v7())
    .bind(cart)
    .bind(variant)
    .bind(quantity)
    .fetch_one(transaction)
    .await
}

/// Pieces of this variant in the bag, on its own and in bundles, leaving out one line.
pub async fn pieces(
    transaction: &mut PgConnection,
    cart: Uuid,
    variant: Uuid,
    except_line: Option<Uuid>,
) -> sqlx::Result<i32> {
    let pieces: i64 = sqlx::query_scalar(
        "SELECT COALESCE(sum(quantity), 0)::bigint FROM cart_items
         WHERE cart_id = $1 AND variant_id = $2 AND ($3::uuid IS NULL OR id <> $3)",
    )
    .bind(cart)
    .bind(variant)
    .bind(except_line)
    .fetch_one(transaction)
    .await?;
    Ok(i32::try_from(pieces).unwrap_or(i32::MAX))
}

/// One bundle's lines, as a new group.
pub async fn add_group(
    transaction: &mut PgConnection,
    cart: Uuid,
    bundle: Uuid,
    group: Uuid,
    parts: &[(Uuid, i32)],
) -> sqlx::Result<()> {
    for (variant, quantity) in parts {
        sqlx::query(
            "INSERT INTO cart_items (id, cart_id, variant_id, quantity, bundle_id, bundle_group)
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(Uuid::now_v7())
        .bind(cart)
        .bind(variant)
        .bind(quantity)
        .bind(bundle)
        .bind(group)
        .execute(&mut *transaction)
        .await?;
    }
    Ok(())
}

/// Takes these groups of bundle lines out of the bag.
pub async fn remove_groups(
    transaction: &mut PgConnection,
    cart: Uuid,
    groups: &[Uuid],
) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM cart_items WHERE cart_id = $1 AND bundle_group = ANY($2)")
        .bind(cart)
        .bind(groups)
        .execute(transaction)
        .await?;
    Ok(())
}
