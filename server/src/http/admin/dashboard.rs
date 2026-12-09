//! The owner's daily figures. Amounts are paisa. Percentages are worked out on the screen.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::dashboard::{Day, Sold};
use crate::domain::activity::Kind;
use crate::domain::counter;
use crate::domain::crm::Tab;
use crate::domain::money::Money;
use crate::domain::order::Status;
use crate::domain::profit;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::http::store::Params;

/// The ranges the screen offers.
const RANGES: [i32; 4] = [7, 30, 90, 364];
/// 26 weeks, for the calendar of orders.
const CALENDAR: i32 = 182;
const SELLERS: i64 = 20;
const LATEST: i64 = 6;
/// "Not selling" looks back this many days, whatever the range.
const IDLE_DAYS: i32 = 30;
/// The most "not selling" products sent; the count says how many there are.
const IDLE_SHOWN: usize = 50;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardTotals)]
struct Totals {
    orders: i64,
    sales_paisa: i64,
    pieces: i64,
    average_order_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardDay)]
struct Daily {
    date: NaiveDate,
    orders: i64,
    sales_paisa: i64,
    pieces: i64,
    /// The website's part of `sales_paisa`.
    website_paisa: i64,
    /// The counter's part, less what was brought back.
    counter_paisa: i64,
}

/// Orders placed in the range, by where they stand now.
#[derive(Default, Serialize, utoipa::ToSchema)]
#[schema(as = DashboardOutcomes)]
struct Outcomes {
    pending: i64,
    confirmed: i64,
    booked: i64,
    in_transit: i64,
    delivered: i64,
    returned: i64,
    cancelled: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardProduct)]
struct Product {
    product_id: Uuid,
    title: String,
    thumbnail: Option<String>,
    pieces: i64,
    previous_pieces: i64,
    /// The items alone, without delivery.
    sales_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardOrder)]
struct Recent {
    id: Uuid,
    number: i64,
    first_name: String,
    last_name: String,
    district: String,
    status: String,
    total_paisa: i64,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardProfit)]
struct Gross {
    /// The items whose cost is known, without delivery.
    sales_paisa: i64,
    cost_paisa: i64,
    profit_paisa: i64,
    /// Sold with no cost price: counted on neither side.
    unknown_pieces: i64,
    unknown_sales_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardEarnings)]
struct Earnings {
    today: Gross,
    /// The range asked for, today included.
    range: Gross,
    expenses_paisa: i64,
    written_off_paisa: i64,
    /// The range's profit less its expenses and written-off goods.
    net_paisa: i64,
}

/// Cash on delivery: an order is paid when it is delivered.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardCollected)]
struct Collected {
    /// Orders delivered in the range, by the day they were delivered.
    orders: i64,
    /// The cash the riders collected: their totals, less what was paid in advance.
    paisa: i64,
}

/// Work waiting for a person, each counted the way its own page counts it. Right now, not in the range.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardNeeds)]
struct Needs {
    /// Orders: the To confirm tab.
    to_confirm: i64,
    /// Orders: the To ship tab.
    to_ship: i64,
    /// Support: open messages past the promised reply time.
    support_overdue: i64,
    /// Reviews waiting for approval.
    reviews_waiting: i64,
    /// Reminders: the Remind now tab.
    to_remind: i64,
    /// Purchases: still owed to suppliers, from any month.
    supplier_dues_paisa: i64,
    suppliers_owed: i64,
    /// Counter: still owed by customers who bought on credit.
    counter_dues_paisa: i64,
    customers_owing: i64,
    /// Cash on delivery the couriers collected and have not paid to the shop yet.
    with_couriers_paisa: i64,
    with_couriers_orders: i64,
}

/// The till's cash, as its Close the day screen counts it.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardDrawer)]
struct Drawer {
    /// What should be in the drawer now: whole taka.
    paisa: i64,
    /// Counted since this closing; `null`: never closed.
    since: Option<DateTime<Utc>>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardIdleProduct)]
struct IdleProduct {
    product_id: Uuid,
    title: String,
    thumbnail: Option<String>,
    /// Pieces on the shelf.
    pieces: i64,
    /// What they cost; `null` when a cost price is missing.
    value_paisa: Option<i64>,
}

/// Products with stock on the shelf that sold nothing in the last 30 days, whatever the range.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DashboardNotSelling)]
struct NotSelling {
    count: i64,
    /// The most money tied up first; at most 50.
    items: Vec<IdleProduct>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Dashboard)]
struct Figures {
    needs: Needs,
    drawer: Drawer,
    collected: Collected,
    profit: Earnings,
    /// Money handed back at the till today (cash, bKash, card).
    refunds_today_paisa: i64,
    not_selling: NotSelling,
    /// The Dhaka date the figures end on.
    today: NaiveDate,
    days: i32,
    current: Totals,
    /// The same number of days just before.
    previous: Totals,
    /// Oldest first, ending today: twice the range, and never less than 26 weeks.
    daily: Vec<Daily>,
    outcomes: Outcomes,
    /// Orders waiting to be confirmed, however old.
    waiting: i64,
    products: Vec<Product>,
    latest: Vec<Recent>,
}

fn gross_of<'a>(lines: impl Iterator<Item = &'a Sold>) -> Result<Gross, ApiError> {
    let lines: Vec<profit::Line> = lines
        .map(|line| profit::Line {
            sales: Money::from_paisa(line.sales_paisa),
            pieces: line.pieces,
            unit_cost: line.unit_cost_paisa.map(Money::from_paisa),
        })
        .collect();
    let got = profit::gross(&lines)
        .map_err(|_| ApiError::internal(&"the profit figures are too large"))?;
    Ok(Gross {
        sales_paisa: got.sales.paisa(),
        cost_paisa: got.cost.paisa(),
        profit_paisa: got.profit.paisa(),
        unknown_pieces: got.unknown_pieces,
        unknown_sales_paisa: got.unknown_sales.paisa(),
    })
}

fn totals<'a>(days: impl Iterator<Item = &'a Day>) -> Result<Totals, ApiError> {
    let too_large = || ApiError::internal(&"the sales figures are too large");
    let mut orders = 0_i64;
    let mut pieces = 0_i64;
    let mut sales = Money::ZERO;
    for day in days {
        orders = orders.checked_add(day.orders).ok_or_else(too_large)?;
        pieces = pieces.checked_add(day.pieces).ok_or_else(too_large)?;
        sales = sales
            .checked_add(Money::from_paisa(day.sales_paisa))
            .map_err(|_| too_large())?;
    }
    let average = if orders == 0 {
        Money::ZERO
    } else {
        sales.rounded_share(1, orders).map_err(|_| too_large())?
    };
    Ok(Totals {
        orders,
        sales_paisa: sales.paisa(),
        pieces,
        average_order_paisa: average.paisa(),
    })
}

fn too_large() -> ApiError {
    ApiError::internal(&"the figures are too large")
}

fn len(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

/// Read through the same queries and rules as each page, so the two never disagree.
async fn needs(db: &PgPool) -> Result<Needs, ApiError> {
    let to_confirm = db::dashboard::count_in(db, Status::Pending.as_str()).await?;
    let to_ship = db::dashboard::count_in(db, Status::Confirmed.as_str()).await?;
    let (_, support_overdue, _) = db::support::counts(db).await?;
    let reviews_waiting = db::reviews::counts(db)
        .await?
        .into_iter()
        .find(|(status, _)| status == "pending")
        .map_or(0, |(_, count)| count);

    let reminders = db::crm::settings(db).await?;
    let (today, _) = db::crm::dhaka_now(db).await?;
    let mut connection = db.acquire().await?;
    let lines = db::crm::lines(&mut connection, None, &reminders, today).await?;
    drop(connection);
    let to_remind = len(lines.iter().filter(|l| l.tab == Some(Tab::Now)).count());

    let suppliers = db::purchases::dues(db).await?;
    let mut supplier_dues = Money::ZERO;
    for (_, owed) in &suppliers {
        supplier_dues = supplier_dues
            .checked_add(Money::from_paisa(*owed))
            .map_err(|_| too_large())?;
    }

    let mut counter_dues = Money::ZERO;
    let mut owing: Vec<String> = Vec::new();
    for credit in db::counter::credits(db).await? {
        let left = counter::due_left(
            Money::from_paisa(credit.due_paisa),
            Money::from_paisa(credit.collected_paisa),
            Money::from_paisa(credit.returned_due_paisa),
        )
        .map_err(|_| too_large())?;
        if left == Money::ZERO {
            continue;
        }
        counter_dues = counter_dues.checked_add(left).map_err(|_| too_large())?;
        if !owing.contains(&credit.phone) {
            owing.push(credit.phone);
        }
    }

    let (with_couriers_orders, with_couriers_paisa) =
        db::dashboard::with_couriers_total(db).await?;

    Ok(Needs {
        to_confirm,
        to_ship,
        support_overdue,
        reviews_waiting,
        to_remind,
        supplier_dues_paisa: supplier_dues.paisa(),
        suppliers_owed: len(suppliers.len()),
        counter_dues_paisa: counter_dues.paisa(),
        customers_owing: len(owing.len()),
        with_couriers_paisa,
        with_couriers_orders,
    })
}

async fn drawer(db: &PgPool) -> Result<Drawer, ApiError> {
    let now = db::counter::drawer(db).await?;
    let expected = counter::drawer(
        Money::from_paisa(now.opening_paisa),
        Money::from_paisa(now.cash_sales_paisa),
        Money::from_paisa(now.cash_collected_paisa),
        Money::from_paisa(now.cash_refunds_paisa),
    )
    .map_err(|_| too_large())?;
    Ok(Drawer {
        paisa: expected.paisa(),
        since: now.since,
    })
}

#[utoipa::path(
    get,
    operation_id = "dashboard_read",
    path = "/admin/dashboard",
    params(("days" = Option<i32>, Query, description = "7, 30 (default), 90 or 364")),
    responses((status = 200, body = Figures), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let days = match Params::new(query).one("days") {
        None => 30_i32,
        Some(text) => text
            .parse()
            .ok()
            .filter(|days| RANGES.contains(days))
            .ok_or_else(|| ApiError::invalid("Invalid request: days must be 7, 30, 90 or 364"))?,
    };
    let sales: Vec<&str> = Status::ALL
        .into_iter()
        .filter(|status| status.counts_as_sale())
        .map(Status::as_str)
        .collect();

    // read once, so that every figure below means the same day
    let today = db::dashboard::today(&db).await?;
    let twice = days.saturating_mul(2);
    let daily = db::dashboard::daily(&db, today, twice.max(CALENDAR), &sales).await?;
    let range = usize::try_from(days).unwrap_or_default();
    let current = totals(daily.iter().rev().take(range))?;
    let previous = totals(daily.iter().rev().skip(range).take(range))?;

    let mut outcomes = Outcomes::default();
    for (status, count) in db::dashboard::outcomes(&db, today, days).await? {
        match Status::parse(&status) {
            Some(Status::Pending) => outcomes.pending = count,
            Some(Status::Confirmed) => outcomes.confirmed = count,
            Some(Status::Booked) => outcomes.booked = count,
            Some(Status::InTransit) => outcomes.in_transit = count,
            Some(Status::Delivered) => outcomes.delivered = count,
            Some(Status::Returned) => outcomes.returned = count,
            Some(Status::Cancelled) => outcomes.cancelled = count,
            None => {}
        }
    }

    let needs = needs(&db).await?;
    let waiting = needs.to_confirm;
    let products = db::dashboard::sellers(&db, today, days, &sales, SELLERS).await?;
    let latest = db::dashboard::latest(&db, LATEST).await?;

    let lines = db::dashboard::sold_lines(&db, today, days, &sales).await?;
    let whole = gross_of(lines.iter())?;
    let (expenses_paisa, written_off_paisa) = db::dashboard::taken_off(&db, today, days).await?;
    let net = Money::from_paisa(whole.profit_paisa)
        .checked_sub(Money::from_paisa(expenses_paisa))
        .and_then(|left| left.checked_sub(Money::from_paisa(written_off_paisa)))
        .map_err(|_| ApiError::internal(&"the profit figures are too large"))?;
    let earnings = Earnings {
        today: gross_of(lines.iter().filter(|line| line.date == today))?,
        range: whole,
        expenses_paisa,
        written_off_paisa,
        net_paisa: net.paisa(),
    };
    let (paid_orders, paid_paisa) = db::dashboard::collected(&db, today, days).await?;
    let refunds_today_paisa = db::dashboard::refunds_today(&db, today).await?;
    let idle = db::dashboard::not_selling(&db, today, IDLE_DAYS, &sales).await?;
    let picture = |path: Option<String>| path.map(|path| format!("{}{path}", settings.public_url));
    let mut days_shown = Vec::with_capacity(daily.len());
    for day in daily {
        let counter_paisa = Money::from_paisa(day.sales_paisa)
            .checked_sub(Money::from_paisa(day.website_paisa))
            .map_err(|_| too_large())?
            .paisa();
        days_shown.push(Daily {
            date: day.date,
            orders: day.orders,
            sales_paisa: day.sales_paisa,
            pieces: day.pieces,
            website_paisa: day.website_paisa,
            counter_paisa,
        });
    }
    Ok(Json(Figures {
        needs,
        drawer: drawer(&db).await?,
        collected: Collected {
            orders: paid_orders,
            paisa: paid_paisa,
        },
        profit: earnings,
        refunds_today_paisa,
        not_selling: NotSelling {
            count: len(idle.len()),
            items: idle
                .into_iter()
                .take(IDLE_SHOWN)
                .map(|product| IdleProduct {
                    product_id: product.product_id,
                    title: product.title,
                    thumbnail: picture(product.thumbnail),
                    pieces: product.pieces,
                    value_paisa: product.value_paisa,
                })
                .collect(),
        },
        today,
        days,
        current,
        previous,
        daily: days_shown,
        outcomes,
        waiting,
        products: products
            .into_iter()
            .map(|seller| Product {
                product_id: seller.product_id,
                title: seller.title,
                thumbnail: picture(seller.thumbnail),
                pieces: seller.pieces,
                previous_pieces: seller.previous_pieces,
                sales_paisa: seller.sales_paisa,
            })
            .collect(),
        latest: latest
            .into_iter()
            .map(|order| Recent {
                id: order.id,
                number: order.number,
                first_name: order.first_name,
                last_name: order.last_name,
                district: order.district,
                status: order.status,
                total_paisa: order.total_paisa,
                created_at: order.created_at,
            })
            .collect(),
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierMoneyOrder)]
struct OwedOrder {
    id: Uuid,
    number: i64,
    name: String,
    /// steadfast, pathao, carrybee, or the name typed when it was marked delivered by hand
    courier: String,
    /// The cash the rider collected: the order's total, less an advance.
    total_paisa: i64,
    delivered_at: Option<DateTime<Utc>>,
}

/// Cash on delivery still with the couriers.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierMoney)]
struct Owed {
    /// Oldest delivery first.
    orders: Vec<OwedOrder>,
    paisa: i64,
}

#[utoipa::path(
    get,
    operation_id = "courier_money_list",
    path = "/admin/courier-money",
    responses((status = 200, body = Owed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn owed(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let orders = db::dashboard::with_couriers(&db).await?;
    let mut paisa = Money::ZERO;
    for order in &orders {
        paisa = paisa
            .checked_add(Money::from_paisa(order.total_paisa))
            .map_err(|_| too_large())?;
    }
    Ok(Json(Owed {
        paisa: paisa.paisa(),
        orders: orders
            .into_iter()
            .map(|order| OwedOrder {
                id: order.id,
                number: order.number,
                name: format!("{} {}", order.first_name, order.last_name)
                    .trim()
                    .to_owned(),
                courier: order.courier,
                total_paisa: order.total_paisa,
                delivered_at: order.delivered_at,
            })
            .collect(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct CourierMoneyReceived {
    /// Made by the screen for one press of the button.
    key: Uuid,
    /// The orders the courier paid for: 1 to 500.
    #[validate(length(
        min = 1_u64,
        max = 500_u64,
        message = "Tick 1 to 500 orders the courier paid for"
    ))]
    order_ids: Vec<Uuid>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierMoneyRecorded)]
struct Recorded {
    /// False when this key had already been used: nothing new was marked.
    new: bool,
    orders: i64,
    paisa: i64,
}

#[utoipa::path(
    post,
    operation_id = "courier_money_received",
    path = "/admin/courier-money",
    request_body = CourierMoneyReceived,
    responses((status = 200, body = Recorded), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn received(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(paid): Body<CourierMoneyReceived>,
) -> Result<impl IntoResponse, ApiError> {
    let mut transaction = db.begin().await?;
    let Some(payout) =
        db::dashboard::insert_payout(&mut transaction, paid.key, by.staff.id).await?
    else {
        let before = db::dashboard::payout_by_key(&mut transaction, paid.key)
            .await?
            .ok_or_else(|| ApiError::internal(&"a payout key without its payout"))?;
        return Ok(Json(Recorded {
            new: false,
            orders: i64::from(before.orders),
            paisa: before.amount_paisa,
        }));
    };
    let marked = db::dashboard::mark_paid(&mut transaction, payout, &paid.order_ids).await?;
    if marked.len() != paid.order_ids.len() {
        // nothing is written: some were paid already (perhaps by someone else just now) or are not with a courier
        return Err(ApiError::new(
            StatusCode::CONFLICT,
            "not_allowed",
            "Some of these orders are already marked as paid, or are not with a courier. Refresh and try again.",
        ));
    }
    let mut amount = Money::ZERO;
    for (_, total) in &marked {
        amount = amount
            .checked_add(Money::from_paisa(*total))
            .map_err(|_| too_large())?;
    }
    let count = i32::try_from(marked.len()).map_err(|_| too_large())?;
    db::dashboard::finish_payout(&mut transaction, payout, count, amount.paisa()).await?;
    let numbers: Vec<String> = marked
        .iter()
        .map(|(number, _)| format!("#{number}"))
        .collect();
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::CourierPaid,
        &format!(
            "Courier money received: {} for {count} order(s)",
            amount.taka_fixed()
        ),
        Some(&numbers.join(", ")),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Recorded {
        new: true,
        orders: i64::from(count),
        paisa: amount.paisa(),
    }))
}
