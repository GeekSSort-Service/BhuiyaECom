//! The till (spec/03): ringing up a sale, the product finder, today's figures, the receipt, remembering a barcode,
//! correcting how a sale was paid and the customer lookup. Owner and cashier, except where it says owner. Amounts are
//! paisa. One sale is one transaction: the sale, its lines, the stock, History.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::counter::{Item, Line, Sale};
use crate::db::staff::Role;
use crate::domain::activity::Kind;
use crate::domain::counter::{self, CounterError, LineMoney, Method, SaleLine};
use crate::domain::loyalty::{self, TillPoints};
use crate::domain::money::Money;
use crate::domain::phone::Phone;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

/// Ten million taka: the most for a price, a discount or a payment.
pub(super) const MOST_PAISA: i64 = 1_000_000_000;
const MOST_LINES: usize = 100;
const MOST_PIECES: i32 = 999;
/// Name search shows this many products and says when there are more (spec/03 R-P2).
const SHOWN: usize = 8;

pub(super) fn too_large() -> ApiError {
    ApiError::internal(&"the till's figures are too large")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterParts)]
pub(super) struct Parts {
    cash_paisa: i64,
    bkash_paisa: i64,
    card_paisa: i64,
    /// On credit.
    due_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterLine)]
struct ShownLine {
    id: Uuid,
    variant_id: Uuid,
    title: String,
    /// `None` for a product's only variant.
    variant_title: Option<String>,
    sku: Option<String>,
    thumbnail: Option<String>,
    quantity: i32,
    returned: i32,
    /// Pieces that can still be brought back.
    returnable: i32,
    unit_price_paisa: i64,
    /// Every discount on this line, before tax.
    discount_paisa: i64,
    tax_paisa: i64,
    /// What the customer paid for the line.
    paid_paisa: i64,
    /// Given back for it so far.
    refunded_paisa: i64,
    /// What one more piece brought back would give back now.
    unit_refund_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterReturned)]
struct ShownReturn {
    amount_paisa: i64,
    refund_by: String,
    note: Option<String>,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterSale)]
pub(super) struct Shown {
    id: Uuid,
    number: i64,
    /// `KC-<number>`
    receipt: String,
    created_at: DateTime<Utc>,
    /// Who rang it up.
    staff_name: String,
    phone: Option<String>,
    name: Option<String>,
    items_paisa: i64,
    /// Before tax.
    discount_paisa: i64,
    tax_paisa: i64,
    /// Whether the tax was inside the prices (else it was added to the total).
    tax_included: bool,
    total_paisa: i64,
    /// The method chosen first.
    payment: String,
    parts: Parts,
    bkash_trx: Option<String>,
    received_paisa: Option<i64>,
    /// Cash handed back.
    change_paisa: i64,
    /// Loyalty points spent on it, and what they took off (part of `discount_paisa`).
    points_used: i64,
    points_paisa: i64,
    /// Money received: the parts paid at once and the credit collected since.
    paid_paisa: i64,
    /// Money given back.
    refunded_paisa: i64,
    /// Returns taken off what was owed.
    returned_due_paisa: i64,
    /// Still owed on it.
    due_left_paisa: i64,
    /// The shop's tax as it is now, for the receipt.
    tax_name: String,
    tax_number: String,
    items: Vec<ShownLine>,
    returns: Vec<ShownReturn>,
}

pub(super) fn parts_of(sale: &Sale) -> counter::Parts {
    counter::Parts {
        cash: Money::from_paisa(sale.cash_paisa),
        bkash: Money::from_paisa(sale.bkash_paisa),
        card: Money::from_paisa(sale.card_paisa),
        due: Money::from_paisa(sale.due_paisa),
    }
}

/// What a line was paid, and what one more piece back would give back.
pub(super) fn line_figures(line: &Line, included: bool) -> Result<(Money, Money, Money), ApiError> {
    let pieces = u32::try_from(line.quantity).map_err(|_| too_large())?;
    let total = Money::from_paisa(line.unit_price_paisa)
        .checked_times(pieces)
        .map_err(|_| too_large())?;
    let money = LineMoney {
        total,
        discount: Money::from_paisa(line.discount_paisa),
        tax: Money::from_paisa(line.tax_paisa),
    };
    let paid = counter::line_paid(money, included).map_err(|_| too_large())?;
    let paid_left = paid
        .checked_sub(Money::from_paisa(line.refunded_paisa))
        .map_err(|_| too_large())?;
    let tax_left = money
        .tax
        .checked_sub(Money::from_paisa(line.refunded_tax_paisa))
        .map_err(|_| too_large())?;
    let remaining = u32::try_from(line.quantity.saturating_sub(line.returned)).unwrap_or(0);
    let (one, _) =
        counter::line_refund(paid_left, tax_left, 1, remaining).map_err(|_| too_large())?;
    Ok((paid, paid_left, one))
}

pub(super) fn variant_name(title: &str, product: &str) -> Option<String> {
    (!(title == "Default" || title == "Default variant" || title == product))
        .then(|| title.to_owned())
}

pub(super) async fn shown_many(
    db: &PgPool,
    settings: &Settings,
    sales: Vec<Sale>,
) -> Result<Vec<Shown>, ApiError> {
    let ids: Vec<Uuid> = sales.iter().map(|s| s.id).collect();
    let lines = db::counter::lines(db, &ids).await?;
    let returns = db::counter::returns(db, &ids).await?;
    let tax = db::settings::tax(db).await?;
    let mut shown = Vec::with_capacity(sales.len());
    for sale in sales {
        let mut items = Vec::new();
        for line in lines.iter().filter(|l| l.sale_id == sale.id) {
            let (paid, _, one) = line_figures(line, sale.tax_included)?;
            items.push(ShownLine {
                id: line.id,
                variant_id: line.variant_id,
                variant_title: variant_name(&line.variant_title, &line.title),
                title: line.title.clone(),
                sku: line.sku.clone(),
                thumbnail: line
                    .thumbnail
                    .as_ref()
                    .map(|path| format!("{}{path}", settings.public_url)),
                quantity: line.quantity,
                returned: line.returned,
                returnable: line.quantity.saturating_sub(line.returned),
                unit_price_paisa: line.unit_price_paisa,
                discount_paisa: line.discount_paisa,
                tax_paisa: line.tax_paisa,
                paid_paisa: paid.paisa(),
                refunded_paisa: line.refunded_paisa,
                unit_refund_paisa: one.paisa(),
            });
        }
        let due_left = counter::due_left(
            Money::from_paisa(sale.due_paisa),
            Money::from_paisa(sale.collected_paisa),
            Money::from_paisa(sale.returned_due_paisa),
        )
        .map_err(|_| too_large())?;
        let paid = [
            sale.cash_paisa,
            sale.bkash_paisa,
            sale.card_paisa,
            sale.collected_paisa,
        ]
        .into_iter()
        .try_fold(Money::ZERO, |sum, p| sum.checked_add(Money::from_paisa(p)))
        .map_err(|_| too_large())?;
        let change = sale
            .received_paisa
            .map_or(0, |got| got.saturating_sub(sale.cash_paisa).max(0));
        shown.push(Shown {
            id: sale.id,
            number: sale.number,
            receipt: format!("KC-{}", sale.number),
            created_at: sale.created_at,
            staff_name: sale.staff_name.clone(),
            phone: sale.phone.clone(),
            name: sale.name.clone(),
            items_paisa: sale.items_paisa,
            discount_paisa: sale.discount_paisa,
            tax_paisa: sale.tax_paisa,
            tax_included: sale.tax_included,
            total_paisa: sale.total_paisa,
            payment: sale.payment.clone(),
            parts: Parts {
                cash_paisa: sale.cash_paisa,
                bkash_paisa: sale.bkash_paisa,
                card_paisa: sale.card_paisa,
                due_paisa: sale.due_paisa,
            },
            bkash_trx: sale.bkash_trx.clone(),
            received_paisa: sale.received_paisa,
            change_paisa: change,
            points_used: sale.points_used,
            points_paisa: sale.points_paisa,
            paid_paisa: paid.paisa(),
            refunded_paisa: sale.refunded_paisa,
            returned_due_paisa: sale.returned_due_paisa,
            due_left_paisa: due_left.paisa(),
            tax_name: tax.name.clone(),
            tax_number: tax.number.clone(),
            items,
            returns: returns
                .iter()
                .filter(|r| r.sale_id == sale.id)
                .map(|r| ShownReturn {
                    amount_paisa: r.amount_paisa,
                    refund_by: r.refund_by.clone(),
                    note: r.note.clone(),
                    created_at: r.created_at,
                })
                .collect(),
        });
    }
    Ok(shown)
}

pub(super) async fn shown_one(
    db: &PgPool,
    settings: &Settings,
    id: Uuid,
) -> Result<Shown, ApiError> {
    let sale = db::counter::sale(db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That is not a counter sale"))?;
    shown_many(db, settings, vec![sale])
        .await?
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::not_found("That is not a counter sale"))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterMethods)]
struct Methods {
    cash_paisa: i64,
    bkash_paisa: i64,
    card_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterRefunds)]
struct Refunds {
    cash_paisa: i64,
    bkash_paisa: i64,
    card_paisa: i64,
    /// Taken off what customers owed.
    due_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterTax)]
struct TaxShown {
    on: bool,
    name: String,
    included: bool,
    rate_bp: u32,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterCategory)]
struct Category {
    id: Uuid,
    name: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterDay)]
struct DayShown {
    /// Midnight today in Dhaka.
    since: DateTime<Utc>,
    /// Sales made today.
    count: i64,
    /// Money in today by method: the sales' parts and credit collected.
    taken: Methods,
    /// Money given back today.
    refunds: Refunds,
    /// Sold on credit today.
    credit_paisa: i64,
    /// Credit collected today.
    collected_paisa: i64,
    /// Money in less money given back.
    total_paisa: i64,
    /// The ten newest of today's sales.
    recent: Vec<Shown>,
    /// The signed-in login's discount limit in percent; `None`: no limit.
    discount_max: Option<u32>,
    /// The screen the owner chose for the till: `tiles`, `list` or `one_screen`.
    till_layout: &'static str,
    tax: TaxShown,
    /// The top categories, for the product tabs.
    categories: Vec<Category>,
}

fn add(amounts: &[i64]) -> Result<i64, ApiError> {
    amounts
        .iter()
        .try_fold(Money::ZERO, |sum, p| sum.checked_add(Money::from_paisa(*p)))
        .map(Money::paisa)
        .map_err(|_| too_large())
}

/// The limit for this login: the owner has none.
pub(super) async fn limit_for(db: &PgPool, by: &SignedIn) -> Result<Option<u32>, ApiError> {
    Ok(match by.staff.role {
        Role::Owner => None,
        Role::Cashier => db::counter::rules(db).await?.cashier_discount_max,
    })
}

#[utoipa::path(
    get,
    operation_id = "counter_day",
    path = "/admin/counter",
    responses((status = 200, body = DayShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Today's till: what came in by method, what went back, the newest sales. Owner and cashier.
pub async fn day(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
) -> Result<impl IntoResponse, ApiError> {
    let since = db::counter::this_morning(&db).await?;
    let day = db::counter::day(&db, since).await?;
    let taken = Methods {
        cash_paisa: add(&[day.cash_paisa, day.collected_cash_paisa])?,
        bkash_paisa: add(&[day.bkash_paisa, day.collected_bkash_paisa])?,
        card_paisa: add(&[day.card_paisa, day.collected_card_paisa])?,
    };
    let given = add(&[
        day.refunded_cash_paisa,
        day.refunded_bkash_paisa,
        day.refunded_card_paisa,
    ])?;
    let total = Money::from_paisa(add(&[
        taken.cash_paisa,
        taken.bkash_paisa,
        taken.card_paisa,
    ])?)
    .checked_sub(Money::from_paisa(given))
    .map_err(|_| too_large())?;
    let recent = db::counter::sales_since(&db, since, 10).await?;
    let tax = db::settings::tax(&db).await?;
    Ok(Json(DayShown {
        since,
        count: day.count,
        refunds: Refunds {
            cash_paisa: day.refunded_cash_paisa,
            bkash_paisa: day.refunded_bkash_paisa,
            card_paisa: day.refunded_card_paisa,
            due_paisa: day.refunded_due_paisa,
        },
        credit_paisa: day.due_paisa,
        collected_paisa: add(&[
            day.collected_cash_paisa,
            day.collected_bkash_paisa,
            day.collected_card_paisa,
        ])?,
        taken,
        total_paisa: total.paisa(),
        recent: shown_many(&db, &settings, recent).await?,
        discount_max: limit_for(&db, &by).await?,
        till_layout: db::counter::rules(&db).await?.till_layout.as_str(),
        tax: TaxShown {
            on: tax.on,
            name: tax.name,
            included: tax.included,
            rate_bp: tax.rate_bp,
        },
        categories: db::counter::categories(&db)
            .await?
            .into_iter()
            .map(|(id, name)| Category { id, name })
            .collect(),
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterItem)]
struct ShownItem {
    variant_id: Uuid,
    product_id: Uuid,
    title: String,
    variant_title: Option<String>,
    sku: Option<String>,
    barcode: Option<String>,
    thumbnail: Option<String>,
    price_paisa: i64,
    /// The old price, crossed out, when it is higher.
    was_paisa: Option<i64>,
    /// Free to sell; `None`: not counted.
    available: Option<i32>,
    /// What this product is taxed at now, hundredths of a percent; 0 while the shop charges no tax.
    tax_rate_bp: u32,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterItems)]
struct Items {
    items: Vec<ShownItem>,
    /// A barcode or SKU matched exactly.
    exact: bool,
    /// The name search found more products than it shows.
    more: bool,
    /// Products in the list being paged; `None` for a search.
    count: Option<i64>,
}

fn item_shown(item: Item, settings: &Settings, tax: &db::settings::Tax) -> ShownItem {
    let own = item.product_tax_bp.and_then(|r| u32::try_from(r).ok());
    ShownItem {
        variant_title: variant_name(&item.variant_title, &item.title),
        variant_id: item.variant_id,
        product_id: item.product_id,
        title: item.title,
        sku: item.sku,
        barcode: item.barcode,
        thumbnail: item
            .thumbnail
            .map(|path| format!("{}{path}", settings.public_url)),
        was_paisa: item.compare_at_paisa.filter(|was| *was > item.price_paisa),
        price_paisa: item.price_paisa,
        available: item.available.map(|a| a.max(0_i32)),
        tax_rate_bp: crate::domain::tax::rate_for(tax.on, tax.rate_bp, own),
    }
}

#[utoipa::path(
    get,
    operation_id = "counter_items",
    path = "/admin/counter/items",
    params(
        ("q" = Option<String>, Query, description = "A barcode or SKU (exact), else words of a name"),
        ("ids" = Option<String>, Query, description = "Variant ids, comma separated, at most 24: these, in this order"),
        ("category_id" = Option<Uuid>, Query, description = "Only this category"),
        ("offset" = Option<u32>, Query),
        ("limit" = Option<u32>, Query, description = "40 if left out, at most 100"),
    ),
    responses((status = 200, body = Items), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The till's product finder. Owner and cashier.
pub async fn items(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let tax = db::settings::tax(&db).await?;
    let show = |found: Vec<Item>| -> Vec<ShownItem> {
        found
            .into_iter()
            .map(|item| item_shown(item, &settings, &tax))
            .collect()
    };
    if let Some(ids) = params.one("ids") {
        let wanted: Vec<Uuid> = ids
            .split(',')
            .filter_map(|id| Uuid::parse_str(id.trim()).ok())
            .take(24)
            .collect();
        let found = db::counter::items(&db, &wanted).await?;
        let ordered = wanted
            .iter()
            .filter_map(|id| found.iter().find(|item| item.variant_id == *id).cloned())
            .collect();
        return Ok(Json(Items {
            items: show(ordered),
            exact: false,
            more: false,
            count: None,
        }));
    }
    if let Some(words) = params.one("q").map(str::trim).filter(|w| !w.is_empty()) {
        let exact = db::counter::by_code(&db, words).await?;
        if !exact.is_empty() {
            return Ok(Json(Items {
                items: show(exact),
                exact: true,
                more: false,
                count: None,
            }));
        }
        let found = db::counter::by_name(
            &db,
            words,
            i64::try_from(SHOWN).unwrap_or(8).saturating_add(1),
        )
        .await?;
        let mut products: Vec<Uuid> = Vec::new();
        for item in &found {
            if !products.contains(&item.product_id) {
                products.push(item.product_id);
            }
        }
        let kept: Vec<Uuid> = products.iter().take(SHOWN).copied().collect();
        return Ok(Json(Items {
            more: products.len() > SHOWN,
            items: show(
                found
                    .into_iter()
                    .filter(|i| kept.contains(&i.product_id))
                    .collect(),
            ),
            exact: false,
            count: None,
        }));
    }
    let category = match params.one("category_id") {
        Some(text) => Some(
            Uuid::parse_str(text).map_err(|_| ApiError::invalid("Invalid request: category_id"))?,
        ),
        None => None,
    };
    let (limit, offset) = params.page(40, 100)?;
    let (found, count) =
        db::counter::page(&db, category, i64::from(offset), i64::from(limit)).await?;
    Ok(Json(Items {
        items: show(found),
        exact: false,
        more: false,
        count: Some(count),
    }))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(as = CounterNewLine)]
pub struct NewLine {
    variant_id: Uuid,
    /// 1 to 999.
    quantity: i32,
    /// Off this line, whole taka in paisa.
    #[serde(default)]
    off_paisa: i64,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(as = CounterAlso)]
pub struct Also {
    /// `cash`, `bkash`, `card` or `due`.
    method: String,
    /// The part this method took.
    amount_paisa: i64,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewCounterSale {
    /// Made by the till for one press of "Confirm payment": the same key again answers with the same sale.
    key: Uuid,
    /// 1 to 100 lines, each product once.
    items: Vec<NewLine>,
    /// `cash`, `bkash`, `card` or `due` (credit).
    payment: String,
    /// A second method that took a fixed part, e.g. the rest by bKash when cash was short.
    #[serde(default)]
    also: Option<Also>,
    /// Off the whole sale, whole taka in paisa.
    #[serde(default)]
    discount_paisa: i64,
    /// The customer's mobile number: needed for credit.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    phone: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    name: Option<String>,
    /// Needed when bKash took a part: 8 to 12 letters and digits.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    bkash_trx: Option<String>,
    /// The cash handed over, for the change on the receipt.
    #[serde(default)]
    received_paisa: Option<i64>,
    /// Loyalty points to spend on this sale, as the till showed them: needs the phone; checked here against the
    /// balance and the programme's rules, and spent in the same transaction. 0: none.
    #[serde(default)]
    points: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterSold)]
struct Sold {
    /// False when this key had already been used: nothing new was sold.
    created: bool,
    sale: Shown,
}

fn money_in_range(paisa: i64) -> bool {
    (0..=MOST_PAISA).contains(&paisa)
}

/// A phone typed at the till: empty is none, anything else must be a mobile number.
pub(super) fn optional_phone(typed: Option<&str>) -> Result<Option<Phone>, ApiError> {
    match typed.filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(text) => Phone::parse(text)
            .map(Some)
            .map_err(|_| ApiError::invalid("That mobile number is not valid (like 7000 0000)")),
    }
}

fn points_error(error: TillPoints) -> ApiError {
    ApiError::invalid(match error {
        TillPoints::Off => "Loyalty points are switched off".to_owned(),
        TillPoints::Nothing => "Choose how many points to use".to_owned(),
        TillPoints::UnderMinimum { min, balance } => {
            format!("Points can be used from {min}; this number has {balance}")
        }
        TillPoints::TooMany { had } => format!("This number has {had} points now"),
        TillPoints::MoreThanSale { most: 0 } => {
            "The points are worth more than this sale".to_owned()
        }
        TillPoints::MoreThanSale { most } => {
            format!("The points are worth more than this sale: use at most {most}")
        }
    })
}

fn priced_error(error: CounterError) -> ApiError {
    match error {
        CounterError::LineOffTooLarge => {
            ApiError::invalid("A line's discount is more than the line")
        }
        CounterError::OffTooLarge => ApiError::invalid("The discount is more than the sale"),
        CounterError::NotWholeTaka => ApiError::invalid("Use whole taka for a discount"),
        CounterError::ZeroQuantity => ApiError::invalid("Each line is 1 to 999 pieces"),
        CounterError::Money(_) => too_large(),
    }
}

#[utoipa::path(
    post,
    operation_id = "counter_sell",
    path = "/admin/counter/sales",
    request_body = NewCounterSale,
    responses((status = 200, body = Sold), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Rings up a sale: prices, discounts and tax worked out here; the pieces leave the shelf. Owner and cashier.
pub async fn sell(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewCounterSale>,
) -> Result<impl IntoResponse, ApiError> {
    if new.items.is_empty() || new.items.len() > MOST_LINES {
        return Err(ApiError::invalid(
            "Add at least one product (at most 100 lines)",
        ));
    }
    let mut seen: Vec<Uuid> = Vec::with_capacity(new.items.len());
    for line in &new.items {
        if !(1_i32..=MOST_PIECES).contains(&line.quantity) {
            return Err(ApiError::invalid("Each line is 1 to 999 pieces"));
        }
        if !money_in_range(line.off_paisa) {
            return Err(ApiError::invalid("A discount is 0 or more"));
        }
        if seen.contains(&line.variant_id) {
            return Err(ApiError::invalid("Each product goes on one line"));
        }
        seen.push(line.variant_id);
    }
    if !money_in_range(new.discount_paisa)
        || new.received_paisa.is_some_and(|r| !money_in_range(r))
        || !money_in_range(new.points)
    {
        return Err(ApiError::invalid("An amount is 0 or more"));
    }
    let main = Method::parse(&new.payment)
        .ok_or_else(|| ApiError::invalid("Choose cash, bKash, card or credit"))?;
    let also = match &new.also {
        None => None,
        Some(also) => {
            let method = Method::parse(&also.method).ok_or_else(|| {
                ApiError::invalid("Choose cash, bKash, card or credit for the rest")
            })?;
            if !(1..=MOST_PAISA).contains(&also.amount_paisa) {
                return Err(ApiError::invalid("The second part is more than 0"));
            }
            Some((method, Money::from_paisa(also.amount_paisa)))
        }
    };
    let phone = optional_phone(new.phone.as_deref())?;
    let name = new.name.as_deref().filter(|n| !n.is_empty());
    if name.is_some_and(|n| n.chars().count() > 80) {
        return Err(ApiError::invalid(
            "The name is too long (80 letters at most)",
        ));
    }
    let spends = match (new.points, &phone) {
        (0, _) => None,
        (points, Some(phone)) => Some((points, phone)),
        (_, None) => {
            return Err(ApiError::invalid(
                "Enter the customer's mobile number to use their points",
            ));
        }
    };
    let uses = |method: Method| main == method || also.is_some_and(|(m, _)| m == method);
    if uses(Method::Due) && phone.is_none() {
        return Err(ApiError::invalid(
            "Enter the customer's mobile number to sell on credit",
        ));
    }
    let trx = if uses(Method::Bkash) {
        Some(
            new.bkash_trx
                .as_deref()
                .and_then(counter::bkash_trx)
                .ok_or_else(|| {
                    ApiError::invalid("Type the bKash transaction ID: 8 to 12 letters and digits")
                })?,
        )
    } else {
        None
    };

    // the same press again: the sale it made
    if let Some(earlier) = db::counter::sale_by_key(&db, new.key).await? {
        return Ok(Json(Sold {
            created: false,
            sale: shown_one(&db, &settings, earlier).await?,
        }));
    }

    let mut transaction = db.begin().await?;
    let balance = match spends {
        Some((_, phone)) => {
            let balance = db::loyalty::hold_for_sale(&mut transaction, phone).await?;
            // after the hold: the same press sent twice at once waits here, then finds the first sale
            if db::counter::sale_by_key(&mut *transaction, new.key)
                .await?
                .is_some()
            {
                transaction.rollback().await?;
                return already(&db, &settings, new.key).await;
            }
            balance
        }
        None => 0,
    };
    let found = db::counter::items(&mut *transaction, &seen).await?;
    let mut lines = Vec::with_capacity(new.items.len());
    for line in &new.items {
        let item = found
            .iter()
            .find(|item| item.variant_id == line.variant_id)
            .ok_or_else(|| {
                ApiError::not_found("A product on this sale is no longer in the shop")
            })?;
        lines.push((line, item));
    }
    let tax = db::settings::tax(&mut *transaction).await?;
    let money: Vec<SaleLine> = lines
        .iter()
        .map(|(line, item)| {
            let own = item.product_tax_bp.and_then(|r| u32::try_from(r).ok());
            Ok(SaleLine {
                unit_price: Money::from_paisa(item.price_paisa),
                quantity: u32::try_from(line.quantity).map_err(|_| too_large())?,
                tax_rate: crate::domain::tax::rate_for(tax.on, tax.rate_bp, own),
                off: Money::from_paisa(line.off_paisa),
            })
        })
        .collect::<Result<_, ApiError>>()?;
    let bill = Money::from_paisa(new.discount_paisa);
    let mut priced = counter::price(&money, bill, tax.included).map_err(priced_error)?;
    let mut points = (0_i64, Money::ZERO);
    if let Some((asked, _)) = spends {
        let rules = db::loyalty::rules(&mut *transaction).await?;
        let value =
            loyalty::till_value(asked, balance, &rules, priced.total).map_err(points_error)?;
        let off = bill.checked_add(value).map_err(|_| too_large())?;
        priced = counter::price(&money, off, tax.included).map_err(|error| match error {
            CounterError::OffTooLarge => points_error(TillPoints::MoreThanSale { most: 0 }),
            other => priced_error(other),
        })?;
        points = (asked, value);
    }
    // what the shop gave: points are the customer's own, not a discount
    let given = priced
        .saving
        .checked_sub(points.1)
        .map_err(|_| too_large())?;

    // the cashier's limit, read now from the login's role (spec/03 R-D3)
    if by.staff.role == Role::Cashier
        && let Some(percent) = db::counter::rules(&mut *transaction)
            .await?
            .cashier_discount_max
    {
        let most = counter::most_off(priced.items, percent).map_err(|_| too_large())?;
        if given > most {
            return Err(ApiError::invalid(format!(
                "This login can give up to {percent}% off ({} on this sale). Ask the owner for more.",
                most.shown()
            )));
        }
    }
    let parts = counter::split(priced.total, main, also).map_err(|_| too_large())?;
    let trx = trx.filter(|_| parts.bkash > Money::ZERO);

    let id = Uuid::now_v7();
    let inserted = db::counter::insert_sale(
        &mut transaction,
        &db::counter::NewSale {
            id,
            key: new.key,
            staff: by.staff.id,
            phone: phone.as_ref().map(Phone::as_str),
            name,
            items_paisa: priced.items.paisa(),
            discount_paisa: priced.discount.paisa(),
            tax_paisa: priced.tax.paisa(),
            tax_included: tax.included,
            total_paisa: priced.total.paisa(),
            payment: main.as_str(),
            parts: [parts.cash, parts.bkash, parts.card, parts.due].map(Money::paisa),
            bkash_trx: trx.as_deref(),
            received_paisa: new.received_paisa,
            points_used: points.0,
            points_paisa: points.1.paisa(),
        },
    )
    .await;
    let number = match inserted {
        Ok(Some(number)) => number,
        Ok(None) => {
            transaction.rollback().await?;
            return already(&db, &settings, new.key).await;
        }
        Err(error) if constraint(&error) == Some("counter_sales_bkash_trx_unique") => {
            transaction.rollback().await?;
            if db::counter::sale_by_key(&db, new.key).await?.is_some() {
                return already(&db, &settings, new.key).await;
            }
            let used = match trx.as_deref() {
                Some(trx) => db::counter::sale_by_trx(&db, trx).await?,
                None => None,
            };
            return Err(ApiError::duplicate(format!(
                "This bKash transaction ID was already used for sale KC-{}",
                used.unwrap_or_default()
            )));
        }
        Err(error) => return Err(error.into()),
    };

    // always in the same order of variants, so that two sales of the same things cannot wait on each other
    let mut ordered: Vec<Ordered<'_>> = (0_i32..)
        .zip(lines.iter().copied().zip(&priced.lines))
        .collect();
    ordered.sort_by_key(|(_, ((line, _), _))| line.variant_id);
    for (position, ((line, item), sums)) in ordered {
        let from_shelf = db::stock::sell(
            &mut transaction,
            line.variant_id,
            line.quantity,
            id,
            by.staff.id,
        )
        .await?
        .ok_or_else(|| {
            ApiError::invalid(format!(
                "There is not enough stock left for this sale ({}). Check the quantities and try again.",
                item.title
            ))
        })?;
        db::counter::insert_line(
            &mut transaction,
            &db::counter::NewLine {
                sale: id,
                item,
                quantity: line.quantity,
                from_shelf,
                discount_paisa: sums.discount.paisa(),
                tax_paisa: sums.tax.paisa(),
                position,
            },
        )
        .await?;
    }

    if let Some((_, phone)) = spends {
        db::loyalty::spend_on_sale(
            &mut transaction,
            phone,
            points.0,
            points.1,
            (id, number),
            by.staff.id,
        )
        .await
        .map_err(|error| match error {
            db::loyalty::LoyaltyError::Database(error) => ApiError::from(error),
            other => ApiError::internal(&other),
        })?;
    }
    if given > Money::ZERO {
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::SaleDiscount,
            &format!("Sale KC-{number}"),
            Some(&format!(
                "Discount of {} given; the sale came to {}",
                given.shown(),
                priced.total.shown()
            )),
        )
        .await?;
    }
    if parts.due > Money::ZERO {
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::SaleCredit,
            &format!("Sale KC-{number}"),
            Some(&format!(
                "{} of {} sold on credit to {}",
                parts.due.shown(),
                priced.total.shown(),
                phone.as_ref().map(Phone::as_str).unwrap_or_default()
            )),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(Json(Sold {
        created: true,
        sale: shown_one(&db, &settings, id).await?,
    }))
}

/// A line in the order its stock is taken: (position on the receipt, (asked, product), money).
type Ordered<'a> = (i32, ((&'a NewLine, &'a Item), &'a LineMoney));

async fn already(db: &PgPool, settings: &Settings, key: Uuid) -> Result<Json<Sold>, ApiError> {
    let earlier = db::counter::sale_by_key(db, key)
        .await?
        .ok_or_else(|| ApiError::internal(&"a sale's key was taken but its sale was not found"))?;
    Ok(Json(Sold {
        created: false,
        sale: shown_one(db, settings, earlier).await?,
    }))
}

pub(super) fn constraint(error: &sqlx::Error) -> Option<&str> {
    error.as_database_error().and_then(|e| e.constraint())
}

#[utoipa::path(
    get,
    operation_id = "counter_sale",
    path = "/admin/counter/sales/{id}",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// One counter sale, for its receipt. Website orders are not here. Owner and cashier.
pub async fn sale(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(shown_one(&db, &settings, id).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct PaymentChange {
    /// `cash`, `bkash` or `card`.
    payment: String,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    bkash_trx: Option<String>,
}

#[utoipa::path(
    post,
    operation_id = "counter_change_payment",
    path = "/admin/counter/sales/{id}/payment",
    params(("id" = Uuid, Path)),
    request_body = PaymentChange,
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Corrects how a sale paid in one way was paid (spec/03 3.3). The owner's.
pub async fn change_payment(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(change): Body<PaymentChange>,
) -> Result<impl IntoResponse, ApiError> {
    let method = Method::parse(&change.payment)
        .filter(|m| *m != Method::Due)
        .ok_or_else(|| ApiError::invalid("Choose cash, bKash or card"))?;
    let trx = if method == Method::Bkash {
        Some(
            change
                .bkash_trx
                .as_deref()
                .and_then(counter::bkash_trx)
                .ok_or_else(|| {
                    ApiError::invalid("Type the bKash transaction ID: 8 to 12 letters and digits")
                })?,
        )
    } else {
        None
    };
    let mut transaction = db.begin().await?;
    let sale = db::counter::lock_sale(&mut transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That is not a counter sale"))?;
    let before = parts_of(&sale);
    let used = before.used();
    if used.len() > 1 || before.due > Money::ZERO {
        return Err(ApiError::invalid(
            "A sale paid in two parts or on credit cannot be changed here. Return it and sell it again.",
        ));
    }
    let old = used
        .first()
        .map_or_else(|| sale.payment.clone(), |(m, _)| m.as_str().to_owned());
    let parts = counter::split(Money::from_paisa(sale.total_paisa), method, None)
        .map_err(|_| too_large())?;
    let trx = trx.filter(|_| parts.bkash > Money::ZERO);
    let saved = db::counter::set_payment(
        &mut transaction,
        id,
        method.as_str(),
        [parts.cash, parts.bkash, parts.card, parts.due].map(Money::paisa),
        trx.as_deref(),
    )
    .await;
    if let Err(error) = saved {
        if constraint(&error) == Some("counter_sales_bkash_trx_unique") {
            return Err(ApiError::duplicate(
                "This bKash transaction ID was already used for another sale",
            ));
        }
        return Err(error.into());
    }
    let old_label = Method::parse(&old).map_or(old.clone(), |m| m.label().to_owned());
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::SalePayment,
        &format!("Sale KC-{}", sale.number),
        Some(&format!("Paid by {old_label} → {}", method.label())),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(shown_one(&db, &settings, id).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct BarcodeLink {
    variant_id: Uuid,
    /// 4 to 64 characters.
    #[serde(deserialize_with = "extract::trimmed")]
    barcode: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterBarcodeSaved)]
struct BarcodeSaved {
    title: String,
}

#[utoipa::path(
    post,
    operation_id = "counter_barcode",
    path = "/admin/counter/barcode",
    request_body = BarcodeLink,
    responses((status = 200, body = BarcodeSaved), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Remembers a pack's barcode on the product it belongs to, so the next scan finds it. Owner and cashier.
pub async fn barcode(
    State(db): State<PgPool>,
    Body(link): Body<BarcodeLink>,
) -> Result<impl IntoResponse, ApiError> {
    if !(4..=64).contains(&link.barcode.chars().count()) {
        return Err(ApiError::invalid("A barcode is 4 to 64 characters"));
    }
    if db::counter::barcode_taken(&db, &link.barcode, link.variant_id).await? {
        return Err(ApiError::duplicate(
            "Another product already uses this barcode",
        ));
    }
    let mut transaction = db.begin().await?;
    let title = db::counter::set_barcode(&mut transaction, link.variant_id, &link.barcode)
        .await?
        .ok_or_else(|| ApiError::not_found("Product not found"))?;
    transaction.commit().await?;
    Ok(Json(BarcodeSaved { title }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterCustomer)]
struct Customer {
    phone: String,
    /// The newest name given at the till or on the website.
    name: Option<String>,
    /// Counter sales and website orders with this number.
    sales: i64,
    orders: i64,
    /// Owed from credit sales.
    due_paisa: i64,
    /// `None` while loyalty points are switched off.
    loyalty: Option<CustomerPoints>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterCustomerPoints)]
struct CustomerPoints {
    points: i64,
    /// What one point takes off, taka.
    point_taka: u32,
    /// Points can be used once the balance reaches this.
    min_redeem: u32,
}

#[utoipa::path(
    get,
    operation_id = "counter_customer",
    path = "/admin/counter/customer",
    params(("phone" = String, Query)),
    responses((status = 200, body = Customer), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Who a number is: name, earlier sales and orders, what is owed and, while loyalty is on, their points. Owner and
/// cashier.
pub async fn customer(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let phone = Phone::parse(params.one("phone").unwrap_or_default())
        .map_err(|_| ApiError::invalid("Enter a valid mobile number (like 7000 0000)"))?;
    let (sales, orders, name) = db::counter::customer(&db, phone.as_str()).await?;
    let rules = db::loyalty::rules(&db).await?;
    let mut owed = Money::ZERO;
    for credit in db::counter::credits(&db).await? {
        if credit.phone == phone.as_str() {
            let left = counter::due_left(
                Money::from_paisa(credit.due_paisa),
                Money::from_paisa(credit.collected_paisa),
                Money::from_paisa(credit.returned_due_paisa),
            )
            .map_err(|_| too_large())?;
            owed = owed.checked_add(left).map_err(|_| too_large())?;
        }
    }
    Ok(Json(Customer {
        phone: phone.as_str().to_owned(),
        name: name.filter(|n| !n.is_empty()),
        sales,
        orders,
        due_paisa: owed.paisa(),
        loyalty: if rules.on {
            Some(CustomerPoints {
                points: db::loyalty::balance(&db, &phone).await?,
                point_taka: rules.point_taka,
                min_redeem: rules.min_redeem,
            })
        } else {
            None
        },
    }))
}
