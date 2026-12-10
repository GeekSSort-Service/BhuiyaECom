//! The till's books (spec/03): returns, credit (dues) and collecting it, closing the day, held sales and the shop
//! rules. Owner and cashier, except where it says owner. Amounts are paisa. Each action is one transaction.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use super::counter::{MOST_PAISA, Shown, line_figures, optional_phone, shown_one, too_large};
use crate::db;
use crate::db::counter::Closing;
use crate::domain::activity::Kind;
use crate::domain::counter::TillLayout;
use crate::domain::counter::{self, Method};
use crate::domain::money::Money;
use crate::domain::phone::Phone;
use crate::domain::purchase;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

#[utoipa::path(
    get,
    operation_id = "counter_find_receipt",
    path = "/admin/counter/returns",
    params(("code" = String, Query, description = "The receipt number: KC-209, kc209, #209 or 209")),
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Finds a counter sale by its receipt number, to take things back. Owner and cashier.
pub async fn find(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let number = counter::receipt_number(params.one("code").unwrap_or_default())
        .ok_or_else(|| ApiError::invalid("That is not a receipt number. It looks like KC-209."))?;
    let id = db::counter::sale_by_number(&db, number)
        .await?
        .ok_or_else(|| ApiError::not_found("No counter sale has that number"))?;
    Ok(Json(shown_one(&db, &settings, id).await?))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(as = CounterReturnLine)]
pub struct BackLine {
    /// A line of the sale.
    item_id: Uuid,
    quantity: i32,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct CounterReturn {
    /// Made by the till for one press of "Confirm return".
    key: Uuid,
    sale_id: Uuid,
    /// 1 to 100 lines, each once.
    items: Vec<BackLine>,
    /// `cash`, `bkash`, `card`, or `due` (taken off what the customer owes).
    refund_by: String,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    note: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterReturned2)]
struct Returned {
    /// False when this key had already been used: nothing new was returned.
    created: bool,
    /// What these pieces were worth: `off_due_paisa` came off what the customer owed, `given_back_paisa` went back as
    /// money by `refund_by`.
    refunded_paisa: i64,
    off_due_paisa: i64,
    given_back_paisa: i64,
    refund_by: String,
    sale: Shown,
}

async fn returned_before(
    db: &PgPool,
    settings: &Settings,
    found: (Uuid, i64, String, i64),
) -> Result<Json<Returned>, ApiError> {
    let (sale, amount, refund_by, off_due) = found;
    Ok(Json(Returned {
        created: false,
        refunded_paisa: amount,
        off_due_paisa: off_due,
        given_back_paisa: amount.saturating_sub(off_due),
        refund_by,
        sale: shown_one(db, settings, sale).await?,
    }))
}

#[utoipa::path(
    post,
    operation_id = "counter_return",
    path = "/admin/counter/returns",
    request_body = CounterReturn,
    responses((status = 200, body = Returned), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Takes pieces of a counter sale back: they go back on the shelf, and what they were paid goes back (spec/03 3.12).
/// Owner and cashier.
pub async fn take_back(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(back): Body<CounterReturn>,
) -> Result<impl IntoResponse, ApiError> {
    if back.items.is_empty() || back.items.len() > 100 {
        return Err(ApiError::invalid("Choose at least one product to return"));
    }
    let mut seen = Vec::with_capacity(back.items.len());
    for line in &back.items {
        if !(1_i32..=999_i32).contains(&line.quantity) {
            return Err(ApiError::invalid("Return 1 to 999 pieces of a line"));
        }
        if seen.contains(&line.item_id) {
            return Err(ApiError::invalid("Each product goes on one line"));
        }
        seen.push(line.item_id);
    }
    let method = Method::parse(&back.refund_by).ok_or_else(|| {
        ApiError::invalid(
            "Give the money back by cash, bKash or card, or take it off what they owe",
        )
    })?;
    let note = back.note.as_deref().filter(|n| !n.is_empty());
    if note.is_some_and(|n| n.chars().count() > 200) {
        return Err(ApiError::invalid(
            "The note is too long (200 letters at most)",
        ));
    }
    if let Some(found) = db::counter::return_by_key(&db, back.key).await? {
        return returned_before(&db, &settings, found).await;
    }

    let mut transaction = db.begin().await?;
    // held: of two returns at once, the second waits and then sees what the first took back
    let sale = db::counter::lock_sale(&mut transaction, back.sale_id)
        .await?
        .ok_or_else(|| ApiError::not_found("That is not a counter sale"))?;
    // the same press, sent again while the first was being saved: its answer, not "already returned"
    if let Some(found) = db::counter::return_by_key(&mut *transaction, back.key).await? {
        transaction.rollback().await?;
        return returned_before(&db, &settings, found).await;
    }
    let lines = db::counter::lines(&mut *transaction, &[sale.id]).await?;

    let mut planned = Vec::with_capacity(back.items.len());
    let mut amount = Money::ZERO;
    let mut pieces = 0_i32;
    for wanted in &back.items {
        let line = lines
            .iter()
            .find(|l| l.id == wanted.item_id)
            .ok_or_else(|| ApiError::invalid("That product is not on this receipt"))?;
        let left = line.quantity.saturating_sub(line.returned);
        if wanted.quantity > left {
            return Err(ApiError::invalid(format!(
                "Only {left} of \"{}\" can still be returned",
                line.title
            )));
        }
        let (_, paid_left, _) = line_figures(line, sale.tax_included)?;
        let tax_left = Money::from_paisa(line.tax_paisa)
            .checked_sub(Money::from_paisa(line.refunded_tax_paisa))
            .map_err(|_| too_large())?;
        let (refund, tax) = counter::line_refund(
            paid_left,
            tax_left,
            u32::try_from(wanted.quantity).map_err(|_| too_large())?,
            u32::try_from(left).map_err(|_| too_large())?,
        )
        .map_err(|_| too_large())?;
        amount = amount.checked_add(refund).map_err(|_| too_large())?;
        pieces = pieces.saturating_add(wanted.quantity);
        planned.push((line, wanted.quantity, refund, tax));
    }

    // what is still owed on the sale comes off first; the rest goes back as money, never more than came in
    let owed = counter::due_left(
        Money::from_paisa(sale.due_paisa),
        Money::from_paisa(sale.collected_paisa),
        Money::from_paisa(sale.returned_due_paisa),
    )
    .map_err(|_| too_large())?;
    let off_due = amount.min(owed);
    let money = amount.checked_sub(off_due).map_err(|_| too_large())?;
    if method == Method::Due && money > Money::ZERO {
        return Err(ApiError::invalid(if owed == Money::ZERO {
            "Nothing is owed on this sale. Give the money back instead.".to_owned()
        } else {
            format!(
                "Only {} is still owed on this sale. Choose cash, bKash or card for the rest ({}).",
                owed.shown(),
                money.shown()
            )
        }));
    }
    let came_in = [
        sale.cash_paisa,
        sale.bkash_paisa,
        sale.card_paisa,
        sale.collected_paisa,
    ]
    .into_iter()
    .try_fold(Money::ZERO, |sum, p| sum.checked_add(Money::from_paisa(p)))
    .map_err(|_| too_large())?;
    let room = came_in
        .checked_sub(Money::from_paisa(sale.refunded_paisa))
        .map_err(|_| too_large())?
        .max(Money::ZERO);
    if money > room {
        // cannot happen while the sums are right: what is left to give back is never more than came in plus owed
        return Err(ApiError::invalid(format!(
            "Only {} was paid on this sale and not given back yet",
            room.shown()
        )));
    }

    let id = Uuid::now_v7();
    if !db::counter::insert_return(
        &mut transaction,
        id,
        back.key,
        sale.id,
        method.as_str(),
        note,
        by.staff.id,
    )
    .await?
    {
        transaction.rollback().await?;
        let found = db::counter::return_by_key(&db, back.key)
            .await?
            .ok_or_else(|| {
                ApiError::internal(&"a return's key was taken but its return was not found")
            })?;
        return returned_before(&db, &settings, found).await;
    }
    planned.sort_by_key(|(line, ..)| line.variant_id);
    for (line, quantity, refund, tax) in planned {
        if !db::counter::mark_returned(&mut transaction, line.id, quantity).await? {
            return Err(ApiError::invalid("Those pieces were already returned"));
        }
        let shelf = line.from_shelf > 0_i32
            && db::stock::take_back(
                &mut transaction,
                line.variant_id,
                quantity,
                sale.id,
                by.staff.id,
            )
            .await?;
        db::counter::insert_return_line(
            &mut transaction,
            &db::counter::ReturnLine {
                return_id: id,
                item: line.id,
                quantity,
                refund_paisa: refund.paisa(),
                tax_paisa: tax.paisa(),
                to_shelf: if shelf { quantity } else { 0 },
            },
        )
        .await?;
    }
    db::counter::set_return_amount(&mut transaction, id, amount.paisa(), off_due.paisa()).await?;
    let how = match (off_due > Money::ZERO, money > Money::ZERO) {
        (true, true) => format!(
            "{} taken off what is owed, {} given back by {}",
            off_due.shown(),
            money.shown(),
            method.label()
        ),
        (true, false) => "taken off what is owed".to_owned(),
        _ => format!("given back by {}", method.label()),
    };
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::SaleReturn,
        &format!("Return on KC-{}", sale.number),
        Some(&format!(
            "{pieces} piece(s) taken back; {} {how}",
            amount.shown()
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Returned {
        created: true,
        refunded_paisa: amount.paisa(),
        off_due_paisa: off_due.paisa(),
        given_back_paisa: money.paisa(),
        refund_by: method.as_str().to_owned(),
        sale: shown_one(&db, &settings, sale.id).await?,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterDueSale)]
struct DueSale {
    sale_id: Uuid,
    number: i64,
    created_at: DateTime<Utc>,
    /// Sold on credit.
    due_paisa: i64,
    /// Still owed.
    left_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterDebtor)]
struct Debtor {
    phone: String,
    name: Option<String>,
    owed_paisa: i64,
    /// Oldest first.
    sales: Vec<DueSale>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterDues)]
struct Dues {
    /// Who owes most first.
    customers: Vec<Debtor>,
    total_paisa: i64,
}

#[utoipa::path(
    get,
    operation_id = "counter_dues",
    path = "/admin/counter/dues",
    responses((status = 200, body = Dues), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Customers who bought on credit and still owe. Owner and cashier.
pub async fn dues(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let mut customers: Vec<Debtor> = Vec::new();
    let mut total = Money::ZERO;
    for credit in db::counter::credits(&db).await? {
        let left = counter::due_left(
            Money::from_paisa(credit.due_paisa),
            Money::from_paisa(credit.collected_paisa),
            Money::from_paisa(credit.returned_due_paisa),
        )
        .map_err(|_| too_large())?;
        if left == Money::ZERO {
            continue;
        }
        total = total.checked_add(left).map_err(|_| too_large())?;
        let sale = DueSale {
            sale_id: credit.sale_id,
            number: credit.number,
            created_at: credit.created_at,
            due_paisa: credit.due_paisa,
            left_paisa: left.paisa(),
        };
        let name = credit.name.filter(|n| !n.is_empty());
        match customers.iter_mut().find(|c| c.phone == credit.phone) {
            Some(debtor) => {
                debtor.owed_paisa = Money::from_paisa(debtor.owed_paisa)
                    .checked_add(left)
                    .map_err(|_| too_large())?
                    .paisa();
                debtor.name = debtor.name.take().or(name);
                debtor.sales.push(sale);
            }
            None => customers.push(Debtor {
                phone: credit.phone,
                name,
                owed_paisa: left.paisa(),
                sales: vec![sale],
            }),
        }
    }
    customers.sort_by(|a, b| {
        b.owed_paisa
            .cmp(&a.owed_paisa)
            .then_with(|| a.phone.cmp(&b.phone))
    });
    Ok(Json(Dues {
        customers,
        total_paisa: total.paisa(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct DueCollection {
    /// Made by the till for one press of Save.
    key: Uuid,
    #[serde(deserialize_with = "extract::trimmed")]
    phone: String,
    /// More than 0, not more than is owed.
    amount_paisa: i64,
    /// `cash`, `bkash` or `card`.
    method: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterDueCollected)]
struct Collected {
    /// False when this key had already been used: nothing new was collected.
    created: bool,
    phone: String,
    collected_paisa: i64,
    method: String,
    still_owed_paisa: i64,
}

async fn owed_by(db: &PgPool, phone: &str) -> Result<Money, ApiError> {
    let mut owed = Money::ZERO;
    for credit in db::counter::credits(db).await? {
        if credit.phone == phone {
            owed = owed
                .checked_add(
                    counter::due_left(
                        Money::from_paisa(credit.due_paisa),
                        Money::from_paisa(credit.collected_paisa),
                        Money::from_paisa(credit.returned_due_paisa),
                    )
                    .map_err(|_| too_large())?,
                )
                .map_err(|_| too_large())?;
        }
    }
    Ok(owed)
}

#[utoipa::path(
    post,
    operation_id = "counter_collect_due",
    path = "/admin/counter/dues",
    request_body = DueCollection,
    responses((status = 200, body = Collected), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Money from a customer who bought on credit: it pays their oldest sales first. Owner and cashier.
pub async fn collect(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(payment): Body<DueCollection>,
) -> Result<impl IntoResponse, ApiError> {
    let phone = Phone::parse(&payment.phone)
        .map_err(|_| ApiError::invalid("Enter a valid mobile number (like 7000 0000)"))?;
    let method = Method::parse(&payment.method)
        .filter(|m| *m != Method::Due)
        .ok_or_else(|| ApiError::invalid("Choose cash, bKash or card"))?;
    if !(1..=MOST_PAISA).contains(&payment.amount_paisa) {
        return Err(ApiError::invalid("Enter the amount"));
    }
    if let Some((phone, amount, method)) = db::counter::due_payment_by_key(&db, payment.key).await?
    {
        let still = owed_by(&db, &phone).await?;
        return Ok(Json(Collected {
            created: false,
            phone,
            collected_paisa: amount,
            method,
            still_owed_paisa: still.paisa(),
        }));
    }

    let mut transaction = db.begin().await?;
    let open = db::counter::credits_of_held(&mut transaction, phone.as_str()).await?;
    // the same press, sent again while the first was being saved: its answer, not "owes nothing"
    if let Some((phone, amount, method)) =
        db::counter::due_payment_by_key(&mut *transaction, payment.key).await?
    {
        transaction.rollback().await?;
        let still = owed_by(&db, &phone).await?;
        return Ok(Json(Collected {
            created: false,
            phone,
            collected_paisa: amount,
            method,
            still_owed_paisa: still.paisa(),
        }));
    }
    let mut lefts = Vec::with_capacity(open.len());
    let mut owed = Money::ZERO;
    for credit in &open {
        let left = counter::due_left(
            Money::from_paisa(credit.due_paisa),
            Money::from_paisa(credit.collected_paisa),
            Money::from_paisa(credit.returned_due_paisa),
        )
        .map_err(|_| too_large())?;
        owed = owed.checked_add(left).map_err(|_| too_large())?;
        lefts.push(left);
    }
    if owed == Money::ZERO {
        return Err(ApiError::not_found("This number does not owe anything"));
    }
    let amount = Money::from_paisa(payment.amount_paisa);
    let shares = purchase::allocate(amount, &lefts)
        .ok_or_else(|| ApiError::invalid(format!("This customer only owes {}", owed.shown())))?;
    let id = Uuid::now_v7();
    if !db::counter::insert_due_payment(
        &mut transaction,
        id,
        payment.key,
        phone.as_str(),
        amount.paisa(),
        method.as_str(),
        by.staff.id,
    )
    .await?
    {
        transaction.rollback().await?;
        let (phone, amount, method) = db::counter::due_payment_by_key(&db, payment.key)
            .await?
            .ok_or_else(|| {
                ApiError::internal(&"a collection's key was taken but it was not found")
            })?;
        let still = owed_by(&db, &phone).await?;
        return Ok(Json(Collected {
            created: false,
            phone,
            collected_paisa: amount,
            method,
            still_owed_paisa: still.paisa(),
        }));
    }
    for (credit, share) in open.iter().zip(shares) {
        if share > Money::ZERO {
            db::counter::insert_due_part(&mut transaction, id, credit.sale_id, share.paisa())
                .await?;
        }
    }
    let still = owed.checked_sub(amount).map_err(|_| too_large())?;
    let name = open
        .iter()
        .find_map(|c| c.name.clone().filter(|n| !n.is_empty()))
        .unwrap_or_else(|| "Customer".to_owned());
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::DueCollect,
        &format!("{name} {}", phone.as_str()),
        Some(&format!(
            "Paid {} by {}; still owes {}",
            amount.shown(),
            method.label(),
            still.shown()
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Collected {
        created: true,
        phone: phone.as_str().to_owned(),
        collected_paisa: amount.paisa(),
        method: method.as_str().to_owned(),
        still_owed_paisa: still.paisa(),
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterClosing)]
struct ClosingShown {
    id: Uuid,
    /// The Dhaka day it was closed on.
    day: NaiveDate,
    opening_paisa: i64,
    sales: i32,
    cash_sales_paisa: i64,
    cash_collected_paisa: i64,
    cash_refunds_paisa: i64,
    expected_paisa: i64,
    counted_paisa: i64,
    /// Counted less expected: below 0 is short.
    difference_paisa: i64,
    /// Left in the drawer for the next day.
    carried_paisa: i64,
    note: Option<String>,
    closed_by: String,
    created_at: DateTime<Utc>,
}

impl From<Closing> for ClosingShown {
    fn from(c: Closing) -> Self {
        ClosingShown {
            id: c.id,
            day: c.day,
            opening_paisa: c.opening_paisa,
            sales: c.sales,
            cash_sales_paisa: c.cash_sales_paisa,
            cash_collected_paisa: c.cash_collected_paisa,
            cash_refunds_paisa: c.cash_refunds_paisa,
            expected_paisa: c.expected_paisa,
            counted_paisa: c.counted_paisa,
            difference_paisa: c.difference_paisa,
            carried_paisa: c.carried_paisa,
            note: c.note,
            closed_by: c.closed_by,
            created_at: c.created_at,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterDrawer)]
struct DrawerShown {
    /// When the last closing was made; `None`: never.
    last_closed_at: Option<DateTime<Utc>>,
    /// Left in the drawer last time.
    opening_paisa: i64,
    /// Sales with a cash part not counted yet.
    sales: i64,
    cash_sales_paisa: i64,
    /// Cash from customers who owed.
    cash_collected_paisa: i64,
    cash_refunds_paisa: i64,
    /// Whole taka.
    expected_paisa: i64,
    /// The 14 newest closings.
    history: Vec<ClosingShown>,
    /// Whether an SMS provider is connected. Without one the day-closed SMS is recorded as not connected.
    sms_connected: bool,
    /// Where the day-closed message goes, when set.
    owner_phone: Option<String>,
}

#[utoipa::path(
    get,
    operation_id = "counter_drawer",
    path = "/admin/counter/closing",
    responses((status = 200, body = DrawerShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// What should be in the drawer now, and the last closings. Owner and cashier.
pub async fn drawer(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let now = db::counter::drawer(&db).await?;
    let expected = counter::drawer(
        Money::from_paisa(now.opening_paisa),
        Money::from_paisa(now.cash_sales_paisa),
        Money::from_paisa(now.cash_collected_paisa),
        Money::from_paisa(now.cash_refunds_paisa),
    )
    .map_err(|_| too_large())?;
    let rules = db::counter::rules(&db).await?;
    Ok(Json(DrawerShown {
        last_closed_at: now.since,
        opening_paisa: now.opening_paisa,
        sales: now.sales,
        cash_sales_paisa: now.cash_sales_paisa,
        cash_collected_paisa: now.cash_collected_paisa,
        cash_refunds_paisa: now.cash_refunds_paisa,
        expected_paisa: expected.paisa(),
        history: db::counter::closings(&db, 14)
            .await?
            .into_iter()
            .map(ClosingShown::from)
            .collect(),
        sms_connected: false,
        owner_phone: rules.owner_phone,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct CloseDay {
    /// Made by the till for one press of "Close the day".
    key: Uuid,
    /// Whole taka, 0 or more.
    counted_paisa: i64,
    /// Left in the drawer for tomorrow: whole taka; more than was counted counts as all of it.
    carried_paisa: i64,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    note: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterClosed)]
struct Closed {
    /// False when this key had already been used: nothing new was closed.
    created: bool,
    closing: ClosingShown,
}

fn whole_taka(paisa: i64) -> bool {
    (0..=MOST_PAISA.saturating_mul(10)).contains(&paisa) && paisa.checked_rem(100) == Some(0)
}

fn closing_note(note: Option<&str>) -> Result<Option<&str>, ApiError> {
    let note = note.filter(|n| !n.is_empty());
    if note.is_some_and(|n| n.chars().count() > 200) {
        return Err(ApiError::invalid(
            "The note is too long (200 letters at most)",
        ));
    }
    Ok(note)
}

fn matched(difference: Money) -> String {
    if difference == Money::ZERO {
        "matched".to_owned()
    } else if difference.is_negative() {
        let short = Money::ZERO.checked_sub(difference).unwrap_or(Money::ZERO);
        format!("{} short", short.shown())
    } else {
        format!("{} over", difference.shown())
    }
}

#[utoipa::path(
    post,
    operation_id = "counter_close_day",
    path = "/admin/counter/closing",
    request_body = CloseDay,
    responses((status = 200, body = Closed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Closes the day: the cash counted against what should be there. Every cash sale, collection and refund not yet
/// counted becomes this closing's, so nothing is counted twice or left out (spec/03 R-C4). Owner and cashier.
pub async fn close(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(close): Body<CloseDay>,
) -> Result<impl IntoResponse, ApiError> {
    if !whole_taka(close.counted_paisa) || !whole_taka(close.carried_paisa) {
        return Err(ApiError::invalid("Use whole taka"));
    }
    let note = closing_note(close.note.as_deref())?;
    let carried = close.carried_paisa.min(close.counted_paisa);
    // for the owner's message; read before the transaction
    let since = db::counter::this_morning(&db).await?;
    let today = db::counter::day(&db, since).await?;

    let mut transaction = db.begin().await?;
    db::counter::lock_closings(&mut transaction).await?;
    if let Some(earlier) = db::counter::closing_by_key(&mut *transaction, close.key).await? {
        transaction.rollback().await?;
        return Ok(Json(Closed {
            created: false,
            closing: earlier.into(),
        }));
    }
    let opening = db::counter::drawer(&mut *transaction).await?.opening_paisa;
    let id = Uuid::now_v7();
    let (sales, cash, collected, refunds) = db::counter::claim(&mut transaction, id).await?;
    let expected = counter::drawer(
        Money::from_paisa(opening),
        Money::from_paisa(cash),
        Money::from_paisa(collected),
        Money::from_paisa(refunds),
    )
    .map_err(|_| too_large())?;
    db::counter::insert_closing(
        &mut transaction,
        &db::counter::NewClosing {
            id,
            key: close.key,
            opening_paisa: opening,
            sales: i32::try_from(sales).map_err(|_| too_large())?,
            cash_sales_paisa: cash,
            cash_collected_paisa: collected,
            cash_refunds_paisa: refunds,
            expected_paisa: expected.paisa(),
            counted_paisa: close.counted_paisa,
            carried_paisa: carried,
            note,
            staff: by.staff.id,
        },
    )
    .await?;
    let counted = Money::from_paisa(close.counted_paisa);
    let difference = counted.checked_sub(expected).map_err(|_| too_large())?;
    let result = matched(difference);
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ClosingAdd,
        "Day closed",
        Some(&format!(
            "Counted {}, expected {}: {result}",
            counted.shown(),
            expected.shown()
        )),
    )
    .await?;
    // The owner's SMS is only written down here (CLAUDE.md rule 6: no network call in here); the outbox worker sends
    // it, or records it as "not connected" while there is no SMS provider.
    if let Some(phone) = db::counter::rules(&mut *transaction).await?.owner_phone {
        let sold = [
            today.cash_paisa,
            today.bkash_paisa,
            today.card_paisa,
            today.due_paisa,
        ]
        .into_iter()
        .try_fold(Money::ZERO, |sum, p| sum.checked_add(Money::from_paisa(p)))
        .map_err(|_| too_large())?;
        let text = format!(
            "Day closed. Counter: {} sale(s), {}. Cash counted {}, expected {}: {result}.",
            today.count,
            sold.shown(),
            counted.shown(),
            expected.shown()
        );
        db::counter::outbox(
            &mut transaction,
            "sms_day_closed",
            serde_json::json!({ "to": phone, "text": text, "tag": "day-closed" }),
        )
        .await?;
    }
    let saved = db::counter::closing(&mut *transaction, id)
        .await?
        .ok_or_else(|| ApiError::internal(&"a closing just written was not found"))?;
    transaction.commit().await?;
    Ok(Json(Closed {
        created: true,
        closing: saved.into(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ClosingFix {
    counted_paisa: i64,
    carried_paisa: i64,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    note: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterClosingOne)]
struct ClosingOne {
    closing: ClosingShown,
}

#[utoipa::path(
    post,
    operation_id = "counter_correct_closing",
    path = "/admin/counter/closing/{id}",
    params(("id" = Uuid, Path)),
    request_body = ClosingFix,
    responses((status = 200, body = ClosingOne), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Corrects the most recent closing: what was counted and left. What was expected stays. The owner's.
pub async fn correct(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(fix): Body<ClosingFix>,
) -> Result<impl IntoResponse, ApiError> {
    if !whole_taka(fix.counted_paisa) || !whole_taka(fix.carried_paisa) {
        return Err(ApiError::invalid("Use whole taka"));
    }
    let note = closing_note(fix.note.as_deref())?;
    let carried = fix.carried_paisa.min(fix.counted_paisa);
    let mut transaction = db.begin().await?;
    db::counter::lock_closings(&mut transaction).await?;
    let before = db::counter::closing(&mut *transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That closing is not there"))?;
    let newest = db::counter::closings(&mut *transaction, 1).await?;
    if newest.first().map(|c| c.id) != Some(id) {
        return Err(ApiError::invalid(
            "Only the most recent closing can be corrected",
        ));
    }
    db::counter::correct_closing(&mut transaction, id, fix.counted_paisa, carried, note).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::ClosingEdit,
        "Cash closing corrected",
        Some(&format!(
            "Counted {} → {}; left in the drawer {} → {}",
            Money::from_paisa(before.counted_paisa).shown(),
            Money::from_paisa(fix.counted_paisa).shown(),
            Money::from_paisa(before.carried_paisa).shown(),
            Money::from_paisa(carried).shown()
        )),
    )
    .await?;
    let saved = db::counter::closing(&mut *transaction, id)
        .await?
        .ok_or_else(|| ApiError::internal(&"a closing just corrected was not found"))?;
    transaction.commit().await?;
    Ok(Json(ClosingOne {
        closing: saved.into(),
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterHeld)]
struct HeldShown {
    id: Uuid,
    /// As the till sent them.
    lines: Vec<HeldLine>,
    /// What it comes to at today's prices, less its line discounts; `None` when a product is gone or a discount
    /// is now more than its line.
    total_paisa: Option<i64>,
    phone: String,
    discount: String,
    created_by: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterHeldList)]
struct HeldList {
    /// Oldest first, at most 100.
    held: Vec<HeldShown>,
}

#[utoipa::path(
    get,
    operation_id = "counter_held",
    path = "/admin/counter/held",
    responses((status = 200, body = HeldList), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Sales put on hold, on every till. Owner and cashier.
pub async fn held(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let held = db::counter::held(&db).await?;
    let parsed: Vec<Vec<HeldLine>> = held
        .iter()
        // written by `hold` below; a row that does not read is shown empty rather than failing the list
        .map(|h| serde_json::from_value(h.lines.clone()).unwrap_or_default())
        .collect();
    let mut variants: Vec<Uuid> = parsed.iter().flatten().map(|l| l.variant_id).collect();
    variants.sort_unstable();
    variants.dedup();
    let items = db::counter::items(&db, &variants).await?;
    let tax = db::settings::tax(&db).await?;
    let total = |lines: &[HeldLine]| -> Option<i64> {
        let money = lines
            .iter()
            .map(|line| {
                let item = items.iter().find(|i| i.variant_id == line.variant_id)?;
                let own = item.product_tax_bp.and_then(|r| u32::try_from(r).ok());
                Some(counter::SaleLine {
                    unit_price: Money::from_paisa(item.price_paisa),
                    quantity: u32::try_from(line.quantity).ok()?,
                    tax_rate: crate::domain::tax::rate_for(tax.on, tax.rate_bp, own),
                    off: Money::from_paisa(line.off_paisa),
                })
            })
            .collect::<Option<Vec<_>>>()?;
        counter::price(&money, Money::ZERO, tax.included)
            .ok()
            .map(|priced| priced.total.paisa())
    };
    Ok(Json(HeldList {
        held: held
            .into_iter()
            .zip(parsed)
            .map(|(h, lines)| HeldShown {
                id: h.id,
                total_paisa: total(&lines),
                lines,
                phone: h.phone,
                discount: h.discount,
                created_by: h.created_by,
                created_at: h.created_at,
            })
            .collect(),
    }))
}

#[derive(Deserialize, Serialize, utoipa::ToSchema)]
#[schema(as = CounterHeldLine)]
pub struct HeldLine {
    variant_id: Uuid,
    quantity: i32,
    /// Off this line, whole taka in paisa.
    #[serde(default)]
    off_paisa: i64,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct Hold {
    /// 1 to 100 lines.
    lines: Vec<HeldLine>,
    #[serde(default)]
    phone: String,
    /// As typed, whole taka.
    #[serde(default)]
    discount: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterHeldId)]
struct HeldId {
    id: Uuid,
}

#[utoipa::path(
    post,
    operation_id = "counter_hold",
    path = "/admin/counter/held",
    request_body = Hold,
    responses((status = 200, body = HeldId), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Puts a sale on hold. Nothing is taken off the shelf and no price is kept: it is priced again when sold.
pub async fn hold(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(hold): Body<Hold>,
) -> Result<impl IntoResponse, ApiError> {
    if hold.lines.is_empty()
        || hold.lines.len() > 100
        || hold
            .lines
            .iter()
            .any(|l| !(1_i32..=999_i32).contains(&l.quantity))
    {
        return Err(ApiError::invalid(
            "A held sale has 1 to 100 lines of 1 to 999 pieces",
        ));
    }
    if hold.phone.chars().count() > 20 || hold.discount.chars().count() > 10 {
        return Err(ApiError::invalid("The phone or discount is too long"));
    }
    if hold.lines.iter().any(|l| l.off_paisa != 0) {
        let wanted: Vec<Uuid> = hold.lines.iter().map(|l| l.variant_id).collect();
        let items = db::counter::items(&db, &wanted).await?;
        for line in &hold.lines {
            let whole = items
                .iter()
                .find(|i| i.variant_id == line.variant_id)
                .and_then(|i| i.price_paisa.checked_mul(i64::from(line.quantity)))
                .unwrap_or(0);
            if line.off_paisa < 0 || line.off_paisa.rem_euclid(100) != 0 || line.off_paisa > whole {
                return Err(ApiError::invalid(
                    "A line's discount is whole taka and not more than the line",
                ));
            }
        }
    }
    let lines = serde_json::to_value(&hold.lines).map_err(|e| ApiError::internal(&e))?;
    let id = Uuid::now_v7();
    db::counter::hold(
        &db,
        id,
        lines,
        hold.phone.trim(),
        hold.discount.trim(),
        by.staff.id,
    )
    .await?;
    Ok(Json(HeldId { id }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CounterUnheld)]
struct Unheld {
    id: Uuid,
    deleted: bool,
}

#[utoipa::path(
    delete,
    operation_id = "counter_unhold",
    path = "/admin/counter/held/{id}",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = Unheld), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Takes a held sale off the list (taken back, or thrown away). One already gone is no error.
pub async fn unhold(
    State(db): State<PgPool>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    db::counter::unhold(&db, id).await?;
    Ok(Json(Unheld { id, deleted: true }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ShopRules)]
struct RulesShown {
    /// The most a cashier may take off a sale, in percent; `None`: no limit.
    cashier_discount_max: Option<u32>,
    /// Where the day-closed message goes; `None`: no message.
    owner_phone: Option<String>,
    /// Whether an SMS provider is connected.
    sms_connected: bool,
    /// The till's screen: `tiles`, `list` or `one_screen`.
    till_layout: &'static str,
}

fn rules_shown(rules: db::counter::Rules) -> RulesShown {
    RulesShown {
        cashier_discount_max: rules.cashier_discount_max,
        owner_phone: rules.owner_phone,
        sms_connected: false,
        till_layout: rules.till_layout.as_str(),
    }
}

#[utoipa::path(
    get,
    operation_id = "shop_rules_read",
    path = "/admin/shop-rules",
    responses((status = 200, body = RulesShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The shop rules for the till. The owner's.
pub async fn rules(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(rules_shown(db::counter::rules(&db).await?)))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct RulesChange {
    /// 0 to 100; `null`: no limit.
    #[serde(default)]
    cashier_discount_max: Option<u32>,
    /// Empty or `null`: no day-closed message.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    owner_phone: Option<String>,
    /// `tiles`, `list` or `one_screen`; left out: the screen stays as it is.
    #[serde(default)]
    till_layout: Option<String>,
}

#[utoipa::path(
    post,
    operation_id = "shop_rules_change",
    path = "/admin/shop-rules",
    request_body = RulesChange,
    responses((status = 200, body = RulesShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Saves the shop rules. The owner's.
pub async fn change_rules(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<RulesChange>,
) -> Result<impl IntoResponse, ApiError> {
    if change.cashier_discount_max.is_some_and(|p| p > 100) {
        return Err(
            ApiError::invalid("The cashier's limit is 0 to 100 percent").at("cashier_discount_max")
        );
    }
    let phone =
        optional_phone(change.owner_phone.as_deref()).map_err(|error| error.at("owner_phone"))?;
    let layout = change
        .till_layout
        .as_deref()
        .map(|text| {
            TillLayout::parse(text).ok_or_else(|| {
                ApiError::invalid("The till screen is tiles, list or one_screen").at("till_layout")
            })
        })
        .transpose()?;
    let mut transaction = db.begin().await?;
    let before = db::counter::lock_rules(&mut transaction).await?;
    let wanted = db::counter::Rules {
        cashier_discount_max: change.cashier_discount_max,
        owner_phone: phone.map(|p| p.as_str().to_owned()),
        till_layout: layout.unwrap_or(before.till_layout),
    };
    if before != wanted {
        db::counter::save_rules(&mut transaction, &wanted, by.staff.id).await?;
        let limit = wanted
            .cashier_discount_max
            .map_or("no limit".to_owned(), |p| format!("{p}%"));
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::RulesChange,
            "Shop rules changed",
            Some(&format!(
                "Cashier discount limit {limit}; day-closed message to {}; till screen {}",
                wanted.owner_phone.as_deref().unwrap_or("nobody"),
                wanted.till_layout.as_str()
            )),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(Json(rules_shown(wanted)))
}
