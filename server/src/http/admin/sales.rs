//! Automatic sales (spec/04 4.8, spec/08 §2.7): the owner's. A sale takes a percentage or whole taka off the regular
//! price of the whole shop, of the products in chosen categories or of chosen products, while it is on and inside its
//! dates. Nothing is copied into the products: the website, the bag and the order work the price out when they read
//! it, so a sale switched off or deleted stops at once, and a price change shows at once. Each change is one
//! transaction with its History line.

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
use crate::db::sales::{self, Fields, Sale};
use crate::domain::activity::Kind;
use crate::domain::discount::{self, Off};
use crate::domain::money::Money;
use crate::domain::sale::{self as rule, LONGEST_NAME, MOST_PERCENT};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

/// Ten million taka: the most a sale may take off.
const MOST_PAISA: i64 = 1_000_000_000;
/// Chosen products or categories in one sale.
const MOST_CHOSEN: usize = 500;

fn missing() -> ApiError {
    ApiError::not_found("That sale is not there")
}

#[derive(Serialize, utoipa::ToSchema)]
struct Named {
    id: Uuid,
    name: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AutomaticSale)]
struct Shown {
    id: Uuid,
    name: String,
    /// `percent` or `fixed`.
    kind: String,
    /// Whole percent, when `kind` is `percent`.
    percent: Option<i32>,
    /// Whole taka in paisa, when `kind` is `fixed`.
    amount_paisa: Option<i64>,
    /// `all`, `category` or `products`.
    scope: String,
    /// For `category`: the categories, by name.
    categories: Vec<Named>,
    /// For `products`: the products, by title.
    products: Vec<Named>,
    /// Products it covers now; one that would not get cheaper keeps its price.
    product_count: i64,
    /// Empty: from when it was made.
    starts_at: Option<DateTime<Utc>>,
    /// Empty: never ends.
    ends_at: Option<DateTime<Utc>>,
    /// The owner's switch.
    active: bool,
    /// `off`, `scheduled`, `live` or `ended`.
    status: &'static str,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AutomaticSales)]
struct List {
    /// Newest first; deleted ones are not listed.
    sales: Vec<Shown>,
}

async fn shown_all(db: &PgPool, found: Vec<Sale>) -> Result<Vec<Shown>, ApiError> {
    let categories: Vec<Uuid> = found.iter().flat_map(|s| s.category_ids.clone()).collect();
    let products: Vec<Uuid> = found.iter().flat_map(|s| s.product_ids.clone()).collect();
    let names = sales::names(db, &categories, &products).await?;
    let named = |ids: &[Uuid]| -> Vec<Named> {
        ids.iter()
            .map(|id| Named {
                id: *id,
                name: names
                    .get(id)
                    .cloned()
                    .unwrap_or_else(|| "(deleted)".to_owned()),
            })
            .collect()
    };
    let now = Utc::now();
    Ok(found
        .into_iter()
        .map(|sale| Shown {
            categories: named(&sale.category_ids),
            products: named(&sale.product_ids),
            status: rule::status(sale.active, sale.starts_at, sale.ends_at, now).as_str(),
            id: sale.id,
            name: sale.name,
            kind: sale.kind,
            percent: sale.percent,
            amount_paisa: sale.amount_paisa,
            scope: sale.scope,
            product_count: sale.products,
            starts_at: sale.starts_at,
            ends_at: sale.ends_at,
            active: sale.active,
            created_at: sale.created_at,
        })
        .collect())
}

async fn shown(db: &PgPool, id: Uuid) -> Result<Shown, ApiError> {
    let sale = sales::one(db, id).await?.ok_or_else(missing)?;
    shown_all(db, vec![sale])
        .await?
        .into_iter()
        .next()
        .ok_or_else(missing)
}

#[utoipa::path(
    get,
    operation_id = "sales_list",
    path = "/admin/sales",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let found = sales::list(&db).await?;
    Ok(Json(List {
        sales: shown_all(&db, found).await?,
    }))
}

/// What a sale takes off, checked: `percent` 1 to 90, or `fixed` whole taka.
fn off(kind: &str, percent: Option<i64>, amount_paisa: Option<i64>) -> Result<Off, ApiError> {
    match kind {
        "percent" => {
            let percent = percent
                .filter(|p| *p >= 1)
                .ok_or_else(|| ApiError::invalid("Type how much it takes off").at("percent"))?;
            if percent > i64::from(MOST_PERCENT) {
                return Err(
                    ApiError::invalid("A sale of more than 90% is not allowed here").at("percent"),
                );
            }
            u32::try_from(percent)
                .map(Off::Percent)
                .map_err(|_| ApiError::invalid("Type how much it takes off").at("percent"))
        }
        "fixed" => {
            let amount = amount_paisa
                .filter(|a| *a >= 1)
                .map(Money::from_paisa)
                .ok_or_else(|| {
                    ApiError::invalid("Type how much it takes off").at("amount_paisa")
                })?;
            if !rule::whole_taka(amount) {
                return Err(ApiError::invalid("Type the amount in whole taka").at("amount_paisa"));
            }
            if amount.paisa() > MOST_PAISA {
                return Err(ApiError::invalid("That amount is too large").at("amount_paisa"));
            }
            Ok(Off::Fixed(amount))
        }
        _ => Err(ApiError::invalid("Choose % off or ৳ off").at("kind")),
    }
}

fn scope(word: &str) -> Result<&'static str, ApiError> {
    ["all", "category", "products"]
        .into_iter()
        .find(|known| *known == word)
        .ok_or_else(|| {
            ApiError::invalid("Choose the whole shop, a category or chosen products").at("scope")
        })
}

/// Everything a sale holds, checked together.
fn checked(mut fields: Fields) -> Result<Fields, ApiError> {
    fields.name = fields.name.trim().to_owned();
    if fields.name.is_empty() {
        return Err(ApiError::invalid("Give the sale a name").at("name"));
    }
    if fields.name.chars().count() > LONGEST_NAME {
        return Err(ApiError::invalid("A name is at most 80 letters").at("name"));
    }
    fields.category_ids.sort_unstable();
    fields.category_ids.dedup();
    fields.product_ids.sort_unstable();
    fields.product_ids.dedup();
    match fields.scope {
        "category" if fields.category_ids.is_empty() => {
            return Err(ApiError::invalid("Choose the category").at("category_ids"));
        }
        "products" if fields.product_ids.is_empty() => {
            return Err(ApiError::invalid("Choose at least one product").at("product_ids"));
        }
        _ => {}
    }
    if fields.category_ids.len() > MOST_CHOSEN || fields.product_ids.len() > MOST_CHOSEN {
        let field = if fields.product_ids.len() > MOST_CHOSEN {
            "product_ids"
        } else {
            "category_ids"
        };
        return Err(ApiError::invalid("Choose at most 500").at(field));
    }
    if fields.scope != "category" {
        fields.category_ids.clear();
    }
    if fields.scope != "products" {
        fields.product_ids.clear();
    }
    if let (Some(starts), Some(ends)) = (fields.starts_at, fields.ends_at)
        && ends <= starts
    {
        return Err(ApiError::invalid("The end must be after the start").at("ends_at"));
    }
    Ok(fields)
}

/// A product or category that is not there, in words.
fn refusal(error: sqlx::Error) -> ApiError {
    match error.as_database_error().and_then(|e| e.constraint()) {
        Some("automatic_sale_categories_category_id_fkey") => ApiError::invalid("No such category"),
        Some("automatic_sale_products_product_id_fkey") => ApiError::invalid("No such product"),
        _ => error.into(),
    }
}

/// `10% off the whole shop (12 products), live`, for History.
fn describe(sale: &Shown) -> String {
    let off = match sale.kind.as_str() {
        "percent" => format!("{}% off", sale.percent.unwrap_or_default()),
        _ => format!(
            "{} off",
            Money::from_paisa(sale.amount_paisa.unwrap_or_default()).shown()
        ),
    };
    let names = |named: &[Named]| {
        named
            .iter()
            .map(|n| n.name.as_str())
            .collect::<Vec<_>>()
            .join(", ")
    };
    let where_ = match sale.scope.as_str() {
        "all" => "the whole shop".to_owned(),
        "category" => names(&sale.categories),
        _ => names(&sale.products),
    };
    format!(
        "{off} {where_} ({} products), {}",
        sale.product_count, sale.status
    )
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewSale {
    #[serde(deserialize_with = "extract::trimmed")]
    name: String,
    /// `percent` or `fixed`.
    kind: String,
    /// 1 to 90, for `percent`.
    #[serde(default)]
    percent: Option<i64>,
    /// Whole taka in paisa, for `fixed`.
    #[serde(default)]
    amount_paisa: Option<i64>,
    /// `all`, `category` or `products`.
    scope: String,
    #[serde(default)]
    category_ids: Vec<Uuid>,
    #[serde(default)]
    product_ids: Vec<Uuid>,
    /// Empty: from now.
    #[serde(default)]
    starts_at: Option<DateTime<Utc>>,
    /// Empty: never ends.
    #[serde(default)]
    ends_at: Option<DateTime<Utc>>,
    /// Off: saved but not given. On when not sent.
    #[serde(default)]
    active: Option<bool>,
    /// Made by the screen for one press of "Start sale".
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AutomaticSaleAdded)]
struct Added {
    /// False when this key had already been used: nothing new was saved.
    created: bool,
    sale: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AutomaticSaleOne)]
struct One {
    sale: Shown,
}

#[utoipa::path(
    post,
    operation_id = "sales_add",
    path = "/admin/sales",
    request_body = NewSale,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewSale>,
) -> Result<impl IntoResponse, ApiError> {
    let fields = checked(Fields {
        off: off(&new.kind, new.percent, new.amount_paisa)?,
        scope: scope(&new.scope)?,
        name: new.name,
        category_ids: new.category_ids,
        product_ids: new.product_ids,
        active: new.active.unwrap_or(true),
        starts_at: new.starts_at,
        ends_at: new.ends_at,
    })?;

    let id = Uuid::now_v7();
    let mut transaction = db.begin().await?;
    let made = sales::insert(&mut transaction, id, new.key, &fields, by.staff.id)
        .await
        .map_err(refusal)?;
    if !made {
        transaction.rollback().await?;
        let earlier = sales::by_key(&db, new.key).await?.ok_or_else(missing)?;
        return Ok(Json(Added {
            created: false,
            sale: shown(&db, earlier).await?,
        }));
    }
    let sale = shown_all(
        &db,
        vec![
            sales::one(&mut *transaction, id)
                .await?
                .ok_or_else(missing)?,
        ],
    )
    .await?
    .into_iter()
    .next()
    .ok_or_else(missing)?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::SaleAdd,
        &format!("Automatic sale {} started", fields.name),
        Some(&describe(&sale)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        sale: shown(&db, id).await?,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct SaleChange {
    /// Only what is sent changes.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    name: Option<String>,
    /// With `percent` or `amount_paisa`.
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    percent: Option<i64>,
    #[serde(default)]
    amount_paisa: Option<i64>,
    /// With `category_ids` or `product_ids`.
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    category_ids: Option<Vec<Uuid>>,
    #[serde(default)]
    product_ids: Option<Vec<Uuid>>,
    /// `null` clears it: from now.
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<DateTime<Utc>>)]
    starts_at: Option<Option<DateTime<Utc>>>,
    /// `null` clears it: never ends.
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<DateTime<Utc>>)]
    ends_at: Option<Option<DateTime<Utc>>>,
    /// Switches it on or off.
    #[serde(default)]
    active: Option<bool>,
}

#[utoipa::path(
    post,
    operation_id = "sales_change",
    path = "/admin/sales/{id}",
    params(("id" = String, Path)),
    request_body = SaleChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Takes effect at once: the next price read uses it. Orders already placed keep their prices.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<SaleChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let sent_nothing = change.name.is_none()
        && change.kind.is_none()
        && change.scope.is_none()
        && change.category_ids.is_none()
        && change.product_ids.is_none()
        && change.starts_at.is_none()
        && change.ends_at.is_none()
        && change.active.is_none();
    if sent_nothing {
        return Err(ApiError::invalid("Nothing to change"));
    }
    let mut transaction = db.begin().await?;
    let before = sales::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    let was_off = before.off().ok_or_else(missing)?;
    let wanted_off = match &change.kind {
        Some(kind) => off(kind, change.percent, change.amount_paisa)?,
        None => was_off,
    };
    let fields = checked(Fields {
        name: change.name.clone().unwrap_or_else(|| before.name.clone()),
        off: wanted_off,
        scope: scope(change.scope.as_deref().unwrap_or(&before.scope))?,
        category_ids: change
            .category_ids
            .clone()
            .unwrap_or_else(|| before.category_ids.clone()),
        product_ids: change
            .product_ids
            .clone()
            .unwrap_or_else(|| before.product_ids.clone()),
        active: change.active.unwrap_or(before.active),
        starts_at: change.starts_at.unwrap_or(before.starts_at),
        ends_at: change.ends_at.unwrap_or(before.ends_at),
    })?;
    let same = fields.name == before.name
        && fields.off == was_off
        && fields.scope == before.scope
        && fields.category_ids == before.category_ids
        && fields.product_ids == before.product_ids
        && fields.active == before.active
        && fields.starts_at == before.starts_at
        && fields.ends_at == before.ends_at;
    if same {
        // asking for what is already so writes nothing
        transaction.rollback().await?;
        return Ok(Json(One {
            sale: shown(&db, id).await?,
        }));
    }
    sales::update(&mut transaction, id, &fields)
        .await
        .map_err(refusal)?;

    let after = shown_all(
        &db,
        vec![
            sales::one(&mut *transaction, id)
                .await?
                .ok_or_else(missing)?,
        ],
    )
    .await?
    .into_iter()
    .next()
    .ok_or_else(missing)?;
    let title = match change.active {
        Some(active) if active != before.active && fields.off == was_off => format!(
            "Automatic sale {} switched {}",
            fields.name,
            if active { "on" } else { "off" }
        ),
        _ => format!("Automatic sale {} changed", fields.name),
    };
    let detail = format!("{} → {}", discount::words(was_off), describe(&after));
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::SaleChange,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(One {
        sale: shown(&db, id).await?,
    }))
}

#[utoipa::path(
    delete,
    operation_id = "sales_remove",
    path = "/admin/sales/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Prices go back to normal at once; orders placed during the sale keep their prices and still name it.
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    let before = sales::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    sales::delete(&mut transaction, id).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::SaleDelete,
        &format!("Automatic sale {} deleted", before.name),
        before.off().map(discount::words).as_deref(),
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
