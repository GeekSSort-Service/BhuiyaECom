//! Inventory, for the owner: the stock list, expiry months and write-offs. Amounts are paisa.

use std::collections::HashMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::inventory::{self, New, WriteOff};
use crate::db::page_details::details_of;
use crate::db::stock::{self, TakeError};
use crate::domain::activity::Kind;
use crate::domain::inventory::{Expiry, StockStatus, batches, expiry_of, is_month};
use crate::domain::money::Money;
use crate::domain::page_details::CHECKLIST;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

const MOST_PIECES: i32 = 100_000;

fn too_large() -> ApiError {
    ApiError::internal(&"the stock figures are too large")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StockRow)]
struct Shown {
    variant_id: Uuid,
    product_id: Uuid,
    title: String,
    variant_title: Option<String>,
    sku: Option<String>,
    barcode: Option<String>,
    thumbnail: Option<String>,
    /// in, low, out or uncounted
    status: String,
    /// `null` when not counted, like `available`.
    on_hand: Option<i32>,
    reserved: i32,
    available: Option<i32>,
    cost_paisa: Option<i64>,
    price_paisa: i64,
    compare_at_paisa: Option<i64>,
    /// The month typed for the product (or taken from a delivery when the shelf was empty).
    expiry: Option<String>,
    /// The soonest month still on the shelf: of [`Self::batches`], else `expiry`. The warning follows it.
    soonest: Option<String>,
    /// expired, soon or ok: of `soonest`.
    expiry_state: Option<String>,
    expiry_days: Option<i64>,
    /// The pieces on the shelf by expiry month, soonest first: one batch per dated delivery, the oldest pieces sold
    /// first. Empty when nothing on the shelf has a month.
    batches: Vec<Batch>,
    /// How many of the product page's parts are filled in, of `page_total`.
    page_done: usize,
    page_total: usize,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StockBatch)]
struct Batch {
    expiry: String,
    pieces: i32,
    /// expired, soon or ok
    expiry_state: String,
}

#[derive(Default, Serialize, utoipa::ToSchema)]
#[schema(as = StockCounts)]
struct Counts {
    all: i64,
    #[serde(rename = "in")]
    in_stock: i64,
    low: i64,
    out: i64,
    uncounted: i64,
    /// Past the month printed on the pack.
    expired: i64,
    /// Within 90 days of it.
    expiring: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StockList)]
struct Listed {
    items: Vec<Shown>,
    /// How many match, before paging.
    count: i64,
    offset: u32,
    limit: u32,
    counts: Counts,
    /// Pieces on the shelf, of every counted product.
    units: i64,
    /// What those with a cost price cost.
    value_paisa: i64,
}

/// The parts of the product page filled in.
fn page_done(row: &inventory::Row, total: usize) -> usize {
    let missing = details_of(row.page_details.clone())
        .missing(row.description.as_deref())
        .len();
    total.saturating_sub(missing)
}

fn add_one(count: &mut i64) -> Result<(), ApiError> {
    *count = count.checked_add(1).ok_or_else(too_large)?;
    Ok(())
}

#[utoipa::path(
    get,
    operation_id = "inventory_stock",
    path = "/admin/stock",
    params(
        ("q" = Option<String>, Query, description = "part of the name, SKU or barcode"),
        ("status" = Option<String>, Query, description = "in, low, out or uncounted"),
        ("missing" = Option<String>, Query, description = "cost, barcode, expiry or page (page details not all filled in)"),
        ("category" = Option<String>, Query, description = "a category's id: its products and those of its subcategories"),
        ("expiry" = Option<String>, Query, description = "expired, or soon (within 90 days)"),
        ("limit" = Option<u32>, Query),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = Listed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn stock_list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(50, 200)?;
    let status = params.one("status");
    if status.is_some_and(|s| !["in", "low", "out", "uncounted"].contains(&s)) {
        return Err(ApiError::invalid("Invalid request: unknown status"));
    }
    let missing = params.one("missing");
    if missing.is_some_and(|m| !["cost", "barcode", "expiry", "page"].contains(&m)) {
        return Err(ApiError::invalid("Invalid request: unknown missing"));
    }
    let expiring = params.one("expiry");
    if expiring.is_some_and(|e| !["expired", "soon"].contains(&e)) {
        return Err(ApiError::invalid("Invalid request: unknown expiry"));
    }
    let unknown_category = || ApiError::invalid("Invalid request: unknown category");
    let category = match params.one("category").filter(|c| !c.is_empty()) {
        None => None,
        Some(id) => {
            let id = Uuid::parse_str(id).map_err(|_| unknown_category())?;
            Some(
                inventory::category_with_children(&db, id)
                    .await?
                    .ok_or_else(unknown_category)?,
            )
        }
    };
    let words = params.one("q").map(|q| q.trim().to_lowercase());

    let today = db::dashboard::today(&db).await?;
    let rows = inventory::rows(&db).await?;
    let mut dated: HashMap<Uuid, Vec<(String, i32)>> = HashMap::new();
    for (variant, month, pieces) in inventory::deliveries(&db).await? {
        dated.entry(variant).or_default().push((month, pieces));
    }
    let page_total = CHECKLIST.len();

    let mut counts = Counts::default();
    let mut units = 0_i64;
    let mut value = Money::ZERO;
    let mut matching = Vec::new();
    for row in rows {
        let stands = StockStatus::of(row.stock_tracked, row.on_hand, row.reserved);
        add_one(&mut counts.all)?;
        add_one(match stands {
            StockStatus::In => &mut counts.in_stock,
            StockStatus::Low => &mut counts.low,
            StockStatus::Out => &mut counts.out,
            StockStatus::Uncounted => &mut counts.uncounted,
        })?;
        if row.stock_tracked {
            units = units
                .checked_add(i64::from(row.on_hand))
                .ok_or_else(too_large)?;
            if let Some(cost) = row.cost_paisa {
                let pieces = u32::try_from(row.on_hand).unwrap_or_default();
                value = Money::from_paisa(cost)
                    .checked_times(pieces)
                    .and_then(|worth| value.checked_add(worth))
                    .map_err(|_| too_large())?;
            }
        }

        let on_shelf = if row.stock_tracked {
            let deliveries = dated.get(&row.variant_id).map_or(&[][..], Vec::as_slice);
            batches(row.on_hand, deliveries, row.expiry.as_deref())
        } else {
            Vec::new()
        };
        let soonest = on_shelf
            .first()
            .map(|batch| batch.expiry.clone())
            .or_else(|| row.expiry.clone());
        let expiry = soonest.as_deref().and_then(|month| expiry_of(month, today));
        match expiry {
            Some((_, Expiry::Expired)) => add_one(&mut counts.expired)?,
            Some((_, Expiry::Soon)) => add_one(&mut counts.expiring)?,
            _ => {}
        }
        let found = words.as_deref().is_none_or(|words| {
            [
                Some(&row.title),
                row.variant_title.as_ref(),
                row.sku.as_ref(),
                row.barcode.as_ref(),
            ]
            .into_iter()
            .flatten()
            .any(|text| text.to_lowercase().contains(words))
        });
        let lacking = match missing {
            Some("cost") => row.cost_paisa.is_none(),
            Some("barcode") => row.barcode.is_none(),
            Some("expiry") => row.expiry.is_none(),
            Some("page") => page_done(&row, page_total) < page_total,
            _ => true,
        };
        let dated_right = match expiring {
            Some("expired") => matches!(expiry, Some((_, Expiry::Expired))),
            Some("soon") => matches!(expiry, Some((_, Expiry::Soon))),
            _ => true,
        };
        let in_category = category
            .as_ref()
            .is_none_or(|ids| row.categories.iter().any(|id| ids.contains(id)));
        if found
            && lacking
            && dated_right
            && in_category
            && status.is_none_or(|s| s == stands.as_str())
        {
            matching.push((row, stands, on_shelf, soonest, expiry));
        }
    }

    let count = i64::try_from(matching.len()).map_err(|_| too_large())?;
    let items = matching
        .into_iter()
        .skip(usize::try_from(offset).unwrap_or(usize::MAX))
        .take(usize::try_from(limit).unwrap_or(0_usize))
        .map(|(row, stands, on_shelf, soonest, expiry)| {
            let counted = row.stock_tracked;
            let page_done = page_done(&row, page_total);
            Shown {
                variant_id: row.variant_id,
                product_id: row.product_id,
                title: row.title,
                variant_title: row.variant_title,
                sku: row.sku,
                barcode: row.barcode,
                thumbnail: row
                    .thumbnail
                    .map(|path| format!("{}{path}", settings.public_url)),
                status: stands.as_str().to_owned(),
                on_hand: counted.then_some(row.on_hand),
                reserved: row.reserved,
                available: counted.then(|| row.on_hand.saturating_sub(row.reserved)),
                cost_paisa: row.cost_paisa,
                price_paisa: row.price_paisa,
                compare_at_paisa: row.compare_at_paisa,
                expiry_state: expiry.map(|(_, state)| state.as_str().to_owned()),
                expiry_days: expiry.map(|(days, _)| days),
                expiry: row.expiry,
                soonest,
                batches: on_shelf
                    .into_iter()
                    .map(|batch| Batch {
                        expiry_state: expiry_of(&batch.expiry, today)
                            .map_or(Expiry::Ok, |(_, state)| state)
                            .as_str()
                            .to_owned(),
                        expiry: batch.expiry,
                        pieces: batch.pieces,
                    })
                    .collect(),
                page_done,
                page_total,
            }
        })
        .collect();

    Ok(Json(Listed {
        items,
        count,
        offset,
        limit,
        counts,
        units,
        value_paisa: value.paisa(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ExpiryChange {
    /// Must be sent: `2027-01`, or `null` to remove it.
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    expiry: Option<Option<String>>,
}

#[derive(Serialize, utoipa::ToSchema)]
struct ExpirySaved {
    expiry: Option<String>,
}

#[utoipa::path(
    post,
    operation_id = "inventory_expiry",
    path = "/admin/products/{id}/expiry",
    params(("id" = String, Path)),
    request_body = ExpiryChange,
    responses((status = 200, body = ExpirySaved), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn expiry(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<ExpiryChange>,
) -> Result<impl IntoResponse, ApiError> {
    let missing = || ApiError::not_found("No such product");
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let expiry = change
        .expiry
        .ok_or_else(|| ApiError::invalid("Invalid request: send expiry, a month or null"))?;
    if expiry.as_deref().is_some_and(|month| !is_month(month)) {
        return Err(ApiError::invalid(
            "Choose the month and year printed on the pack",
        ));
    }
    let mut transaction = db.begin().await?;
    let title: String = sqlx::query_scalar(
        "UPDATE products SET expiry = $2, expiry_set_at = now(), updated_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING title",
    )
    .bind(id)
    .bind(&expiry)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or_else(missing)?;
    let title = format!("Expiry date: {title}");
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ExpiryChange,
        &title,
        Some(expiry.as_deref().unwrap_or("removed")),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(ExpirySaved { expiry }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = WriteOff)]
struct Written {
    id: Uuid,
    variant_id: Uuid,
    title: String,
    quantity: i32,
    reason: String,
    note: Option<String>,
    day: NaiveDate,
    created_at: DateTime<Utc>,
    /// At the cost price of that day; zero when it had none.
    loss_paisa: i64,
}

fn loss(write_off: &WriteOff) -> Result<Money, ApiError> {
    let pieces = u32::try_from(write_off.quantity).unwrap_or_default();
    Money::from_paisa(write_off.cost_paisa.unwrap_or_default())
        .checked_times(pieces)
        .map_err(|_| too_large())
}

fn written(write_off: WriteOff) -> Result<Written, ApiError> {
    let loss_paisa = loss(&write_off)?.paisa();
    Ok(Written {
        id: write_off.id,
        variant_id: write_off.variant_id,
        title: write_off.title,
        quantity: write_off.quantity,
        reason: write_off.reason,
        note: write_off.note,
        day: write_off.day,
        created_at: write_off.created_at,
        loss_paisa,
    })
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = WriteOffList)]
struct WrittenList {
    /// The last 30 Dhaka days, newest first.
    items: Vec<Written>,
    loss_paisa: i64,
}

#[utoipa::path(
    get,
    operation_id = "inventory_writeoffs",
    path = "/admin/writeoffs",
    responses((status = 200, body = WrittenList), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn write_offs(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let found = inventory::recent(&db).await?;
    let mut total = Money::ZERO;
    for one in &found {
        total = total.checked_add(loss(one)?).map_err(|_| too_large())?;
    }
    Ok(Json(WrittenList {
        items: found.into_iter().map(written).collect::<Result<_, _>>()?,
        loss_paisa: total.paisa(),
    }))
}

#[derive(Clone, Copy, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    Damaged,
    Expired,
    Lost,
    OwnUse,
    Other,
}

impl Reason {
    fn as_str(self) -> &'static str {
        match self {
            Reason::Damaged => "damaged",
            Reason::Expired => "expired",
            Reason::Lost => "lost",
            Reason::OwnUse => "own_use",
            Reason::Other => "other",
        }
    }
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewWriteOff {
    variant_id: Uuid,
    #[validate(range(min = 1_i32, max = MOST_PIECES))]
    quantity: i32,
    reason: Reason,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 200_u64))]
    note: Option<String>,
    /// Made by the screen for one press of the button: sent again, nothing more happens.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = WriteOffAdded)]
struct Added {
    /// False when this key had already been used.
    created: bool,
    writeoff: Written,
}

impl From<TakeError> for ApiError {
    fn from(error: TakeError) -> Self {
        match error {
            TakeError::NotThere => ApiError::invalid(error.to_string()),
            TakeError::Database(error) => error.into(),
        }
    }
}

#[utoipa::path(
    post,
    operation_id = "inventory_write_off",
    path = "/admin/writeoffs",
    request_body = NewWriteOff,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn write_off(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewWriteOff>,
) -> Result<impl IntoResponse, ApiError> {
    let note = new.note.filter(|note| !note.is_empty());
    let mut transaction = db.begin().await?;
    let made = inventory::insert_write_off(
        &mut transaction,
        &New {
            key: new.key,
            variant: new.variant_id,
            quantity: new.quantity,
            reason: new.reason.as_str(),
            note: note.as_deref(),
            staff: by.staff.id,
        },
    )
    .await?;
    let Some(made) = made else {
        let before = inventory::by_key(&mut transaction, new.key)
            .await?
            .ok_or_else(|| ApiError::not_found("No such variant"))?;
        return Ok(Json(Added {
            created: false,
            writeoff: written(before)?,
        }));
    };
    // refusing here also takes the record back: nothing is saved
    stock::take(
        &mut transaction,
        made.variant_id,
        made.quantity,
        by.staff.id,
    )
    .await?;
    let title = format!("Written off: {}", made.title);
    let detail = format!(
        "{} ({}), loss {}",
        made.quantity,
        made.reason.replace('_', " "),
        loss(&made)?.shown()
    );
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::StockWriteOff,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        writeoff: written(made)?,
    }))
}

#[utoipa::path(
    delete,
    operation_id = "inventory_undo_write_off",
    path = "/admin/writeoffs/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn undo(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let missing = || ApiError::not_found("That write-off is not there");
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    let undone = inventory::mark_undone(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    let put = stock::put_back(
        &mut transaction,
        undone.variant_id,
        undone.quantity,
        by.staff.id,
    )
    .await?;
    let title = format!("Write-off undone: {}", undone.title);
    let detail = if put {
        format!("{} back on the shelf", undone.quantity)
    } else {
        "no longer counted: nothing put back on a shelf".to_owned()
    };
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::StockWriteOffUndo,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
