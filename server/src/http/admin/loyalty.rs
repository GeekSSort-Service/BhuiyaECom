//! Loyalty points (spec/06 3.5, spec/08 §2.14): the owner's. A delivered order earns points for its phone number; the
//! owner sees every balance and the latest movements, changes the rules, gives or takes points by hand, and turns a
//! customer's points into a one-use voucher code (the customer types it at checkout like any discount code).

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::response::IntoResponse;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::loyalty::{Entry, LoyaltyError};
use crate::domain::loyalty::{
    self, MOST_ADJUST, MOST_EARN_PER_TAKA, MOST_MIN_REDEEM, MOST_POINT_TAKA, Rules,
};
use crate::domain::money::Money;
use crate::domain::phone::Phone;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

/// The newest movements shown on the page.
const RECENT: i64 = 60;

impl From<LoyaltyError> for ApiError {
    fn from(error: LoyaltyError) -> Self {
        match error {
            LoyaltyError::Off
            | LoyaltyError::UnderMinimum { .. }
            | LoyaltyError::TooMuchOff { .. } => ApiError::invalid(error.to_string()),
            LoyaltyError::NoCode | LoyaltyError::Money(_) => ApiError::internal(&error),
            LoyaltyError::Database(error) => error.into(),
        }
    }
}

pub fn phone(typed: &str) -> Result<Phone, ApiError> {
    Phone::parse(typed)
        .map_err(|_| ApiError::invalid("Enter a valid mobile number (like 7000 0000)").at("phone"))
}

#[derive(Serialize, Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = LoyaltySettings)]
pub struct Settings {
    /// Give points for delivered orders.
    on: bool,
    /// Taka spent for one point, 1 to 100,000.
    #[validate(range(min = 1_u32, max = MOST_EARN_PER_TAKA))]
    earn_per_taka: u32,
    /// What one point is worth in taka, 1 to 1,000.
    #[validate(range(min = 1_u32, max = MOST_POINT_TAKA))]
    point_taka: u32,
    /// Fewer points cannot be redeemed; 0 to 1,000,000.
    #[validate(range(max = MOST_MIN_REDEEM))]
    min_redeem: u32,
    /// Orders placed before this Dhaka day earn nothing. Sent empty while switching on: today.
    #[serde(default)]
    since: Option<NaiveDate>,
}

impl From<Rules> for Settings {
    fn from(r: Rules) -> Self {
        Settings {
            on: r.on,
            earn_per_taka: r.earn_per_taka,
            point_taka: r.point_taka,
            min_redeem: r.min_redeem,
            since: r.since,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
struct Summary {
    /// Customers who hold points.
    customers: i64,
    /// Points held, not yet redeemed.
    points: i64,
    /// What those points are worth as vouchers under today's rules (balances under the minimum count nothing).
    value_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LoyaltyHolder)]
struct Holder {
    phone: String,
    name: Option<String>,
    points: i64,
    /// The voucher it would make now; empty under the minimum.
    value_paisa: Option<i64>,
    last_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LoyaltyEntry)]
struct Shown {
    id: Uuid,
    phone: String,
    /// `earn`, `redeem` or `adjust`.
    kind: String,
    /// + given, − spent or taken.
    points: i64,
    /// For `earn`: what the order's products cost after its discount, VAT in.
    spend_paisa: Option<i64>,
    /// For `redeem`: what the voucher takes off.
    value_paisa: Option<i64>,
    order_id: Option<Uuid>,
    order_number: Option<i64>,
    /// For `redeem`: the voucher code.
    code: Option<String>,
    /// For `redeem`: whether an order has used the voucher.
    code_used: Option<bool>,
    note: Option<String>,
    name: Option<String>,
    /// Who did it, for a change by hand or a redeem at the shop.
    staff: Option<String>,
    created_at: DateTime<Utc>,
}

impl From<Entry> for Shown {
    fn from(e: Entry) -> Self {
        Shown {
            id: e.id,
            phone: e.phone,
            kind: e.kind,
            points: e.points,
            spend_paisa: e.spend_paisa,
            value_paisa: e.value_paisa,
            order_id: e.order_id,
            order_number: e.order_number,
            code: e.code,
            code_used: e.code_used,
            note: e.note,
            name: e.name,
            staff: e.staff,
            created_at: e.created_at,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Loyalty)]
struct Page {
    settings: Settings,
    summary: Summary,
    /// Everyone with points, most first.
    customers: Vec<Holder>,
    /// The newest 60 movements.
    recent: Vec<Shown>,
}

fn value_of(points: i64, rules: &Rules) -> Option<i64> {
    loyalty::voucher_value(points, rules).map(Money::paisa)
}

#[utoipa::path(
    get,
    operation_id = "loyalty_read",
    path = "/admin/loyalty",
    responses((status = 200, body = Page), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let rules = db::loyalty::rules(&db).await?;
    let holders = db::loyalty::holders(&db).await?;
    let mut summary = Summary {
        customers: 0,
        points: 0,
        value_paisa: 0,
    };
    let mut customers = Vec::with_capacity(holders.len());
    for holder in holders {
        let value = value_of(holder.points, &rules);
        summary.customers = summary.customers.saturating_add(1);
        summary.points = summary.points.saturating_add(holder.points);
        summary.value_paisa = summary.value_paisa.saturating_add(value.unwrap_or(0));
        customers.push(Holder {
            phone: holder.phone,
            name: holder.name,
            points: holder.points,
            value_paisa: value,
            last_at: holder.last_at,
        });
    }
    Ok(Json(Page {
        settings: rules.into(),
        summary,
        customers,
        recent: db::loyalty::recent(&db, RECENT)
            .await?
            .into_iter()
            .map(Shown::from)
            .collect(),
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LoyaltySaved)]
struct Saved {
    /// False when nothing was different.
    changed: bool,
    settings: Settings,
}

#[utoipa::path(
    post,
    operation_id = "loyalty_change",
    path = "/admin/loyalty",
    request_body = Settings,
    responses((status = 200, body = Saved), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(wanted): Body<Settings>,
) -> Result<impl IntoResponse, ApiError> {
    // switched on without a start day: from today (Dhaka), so the orders delivered before do not all earn at once
    let since = match wanted.since {
        None if wanted.on => Some(db::dashboard::today(&db).await?),
        given => given,
    };
    let rules = Rules {
        on: wanted.on,
        earn_per_taka: wanted.earn_per_taka,
        point_taka: wanted.point_taka,
        min_redeem: wanted.min_redeem,
        since,
    };
    let changed = db::loyalty::save_rules(&db, &rules, by.staff.id).await?;
    Ok(Json(Saved {
        changed,
        settings: db::loyalty::rules(&db).await?.into(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct LoyaltyAdjust {
    /// Typed any way: `+88 017…`, Bangla digits.
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(max = 30_u64))]
    phone: String,
    /// + to give, − to take; not 0.
    #[validate(range(min = -1_000_000_i64, max = MOST_ADJUST))]
    points: i64,
    /// Why; may be empty.
    #[serde(default, deserialize_with = "extract::trimmed")]
    #[validate(length(max = 300_u64))]
    note: String,
    /// Made by the screen for one press of "Adjust".
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LoyaltyAdjusted)]
struct Adjusted {
    phone: String,
    /// The points now.
    balance: i64,
    /// False when this key had already been used: nothing new was saved.
    created: bool,
}

#[utoipa::path(
    post,
    operation_id = "loyalty_adjust",
    path = "/admin/loyalty/adjust",
    request_body = LoyaltyAdjust,
    responses((status = 200, body = Adjusted), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Never takes a balance below zero; held like a redeem, so the two cannot overspend together.
pub async fn adjust(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(wanted): Body<LoyaltyAdjust>,
) -> Result<impl IntoResponse, ApiError> {
    if wanted.points == 0 {
        return Err(ApiError::invalid("Say how many points to add or take off").at("points"));
    }
    let phone = phone(&wanted.phone)?;
    let note = Some(wanted.note.as_str()).filter(|n| !n.is_empty());
    let done =
        db::loyalty::adjust(&db, &phone, wanted.points, note, wanted.key, by.staff.id).await?;
    Ok(Json(Adjusted {
        phone: done.phone,
        balance: done.balance,
        created: done.created,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct LoyaltyRedeem {
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(max = 30_u64))]
    phone: String,
    /// Made by the screen for one press of "Make voucher".
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LoyaltyRedeemed)]
pub struct Redeemed {
    /// The voucher code to give the customer: `KCL-` and six letters or digits, usable once.
    code: String,
    /// Points it used: the whole balance.
    points: i64,
    /// What it takes off the products of one order.
    value_paisa: i64,
    /// False when this key had already been used: the same voucher is given again.
    created: bool,
}

impl From<db::loyalty::Redeemed> for Redeemed {
    fn from(r: db::loyalty::Redeemed) -> Self {
        Redeemed {
            code: r.code,
            points: r.points,
            value_paisa: r.value.paisa(),
            created: r.created,
        }
    }
}

#[utoipa::path(
    post,
    operation_id = "loyalty_redeem",
    path = "/admin/loyalty/redeem",
    request_body = LoyaltyRedeem,
    responses((status = 200, body = Redeemed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Turns the customer's whole balance into a one-use voucher code (spec/06 L6), for the customer standing at the shop
/// or on the phone. The same press sent twice gives the same voucher; two presses at once spend the points once.
pub async fn redeem(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(wanted): Body<LoyaltyRedeem>,
) -> Result<impl IntoResponse, ApiError> {
    let phone = phone(&wanted.phone)?;
    let done = db::loyalty::redeem(&db, &phone, wanted.key, Some(by.staff.id)).await?;
    Ok(Json(Redeemed::from(done)))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LoyaltyCustomer)]
struct Customer {
    phone: String,
    name: Option<String>,
    points: i64,
    /// The voucher it would make now; empty under the minimum.
    value_paisa: Option<i64>,
    /// Every movement, newest first.
    entries: Vec<Shown>,
}

#[utoipa::path(
    get,
    operation_id = "loyalty_customer",
    path = "/admin/loyalty/customers/{phone}",
    params(("phone" = String, Path)),
    responses((status = 200, body = Customer), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// One customer's points and history.
pub async fn customer(
    State(db): State<PgPool>,
    Path(typed): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let phone = phone(&typed)?;
    let rules = db::loyalty::rules(&db).await?;
    let points = db::loyalty::balance(&db, &phone).await?;
    Ok(Json(Customer {
        phone: phone.as_str().to_owned(),
        name: db::loyalty::name_of(&db, &phone).await?,
        points,
        value_paisa: value_of(points, &rules),
        entries: db::loyalty::history(&db, &phone)
            .await?
            .into_iter()
            .map(Shown::from)
            .collect(),
    }))
}

/// `GET /store/kc/loyalty` and `POST /store/kc/loyalty/redeem` (spec/01 X11, X12) are for a signed-in customer whose
/// phone is proven. The website has no customer sign-in yet, and a phone typed by anyone must never see or spend
/// someone's points (spec/06 8.4), so both answer 401 until it has.
pub async fn for_website() -> ApiError {
    ApiError::unauthorized("Sign in to see your points")
}

pub async fn redeem_for_website() -> ApiError {
    ApiError::unauthorized("Sign in to redeem your points")
}
