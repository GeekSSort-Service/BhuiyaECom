//! Reports and downloads (spec/05 E2, 4.8, 4.9): the month's books on the screen and as a file, and the shop's lists
//! as Excel or CSV. The owner's. Only reads: nothing is changed and no History line is written.
//!
//! Big ranges are capped, not streamed: a dated download covers at most 366 days and a file at most
//! [`MOST_ROWS`] rows; past that the answer says to choose fewer days.

use std::collections::BTreeMap;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use chrono::{Datelike, Months, NaiveDate};
use serde::Serialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::db::reports::{Expense, Purchase, WriteOff};
use crate::domain::inventory::is_month;
use crate::domain::money::{Money, MoneyError};
use crate::domain::order::Status;
use crate::domain::profit;
use crate::domain::report::{self, Books};
use crate::http::admin::history::day;
use crate::http::error::ApiError;
use crate::http::store::Params;
use crate::sheet::{self, FileType, Kind, Table, Value};

/// The most rows one download may hold.
pub const MOST_ROWS: usize = 100_000;
/// The most days one dated download may cover.
const MOST_DAYS: i64 = 366;

fn too_large() -> ApiError {
    ApiError::internal(&"the report figures are too large")
}

fn money_error(_: MoneyError) -> ApiError {
    too_large()
}

fn sales_statuses() -> Vec<&'static str> {
    Status::ALL
        .into_iter()
        .filter(|status| status.counts_as_sale())
        .map(Status::as_str)
        .collect()
}

/// The words for an expense kind or a reason: `payment_fees` → `Payment fees`.
fn words(code: &str) -> String {
    let spaced = code.replace('_', " ");
    let mut letters = spaced.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => String::new(),
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReportFigures)]
struct Figures {
    /// Website orders that count as sales: not cancelled, not returned.
    orders: i64,
    /// What they and the counter's sales came to, delivery and tax on top included.
    sales_paisa: i64,
    /// Sales made at the counter, and the part of `sales_paisa` that is theirs, less what was brought back.
    counter_sales: i64,
    counter_paisa: i64,
    /// The delivery charges inside `sales_paisa`.
    delivery_paisa: i64,
    /// Parcels sent back; not in the sales.
    returned_orders: i64,
    returned_paisa: i64,
    /// Cancelled or refused; not in the sales.
    cancelled_orders: i64,
    /// Sales of products with a cost price, VAT inside the price left out, without delivery.
    costed_sales_paisa: i64,
    /// What those products cost.
    cost_paisa: i64,
    /// Profit on the products: the two above.
    gross_profit_paisa: i64,
    /// Sales of products with no cost price: left out of the profit.
    unknown_sales_paisa: i64,
    /// Running costs.
    expenses_paisa: i64,
    /// Goods thrown away, at cost.
    written_off_paisa: i64,
    /// Profit on the products, less running costs and goods thrown away.
    net_profit_paisa: i64,
    vat_collected_paisa: i64,
    /// VAT on the suppliers' invoices.
    vat_paid_paisa: i64,
    vat_to_pay_paisa: i64,
    /// More VAT paid than collected: carried forward.
    vat_credit_paisa: i64,
    /// Stock bought from suppliers.
    purchases_paisa: i64,
    purchases_paid_paisa: i64,
    /// Not yet paid for the stock bought in this period.
    purchases_owed_paisa: i64,
}

impl Figures {
    fn of(books: &Books) -> Result<Figures, ApiError> {
        let (to_pay, credit) = books.vat_due().map_err(money_error)?;
        Ok(Figures {
            orders: books.orders,
            sales_paisa: books.sales.paisa(),
            counter_sales: books.counter_sales,
            counter_paisa: books.counter.paisa(),
            delivery_paisa: books.delivery.paisa(),
            returned_orders: books.returned_orders,
            returned_paisa: books.returned.paisa(),
            cancelled_orders: books.cancelled_orders,
            costed_sales_paisa: books.costed_sales.paisa(),
            cost_paisa: books.cost.paisa(),
            gross_profit_paisa: books.gross_profit().map_err(money_error)?.paisa(),
            unknown_sales_paisa: books.unknown_sales.paisa(),
            expenses_paisa: books.expenses.paisa(),
            written_off_paisa: books.written_off.paisa(),
            net_profit_paisa: books.net_profit().map_err(money_error)?.paisa(),
            vat_collected_paisa: books.vat_collected.paisa(),
            vat_paid_paisa: books.vat_paid.paisa(),
            vat_to_pay_paisa: to_pay.paisa(),
            vat_credit_paisa: credit.paisa(),
            purchases_paisa: books.purchases.paisa(),
            purchases_paid_paisa: books.purchases_paid.paisa(),
            purchases_owed_paisa: books.purchases_owed().map_err(money_error)?.paisa(),
        })
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReportDay)]
struct Daily {
    date: NaiveDate,
    figures: Figures,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReportKind)]
struct KindTotal {
    /// `rent`, `salaries`, ...
    category: String,
    amount_paisa: i64,
}

/// One product's month: what it sold for and what it earned. Website orders that count as sales, as the month's
/// profit on products.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReportProduct)]
struct ProductShown {
    product_id: Uuid,
    title: String,
    pieces: i64,
    /// After discounts, VAT inside the price and delivery left out.
    sales_paisa: i64,
    /// What the pieces with a cost price cost; `null` when none has one.
    cost_paisa: Option<i64>,
    /// Their sales less their cost; `null` when none has a cost price. Below zero: sold at a loss.
    profit_paisa: Option<i64>,
    /// Pieces sold with no cost price: left out of the cost and the profit.
    unknown_pieces: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MonthReport)]
struct Month {
    /// `2026-10`
    month: String,
    first: NaiveDate,
    last: NaiveDate,
    total: Figures,
    /// Only the days on which something happened, oldest first.
    days: Vec<Daily>,
    /// Biggest first.
    expenses_by_kind: Vec<KindTotal>,
    /// Profit by product: the best first, those losing money last, those with no cost price after them.
    products: Vec<ProductShown>,
    /// Owed to all suppliers today, whenever the goods came.
    supplier_due_today_paisa: i64,
}

/// Everything a month's books are made of.
struct MonthBooks {
    first: NaiveDate,
    last: NaiveDate,
    days: BTreeMap<NaiveDate, Books>,
    total: Books,
    by_kind: Vec<(String, Money)>,
    products: Vec<ProductRow>,
    expenses: Vec<Expense>,
    purchases: Vec<Purchase>,
    write_offs: Vec<WriteOff>,
    supplier_due: i64,
}

struct ProductRow {
    id: Uuid,
    title: String,
    pieces: i64,
    sales: Money,
    /// (cost, profit); `None` when no piece has a cost price.
    known: Option<(Money, Money)>,
    unknown_pieces: i64,
}

/// Each product's lines added up, the best first.
fn by_product(sold: Vec<db::reports::Sold>) -> Result<Vec<ProductRow>, MoneyError> {
    let mut lines: BTreeMap<Uuid, (String, Vec<profit::Line>)> = BTreeMap::new();
    for line in sold {
        lines
            .entry(line.product_id)
            .or_insert_with(|| (line.title.clone(), Vec::new()))
            .1
            .push(profit::Line {
                sales: Money::from_paisa(line.sales_paisa),
                pieces: line.pieces,
                unit_cost: line.unit_cost_paisa.map(Money::from_paisa),
            });
    }
    let mut rows = Vec::with_capacity(lines.len());
    for (id, (title, sold)) in lines {
        let gross = profit::gross(&sold)?;
        let mut pieces = 0_i64;
        for line in &sold {
            pieces = pieces
                .checked_add(line.pieces)
                .ok_or(MoneyError::Overflow)?;
        }
        rows.push(ProductRow {
            id,
            title,
            pieces,
            sales: gross.sales.checked_add(gross.unknown_sales)?,
            known: (gross.unknown_pieces < pieces).then_some((gross.cost, gross.profit)),
            unknown_pieces: gross.unknown_pieces,
        });
    }
    rows.sort_by(|a, b| {
        let profit = |row: &ProductRow| row.known.map(|(_, profit)| profit);
        // `None` is the smallest: the products with no cost price go last
        profit(b)
            .cmp(&profit(a))
            .then_with(|| b.sales.cmp(&a.sales))
            .then_with(|| a.title.cmp(&b.title))
    });
    Ok(rows)
}

fn write_off_loss(line: &WriteOff) -> Result<Money, MoneyError> {
    let pieces = u32::try_from(line.quantity).map_err(|_| MoneyError::Overflow)?;
    Money::from_paisa(line.cost_paisa.unwrap_or_default()).checked_times(pieces)
}

/// `2026-10`, or this Dhaka month when not given.
async fn month_asked(db: &PgPool, params: &Params) -> Result<NaiveDate, ApiError> {
    match params.one("month") {
        Some(text) => Some(text)
            .filter(|text| is_month(text))
            .and_then(|text| NaiveDate::parse_from_str(&format!("{text}-01"), "%Y-%m-%d").ok())
            .ok_or_else(|| ApiError::invalid("Invalid request: month must be like 2026-11")),
        None => db::dashboard::today(db)
            .await?
            .with_day(1)
            .ok_or_else(too_large),
    }
}

async fn books(db: &PgPool, first: NaiveDate) -> Result<MonthBooks, ApiError> {
    let last = first
        .checked_add_months(Months::new(1))
        .and_then(|next| next.pred_opt())
        .ok_or_else(too_large)?;
    let sales = sales_statuses();
    let mut days: BTreeMap<NaiveDate, Books> = BTreeMap::new();

    for got in db::reports::order_days(db, first, last, &sales).await? {
        let day = days.entry(got.date).or_default();
        day.orders = got.orders;
        day.sales = Money::from_paisa(got.sales_paisa);
        day.delivery = Money::from_paisa(got.delivery_paisa);
        day.vat_collected = Money::from_paisa(got.vat_paisa);
        day.returned_orders = got.returned_orders;
        day.returned = Money::from_paisa(got.returned_paisa);
        day.cancelled_orders = got.cancelled_orders;
    }

    for got in db::reports::counter_days(db, first, last).await? {
        let day = days.entry(got.date).or_default();
        let amount = Money::from_paisa(got.sales_paisa);
        day.counter_sales = got.sales;
        day.counter = amount;
        day.sales = day.sales.checked_add(amount).map_err(money_error)?;
        day.vat_collected = day
            .vat_collected
            .checked_add(Money::from_paisa(got.vat_paisa))
            .map_err(money_error)?;
    }

    let mut lines: BTreeMap<NaiveDate, Vec<profit::Line>> = BTreeMap::new();
    let sold = db::reports::sold_lines(db, first, last, &sales).await?;
    for line in &sold {
        lines.entry(line.date).or_default().push(profit::Line {
            sales: Money::from_paisa(line.sales_paisa),
            pieces: line.pieces,
            unit_cost: line.unit_cost_paisa.map(Money::from_paisa),
        });
    }
    let products = by_product(sold).map_err(money_error)?;
    for (date, sold) in lines {
        let gross = profit::gross(&sold).map_err(money_error)?;
        let day = days.entry(date).or_default();
        day.costed_sales = gross.sales;
        day.cost = gross.cost;
        day.unknown_sales = gross.unknown_sales;
    }

    let expenses = db::reports::expenses(db, first, last).await?;
    let mut by_kind: Vec<(String, Money)> = Vec::new();
    for expense in &expenses {
        let amount = Money::from_paisa(expense.amount_paisa);
        let day = days.entry(expense.spent_on).or_default();
        day.expenses = day.expenses.checked_add(amount).map_err(money_error)?;
        match by_kind
            .iter_mut()
            .find(|(kind, _)| *kind == expense.category)
        {
            Some((_, sum)) => *sum = sum.checked_add(amount).map_err(money_error)?,
            None => by_kind.push((expense.category.clone(), amount)),
        }
    }
    by_kind.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

    let write_offs = db::reports::write_offs(db, first, last).await?;
    for line in &write_offs {
        let loss = write_off_loss(line).map_err(money_error)?;
        let day = days.entry(line.day).or_default();
        day.written_off = day.written_off.checked_add(loss).map_err(money_error)?;
    }

    let purchases = db::reports::purchases(db, first, last).await?;
    for bought in &purchases {
        let day = days.entry(bought.bought_on).or_default();
        day.purchases = day
            .purchases
            .checked_add(Money::from_paisa(bought.total_paisa))
            .map_err(money_error)?;
        day.purchases_paid = day
            .purchases_paid
            .checked_add(Money::from_paisa(bought.paid_paisa))
            .map_err(money_error)?;
        day.vat_paid = day
            .vat_paid
            .checked_add(Money::from_paisa(bought.tax_paisa))
            .map_err(money_error)?;
    }

    days.retain(|_, books| !books.is_empty());
    let total = report::total(days.values()).map_err(money_error)?;
    Ok(MonthBooks {
        first,
        last,
        days,
        total,
        by_kind,
        products,
        expenses,
        purchases,
        write_offs,
        supplier_due: db::reports::supplier_due(db).await?,
    })
}

#[utoipa::path(
    get,
    operation_id = "report_month",
    path = "/admin/reports/month",
    params(("month" = Option<String>, Query, description = "2026-11; this month if left out")),
    responses((status = 200, body = Month), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn month(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let first = month_asked(&db, &params).await?;
    let made = books(&db, first).await?;
    let mut days = Vec::with_capacity(made.days.len());
    for (date, books) in &made.days {
        days.push(Daily {
            date: *date,
            figures: Figures::of(books)?,
        });
    }
    Ok(Json(Month {
        month: first.format("%Y-%m").to_string(),
        first: made.first,
        last: made.last,
        total: Figures::of(&made.total)?,
        days,
        expenses_by_kind: made
            .by_kind
            .iter()
            .map(|(category, amount)| KindTotal {
                category: category.clone(),
                amount_paisa: amount.paisa(),
            })
            .collect(),
        products: made
            .products
            .iter()
            .map(|row| ProductShown {
                product_id: row.id,
                title: row.title.clone(),
                pieces: row.pieces,
                sales_paisa: row.sales.paisa(),
                cost_paisa: row.known.map(|(cost, _)| cost.paisa()),
                profit_paisa: row.known.map(|(_, profit)| profit.paisa()),
                unknown_pieces: row.unknown_pieces,
            })
            .collect(),
        supplier_due_today_paisa: made.supplier_due,
    }))
}

/// One line of the summary: words, an amount and/or a count, and what it means.
fn summary_row(label: &str, amount: Option<Money>, count: Option<i64>, note: &str) -> Vec<Value> {
    vec![
        Value::text(label),
        amount.map_or(Value::Nothing, Value::money),
        count.map_or(Value::Nothing, Value::Count),
        Value::text(note),
    ]
}

fn month_tables(made: &MonthBooks) -> Result<Vec<Table>, ApiError> {
    let t = &made.total;
    let (vat_to_pay, vat_credit) = t.vat_due().map_err(money_error)?;
    let purchases_count = i64::try_from(made.purchases.len()).map_err(|_| too_large())?;
    let all_sales = t
        .orders
        .checked_add(t.counter_sales)
        .ok_or_else(too_large)?;
    let summary = vec![
        summary_row(
            "Sales",
            Some(t.sales),
            Some(all_sales),
            "Website orders not cancelled or returned (delivery included), and counter sales.",
        ),
        summary_row(
            "  of which sold at the counter",
            Some(t.counter),
            Some(t.counter_sales),
            "Less what was brought back. Counted on the day it was sold.",
        ),
        summary_row(
            "  of which delivery charges",
            Some(t.delivery),
            None,
            "What customers paid for delivery.",
        ),
        summary_row(
            "Returned parcels",
            Some(t.returned),
            Some(t.returned_orders),
            "Sent back by the courier. Not in the sales.",
        ),
        summary_row(
            "Cancelled orders",
            None,
            Some(t.cancelled_orders),
            "Cancelled or refused. Not in the sales.",
        ),
        summary_row(
            "Sales of products with a cost price",
            Some(t.costed_sales),
            None,
            "What these products sold for, VAT inside the price and delivery left out.",
        ),
        summary_row(
            "What those products cost you",
            Some(t.cost),
            None,
            "The price you paid to buy them.",
        ),
        summary_row(
            "Profit on the products",
            Some(t.gross_profit().map_err(money_error)?),
            None,
            "Sales minus what the products cost. Running costs are not taken off yet.",
        ),
        summary_row(
            "Sales with no cost price",
            Some(t.unknown_sales),
            None,
            "Left out of the profit: add cost prices on the Inventory page.",
        ),
        summary_row(
            "Running costs (expenses)",
            Some(t.expenses),
            None,
            "Rent, salaries, ads and other costs entered this month.",
        ),
        summary_row(
            "Goods thrown away",
            Some(t.written_off),
            None,
            "Damaged, expired or lost, at cost.",
        ),
        summary_row(
            "Profit after all costs",
            Some(t.net_profit().map_err(money_error)?),
            None,
            "Profit on the products, minus running costs, minus goods thrown away.",
        ),
        summary_row(
            "VAT collected from customers",
            Some(t.vat_collected),
            None,
            "Part of this month's sales. It is not your money.",
        ),
        summary_row(
            "VAT paid when buying stock",
            Some(t.vat_paid),
            None,
            "Taken off what you have to hand over.",
        ),
        summary_row(
            "VAT to hand over",
            Some(vat_to_pay),
            None,
            "Collected minus paid.",
        ),
        summary_row(
            "VAT credit for next month",
            Some(vat_credit),
            None,
            "Paid more than collected: it carries over.",
        ),
        summary_row(
            "Stock bought from suppliers",
            Some(t.purchases),
            Some(purchases_count),
            "Every delivery recorded this month.",
        ),
        summary_row(
            "  already paid",
            Some(t.purchases_paid),
            None,
            "The part of it you have paid.",
        ),
        summary_row(
            "  still owed for this month's stock",
            Some(t.purchases_owed().map_err(money_error)?),
            None,
            "Not paid yet.",
        ),
        summary_row(
            "Owed to all suppliers today",
            Some(Money::from_paisa(made.supplier_due)),
            None,
            "Whenever the goods came: as of the moment this file was made.",
        ),
    ];

    let mut days: Vec<Vec<Value>> = Vec::with_capacity(made.days.len().saturating_add(1));
    let day_row = |label: Value, b: &Books| -> Result<Vec<Value>, ApiError> {
        Ok(vec![
            label,
            Value::Count(b.orders),
            Value::Count(b.counter_sales),
            Value::money(b.sales),
            Value::Count(b.returned_orders),
            Value::money(b.cost),
            Value::money(b.gross_profit().map_err(money_error)?),
            Value::money(b.expenses),
            Value::money(b.written_off),
            Value::money(b.net_profit().map_err(money_error)?),
            Value::money(b.vat_collected),
            Value::money(b.vat_paid),
            Value::money(b.purchases),
            Value::money(b.purchases_paid),
        ])
    };
    for (date, books) in &made.days {
        days.push(day_row(Value::Day(*date), books)?);
    }
    days.push(day_row(Value::text("Total"), t)?);

    Ok(vec![
        Table {
            sheet: "Summary",
            title: format!("Month report {}", made.first.format("%Y-%m")),
            columns: vec![
                ("Figure", Kind::Text),
                ("Amount", Kind::Money),
                ("Count", Kind::Count),
                ("What it means", Kind::Text),
            ],
            rows: summary,
        },
        Table {
            sheet: "Each day",
            title: "Each day".to_owned(),
            columns: vec![
                ("Day", Kind::Day),
                ("Orders", Kind::Count),
                ("Counter sales", Kind::Count),
                ("Sales", Kind::Money),
                ("Returned", Kind::Count),
                ("Cost of goods sold", Kind::Money),
                ("Profit on products", Kind::Money),
                ("Running costs", Kind::Money),
                ("Thrown away", Kind::Money),
                ("Profit after all costs", Kind::Money),
                ("VAT collected", Kind::Money),
                ("VAT paid on stock", Kind::Money),
                ("Stock bought", Kind::Money),
                ("Paid for that stock", Kind::Money),
            ],
            rows: days,
        },
        Table {
            sheet: "Profit by product",
            title: "Profit by product".to_owned(),
            columns: vec![
                ("Product", Kind::Text),
                ("Pieces", Kind::Count),
                ("Sales", Kind::Money),
                ("Cost", Kind::Money),
                ("Profit", Kind::Money),
                ("Pieces with no cost price", Kind::Count),
            ],
            rows: made
                .products
                .iter()
                .map(|row| {
                    vec![
                        Value::text(row.title.clone()),
                        Value::Count(row.pieces),
                        Value::money(row.sales),
                        row.known
                            .map_or(Value::Nothing, |(cost, _)| Value::money(cost)),
                        row.known
                            .map_or(Value::Nothing, |(_, profit)| Value::money(profit)),
                        Value::Count(row.unknown_pieces),
                    ]
                })
                .collect(),
        },
        Table {
            sheet: "Running costs by kind",
            title: "Running costs by kind".to_owned(),
            columns: vec![("Kind", Kind::Text), ("Amount", Kind::Money)],
            rows: made
                .by_kind
                .iter()
                .map(|(kind, amount)| vec![Value::text(words(kind)), Value::money(*amount)])
                .collect(),
        },
        expenses_table(&made.expenses),
        purchases_table(&made.purchases)?,
        Table {
            sheet: "Thrown away",
            title: "Goods thrown away".to_owned(),
            columns: vec![
                ("Day", Kind::Day),
                ("Product", Kind::Text),
                ("Pieces", Kind::Count),
                ("Why", Kind::Text),
                ("Cost each", Kind::Money),
                ("Value lost", Kind::Money),
                ("Note", Kind::Text),
            ],
            rows: made
                .write_offs
                .iter()
                .map(|line| {
                    Ok(vec![
                        Value::Day(line.day),
                        Value::text(line.title.clone()),
                        Value::Count(i64::from(line.quantity)),
                        Value::text(words(&line.reason)),
                        line.cost_paisa.map_or(Value::Nothing, Value::Money),
                        Value::money(write_off_loss(line).map_err(money_error)?),
                        Value::maybe(line.note.clone()),
                    ])
                })
                .collect::<Result<_, ApiError>>()?,
        },
    ])
}

fn expenses_table(expenses: &[Expense]) -> Table {
    Table {
        sheet: "Running costs",
        title: "Running costs".to_owned(),
        columns: vec![
            ("Day", Kind::Day),
            ("Kind", Kind::Text),
            ("Amount", Kind::Money),
            ("Note", Kind::Text),
            ("Entered by", Kind::Text),
        ],
        rows: expenses
            .iter()
            .map(|e| {
                vec![
                    Value::Day(e.spent_on),
                    Value::text(words(&e.category)),
                    Value::Money(e.amount_paisa),
                    Value::maybe(e.note.clone()),
                    Value::maybe(e.by.clone()),
                ]
            })
            .collect(),
    }
}

fn purchases_table(purchases: &[Purchase]) -> Result<Table, ApiError> {
    Ok(Table {
        sheet: "Stock bought",
        title: "Stock bought from suppliers".to_owned(),
        columns: vec![
            ("Day", Kind::Day),
            ("Supplier", Kind::Text),
            ("Invoice no.", Kind::Text),
            ("Products", Kind::Text),
            ("Total", Kind::Money),
            ("Paid", Kind::Money),
            ("Still owed", Kind::Money),
            ("VAT in it", Kind::Money),
            ("Note", Kind::Text),
        ],
        rows: purchases
            .iter()
            .map(|p| {
                let owed = Money::from_paisa(p.total_paisa)
                    .checked_sub(Money::from_paisa(p.paid_paisa))
                    .map_err(money_error)?;
                Ok(vec![
                    Value::Day(p.bought_on),
                    Value::text(p.supplier.clone()),
                    Value::maybe(p.invoice_no.clone()),
                    Value::text(p.items.clone()),
                    Value::Money(p.total_paisa),
                    Value::Money(p.paid_paisa),
                    Value::money(owed),
                    Value::Money(p.tax_paisa),
                    Value::maybe(p.note.clone()),
                ])
            })
            .collect::<Result<_, ApiError>>()?,
    })
}

fn file_type(params: &Params) -> Result<FileType, ApiError> {
    FileType::parse(params.one("format"))
        .ok_or_else(|| ApiError::invalid("Invalid request: format must be xlsx or csv"))
}

/// The file as an answer the browser saves.
fn download(
    tables: &[Table],
    titled: bool,
    kind: FileType,
    name: &str,
) -> Result<Response, ApiError> {
    let bytes = match kind {
        FileType::Csv => sheet::csv(tables, titled),
        FileType::Xlsx => sheet::xlsx(tables).map_err(|e| ApiError::internal(&e))?,
    };
    let disposition = HeaderValue::from_str(&format!("attachment; filename=\"{name}\""))
        .map_err(|e| ApiError::internal(&e))?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                HeaderValue::from_static(kind.content_type()),
            ),
            (header::CONTENT_DISPOSITION, disposition),
            (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        bytes,
    )
        .into_response())
}

async fn shop_name(db: &PgPool) -> Result<Option<String>, ApiError> {
    Ok(db::settings::shop(db).await?.name)
}

#[utoipa::path(
    get,
    operation_id = "report_month_file",
    path = "/admin/reports/month/file",
    params(
        ("month" = Option<String>, Query, description = "2026-11; this month if left out"),
        ("format" = Option<String>, Query, description = "xlsx (default) or csv")
    ),
    responses(
        (status = 200, description = "The month's books as a file to save", content_type = "application/octet-stream", body = Vec<u8>),
        (status = "4XX", body = ApiError),
        (status = "5XX", body = ApiError)
    ),
    security(("bearer" = []))
)]
pub async fn month_file(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<Response, ApiError> {
    let params = Params::new(query);
    let kind = file_type(&params)?;
    let first = month_asked(&db, &params).await?;
    let made = books(&db, first).await?;
    let tables = month_tables(&made)?;
    let name = sheet::file_name(
        shop_name(&db).await?.as_deref(),
        &format!("report-{}", first.format("%Y-%m")),
        kind,
    );
    download(&tables, true, kind, &name)
}

/// `from` and `to` (Dhaka days, both included); this month so far when left out.
async fn days_asked(db: &PgPool, params: &Params) -> Result<(NaiveDate, NaiveDate), ApiError> {
    let today = db::dashboard::today(db).await?;
    let to = day(params, "to")?.unwrap_or(today);
    let from = match day(params, "from")? {
        Some(from) => from,
        None => to.with_day(1).ok_or_else(too_large)?,
    };
    if from > to {
        return Err(ApiError::invalid(
            "The first day must not be after the last day",
        ));
    }
    if to.signed_duration_since(from).num_days() >= MOST_DAYS {
        return Err(ApiError::invalid(
            "Choose at most a year (366 days) at a time",
        ));
    }
    Ok((from, to))
}

fn too_many(rows: usize) -> Result<(), ApiError> {
    if rows > MOST_ROWS {
        Err(ApiError::invalid(format!(
            "That is {rows} rows, more than {MOST_ROWS} in one file: choose fewer days"
        )))
    } else {
        Ok(())
    }
}

fn counted(rows: i64) -> Result<(), ApiError> {
    too_many(usize::try_from(rows).unwrap_or(usize::MAX))
}

#[utoipa::path(
    get,
    operation_id = "export_download",
    path = "/admin/exports/{list}",
    params(
        ("list" = String, Path, description = "orders, stock, customers, purchases, expenses or history"),
        ("format" = Option<String>, Query, description = "xlsx (default) or csv"),
        ("from" = Option<String>, Query, description = "2026-11-01; the first of this month if left out. Not for stock and customers"),
        ("to" = Option<String>, Query, description = "2026-11-30; today if left out")
    ),
    responses(
        (status = 200, description = "The list as a file to save", content_type = "application/octet-stream", body = Vec<u8>),
        (status = "4XX", body = ApiError),
        (status = "5XX", body = ApiError)
    ),
    security(("bearer" = []))
)]
pub async fn export(
    State(db): State<PgPool>,
    Path(list): Path<String>,
    query: Query<Vec<(String, String)>>,
) -> Result<Response, ApiError> {
    let params = Params::new(query);
    let kind = file_type(&params)?;
    let dated = |from: NaiveDate, to: NaiveDate| {
        format!(
            "{list}-{}-to-{}",
            from.format("%Y-%m-%d"),
            to.format("%Y-%m-%d")
        )
    };
    let (table, rest) = match list.as_str() {
        "orders" => {
            let (from, to) = days_asked(&db, &params).await?;
            counted(db::reports::count_orders(&db, from, to).await?)?;
            (
                orders_table(db::reports::orders(&db, from, to).await?),
                dated(from, to),
            )
        }
        "history" => {
            let (from, to) = days_asked(&db, &params).await?;
            counted(db::reports::count_history(&db, from, to).await?)?;
            (
                history_table(db::reports::history(&db, from, to).await?),
                dated(from, to),
            )
        }
        "purchases" => {
            let (from, to) = days_asked(&db, &params).await?;
            let found = db::reports::purchases(&db, from, to).await?;
            too_many(found.len())?;
            (purchases_table(&found)?, dated(from, to))
        }
        "expenses" => {
            let (from, to) = days_asked(&db, &params).await?;
            let found = db::reports::expenses(&db, from, to).await?;
            too_many(found.len())?;
            (expenses_table(&found), dated(from, to))
        }
        "stock" => {
            let found = db::reports::stock(&db).await?;
            too_many(found.len())?;
            let today = db::dashboard::today(&db).await?;
            (
                stock_table(found),
                format!("stock-{}", today.format("%Y-%m-%d")),
            )
        }
        "customers" => {
            let found = db::reports::customers(&db, &sales_statuses()).await?;
            too_many(found.len())?;
            let today = db::dashboard::today(&db).await?;
            (
                customers_table(found),
                format!("customers-{}", today.format("%Y-%m-%d")),
            )
        }
        _ => return Err(ApiError::not_found("No such list to download")),
    };
    let name = sheet::file_name(shop_name(&db).await?.as_deref(), &rest, kind);
    download(&[table], false, kind, &name)
}

fn orders_table(found: Vec<db::reports::Order>) -> Table {
    Table {
        sheet: "Orders",
        title: "Orders".to_owned(),
        columns: vec![
            ("Order no.", Kind::Count),
            ("Placed (Dhaka time)", Kind::Text),
            ("Status", Kind::Text),
            ("Name", Kind::Text),
            ("Phone", Kind::Text),
            ("E-mail", Kind::Text),
            ("Address", Kind::Text),
            ("Area", Kind::Text),
            ("District", Kind::Text),
            ("Pieces", Kind::Count),
            ("Products", Kind::Text),
            ("Products total", Kind::Money),
            ("Discount", Kind::Money),
            ("Delivery", Kind::Money),
            ("VAT", Kind::Money),
            ("Total", Kind::Money),
            ("Payment", Kind::Text),
            ("Discount code", Kind::Text),
            ("Note", Kind::Text),
        ],
        rows: found
            .into_iter()
            .map(|o| {
                vec![
                    Value::Count(o.number),
                    Value::text(o.placed),
                    Value::text(words(&o.status)),
                    Value::text(o.name),
                    Value::text(o.phone),
                    Value::maybe(o.email),
                    Value::text(o.address),
                    Value::text(o.area),
                    Value::text(o.district),
                    Value::Count(o.pieces),
                    Value::text(o.items),
                    Value::Money(o.subtotal_paisa),
                    Value::Money(o.discount_paisa),
                    Value::Money(o.delivery_paisa),
                    Value::Money(o.tax_paisa),
                    Value::Money(o.total_paisa),
                    Value::text(if o.payment_method == "cod" {
                        "Cash on delivery".to_owned()
                    } else {
                        o.payment_method
                    }),
                    Value::maybe(o.discount_code),
                    Value::text(o.note),
                ]
            })
            .collect(),
    }
}

fn stock_table(found: Vec<db::reports::Stock>) -> Table {
    Table {
        sheet: "Products and stock",
        title: "Products and stock".to_owned(),
        columns: vec![
            ("Product", Kind::Text),
            ("Variant", Kind::Text),
            ("Shown on the website", Kind::Text),
            ("SKU", Kind::Text),
            ("Barcode", Kind::Text),
            ("Categories", Kind::Text),
            ("Price", Kind::Money),
            ("Compare-at price", Kind::Money),
            ("Cost price", Kind::Money),
            ("Stock counted", Kind::Text),
            ("On the shelf", Kind::Count),
            ("Held for orders", Kind::Count),
            ("Free to sell", Kind::Count),
            ("Expiry month", Kind::Text),
        ],
        rows: found
            .into_iter()
            .map(|s| {
                let free = i64::from(s.on_hand).saturating_sub(i64::from(s.reserved));
                vec![
                    Value::text(s.product),
                    Value::maybe(s.variant),
                    Value::text(if s.status == "published" {
                        "Yes"
                    } else {
                        "No (draft)"
                    }),
                    Value::maybe(s.sku),
                    Value::maybe(s.barcode),
                    Value::text(s.categories),
                    Value::Money(s.price_paisa),
                    s.compare_at_paisa.map_or(Value::Nothing, Value::Money),
                    s.cost_paisa.map_or(Value::Nothing, Value::Money),
                    Value::text(if s.stock_tracked { "Yes" } else { "No" }),
                    if s.stock_tracked {
                        Value::Count(i64::from(s.on_hand))
                    } else {
                        Value::Nothing
                    },
                    if s.stock_tracked {
                        Value::Count(i64::from(s.reserved))
                    } else {
                        Value::Nothing
                    },
                    if s.stock_tracked {
                        Value::Count(free)
                    } else {
                        Value::Nothing
                    },
                    Value::maybe(s.expiry),
                ]
            })
            .collect(),
    }
}

fn customers_table(found: Vec<db::reports::Customer>) -> Table {
    Table {
        sheet: "Customers",
        title: "Customers".to_owned(),
        columns: vec![
            ("Phone", Kind::Text),
            ("Name", Kind::Text),
            ("E-mail", Kind::Text),
            ("District", Kind::Text),
            ("Address", Kind::Text),
            ("Orders", Kind::Count),
            ("Orders that counted", Kind::Count),
            ("Bought for", Kind::Money),
            ("First order", Kind::Text),
            ("Last order", Kind::Text),
        ],
        rows: found
            .into_iter()
            .map(|c| {
                vec![
                    Value::text(c.phone),
                    Value::text(c.name),
                    Value::maybe(c.email),
                    Value::text(c.district),
                    Value::text(c.address),
                    Value::Count(c.orders),
                    Value::Count(c.counted_orders),
                    Value::Money(c.sales_paisa),
                    Value::text(c.first_at),
                    Value::text(c.last_at),
                ]
            })
            .collect(),
    }
}

fn history_table(found: Vec<db::reports::HistoryLine>) -> Table {
    Table {
        sheet: "History",
        title: "History".to_owned(),
        columns: vec![
            ("When (Dhaka time)", Kind::Text),
            ("Who", Kind::Text),
            ("Area", Kind::Text),
            ("What", Kind::Text),
            ("Title", Kind::Text),
            ("Detail", Kind::Text),
        ],
        rows: found
            .into_iter()
            .map(|h| {
                vec![
                    Value::text(h.at),
                    Value::text(h.by.unwrap_or_else(|| "The system".to_owned())),
                    Value::text(words(&h.area)),
                    Value::text(h.kind),
                    Value::text(h.title),
                    Value::maybe(h.detail),
                ]
            })
            .collect(),
    }
}
