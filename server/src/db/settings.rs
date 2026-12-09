//! The owner's settings: one row each, so saving one never wipes another.

use std::collections::BTreeMap;

use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

use crate::db;
use crate::domain::activity::Kind;
use crate::domain::language::Language;
use crate::domain::money::Money;
use crate::domain::shop_details::{FIELDS, Field};
use crate::domain::totals::DeliveryCharges;

pub const INSIDE_FEE: &str = "delivery.inside_fee_paisa";
pub const OUTSIDE_FEE: &str = "delivery.outside_fee_paisa";
pub const FREE_OVER: &str = "delivery.free_over_paisa";

/// A missing row is an error, never "free delivery".
pub async fn delivery(db: impl PgExecutor<'_>) -> sqlx::Result<DeliveryCharges> {
    let (inside, outside, free_over): (i64, i64, i64) = sqlx::query_as(
        "SELECT (SELECT (value #>> '{}')::bigint FROM settings WHERE key = $1),
                (SELECT (value #>> '{}')::bigint FROM settings WHERE key = $2),
                (SELECT (value #>> '{}')::bigint FROM settings WHERE key = $3)",
    )
    .bind(INSIDE_FEE)
    .bind(OUTSIDE_FEE)
    .bind(FREE_OVER)
    .fetch_one(db)
    .await?;
    Ok(DeliveryCharges {
        inside: Money::from_paisa(inside),
        outside: Money::from_paisa(outside),
        free_over: Money::from_paisa(free_over),
    })
}

/// Saves the ones given and leaves the others.
pub async fn save(db: &PgPool, values: &[(&str, i64)], by: Uuid) -> sqlx::Result<()> {
    let mut transaction = db.begin().await?;
    for (key, value) in values {
        sqlx::query(
            "INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::bigint), $3)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
        )
        .bind(*key)
        .bind(*value)
        .bind(by)
        .execute(&mut *transaction)
        .await?;
    }
    if !values.is_empty() {
        let now = delivery(&mut *transaction).await?;
        let free = if now.free_over == Money::ZERO {
            "never".to_owned()
        } else {
            format!("from {}", now.free_over.shown())
        };
        let detail = format!(
            "inside {}, outside {}, free {free}",
            now.inside.shown(),
            now.outside.shown()
        );
        db::activity::record(
            &mut *transaction,
            Some(by),
            Kind::DeliveryChange,
            "Delivery charges changed",
            Some(&detail),
        )
        .await?;
    }
    transaction.commit().await
}

const SHOP_NAME: &str = "shop.name";

/// The settings key of a detail.
fn detail_key(field: &Field) -> String {
    format!("shop.{}", field.key)
}

/// The shop as invoices, labels and the website show it. A detail that is not set is missing.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Shop {
    pub name: Option<String>,
    details: BTreeMap<&'static str, String>,
}

impl Shop {
    pub fn detail(&self, field: &Field) -> Option<&str> {
        self.details.get(field.key).map(String::as_str)
    }
}

pub async fn shop(db: impl PgExecutor<'_>) -> sqlx::Result<Shop> {
    let rows: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT key, value #>> '{}' FROM settings WHERE key LIKE 'shop.%'")
            .fetch_all(db)
            .await?;
    let mut shop = Shop::default();
    for (key, value) in rows {
        let Some(value) = value else { continue };
        if key == SHOP_NAME {
            shop.name = Some(value);
        } else if let Some(field) = FIELDS.iter().find(|f| detail_key(f) == key) {
            shop.details.insert(field.key, value);
        }
    }
    Ok(shop)
}

/// The name: `None` keeps it, `Some(None)` takes it away. Each detail given is set, or taken away when `None`;
/// details not given stay as they are. Values arrive already cleaned (`domain::shop_details`).
#[derive(Debug, Default)]
pub struct ShopChange {
    pub name: Option<Option<String>>,
    pub details: Vec<(&'static Field, Option<String>)>,
}

/// Saves what changed in one transaction, with History: the name on its own line, the other details together.
pub async fn change_shop(db: &PgPool, change: &ShopChange, by: Uuid) -> sqlx::Result<()> {
    let mut transaction = db.begin().await?;
    let mut changed = Vec::new();
    let name = change
        .name
        .as_ref()
        .map(|wanted| (SHOP_NAME.to_owned(), "name", wanted));
    let details = change
        .details
        .iter()
        .map(|(field, wanted)| (detail_key(field), field.label, wanted));
    for (key, label, wanted) in name.into_iter().chain(details) {
        // held until the end, so two owners saving at once write History in the right order
        let before: Option<String> =
            sqlx::query_scalar("SELECT value #>> '{}' FROM settings WHERE key = $1 FOR UPDATE")
                .bind(&key)
                .fetch_optional(&mut *transaction)
                .await?
                .flatten();
        if before.as_ref() == wanted.as_ref() {
            continue;
        }
        match wanted {
            Some(text) => {
                sqlx::query(
                    "INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)
                     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
                )
                .bind(&key)
                .bind(text)
                .bind(by)
                .execute(&mut *transaction)
                .await?;
            }
            None => {
                sqlx::query("DELETE FROM settings WHERE key = $1")
                    .bind(&key)
                    .execute(&mut *transaction)
                    .await?;
            }
        }
        if key == SHOP_NAME {
            let detail = format!(
                "{} → {}",
                before.as_deref().unwrap_or("none"),
                wanted.as_deref().unwrap_or("none")
            );
            db::activity::record(
                &mut *transaction,
                Some(by),
                Kind::ShopChange,
                "Shop name changed",
                Some(&detail),
            )
            .await?;
        } else {
            changed.push(label);
        }
    }
    if !changed.is_empty() {
        db::activity::record(
            &mut *transaction,
            Some(by),
            Kind::ShopChange,
            "Shop details changed",
            Some(&changed.join(", ")),
        )
        .await?;
    }
    transaction.commit().await
}

/// The shop's tax (spec/04 4.10). Off by default: nothing is charged and nothing is shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tax {
    pub on: bool,
    /// Two letters, `bd`.
    pub country: String,
    /// On receipts: `VAT`.
    pub name: String,
    /// Hundredths of a percent: 15% is 1500. Kept when tax is switched off, so switching on again remembers it.
    pub rate_bp: u32,
    /// Inside the prices (the customer pays the price shown), or added on top.
    pub included: bool,
    /// The shop's registration number (BIN in Bangladesh).
    pub number: String,
}

impl Default for Tax {
    fn default() -> Self {
        Tax {
            on: false,
            country: "bd".to_owned(),
            name: "VAT".to_owned(),
            rate_bp: 0,
            included: true,
            number: String::new(),
        }
    }
}

const TAX: &str = "tax";

pub async fn tax(db: impl PgExecutor<'_>) -> sqlx::Result<Tax> {
    let stored: Option<serde_json::Value> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key = $1")
            .bind(TAX)
            .fetch_optional(db)
            .await?;
    let Some(stored) = stored else {
        return Ok(Tax::default());
    };
    // a broken stored value reads as the default part by part, never as an error
    let fallback = Tax::default();
    let text = |key: &str, or: &str| {
        stored
            .get(key)
            .and_then(serde_json::Value::as_str)
            .unwrap_or(or)
            .to_owned()
    };
    Ok(Tax {
        on: stored
            .get("on")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false),
        country: text("country", &fallback.country),
        name: text("name", &fallback.name),
        rate_bp: stored
            .get("rate_bp")
            .and_then(serde_json::Value::as_u64)
            .and_then(|r| u32::try_from(r).ok())
            .filter(|r| *r <= crate::domain::tax::HIGHEST_RATE)
            .unwrap_or(0),
        included: stored
            .get("included")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(true),
        number: text("number", ""),
    })
}

/// Saves the whole setting and writes History when it changed. The row is locked, so two saves keep their order.
pub async fn save_tax(db: &PgPool, tax: &Tax, by: Uuid, detail: &str) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    sqlx::query("SELECT key FROM settings WHERE key = $1 FOR UPDATE")
        .bind(TAX)
        .execute(&mut *transaction)
        .await?;
    let before = self::tax(&mut *transaction).await?;
    if &before == tax {
        transaction.rollback().await?;
        return Ok(false);
    }
    let value = serde_json::json!({
        "on": tax.on, "country": tax.country, "name": tax.name, "rate_bp": tax.rate_bp,
        "included": tax.included, "number": tax.number,
    });
    sqlx::query(
        "INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
    )
    .bind(TAX)
    .bind(value)
    .bind(by)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::TaxChange,
        "Tax changed",
        Some(detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// The language of the admin screens. Not `shop.…`: that prefix is the shop's details.
const LANGUAGE: &str = "kc_lang";

pub async fn language(db: impl PgExecutor<'_>) -> sqlx::Result<Language> {
    let stored: Option<Option<String>> =
        sqlx::query_scalar("SELECT value #>> '{}' FROM settings WHERE key = $1")
            .bind(LANGUAGE)
            .fetch_optional(db)
            .await?;
    Ok(Language::stored(stored.flatten().as_deref()))
}

/// Saves the language, with History when it changed. `false`: it was already this one.
pub async fn save_language(db: &PgPool, wanted: Language, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    // a row to lock even the first time, so two saves at once wait for each other and History stays true
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES ($1, to_jsonb($2::text)) ON CONFLICT (key) DO NOTHING",
    )
    .bind(LANGUAGE)
    .bind(Language::default().code())
    .execute(&mut *transaction)
    .await?;
    let before: Option<String> =
        sqlx::query_scalar("SELECT value #>> '{}' FROM settings WHERE key = $1 FOR UPDATE")
            .bind(LANGUAGE)
            .fetch_one(&mut *transaction)
            .await?;
    let before = Language::stored(before.as_deref());
    if before == wanted {
        transaction.rollback().await?;
        return Ok(false);
    }
    sqlx::query(
        "UPDATE settings SET value = to_jsonb($2::text), updated_by = $3, updated_at = now() WHERE key = $1",
    )
    .bind(LANGUAGE)
    .bind(wanted.code())
    .bind(by)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::ShopChange,
        "Language of the admin screens changed",
        Some(&format!("{} → {}", before.name(), wanted.name())),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// The admin's colour, `#rrggbb`. Not `shop.…`: that prefix is the shop's details.
const COLOUR: &str = "kc_colour";
/// Violet: the colour until the owner picks one.
pub const FIRST_COLOUR: &str = "#5442e0";

pub async fn colour(db: impl PgExecutor<'_>) -> sqlx::Result<String> {
    let stored: Option<Option<String>> =
        sqlx::query_scalar("SELECT value #>> '{}' FROM settings WHERE key = $1")
            .bind(COLOUR)
            .fetch_optional(db)
            .await?;
    Ok(stored.flatten().unwrap_or_else(|| FIRST_COLOUR.to_owned()))
}

/// Saves the colour (already checked and in small letters), with History when it changed. `false`: it was this one.
pub async fn save_colour(db: &PgPool, wanted: &str, by: Uuid) -> sqlx::Result<bool> {
    let mut transaction = db.begin().await?;
    // a row to lock even the first time, so two saves at once wait for each other and History stays true
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES ($1, to_jsonb($2::text)) ON CONFLICT (key) DO NOTHING",
    )
    .bind(COLOUR)
    .bind(FIRST_COLOUR)
    .execute(&mut *transaction)
    .await?;
    let before: Option<String> =
        sqlx::query_scalar("SELECT value #>> '{}' FROM settings WHERE key = $1 FOR UPDATE")
            .bind(COLOUR)
            .fetch_one(&mut *transaction)
            .await?;
    let before = before.unwrap_or_else(|| FIRST_COLOUR.to_owned());
    if before == wanted {
        transaction.rollback().await?;
        return Ok(false);
    }
    sqlx::query(
        "UPDATE settings SET value = to_jsonb($2::text), updated_by = $3, updated_at = now() WHERE key = $1",
    )
    .bind(COLOUR)
    .bind(wanted)
    .bind(by)
    .execute(&mut *transaction)
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by),
        Kind::ShopChange,
        "Colour of the admin changed",
        Some(&format!("{before} → {wanted}")),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}
