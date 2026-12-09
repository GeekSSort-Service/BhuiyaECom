//! Loyalty points (spec/06 2.3, L1-L11). A phone's balance is a row in `loyalty_balances`, changed only together with
//! a `loyalty_entries` row in the same transaction. Spending holds the balance row first, so two presses at the same
//! moment are one after the other and the second finds the points gone; the database refuses a balance below zero
//! besides.

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::loyalty::{self, Rules};
use crate::domain::money::{Money, MoneyError};
use crate::domain::phone::Phone;

const RULES: &str = "loyalty";

/// The owner's rules; a missing or broken setting reads as the default part by part.
pub async fn rules(db: impl PgExecutor<'_>) -> sqlx::Result<Rules> {
    let stored: Option<serde_json::Value> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key = $1")
            .bind(RULES)
            .fetch_optional(db)
            .await?;
    let fallback = Rules::default();
    let Some(stored) = stored else {
        return Ok(fallback);
    };
    let number = |key: &str, or: u32| {
        stored
            .get(key)
            .and_then(serde_json::Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
            .unwrap_or(or)
    };
    Ok(Rules {
        on: stored
            .get("on")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(fallback.on),
        earn_per_taka: number("earn_per_taka", fallback.earn_per_taka),
        point_taka: number("point_taka", fallback.point_taka),
        min_redeem: number("min_redeem", fallback.min_redeem),
        since: stored
            .get("since")
            .and_then(serde_json::Value::as_str)
            .and_then(|day| NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()),
    })
}

/// Saves the rules with History when they changed. Returns whether they did.
pub async fn save_rules(db: &PgPool, rules: &Rules, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    sqlx::query("SELECT key FROM settings WHERE key = $1 FOR UPDATE")
        .bind(RULES)
        .execute(&mut *transaction)
        .await?;
    let before = self::rules(&mut *transaction).await?;
    if &before == rules {
        transaction.rollback().await?;
        return Ok(false);
    }
    let value = serde_json::json!({
        "on": rules.on, "earn_per_taka": rules.earn_per_taka, "point_taka": rules.point_taka,
        "min_redeem": rules.min_redeem, "since": rules.since.map(|day| day.format("%Y-%m-%d").to_string()),
    });
    sqlx::query(
        "INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
    )
    .bind(RULES)
    .bind(value)
    .bind(by)
    .execute(&mut *transaction)
    .await?;
    let detail = format!("{} → {}", loyalty::words(&before), loyalty::words(rules));
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::LoyaltySettings,
        "Loyalty settings changed",
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

#[derive(Debug, thiserror::Error)]
pub enum LoyaltyError {
    #[error("Loyalty points are not being given right now")]
    Off,
    #[error("A balance reaches the voucher at {min} points; this number has {balance}")]
    UnderMinimum { min: u32, balance: i64 },
    #[error("This number has {had} points, so at most {had} can be taken off")]
    TooMuchOff { had: i64 },
    #[error("a voucher code could not be made")]
    NoCode,
    #[error(transparent)]
    Money(#[from] MoneyError),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// Holds the phone's balance row until the transaction ends, making it when there is none. Returns the points.
async fn hold(transaction: &mut PgConnection, phone: &Phone) -> sqlx::Result<i64> {
    sqlx::query("INSERT INTO loyalty_balances (phone) VALUES ($1) ON CONFLICT (phone) DO NOTHING")
        .bind(phone.as_str())
        .execute(&mut *transaction)
        .await?;
    sqlx::query_scalar("SELECT points FROM loyalty_balances WHERE phone = $1 FOR UPDATE")
        .bind(phone.as_str())
        .fetch_one(transaction)
        .await
}

/// Changes a held balance (`hold`) by `points`, + or −.
async fn change_held(
    transaction: &mut PgConnection,
    phone: &Phone,
    points: i64,
) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "UPDATE loyalty_balances SET points = points + $2, updated_at = now() WHERE phone = $1 RETURNING points",
    )
    .bind(phone.as_str())
    .bind(points)
    .fetch_one(transaction)
    .await
}

/// Adds earned points, making the balance row when there is none.
async fn add_to_balance(
    transaction: &mut PgConnection,
    phone: &str,
    points: i64,
    name: Option<&str>,
) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "INSERT INTO loyalty_balances (phone, points, name) VALUES ($1, $2, $3)
         ON CONFLICT (phone) DO UPDATE SET points = loyalty_balances.points + excluded.points,
                name = COALESCE(excluded.name, loyalty_balances.name), updated_at = now()
         RETURNING points",
    )
    .bind(phone)
    .bind(points)
    .bind(name)
    .fetch_one(transaction)
    .await
}

/// The owner gives or takes points by hand.
pub struct Adjusted {
    pub phone: String,
    pub balance: i64,
    /// False: this key was used before; nothing new was saved.
    pub created: bool,
}

pub async fn adjust(
    db: &PgPool,
    phone: &Phone,
    points: i64,
    note: Option<&str>,
    key: Uuid,
    by: Uuid,
) -> Result<Adjusted, LoyaltyError> {
    let mut transaction = db.begin().await?;
    let had = hold(&mut transaction, phone).await?;
    // looked for after the hold: the same press sent twice at once waits here, then finds the first
    if entry_of_key(&mut transaction, key).await?.is_some() {
        transaction.rollback().await?;
        return Ok(Adjusted {
            phone: phone.as_str().to_owned(),
            balance: balance(db, phone).await?,
            created: false,
        });
    }
    let after = had.checked_add(points).ok_or(MoneyError::Overflow)?;
    if after < 0 {
        return Err(LoyaltyError::TooMuchOff { had });
    }
    change_held(&mut transaction, phone, points).await?;
    sqlx::query(
        "INSERT INTO loyalty_entries (id, phone, kind, points, note, staff_id, idempotency_key)
         VALUES ($1, $2, 'adjust', $3, $4, $5, $6)",
    )
    .bind(Uuid::now_v7())
    .bind(phone.as_str())
    .bind(points)
    .bind(note)
    .bind(by)
    .bind(key)
    .execute(&mut *transaction)
    .await?;
    let detail = match note {
        Some(note) => format!("{had} → {after} points ({note})"),
        None => format!("{had} → {after} points"),
    };
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::LoyaltyAdjust,
        &format!("Loyalty points adjusted for {}", phone.as_str()),
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(Adjusted {
        phone: phone.as_str().to_owned(),
        balance: after,
        created: true,
    })
}

/// A balance turned into a voucher.
#[derive(Debug, Clone)]
pub struct Redeemed {
    pub code: String,
    pub points: i64,
    pub value: Money,
    /// False: this key was used before; the voucher made then is given again.
    pub created: bool,
}

async fn entry_of_key(transaction: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar("SELECT id FROM loyalty_entries WHERE idempotency_key = $1")
        .bind(key)
        .fetch_optional(transaction)
        .await
}

async fn redeemed_by_key(
    transaction: &mut PgConnection,
    key: Uuid,
) -> sqlx::Result<Option<Redeemed>> {
    let found: Option<(String, i64, i64)> = sqlx::query_as(
        "SELECT c.code, -e.points, e.value_paisa FROM loyalty_entries e JOIN discount_codes c ON c.id = e.code_id
         WHERE e.idempotency_key = $1 AND e.kind = 'redeem'",
    )
    .bind(key)
    .fetch_optional(transaction)
    .await?;
    Ok(found.map(|(code, points, value)| Redeemed {
        code,
        points,
        value: Money::from_paisa(value),
        created: false,
    }))
}

/// Turns the whole balance into a voucher (spec/06 L6): a code worth `points × point worth` that takes that much off
/// the products of one order. `by` is the member of staff who did it for the customer.
pub async fn redeem(
    db: &PgPool,
    phone: &Phone,
    key: Uuid,
    by: Option<Uuid>,
) -> Result<Redeemed, LoyaltyError> {
    let mut transaction = db.begin().await?;
    let points = hold(&mut transaction, phone).await?;
    // after the hold: a repeat of the same press waits for the first and then gives the same voucher
    if let Some(earlier) = redeemed_by_key(&mut transaction, key).await? {
        transaction.rollback().await?;
        return Ok(earlier);
    }
    if entry_of_key(&mut transaction, key).await?.is_some() {
        // the key of an adjustment: not a redeem
        return Err(LoyaltyError::NoCode);
    }
    let rules = rules(&mut *transaction).await?;
    if !rules.on {
        return Err(LoyaltyError::Off);
    }
    let value = loyalty::voucher_value(points, &rules).ok_or(LoyaltyError::UnderMinimum {
        min: rules.min_redeem,
        balance: points,
    })?;

    let (code_id, code) = new_voucher(&mut transaction, phone, value, by).await?;
    let taken = points.checked_neg().ok_or(MoneyError::Overflow)?;
    change_held(&mut transaction, phone, taken).await?;
    sqlx::query(
        "INSERT INTO loyalty_entries (id, phone, kind, points, value_paisa, code_id, staff_id, idempotency_key)
         VALUES ($1, $2, 'redeem', $3, $4, $5, $6, $7)",
    )
    .bind(Uuid::now_v7())
    .bind(phone.as_str())
    .bind(taken)
    .bind(value.paisa())
    .bind(code_id)
    .bind(by)
    .bind(key)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        by,
        Kind::LoyaltyRedeem,
        &format!("Points redeemed for {}", phone.as_str()),
        Some(&format!("{points} points → {code} ({})", value.shown())),
    )
    .await?;
    transaction.commit().await?;
    Ok(Redeemed {
        code,
        points,
        value,
        created: true,
    })
}

/// Holds the phone's balance for a till sale until its transaction ends, and returns the points. Of two sales at once
/// spending the same points, the second waits here and then finds them gone.
pub async fn hold_for_sale(transaction: &mut PgConnection, phone: &Phone) -> sqlx::Result<i64> {
    hold(transaction, phone).await
}

/// Spends `points` (already checked, balance held with `hold_for_sale`) on counter sale `sale`, in its transaction.
pub async fn spend_on_sale(
    transaction: &mut PgConnection,
    phone: &Phone,
    points: i64,
    value: Money,
    sale: (Uuid, i64),
    by: Uuid,
) -> Result<i64, LoyaltyError> {
    let (sale, number) = sale;
    let taken = points.checked_neg().ok_or(MoneyError::Overflow)?;
    let left = change_held(&mut *transaction, phone, taken).await?;
    sqlx::query(
        "INSERT INTO loyalty_entries (id, phone, kind, points, value_paisa, counter_sale_id, note, staff_id)
         VALUES ($1, $2, 'redeem', $3, $4, $5, $6, $7)",
    )
    .bind(Uuid::now_v7())
    .bind(phone.as_str())
    .bind(taken)
    .bind(value.paisa())
    .bind(sale)
    .bind(format!("Used at the till on KC-{number}"))
    .bind(by)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::LoyaltyRedeem,
        &format!("Points used at the till for {}", phone.as_str()),
        Some(&format!(
            "{points} points took {} off KC-{number}; {left} left",
            value.shown()
        )),
    )
    .await?;
    Ok(left)
}

/// A discount code worth `value`, usable once. A code already taken is tried again with new letters.
async fn new_voucher(
    transaction: &mut PgConnection,
    phone: &Phone,
    value: Money,
    by: Option<Uuid>,
) -> Result<(Uuid, String), LoyaltyError> {
    for _ in 0_u8..8 {
        let mut random = [0_u8; 6];
        getrandom::fill(&mut random).map_err(|_| LoyaltyError::NoCode)?;
        let code = loyalty::voucher_code(random);
        let id = Uuid::now_v7();
        let made: Option<Uuid> = sqlx::query_scalar(
            "INSERT INTO discount_codes (id, idempotency_key, code, kind, amount_paisa, staff_id, uses_left, loyalty_phone)
             VALUES ($1, $2, $3, 'fixed', $4, $5, 1, $6)
             ON CONFLICT (code) WHERE deleted_at IS NULL DO NOTHING RETURNING id",
        )
        .bind(id)
        .bind(Uuid::now_v7())
        .bind(&code)
        .bind(value.paisa())
        .bind(by)
        .bind(phone.as_str())
        .fetch_optional(&mut *transaction)
        .await?;
        if made.is_some() {
            return Ok((id, code));
        }
    }
    Err(LoyaltyError::NoCode)
}

/// Gives a delivered order its points, once (spec/06 L5). Nothing when the programme is off, the order is not
/// delivered, was placed before the start day, or earns no point. Returns the points given.
pub async fn award(transaction: &mut PgConnection, order: Uuid) -> sqlx::Result<Option<i64>> {
    let rules = rules(&mut *transaction).await?;
    if !rules.on {
        return Ok(None);
    }
    #[derive(sqlx::FromRow)]
    struct Order {
        phone: String,
        name: String,
        subtotal_paisa: i64,
        discount_paisa: i64,
        tax_paisa: i64,
        tax_included: bool,
    }
    let found: Option<Order> = sqlx::query_as(
        "SELECT phone, trim(first_name || ' ' || last_name) AS name, subtotal_paisa, discount_paisa, tax_paisa,
                tax_included
         FROM orders
         WHERE id = $1 AND status = 'delivered'
           AND ($2::date IS NULL OR created_at >= $2::date::timestamp AT TIME ZONE 'Asia/Dhaka')",
    )
    .bind(order)
    .bind(rules.since)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some(found) = found else {
        return Ok(None);
    };
    let spend = loyalty::spend(
        Money::from_paisa(found.subtotal_paisa),
        Money::from_paisa(found.discount_paisa),
        Money::from_paisa(found.tax_paisa),
        found.tax_included,
    )
    .map_err(|error| sqlx::Error::Decode(Box::new(error)))?;
    let points = loyalty::points_for(spend, rules.earn_per_taka);
    if points <= 0 {
        return Ok(None);
    }
    let name = Some(found.name.as_str()).filter(|name| !name.is_empty());
    let given: Option<Uuid> = sqlx::query_scalar(
        "INSERT INTO loyalty_entries (id, phone, kind, points, spend_paisa, order_id, name)
         VALUES ($1, $2, 'earn', $3, $4, $5, $6)
         ON CONFLICT (order_id) WHERE kind = 'earn' DO NOTHING RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(&found.phone)
    .bind(points)
    .bind(spend.paisa())
    .bind(order)
    .bind(name)
    .fetch_optional(&mut *transaction)
    .await?;
    if given.is_none() {
        return Ok(None);
    }
    add_to_balance(transaction, &found.phone, points, name).await?;
    Ok(Some(points))
}

/// Gives every delivered order that has not earned yet its points (spec/06 L9), each in its own transaction. Run
/// now and then by the server; returns how many orders earned.
pub async fn award_missing(db: &PgPool) -> sqlx::Result<u32> {
    let rules = rules(db).await?;
    if !rules.on {
        return Ok(0);
    }
    let orders: Vec<Uuid> = sqlx::query_scalar(
        "SELECT o.id FROM orders o
         WHERE o.status = 'delivered'
           AND ($1::date IS NULL OR o.created_at >= $1::date::timestamp AT TIME ZONE 'Asia/Dhaka')
           AND NOT EXISTS (SELECT 1 FROM loyalty_entries e WHERE e.order_id = o.id AND e.kind = 'earn')
         ORDER BY o.created_at, o.id",
    )
    .bind(rules.since)
    .fetch_all(db)
    .await?;
    let mut earned = 0_u32;
    for order in orders {
        let mut transaction = db.begin().await?;
        if award(&mut transaction, order).await?.is_some() {
            earned = earned.saturating_add(1);
        }
        transaction.commit().await?;
    }
    Ok(earned)
}

pub async fn balance(db: impl PgExecutor<'_>, phone: &Phone) -> sqlx::Result<i64> {
    Ok(
        sqlx::query_scalar("SELECT points FROM loyalty_balances WHERE phone = $1")
            .bind(phone.as_str())
            .fetch_optional(db)
            .await?
            .unwrap_or(0),
    )
}

/// A customer who holds points.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Holder {
    pub phone: String,
    pub name: Option<String>,
    pub points: i64,
    pub last_at: Option<DateTime<Utc>>,
}

/// Everyone with points, most points first.
pub async fn holders(db: impl PgExecutor<'_>) -> sqlx::Result<Vec<Holder>> {
    sqlx::query_as(
        "SELECT b.phone, b.name, b.points,
                (SELECT max(created_at) FROM loyalty_entries e WHERE e.phone = b.phone) AS last_at
         FROM loyalty_balances b WHERE b.points > 0
         ORDER BY b.points DESC, b.phone",
    )
    .fetch_all(db)
    .await
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Entry {
    pub id: Uuid,
    pub phone: String,
    pub kind: String,
    pub points: i64,
    pub spend_paisa: Option<i64>,
    pub value_paisa: Option<i64>,
    pub order_id: Option<Uuid>,
    pub order_number: Option<i64>,
    pub code: Option<String>,
    /// For a voucher: whether an order has used it.
    pub code_used: Option<bool>,
    pub note: Option<String>,
    pub name: Option<String>,
    /// Who did it, for an adjustment or a redeem at the shop.
    pub staff: Option<String>,
    pub created_at: DateTime<Utc>,
}

const ENTRY: &str = "SELECT e.id, e.phone, e.kind, e.points, e.spend_paisa, e.value_paisa, e.order_id, o.number AS order_number,
            c.code, CASE WHEN c.id IS NULL THEN NULL ELSE c.uses_left = 0 END AS code_used, e.note, e.name,
            s.name AS staff, e.created_at
     FROM loyalty_entries e
     LEFT JOIN orders o ON o.id = e.order_id
     LEFT JOIN discount_codes c ON c.id = e.code_id
     LEFT JOIN staff_users s ON s.id = e.staff_id";

/// The newest changes of points, everyone's.
pub async fn recent(db: impl PgExecutor<'_>, limit: i64) -> sqlx::Result<Vec<Entry>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ENTRY} ORDER BY e.created_at DESC, e.id DESC LIMIT $1"
    )))
    .bind(limit)
    .fetch_all(db)
    .await
}

/// One customer's history, newest first.
pub async fn history(db: impl PgExecutor<'_>, phone: &Phone) -> sqlx::Result<Vec<Entry>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ENTRY} WHERE e.phone = $1 ORDER BY e.created_at DESC, e.id DESC"
    )))
    .bind(phone.as_str())
    .fetch_all(db)
    .await
}

/// The newest name a phone was seen with.
pub async fn name_of(db: impl PgExecutor<'_>, phone: &Phone) -> sqlx::Result<Option<String>> {
    Ok(
        sqlx::query_scalar("SELECT name FROM loyalty_balances WHERE phone = $1")
            .bind(phone.as_str())
            .fetch_optional(db)
            .await?
            .flatten(),
    )
}
