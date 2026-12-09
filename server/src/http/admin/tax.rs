//! Tax (spec/04 4.10, spec/08 §2.8): the shop's rate and whether it is inside the prices, products taxed differently,
//! and what is owed for this and last month. The owner's. The website reads `/store/kc/tax`.

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use chrono::{Datelike, Months, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::settings::Tax;
use crate::domain::activity::Kind;
use crate::domain::money::Money;
use crate::domain::order::Status;
use crate::domain::tax::{self, HIGHEST_RATE};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TaxSettings)]
struct Settings {
    on: bool,
    country: String,
    /// On receipts: `VAT`.
    name: String,
    /// Hundredths of a percent: 15% is 1500.
    rate_bp: u32,
    /// Inside the prices, or added on top.
    included: bool,
    /// The shop's registration number.
    number: String,
}

impl From<Tax> for Settings {
    fn from(t: Tax) -> Self {
        Settings {
            on: t.on,
            country: t.country,
            name: t.name,
            rate_bp: t.rate_bp,
            included: t.included,
            number: t.number,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TaxMonth)]
struct Month {
    /// `2026-11`
    month: String,
    /// Orders that count as sales, placed in the month.
    orders: i64,
    sales_paisa: i64,
    /// Tax in those orders.
    collected_paisa: i64,
    /// Tax on the suppliers' invoices of purchases that arrived in the month.
    paid_paisa: i64,
    to_pay_paisa: i64,
    /// More paid than collected: carried forward.
    credit_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TaxRead)]
struct Read {
    settings: Settings,
    this_month: Month,
    last_month: Month,
}

fn too_large() -> ApiError {
    ApiError::internal(&"the tax figures are too large")
}

async fn month(db: &PgPool, first: NaiveDate) -> Result<Month, ApiError> {
    let sales: Vec<&str> = Status::ALL
        .into_iter()
        .filter(|status| status.counts_as_sale())
        .map(Status::as_str)
        .collect();
    let figures = db::tax::month(db, first, &sales).await?;
    let (to_pay, credit) = tax::due(
        Money::from_paisa(figures.collected_paisa),
        Money::from_paisa(figures.paid_paisa),
    )
    .map_err(|_| too_large())?;
    Ok(Month {
        month: first.format("%Y-%m").to_string(),
        orders: figures.orders,
        sales_paisa: figures.sales_paisa,
        collected_paisa: figures.collected_paisa,
        paid_paisa: figures.paid_paisa,
        to_pay_paisa: to_pay.paisa(),
        credit_paisa: credit.paisa(),
    })
}

async fn read_all(db: &PgPool) -> Result<Read, ApiError> {
    let first = db::dashboard::today(db)
        .await?
        .with_day(1)
        .ok_or_else(too_large)?;
    let before = first
        .checked_sub_months(Months::new(1))
        .ok_or_else(too_large)?;
    Ok(Read {
        settings: db::settings::tax(db).await?.into(),
        this_month: month(db, first).await?,
        last_month: month(db, before).await?,
    })
}

#[utoipa::path(
    get,
    operation_id = "tax_read",
    path = "/admin/tax",
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(read_all(&db).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct TaxChange {
    on: bool,
    #[serde(deserialize_with = "extract::trimmed")]
    country: String,
    /// Empty: `VAT`.
    #[serde(default, deserialize_with = "extract::trimmed")]
    name: String,
    /// Hundredths of a percent, 0 to 5000; more than 0 when `on`.
    rate_bp: u32,
    included: bool,
    #[serde(default, deserialize_with = "extract::trimmed")]
    number: String,
}

/// `VAT 15%, inside the prices` or `off`.
fn words(t: &Tax) -> String {
    if t.on {
        format!(
            "{} {}%, {}",
            t.name,
            tax::rate_text(t.rate_bp),
            if t.included {
                "inside the prices"
            } else {
                "added on top"
            }
        )
    } else {
        "off".to_owned()
    }
}

#[utoipa::path(
    post,
    operation_id = "tax_change",
    path = "/admin/tax",
    request_body = TaxChange,
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Takes effect on the next cart and order. Switching off keeps the rate for next time.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<TaxChange>,
) -> Result<impl IntoResponse, ApiError> {
    if !(2..=20).contains(&change.country.chars().count()) {
        return Err(ApiError::invalid("Choose the country").at("country"));
    }
    let name = if change.name.is_empty() {
        "VAT".to_owned()
    } else {
        change.name
    };
    if !(2..=20).contains(&name.chars().count()) {
        return Err(ApiError::invalid("Give the tax a name (2 to 20 letters)").at("name"));
    }
    if change.rate_bp > HIGHEST_RATE {
        return Err(ApiError::invalid("A rate above 50% is not allowed here").at("rate_bp"));
    }
    if change.on && change.rate_bp == 0 {
        return Err(ApiError::invalid("Type the rate").at("rate_bp"));
    }
    if change.number.chars().count() > 40 {
        return Err(ApiError::invalid("The registration number is too long").at("number"));
    }
    let before = db::settings::tax(&db).await?;
    let wanted = Tax {
        on: change.on,
        country: change.country.to_lowercase(),
        name,
        rate_bp: change.rate_bp,
        included: change.included,
        number: change.number,
    };
    let detail = format!("{} → {}", words(&before), words(&wanted));
    db::settings::save_tax(&db, &wanted, by.staff.id, &detail).await?;
    Ok(Json(read_all(&db).await?))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TaxProduct)]
struct Product {
    product_id: Uuid,
    title: String,
    thumbnail: Option<String>,
    rate_bp: i32,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TaxProducts)]
struct Products {
    /// By title.
    products: Vec<Product>,
}

#[utoipa::path(
    get,
    operation_id = "tax_products",
    path = "/admin/tax/products",
    responses((status = 200, body = Products), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The products taxed differently from the shop.
pub async fn products(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let rows = db::tax::product_rates(&db).await?;
    Ok(Json(Products {
        products: rows
            .into_iter()
            .map(|(product_id, title, thumbnail, rate_bp)| Product {
                product_id,
                title,
                thumbnail,
                rate_bp,
            })
            .collect(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ProductRate {
    product_id: Uuid,
    /// 0 to 5000 (0 = exempt); `null` puts it back to the shop's rate.
    #[serde(default)]
    rate_bp: Option<u32>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TaxRateSet)]
struct Done {
    /// How many products now have this rate.
    products: i64,
}

fn rate(wanted: Option<u32>) -> Result<Option<i32>, ApiError> {
    wanted
        .map(|r| {
            i32::try_from(r)
                .ok()
                .filter(|r| (0_i32..=5_000_i32).contains(r))
                .ok_or_else(|| ApiError::invalid("A rate is 0% to 50%").at("rate_bp"))
        })
        .transpose()
}

fn rate_words(wanted: Option<i32>) -> String {
    wanted.map_or_else(
        || "the shop's rate".to_owned(),
        |r| format!("{}%", tax::rate_text(u32::try_from(r).unwrap_or_default())),
    )
}

#[utoipa::path(
    post,
    operation_id = "tax_product",
    path = "/admin/tax/products",
    request_body = ProductRate,
    responses((status = 200, body = Done), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn set_product(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(wanted): Body<ProductRate>,
) -> Result<impl IntoResponse, ApiError> {
    let rate_bp = rate(wanted.rate_bp)?;
    let mut transaction = db.begin().await?;
    let title = db::tax::set_rates(&mut transaction, &[wanted.product_id], rate_bp)
        .await?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::not_found("That product is not in the shop"))?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::TaxProduct,
        &format!("Tax rate of {title}"),
        Some(&rate_words(rate_bp)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Done { products: 1 }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct CategoryRate {
    category_id: Uuid,
    /// As for one product; applies to the products in the category now, not ones added later.
    #[serde(default)]
    rate_bp: Option<u32>,
}

#[utoipa::path(
    post,
    operation_id = "tax_category",
    path = "/admin/tax/category",
    request_body = CategoryRate,
    responses((status = 200, body = Done), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn set_category(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(wanted): Body<CategoryRate>,
) -> Result<impl IntoResponse, ApiError> {
    let rate_bp = rate(wanted.rate_bp)?;
    let mut transaction = db.begin().await?;
    let name = db::tax::category_name(&mut transaction, wanted.category_id)
        .await?
        .ok_or_else(|| ApiError::not_found("That category is not there"))?;
    let products = db::tax::category_products(&mut transaction, wanted.category_id).await?;
    let changed = db::tax::set_rates(&mut transaction, &products, rate_bp).await?;
    let count = i64::try_from(changed.len()).map_err(|_| too_large())?;
    let title = match rate_bp {
        Some(_) => "Tax rate of a category set",
        None => "Tax rate of a category put back",
    };
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::TaxProduct,
        title,
        Some(&format!(
            "{name}: {count} products at {}",
            rate_words(rate_bp)
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Done { products: count }))
}

/// `GET /store/kc/tax`: what the website needs to show prices (the country and number stay private). `rate` is a
/// percent, `7.5`.
pub async fn for_website(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let t = db::settings::tax(&db).await?;
    let rate_bp = if t.on { t.rate_bp } else { 0 };
    let percent: serde_json::Number = serde_json::from_str(&tax::rate_text(rate_bp))
        .map_err(|error| ApiError::internal(&error))?;
    Ok(Json(serde_json::json!({
        "tax": { "on": t.on, "name": t.name, "rate": percent, "included": t.included }
    })))
}
