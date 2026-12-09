//! Discount codes (spec/04 4.9). A deleted code is kept, hidden, so the orders that used it still name it.

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgExecutor};
use uuid::Uuid;

use crate::domain::discount::{self, Off};
use crate::domain::money::Money;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Code {
    pub id: Uuid,
    pub code: String,
    /// `percent` or `fixed`.
    pub kind: String,
    pub percent: Option<i32>,
    pub amount_paisa: Option<i64>,
    pub active: bool,
    pub deleted: bool,
    pub created_at: DateTime<Utc>,
    /// How many more orders may use it; `None`: any number. A loyalty voucher has one use.
    pub uses_left: Option<i32>,
    /// "More options": from, until, a number of uses in all, a minimum of items.
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub max_uses: Option<i32>,
    pub min_order_paisa: Option<i64>,
    /// Started and not ended, by the database's clock.
    pub in_window: bool,
}

impl Code {
    /// On, not deleted, started and not ended, and not used up. The minimum is for the bag (`fits`).
    pub fn usable(&self) -> bool {
        self.active && !self.deleted && self.in_window && self.uses_left != Some(0)
    }

    /// The items of a bag come to its minimum, if it has one.
    pub fn fits(&self, items: Money) -> bool {
        discount::meets_minimum(self.min_order_paisa.map(Money::from_paisa), items)
    }

    /// What it takes off. `None` for a row the database would not have let in.
    pub fn off(&self) -> Option<Off> {
        match self.kind.as_str() {
            "percent" => self
                .percent
                .and_then(|p| u32::try_from(p).ok())
                .map(Off::Percent),
            "fixed" => self.amount_paisa.map(|a| Off::Fixed(Money::from_paisa(a))),
            _ => None,
        }
    }
}

/// A code with how often it was used.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Listed {
    #[sqlx(flatten)]
    pub code: Code,
    /// Orders placed with it, cancelled ones left out.
    pub used: i64,
    /// What those orders were given, paisa.
    pub given_paisa: i64,
}

const COLUMNS: &str = "c.id, c.code, c.kind, c.percent, c.amount_paisa, c.active, c.deleted_at IS NOT NULL AS deleted, c.created_at,
     c.uses_left, c.starts_at, c.ends_at, c.max_uses, c.min_order_paisa,
     (c.starts_at IS NULL OR c.starts_at <= now()) AND (c.ends_at IS NULL OR c.ends_at > now()) AS in_window";

/// The same window, for a `WHERE`.
const IN_WINDOW: &str =
    "(starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at > now())";

/// "More options" of a code: all empty is a code without limits.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Options {
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub max_uses: Option<i32>,
    pub min_order_paisa: Option<i64>,
}

impl Code {
    pub fn options(&self) -> Options {
        Options {
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            max_uses: self.max_uses,
            min_order_paisa: self.min_order_paisa,
        }
    }
}

/// What a new code or a change holds.
pub struct Value {
    pub kind: &'static str,
    pub percent: Option<i32>,
    pub amount_paisa: Option<i64>,
}

impl Value {
    pub fn of(off: Off) -> Value {
        match off {
            Off::Percent(p) => Value {
                kind: "percent",
                percent: i32::try_from(p).ok(),
                amount_paisa: None,
            },
            Off::Fixed(amount) => Value {
                kind: "fixed",
                percent: None,
                amount_paisa: Some(amount.paisa()),
            },
        }
    }
}

/// Every code that is not deleted, newest first.
pub async fn list(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<Listed>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS},
                count(o.id) AS used,
                coalesce(sum(o.discount_paisa), 0)::bigint AS given_paisa
         FROM discount_codes c
         LEFT JOIN orders o ON o.discount_code_id = c.id AND o.status <> 'cancelled'
         WHERE c.deleted_at IS NULL AND c.loyalty_phone IS NULL
         GROUP BY c.id
         ORDER BY c.created_at DESC, c.id DESC"
    )))
    .fetch_all(db)
    .await
}

pub async fn one(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Listed>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS},
                count(o.id) AS used,
                coalesce(sum(o.discount_paisa), 0)::bigint AS given_paisa
         FROM discount_codes c
         LEFT JOIN orders o ON o.discount_code_id = c.id AND o.status <> 'cancelled'
         WHERE c.id = $1 AND c.deleted_at IS NULL AND c.loyalty_phone IS NULL
         GROUP BY c.id"
    )))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// A shop code (not a loyalty voucher) with this word that is on and not deleted.
pub async fn is_on(db: impl PgExecutor<'_>, code: &str) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM discount_codes
                        WHERE code = $1 AND active AND deleted_at IS NULL AND loyalty_phone IS NULL)",
    )
    .bind(code)
    .fetch_one(db)
    .await
}

/// Orders placed with the code, cancelled ones left out.
pub async fn used(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT count(*) FROM orders WHERE discount_code_id = $1 AND status <> 'cancelled'",
    )
    .bind(id)
    .fetch_one(db)
    .await
}

pub async fn by_key(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM discount_codes WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(db)
        .await
}

/// `Ok(false)`: this key was used before, nothing was saved. A code already in use fails with the database's
/// `discount_codes_code_unique`.
pub async fn insert(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    code: &str,
    value: &Value,
    options: &Options,
    staff: Uuid,
) -> sqlx::Result<bool> {
    let made: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO discount_codes (id, idempotency_key, code, kind, percent, amount_paisa, staff_id, starts_at, ends_at,
                                     max_uses, uses_left, min_order_paisa)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING id",
    )
    .bind(id)
    .bind(key)
    .bind(code)
    .bind(value.kind)
    .bind(value.percent)
    .bind(value.amount_paisa)
    .bind(staff)
    .bind(options.starts_at)
    .bind(options.ends_at)
    .bind(options.max_uses)
    .bind(options.min_order_paisa)
    .fetch_optional(transaction)
    .await?;
    Ok(made.is_some())
}

/// The code, held until the transaction ends: a change waits for the orders that are using it, and they for it.
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Code>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM discount_codes c
         WHERE c.id = $1 AND c.deleted_at IS NULL AND c.loyalty_phone IS NULL FOR NO KEY UPDATE"
    )))
    .bind(id)
    .fetch_optional(transaction)
    .await
}

pub async fn set_value(
    transaction: &mut PgConnection,
    id: Uuid,
    value: &Value,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE discount_codes SET kind = $2, percent = $3, amount_paisa = $4, updated_at = now() WHERE id = $1",
    )
    .bind(id)
    .bind(value.kind)
    .bind(value.percent)
    .bind(value.amount_paisa)
    .execute(transaction)
    .await?;
    Ok(())
}

/// New "More options"; `uses_left` is what the new limit leaves after the uses already had.
pub async fn set_options(
    transaction: &mut PgConnection,
    id: Uuid,
    options: &Options,
    uses_left: Option<i32>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE discount_codes SET starts_at = $2, ends_at = $3, max_uses = $4, uses_left = $5, min_order_paisa = $6,
                                   updated_at = now()
         WHERE id = $1",
    )
    .bind(id)
    .bind(options.starts_at)
    .bind(options.ends_at)
    .bind(options.max_uses)
    .bind(uses_left)
    .bind(options.min_order_paisa)
    .execute(transaction)
    .await?;
    Ok(())
}

pub async fn set_active(
    transaction: &mut PgConnection,
    id: Uuid,
    active: bool,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE discount_codes SET active = $2, updated_at = now() WHERE id = $1")
        .bind(id)
        .bind(active)
        .execute(transaction)
        .await?;
    Ok(())
}

pub async fn delete(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE discount_codes SET deleted_at = now(), updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(transaction)
        .await?;
    // a bag that holds it no longer gets it (`Code::usable`); the bags are not written here, so that this never waits
    // on an order being placed that waits on this code
    Ok(())
}

/// An active, not deleted code with this word that has started, not ended and is not used up, for a shopper.
pub async fn usable_by_code(db: impl PgExecutor<'_>, code: &str) -> sqlx::Result<Option<Code>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM discount_codes c
         WHERE c.code = $1 AND c.active AND c.deleted_at IS NULL AND (c.uses_left IS NULL OR c.uses_left > 0)
           AND (c.starts_at IS NULL OR c.starts_at <= now()) AND (c.ends_at IS NULL OR c.ends_at > now())"
    )))
    .bind(code)
    .fetch_optional(db)
    .await
}

/// The cart's code, whether or not it can still be used.
pub async fn of_cart(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Code>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM discount_codes c WHERE c.id = $1"
    )))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// The same while placing an order: held (shared) until the order is written, so the owner's switch waits for it.
pub async fn of_cart_held(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Code>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM discount_codes c WHERE c.id = $1 FOR SHARE"
    )))
    .bind(id)
    .fetch_optional(transaction)
    .await
}

/// Takes one use of a code that has a number of uses (a loyalty voucher, or a code with a use limit), while it is on,
/// has started and not ended, the items (`items`, paisa) reach its minimum, and it has one left. One conditional write:
/// of two orders at the same moment for the last use, the second waits for the first and then finds none left.
/// `false` for a code without a limit, or one that cannot be used now: nothing is written then.
pub async fn use_once(transaction: &mut PgConnection, id: Uuid, items: i64) -> sqlx::Result<bool> {
    let taken = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE discount_codes SET uses_left = uses_left - 1, updated_at = now()
         WHERE id = $1 AND uses_left > 0 AND active AND deleted_at IS NULL AND {IN_WINDOW}
           AND (min_order_paisa IS NULL OR min_order_paisa <= $2)"
    )))
    .bind(id)
    .bind(items)
    .execute(transaction)
    .await?;
    Ok(taken.rows_affected() == 1)
}

/// The cart's code, set or taken off.
pub async fn set_on_cart(
    db: impl PgExecutor<'_>,
    cart: Uuid,
    code: Option<Uuid>,
) -> sqlx::Result<()> {
    sqlx::query("UPDATE carts SET discount_code_id = $2 WHERE id = $1")
        .bind(cart)
        .bind(code)
        .execute(db)
        .await?;
    Ok(())
}
