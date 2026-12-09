//! Discount codes (spec/04 4.9, spec/08 §2.7): the owner's. A code takes a whole percentage (1 to 90) or whole taka off
//! the items of an order; the website applies it with `promo_codes` on the cart. Each change is one transaction with its
//! History line. Orders already placed keep their discount.

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::discounts::{self, Listed, Options, Value};
use crate::domain::activity::Kind;
use crate::domain::discount::{self, CodeError, MOST_PERCENT, Off};
use crate::domain::money::Money;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

/// Ten million taka: the most a code may take off.
const MOST_PAISA: i64 = 1_000_000_000;

fn missing() -> ApiError {
    ApiError::not_found("That discount code is not there")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DiscountCode)]
struct Shown {
    id: Uuid,
    /// Capitals, digits and `-`, 3 to 30.
    code: String,
    /// `percent` or `fixed`.
    kind: String,
    /// Whole percent, when `kind` is `percent`.
    percent: Option<i32>,
    /// Whole taka in paisa, when `kind` is `fixed`.
    amount_paisa: Option<i64>,
    /// Off: the website refuses it.
    active: bool,
    /// Orders placed with it, cancelled ones left out.
    used: i64,
    /// What those orders were given.
    given_paisa: i64,
    created_at: DateTime<Utc>,
    /// "More options": usable from, until (empty: any time).
    starts_at: Option<DateTime<Utc>>,
    ends_at: Option<DateTime<Utc>>,
    /// Uses in all (empty: any number), and how many of them are left. A use is not given back when an order is
    /// cancelled.
    max_uses: Option<i32>,
    uses_left: Option<i32>,
    /// The items must come to at least this (whole taka in paisa; empty: any order).
    min_order_paisa: Option<i64>,
    /// `live`, `off`, `scheduled` (starts later), `ended` or `used_up`.
    state: &'static str,
}

impl From<Listed> for Shown {
    fn from(listed: Listed) -> Self {
        let code = listed.code;
        let now = Utc::now();
        let state = if !code.active {
            "off"
        } else if code.starts_at.is_some_and(|at| at > now) {
            "scheduled"
        } else if code.ends_at.is_some_and(|at| at <= now) {
            "ended"
        } else if code.max_uses.is_some() && code.uses_left == Some(0_i32) {
            "used_up"
        } else {
            "live"
        };
        Shown {
            starts_at: code.starts_at,
            ends_at: code.ends_at,
            max_uses: code.max_uses,
            uses_left: code.max_uses.and(code.uses_left),
            min_order_paisa: code.min_order_paisa,
            state,
            id: code.id,
            code: code.code,
            kind: code.kind,
            percent: code.percent,
            amount_paisa: code.amount_paisa,
            active: code.active,
            used: listed.used,
            given_paisa: listed.given_paisa,
            created_at: code.created_at,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DiscountCodes)]
struct List {
    /// Newest first; deleted ones are not listed.
    discounts: Vec<Shown>,
}

#[utoipa::path(
    get,
    operation_id = "discounts_list",
    path = "/admin/discounts",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(List {
        discounts: discounts::list(&db)
            .await?
            .into_iter()
            .map(Shown::from)
            .collect(),
    }))
}

/// What a code takes off, checked: `percent` 1 to 90, or `fixed` whole taka.
fn off(kind: &str, percent: Option<i64>, amount_paisa: Option<i64>) -> Result<Off, ApiError> {
    match kind {
        "percent" => {
            let percent = percent
                .filter(|p| *p >= 1)
                .ok_or_else(|| ApiError::invalid("Type how much it takes off").at("percent"))?;
            if percent > i64::from(MOST_PERCENT) {
                return Err(
                    ApiError::invalid("A discount of more than 90% is not allowed here")
                        .at("percent"),
                );
            }
            u32::try_from(percent)
                .map(Off::Percent)
                .map_err(|_| ApiError::invalid("Type how much it takes off").at("percent"))
        }
        "fixed" => {
            let amount = amount_paisa.filter(|a| *a >= 1).ok_or_else(|| {
                ApiError::invalid("Type how much it takes off").at("amount_paisa")
            })?;
            if amount.checked_rem(100) != Some(0) {
                return Err(ApiError::invalid("Type the amount in whole taka").at("amount_paisa"));
            }
            if amount > MOST_PAISA {
                return Err(ApiError::invalid("That amount is too large").at("amount_paisa"));
            }
            Ok(Off::Fixed(Money::from_paisa(amount)))
        }
        _ => Err(ApiError::invalid("Choose % off or ৳ off").at("kind")),
    }
}

/// The rare limits of a code ("More options"). Every one may be left empty.
#[derive(Deserialize, Default, utoipa::ToSchema)]
pub struct DiscountOptions {
    #[serde(default)]
    starts_at: Option<DateTime<Utc>>,
    #[serde(default)]
    ends_at: Option<DateTime<Utc>>,
    /// 1 to a million uses in all.
    #[serde(default)]
    max_uses: Option<i64>,
    /// Whole taka in paisa.
    #[serde(default)]
    min_order_paisa: Option<i64>,
}

const MOST_USES: i64 = 1_000_000;

fn options(sent: &DiscountOptions) -> Result<Options, ApiError> {
    if let (Some(starts), Some(ends)) = (sent.starts_at, sent.ends_at)
        && ends <= starts
    {
        return Err(ApiError::invalid("The end must be after the start").at("ends_at"));
    }
    let max_uses = match sent.max_uses {
        None => None,
        Some(n) if (1..=MOST_USES).contains(&n) => i32::try_from(n).ok(),
        Some(_) => {
            return Err(
                ApiError::invalid("Type how many times it can be used, at least 1").at("max_uses"),
            );
        }
    };
    let min_order_paisa = match sent.min_order_paisa {
        None => None,
        Some(paisa) if paisa < 100 => {
            return Err(
                ApiError::invalid("Type the smallest order in whole taka, at least ৳1")
                    .at("min_order_paisa"),
            );
        }
        Some(paisa) if paisa.checked_rem(100) != Some(0) => {
            return Err(ApiError::invalid("Type the amount in whole taka").at("min_order_paisa"));
        }
        Some(paisa) if paisa > MOST_PAISA => {
            return Err(ApiError::invalid("That amount is too large").at("min_order_paisa"));
        }
        Some(paisa) => Some(paisa),
    };
    Ok(Options {
        starts_at: sent.starts_at,
        ends_at: sent.ends_at,
        max_uses,
        min_order_paisa,
    })
}

/// "from 1 Dec 2026, until 31 Dec 2026, 100 uses, items at least ৳500" for History; empty without limits.
fn options_words(options: &Options) -> String {
    // Bangladesh time: UTC+6, no summer time
    let day = |at: DateTime<Utc>| {
        chrono::FixedOffset::east_opt(21_600).map_or_else(
            || at.format("%-d %b %Y %H:%M UTC").to_string(),
            |dhaka| {
                at.with_timezone(&dhaka)
                    .format("%-d %b %Y %H:%M")
                    .to_string()
            },
        )
    };
    let mut words = Vec::new();
    if let Some(at) = options.starts_at {
        words.push(format!("from {}", day(at)));
    }
    if let Some(at) = options.ends_at {
        words.push(format!("until {}", day(at)));
    }
    if let Some(n) = options.max_uses {
        words.push(format!("{n} uses"));
    }
    if let Some(paisa) = options.min_order_paisa {
        words.push(format!(
            "items at least {}",
            Money::from_paisa(paisa).shown()
        ));
    }
    if words.is_empty() {
        "no limits".to_owned()
    } else {
        words.join(", ")
    }
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewDiscount {
    /// As typed: kept in capitals with anything but letters, digits and `-` removed.
    #[serde(deserialize_with = "extract::trimmed")]
    code: String,
    /// `percent` or `fixed`.
    kind: String,
    /// 1 to 90, for `percent`.
    #[serde(default)]
    percent: Option<i64>,
    /// Whole taka in paisa, for `fixed`.
    #[serde(default)]
    amount_paisa: Option<i64>,
    /// Made by the screen for one press of "Add code".
    key: Uuid,
    /// "More options"; left out: none.
    #[serde(default)]
    options: Option<DiscountOptions>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DiscountAdded)]
struct Added {
    /// False when this key had already been used: nothing new was saved.
    created: bool,
    discount: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DiscountOne)]
struct One {
    discount: Shown,
}

async fn shown(db: &PgPool, id: Uuid) -> Result<Shown, ApiError> {
    Ok(discounts::one(db, id).await?.ok_or_else(missing)?.into())
}

fn is_unique_code(error: &sqlx::Error) -> bool {
    error
        .as_database_error()
        .and_then(|e| e.constraint())
        .is_some_and(|rule| rule == "discount_codes_code_unique")
}

#[utoipa::path(
    post,
    operation_id = "discounts_add",
    path = "/admin/discounts",
    request_body = NewDiscount,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewDiscount>,
) -> Result<impl IntoResponse, ApiError> {
    let code = discount::clean(&new.code).map_err(|error| match error {
        CodeError::TooShort | CodeError::TooLong => ApiError::invalid(error.to_string()).at("code"),
    })?;
    let off = off(&new.kind, new.percent, new.amount_paisa)?;
    let options = options(&new.options.unwrap_or_default())?;

    let id = Uuid::now_v7();
    let mut transaction = db.begin().await?;
    let made = discounts::insert(
        &mut transaction,
        id,
        new.key,
        &code,
        &Value::of(off),
        &options,
        by.staff.id,
    )
    .await;
    let made = match made {
        Ok(made) => made,
        Err(error) if is_unique_code(&error) => {
            transaction.rollback().await?;
            // the same press sent twice at the same moment, or really a code that is already there
            return match discounts::by_key(&db, new.key).await? {
                Some(earlier) => Ok(Json(Added {
                    created: false,
                    discount: shown(&db, earlier).await?,
                })),
                None => Err(ApiError::duplicate("This code already exists").at("code")),
            };
        }
        Err(error) => return Err(error.into()),
    };
    if !made {
        transaction.rollback().await?;
        let earlier = discounts::by_key(&db, new.key).await?.ok_or_else(missing)?;
        return Ok(Json(Added {
            created: false,
            discount: shown(&db, earlier).await?,
        }));
    }
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::DiscountAdd,
        &format!("Discount code {code} added"),
        Some(&if options == Options::default() {
            discount::words(off)
        } else {
            format!("{}, {}", discount::words(off), options_words(&options))
        }),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        discount: shown(&db, id).await?,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct DiscountChange {
    /// Switches it on or off.
    #[serde(default)]
    active: Option<bool>,
    /// With `percent` or `amount_paisa`: a new amount. Placed orders keep theirs.
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    percent: Option<i64>,
    #[serde(default)]
    amount_paisa: Option<i64>,
    /// "More options", all four at once: what is sent replaces what was there (an empty one takes it off). A new
    /// use limit counts the uses already had.
    #[serde(default)]
    options: Option<DiscountOptions>,
}

#[utoipa::path(
    post,
    operation_id = "discounts_change",
    path = "/admin/discounts/{id}",
    params(("id" = String, Path)),
    request_body = DiscountChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Waits for orders being placed with the code at that moment: each order gets the code as it was before or after.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<DiscountChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let wanted = change
        .kind
        .as_deref()
        .map(|kind| off(kind, change.percent, change.amount_paisa))
        .transpose()?;
    let wanted_options = change.options.as_ref().map(options).transpose()?;
    if wanted.is_none() && change.active.is_none() && wanted_options.is_none() {
        return Err(ApiError::invalid("Nothing to change"));
    }

    let mut transaction = db.begin().await?;
    let before = discounts::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    let mut lines: Vec<(Kind, String, Option<String>)> = Vec::new();
    if let Some(off) = wanted
        && before.off() != Some(off)
    {
        discounts::set_value(&mut transaction, id, &Value::of(off)).await?;
        let was = before
            .off()
            .map_or_else(String::new, |was| format!("{} → ", discount::words(was)));
        lines.push((
            Kind::DiscountChange,
            format!("Discount code {} changed", before.code),
            Some(format!("{was}{}", discount::words(off))),
        ));
    }
    if let Some(options) = wanted_options.filter(|o| *o != before.options()) {
        let used = discounts::used(&mut *transaction, id).await?;
        let taken = discount::uses_taken(before.max_uses, before.uses_left, used);
        let left = discount::uses_left(options.max_uses, taken);
        discounts::set_options(&mut transaction, id, &options, left).await?;
        lines.push((
            Kind::DiscountChange,
            format!("Discount code {} limits changed", before.code),
            Some(format!(
                "{} → {}",
                options_words(&before.options()),
                options_words(&options)
            )),
        ));
    }
    if let Some(active) = change.active.filter(|a| *a != before.active) {
        discounts::set_active(&mut transaction, id, active).await?;
        let word = if active { "on" } else { "off" };
        lines.push((
            Kind::DiscountChange,
            format!("Discount code {} switched {word}", before.code),
            None,
        ));
    }
    for (kind, title, detail) in &lines {
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            *kind,
            title,
            detail.as_deref(),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(Json(One {
        discount: shown(&db, id).await?,
    }))
}

#[utoipa::path(
    delete,
    operation_id = "discounts_remove",
    path = "/admin/discounts/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Customers can no longer use it; orders that used it keep their discount and still name it.
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    let before = discounts::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    discounts::delete(&mut transaction, id).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::DiscountDelete,
        &format!("Discount code {} deleted", before.code),
        before.off().map(discount::words).as_deref(),
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
