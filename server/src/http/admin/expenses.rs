//! Running costs, the owner's. Amounts are paisa.

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::expenses::{self, Expense, Values};
use crate::domain::activity::Kind;
use crate::domain::inventory::is_month;
use crate::domain::money::Money;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

/// A hundred million taka.
const MOST_PAISA: i64 = 10_000_000_000;

#[derive(Clone, Copy, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = ExpenseCategory)]
pub enum Category {
    Rent,
    Salaries,
    Ads,
    Courier,
    Packaging,
    Utilities,
    PaymentFees,
    StockPurchaseOther,
    Other,
}

impl Category {
    fn as_str(self) -> &'static str {
        match self {
            Category::Rent => "rent",
            Category::Salaries => "salaries",
            Category::Ads => "ads",
            Category::Courier => "courier",
            Category::Packaging => "packaging",
            Category::Utilities => "utilities",
            Category::PaymentFees => "payment_fees",
            Category::StockPurchaseOther => "stock_purchase_other",
            Category::Other => "other",
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Expense)]
struct Shown {
    id: Uuid,
    spent_on: NaiveDate,
    category: String,
    amount_paisa: i64,
    note: Option<String>,
}

impl From<Expense> for Shown {
    fn from(e: Expense) -> Self {
        Shown {
            id: e.id,
            spent_on: e.spent_on,
            category: e.category,
            amount_paisa: e.amount_paisa,
            note: e.note,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ExpenseKindTotal)]
struct KindTotal {
    category: String,
    amount_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ExpenseMonth)]
struct Month {
    /// `2026-11`
    month: String,
    expenses: Vec<Shown>,
    total_paisa: i64,
    /// Biggest first.
    by_category: Vec<KindTotal>,
    /// The latest amount of each kind, from any month.
    last: Vec<KindTotal>,
}

fn too_large() -> ApiError {
    ApiError::internal(&"the expense figures are too large")
}

#[utoipa::path(
    get,
    operation_id = "expenses_month",
    path = "/admin/expenses",
    params(("month" = Option<String>, Query, description = "2026-11; this month if left out")),
    responses((status = 200, body = Month), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn month(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let first = match params.one("month") {
        Some(text) => Some(text)
            .filter(|text| is_month(text))
            .and_then(|text| NaiveDate::parse_from_str(&format!("{text}-01"), "%Y-%m-%d").ok())
            .ok_or_else(|| ApiError::invalid("Invalid request: month must be like 2026-11"))?,
        None => {
            let today = db::dashboard::today(&db).await?;
            today.with_day(1).ok_or_else(too_large)?
        }
    };

    let found = expenses::month(&db, first).await?;
    let mut total = Money::ZERO;
    let mut kinds: Vec<(String, Money)> = Vec::new();
    for expense in &found {
        let amount = Money::from_paisa(expense.amount_paisa);
        total = total.checked_add(amount).map_err(|_| too_large())?;
        match kinds.iter_mut().find(|(kind, _)| *kind == expense.category) {
            Some((_, sum)) => *sum = sum.checked_add(amount).map_err(|_| too_large())?,
            None => kinds.push((expense.category.clone(), amount)),
        }
    }
    kinds.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    Ok(Json(Month {
        month: first.format("%Y-%m").to_string(),
        expenses: found.into_iter().map(Shown::from).collect(),
        total_paisa: total.paisa(),
        by_category: kinds
            .into_iter()
            .map(|(category, amount)| KindTotal {
                category,
                amount_paisa: amount.paisa(),
            })
            .collect(),
        last: expenses::last_amounts(&db)
            .await?
            .into_iter()
            .map(|(category, amount_paisa)| KindTotal {
                category,
                amount_paisa,
            })
            .collect(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewExpense {
    #[schema(value_type = String, format = Date)]
    spent_on: String,
    category: Category,
    /// Whole taka, given in paisa.
    amount_paisa: i64,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 200_u64))]
    note: Option<String>,
    /// Made by the screen for one press of Save.
    key: Uuid,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ExpenseChange {
    #[schema(value_type = String, format = Date)]
    spent_on: String,
    category: Category,
    amount_paisa: i64,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 200_u64))]
    note: Option<String>,
}

async fn checked<'a>(
    db: &PgPool,
    spent_on: &str,
    category: Category,
    amount_paisa: i64,
    note: Option<&'a str>,
) -> Result<Values<'a>, ApiError> {
    let day = NaiveDate::parse_from_str(spent_on, "%Y-%m-%d")
        .map_err(|_| ApiError::invalid("Choose the date").at("spent_on"))?;
    if day > db::dashboard::today(db).await? {
        return Err(ApiError::invalid("The day cannot be in the future").at("spent_on"));
    }
    if !(1_i64..=MOST_PAISA).contains(&amount_paisa) || amount_paisa.checked_rem(100) != Some(0) {
        return Err(ApiError::invalid("Type the amount in whole taka").at("amount_paisa"));
    }
    Ok(Values {
        spent_on: day,
        category: category.as_str(),
        amount_paisa,
        note: note.filter(|note| !note.is_empty()),
    })
}

/// `rent ৳10,000 on 2026-10-01`
fn words(expense: &Expense) -> String {
    format!(
        "{} {} on {}",
        expense.category.replace('_', " "),
        Money::from_paisa(expense.amount_paisa).shown(),
        expense.spent_on
    )
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ExpenseOne)]
struct One {
    expense: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ExpenseAdded)]
struct Added {
    /// False when this key had already been used.
    created: bool,
    expense: Shown,
}

#[utoipa::path(
    post,
    operation_id = "expenses_add",
    path = "/admin/expenses",
    request_body = NewExpense,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewExpense>,
) -> Result<impl IntoResponse, ApiError> {
    let values = checked(
        &db,
        &new.spent_on,
        new.category,
        new.amount_paisa,
        new.note.as_deref(),
    )
    .await?;
    let mut transaction = db.begin().await?;
    let Some(made) = expenses::insert(&mut transaction, new.key, &values, by.staff.id).await?
    else {
        let before = expenses::by_key(&mut transaction, new.key)
            .await?
            .ok_or_else(|| ApiError::internal(&"an expense key without its expense"))?;
        return Ok(Json(Added {
            created: false,
            expense: before.into(),
        }));
    };
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ExpenseAdd,
        "Expense added",
        Some(&words(&made)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        expense: made.into(),
    }))
}

fn missing() -> ApiError {
    ApiError::not_found("That expense is not there")
}

#[utoipa::path(
    post,
    operation_id = "expenses_change",
    path = "/admin/expenses/{id}",
    params(("id" = String, Path)),
    request_body = ExpenseChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(new): Body<ExpenseChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let values = checked(
        &db,
        &new.spent_on,
        new.category,
        new.amount_paisa,
        new.note.as_deref(),
    )
    .await?;
    let mut transaction = db.begin().await?;
    let before = expenses::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    let after = expenses::update(&mut transaction, id, &values).await?;
    let detail = format!("{} → {}", words(&before), words(&after));
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ExpenseEdit,
        "Expense corrected",
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(One {
        expense: after.into(),
    }))
}

#[utoipa::path(
    delete,
    operation_id = "expenses_remove",
    path = "/admin/expenses/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    let before = expenses::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    expenses::delete(&mut transaction, id).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ExpenseDelete,
        "Expense deleted",
        Some(&words(&before)),
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
