//! Buying stock: what arrived from whom, what is still owed, paying it, and what to buy next (spec/04 4.5, 4.6).
//! The owner's. Amounts are paisa. One purchase is one transaction: the record, every line's stock and cost, History.

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::purchases::{self, Item, Purchase};
use crate::domain::activity::Kind;
use crate::domain::inventory::is_month;
use crate::domain::money::Money;
use crate::domain::purchase;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

/// Ten million taka: the most for one piece, a price or a payment.
const MOST_PAISA: i64 = 1_000_000_000;
const MOST_PIECES: i32 = 100_000;
const MOST_LINES: usize = 200;

fn too_large() -> ApiError {
    ApiError::internal(&"the purchase figures are too large")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PurchaseItem)]
struct ShownItem {
    variant_id: Uuid,
    title: String,
    quantity: i32,
    /// One piece.
    cost_paisa: i64,
    /// The month printed on the packs, `2027-03`.
    expiry: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Purchase)]
struct Shown {
    id: Uuid,
    supplier: String,
    bought_on: NaiveDate,
    invoice_no: Option<String>,
    note: Option<String>,
    /// Whole taka.
    total_paisa: i64,
    paid_paisa: i64,
    /// The supplier's VAT, inside the total.
    tax_paisa: i64,
    items: Vec<ShownItem>,
}

fn shown(purchase: Purchase, items: &[Item]) -> Shown {
    Shown {
        items: items
            .iter()
            .filter(|item| item.purchase_id == purchase.id)
            .map(|item| ShownItem {
                variant_id: item.variant_id,
                title: item.title.clone(),
                quantity: item.quantity,
                cost_paisa: item.cost_paisa,
                expiry: item.expiry.clone(),
            })
            .collect(),
        id: purchase.id,
        supplier: purchase.supplier,
        bought_on: purchase.bought_on,
        invoice_no: purchase.invoice_no,
        note: purchase.note,
        total_paisa: purchase.total_paisa,
        paid_paisa: purchase.paid_paisa,
        tax_paisa: purchase.tax_paisa,
    }
}

async fn one(db: &PgPool, purchase: Purchase) -> Result<Shown, ApiError> {
    let items = purchases::items(db, &[purchase.id]).await?;
    Ok(shown(purchase, &items))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupplierDue)]
struct Due {
    supplier: String,
    due_paisa: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PurchaseMonth)]
struct Month {
    /// `2026-11`
    month: String,
    /// Newest first.
    purchases: Vec<Shown>,
    /// What this month's purchases came to.
    total_paisa: i64,
    /// Still owed to every supplier, from any month.
    owed_paisa: i64,
    /// Who is owed what, by name.
    dues: Vec<Due>,
    /// Every supplier bought from, for the name box.
    suppliers: Vec<String>,
}

#[utoipa::path(
    get,
    operation_id = "purchases_month",
    path = "/admin/purchases",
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
        None => db::dashboard::today(&db)
            .await?
            .with_day(1)
            .ok_or_else(too_large)?,
    };
    let found = purchases::month(&db, first).await?;
    let ids: Vec<Uuid> = found.iter().map(|p| p.id).collect();
    let items = purchases::items(&db, &ids).await?;
    let mut total = Money::ZERO;
    for purchase in &found {
        total = total
            .checked_add(Money::from_paisa(purchase.total_paisa))
            .map_err(|_| too_large())?;
    }
    let dues = purchases::dues(&db).await?;
    let mut owed = Money::ZERO;
    for (_, due) in &dues {
        owed = owed
            .checked_add(Money::from_paisa(*due))
            .map_err(|_| too_large())?;
    }
    Ok(Json(Month {
        month: first.format("%Y-%m").to_string(),
        purchases: found.into_iter().map(|p| shown(p, &items)).collect(),
        total_paisa: total.paisa(),
        owed_paisa: owed.paisa(),
        dues: dues
            .into_iter()
            .map(|(supplier, due_paisa)| Due {
                supplier,
                due_paisa,
            })
            .collect(),
        suppliers: purchases::suppliers(&db).await?,
    }))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(as = NewPurchaseItem)]
pub struct NewItem {
    variant_id: Uuid,
    /// 1 to 100,000 pieces.
    quantity: i32,
    /// One piece, 0 or more.
    cost_paisa: i64,
    /// A new selling price, when it changes with this delivery.
    #[serde(default)]
    price_paisa: Option<i64>,
    /// The month printed on the packs, `2027-03`. Taken only when the shelf was empty.
    #[serde(default)]
    expiry: Option<String>,
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewPurchase {
    #[serde(deserialize_with = "extract::trimmed")]
    supplier: String,
    /// The day the goods arrived; not in the future.
    #[schema(value_type = String, format = Date)]
    bought_on: String,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    invoice_no: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    note: Option<String>,
    /// 1 to 200 lines.
    items: Vec<NewItem>,
    /// Paid at delivery, whole taka; not more than the total.
    #[serde(default)]
    paid_paisa: i64,
    /// The supplier's VAT inside the total; more than the total counts as the total.
    #[serde(default)]
    tax_paisa: Option<i64>,
    /// Made by the screen for one press of Save.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PurchaseAdded)]
struct Added {
    /// False when this key had already been used: nothing new was saved.
    created: bool,
    purchase: Shown,
}

/// The day, checked: a real date, not in the future.
async fn day(db: &PgPool, text: &str) -> Result<NaiveDate, ApiError> {
    let day = NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .map_err(|_| ApiError::invalid("Choose the day the goods arrived").at("bought_on"))?;
    if day > db::dashboard::today(db).await? {
        return Err(ApiError::invalid("The day cannot be in the future").at("bought_on"));
    }
    Ok(day)
}

fn supplier_name(name: &str) -> Result<(), ApiError> {
    if (1..=120).contains(&name.chars().count()) {
        Ok(())
    } else {
        Err(ApiError::invalid("Type the supplier's name (up to 120 letters)").at("supplier"))
    }
}

fn papers_text<'a>(
    text: Option<&'a str>,
    longest: usize,
    (field, words): (&'static str, &'static str),
) -> Result<Option<&'a str>, ApiError> {
    let text = text.filter(|t| !t.is_empty());
    if text.is_some_and(|t| t.chars().count() > longest) {
        return Err(ApiError::invalid(words).at(field));
    }
    Ok(text)
}

#[utoipa::path(
    post,
    operation_id = "purchases_add",
    path = "/admin/purchases",
    request_body = NewPurchase,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewPurchase>,
) -> Result<impl IntoResponse, ApiError> {
    supplier_name(&new.supplier)?;
    let bought_on = day(&db, &new.bought_on).await?;
    let invoice_no = papers_text(
        new.invoice_no.as_deref(),
        60,
        ("invoice_no", "The invoice number is too long"),
    )?;
    let note = papers_text(new.note.as_deref(), 200, ("note", "The note is too long"))?;
    if new.items.is_empty() || new.items.len() > MOST_LINES {
        return Err(ApiError::invalid("Add the goods that arrived (1 to 200 lines)").at("items"));
    }
    for (row, item) in new.items.iter().enumerate() {
        let at = |name: &str| format!("items[{row}].{name}");
        if !(1_i32..=MOST_PIECES).contains(&item.quantity) {
            return Err(ApiError::invalid("Each line is 1 to 100,000 pieces").at(at("quantity")));
        }
        if !(0..=MOST_PAISA).contains(&item.cost_paisa) {
            return Err(ApiError::invalid("A cost is 0 or more").at(at("cost_paisa")));
        }
        if item
            .price_paisa
            .is_some_and(|p| !(1..=MOST_PAISA).contains(&p))
        {
            return Err(ApiError::invalid("A selling price is more than 0").at(at("price_paisa")));
        }
        if item.expiry.as_deref().is_some_and(|m| !is_month(m)) {
            return Err(ApiError::invalid("An expiry is a month, like 2027-03").at(at("expiry")));
        }
    }
    if !(0..=MOST_PAISA.saturating_mul(100)).contains(&new.paid_paisa)
        || new.paid_paisa.checked_rem(100) != Some(0)
    {
        return Err(ApiError::invalid("Type what was paid in whole taka").at("paid_paisa"));
    }
    if new.tax_paisa.is_some_and(|t| t < 0) {
        return Err(ApiError::invalid("The VAT is 0 or more").at("tax_paisa"));
    }

    // every product must still be there
    let wanted: Vec<Uuid> = new.items.iter().map(|i| i.variant_id).collect();
    let titles = purchases::titles(&db, &wanted).await?;
    let mut lines = Vec::with_capacity(new.items.len());
    for item in &new.items {
        let Some((_, title)) = titles.iter().find(|(id, _)| *id == item.variant_id) else {
            return Err(ApiError::not_found(
                "Some of these products are no longer in the shop",
            ));
        };
        lines.push(title.clone());
    }

    let costs: Vec<(i32, Money)> = new
        .items
        .iter()
        .map(|i| (i.quantity, Money::from_paisa(i.cost_paisa)))
        .collect();
    let total = purchase::total(&costs).map_err(|_| too_large())?;
    if new.paid_paisa > total.paisa() {
        return Err(ApiError::invalid(format!(
            "The amount paid is more than the purchase total ({})",
            total.shown()
        ))
        .at("paid_paisa"));
    }
    let tax = new.tax_paisa.unwrap_or(0).min(total.paisa());

    let id = Uuid::now_v7();
    let mut transaction = db.begin().await?;
    let made = purchases::insert(
        &mut transaction,
        &purchases::New {
            id,
            key: new.key,
            supplier: &new.supplier,
            bought_on,
            invoice_no,
            note,
            total_paisa: total.paisa(),
            paid_paisa: new.paid_paisa,
            tax_paisa: tax,
            staff: by.staff.id,
        },
    )
    .await?;
    if !made {
        transaction.rollback().await?;
        let earlier = purchases::by_key(&db, new.key)
            .await?
            .ok_or_else(|| ApiError::not_found("That purchase was deleted"))?;
        return Ok(Json(Added {
            created: false,
            purchase: one(&db, earlier).await?,
        }));
    }

    // line by line, in order: two lines of one product build on each other
    let mut pieces: i64 = 0;
    for ((item, title), position) in new.items.iter().zip(lines).zip(0_i32..) {
        // the shelf is locked first: saving the line also touches the product, and two deliveries that each held
        // that while waiting for the other's lock would stop each other
        let shelf = db::stock::receive(
            &mut transaction,
            item.variant_id,
            item.quantity,
            by.staff.id,
        )
        .await?
        .ok_or_else(|| ApiError::not_found("Some of these products are no longer in the shop"))?;
        purchases::insert_item(
            &mut transaction,
            id,
            &Item {
                purchase_id: id,
                variant_id: item.variant_id,
                title,
                quantity: item.quantity,
                cost_paisa: item.cost_paisa,
                expiry: item.expiry.clone(),
            },
            position,
        )
        .await?;
        let cost = purchase::average_cost(
            shelf.before,
            shelf.cost_paisa.map(Money::from_paisa),
            item.quantity,
            Money::from_paisa(item.cost_paisa),
        )
        .map_err(|_| too_large())?;
        purchases::set_cost(
            &mut transaction,
            item.variant_id,
            cost.paisa(),
            item.price_paisa,
        )
        .await?;
        if let Some(month) = item.expiry.as_deref().filter(|_| shelf.before <= 0_i32) {
            purchases::set_expiry(&mut transaction, shelf.product, month).await?;
        }
        pieces = pieces.saturating_add(i64::from(item.quantity));
    }
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::PurchaseAdd,
        &format!("Purchase from {}", new.supplier),
        Some(&format!("{pieces} pieces, {}", total.shown())),
    )
    .await?;
    transaction.commit().await?;

    let saved = purchases::by_key(&db, new.key)
        .await?
        .ok_or_else(|| ApiError::internal(&"a saved purchase was not found"))?;
    Ok(Json(Added {
        created: true,
        purchase: one(&db, saved).await?,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct PurchaseChange {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    supplier: Option<String>,
    #[serde(default)]
    #[schema(value_type = Option<String>, format = Date)]
    bought_on: Option<String>,
    /// Empty takes it away.
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    invoice_no: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    note: Option<Option<String>>,
    #[serde(default)]
    tax_paisa: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PurchaseOne)]
struct OneShown {
    purchase: Shown,
}

#[utoipa::path(
    post,
    operation_id = "purchases_change",
    path = "/admin/purchases/{id}",
    params(("id" = Uuid, Path)),
    request_body = PurchaseChange,
    responses((status = 200, body = OneShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Corrects the papers (supplier, day, invoice number, note, VAT). The goods and the money are not changed here.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(change): Body<PurchaseChange>,
) -> Result<impl IntoResponse, ApiError> {
    if let Some(name) = &change.supplier {
        supplier_name(name)?;
    }
    let bought_on = match &change.bought_on {
        Some(text) => Some(day(&db, text).await?),
        None => None,
    };
    if change.tax_paisa.is_some_and(|t| t < 0) {
        return Err(ApiError::invalid("The VAT is 0 or more").at("tax_paisa"));
    }
    let mut transaction = db.begin().await?;
    let now = purchases::lock(&mut transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That purchase is not there"))?;
    let invoice_no = match &change.invoice_no {
        Some(text) => papers_text(
            text.as_deref(),
            60,
            ("invoice_no", "The invoice number is too long"),
        )?,
        None => now.invoice_no.as_deref(),
    };
    let note = match &change.note {
        Some(text) => papers_text(text.as_deref(), 200, ("note", "The note is too long"))?,
        None => now.note.as_deref(),
    };
    let supplier = change.supplier.as_deref().unwrap_or(&now.supplier);
    let changed = purchases::change(
        &mut transaction,
        id,
        &purchases::Papers {
            supplier,
            bought_on: bought_on.unwrap_or(now.bought_on),
            invoice_no,
            note,
            tax_paisa: change
                .tax_paisa
                .unwrap_or(now.tax_paisa)
                .min(now.total_paisa),
        },
    )
    .await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::PurchaseChange,
        &format!("Purchase from {} corrected", changed.supplier),
        Some(&format!("of {}", changed.bought_on)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(OneShown {
        purchase: one(&db, changed).await?,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PurchaseRemoved)]
struct Removed {
    /// Free pieces taken back off the shelf.
    pieces_taken: i64,
    /// Pieces that stay because orders hold them.
    pieces_held: i64,
    /// Products no longer counted: nothing was taken for them.
    not_counted: Vec<String>,
}

#[utoipa::path(
    delete,
    operation_id = "purchases_remove",
    path = "/admin/purchases/{id}",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = Removed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Deletes a purchase typed by mistake: its free pieces come off the shelf. Cost prices stay as they are.
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    let mut transaction = db.begin().await?;
    let found = purchases::lock(&mut transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That purchase is not there (deleted already?)"))?;
    let items = purchases::items(&mut *transaction, &[id]).await?;
    let mut removed = Removed {
        pieces_taken: 0,
        pieces_held: 0,
        not_counted: Vec::new(),
    };
    for item in &items {
        match db::stock::unreceive(
            &mut transaction,
            item.variant_id,
            item.quantity,
            by.staff.id,
        )
        .await?
        {
            Some(taken) => {
                removed.pieces_taken = removed.pieces_taken.saturating_add(i64::from(taken));
                removed.pieces_held = removed
                    .pieces_held
                    .saturating_add(i64::from(item.quantity.saturating_sub(taken)));
            }
            None if !removed.not_counted.contains(&item.title) => {
                removed.not_counted.push(item.title.clone());
            }
            None => {}
        }
    }
    purchases::mark_deleted(&mut transaction, id).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::PurchaseDelete,
        &format!("Purchase from {} deleted", found.supplier),
        Some(&format!(
            "of {}, {}; {} pieces taken off the shelf",
            found.bought_on,
            Money::from_paisa(found.total_paisa).shown(),
            removed.pieces_taken
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(removed))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct SupplierPayment {
    #[serde(deserialize_with = "extract::trimmed")]
    supplier: String,
    /// Whole taka, more than 0, not more than is owed.
    amount_paisa: i64,
    /// Made by the screen for one press of Pay.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupplierPaid)]
struct Paid {
    /// False when this key had already been used: nothing new was paid.
    created: bool,
    supplier: String,
    still_owed_paisa: i64,
}

#[utoipa::path(
    post,
    operation_id = "purchases_pay_supplier",
    path = "/admin/purchases/pay-supplier",
    request_body = SupplierPayment,
    responses((status = 200, body = Paid), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Pays a supplier: the oldest purchases are paid first.
pub async fn pay_supplier(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(payment): Body<SupplierPayment>,
) -> Result<impl IntoResponse, ApiError> {
    supplier_name(&payment.supplier)?;
    if !(1..=MOST_PAISA.saturating_mul(100)).contains(&payment.amount_paisa)
        || payment.amount_paisa.checked_rem(100) != Some(0)
    {
        return Err(ApiError::invalid("Type the amount in whole taka").at("amount_paisa"));
    }
    let name = purchases::name_of(&db, &payment.supplier)
        .await?
        .unwrap_or_else(|| payment.supplier.clone());

    let mut transaction = db.begin().await?;
    if !purchases::insert_payment(
        &mut transaction,
        payment.key,
        &name,
        payment.amount_paisa,
        by.staff.id,
    )
    .await?
    {
        transaction.rollback().await?;
        let earlier = purchases::payment_supplier(&db, payment.key)
            .await?
            .unwrap_or(name);
        return Ok(Json(Paid {
            created: false,
            still_owed_paisa: purchases::owed_to(&db, &earlier).await?,
            supplier: earlier,
        }));
    }
    // locked, so a second payment at the same moment waits and then sees what is left
    let open = purchases::open_for(&mut transaction, &payment.supplier).await?;
    let owed: Vec<Money> = open
        .iter()
        .map(|(_, due)| Money::from_paisa(*due))
        .collect();
    let mut owed_total = Money::ZERO;
    for due in &owed {
        owed_total = owed_total.checked_add(*due).map_err(|_| too_large())?;
    }
    let amount = Money::from_paisa(payment.amount_paisa);
    let Some(shares) = purchase::allocate(amount, &owed) else {
        return Err(ApiError::invalid(if owed_total == Money::ZERO {
            format!("Nothing is owed to {name}")
        } else {
            format!("You only owe {name} {}", owed_total.shown())
        })
        .at("amount_paisa"));
    };
    for ((id, _), share) in open.iter().zip(shares) {
        if share != Money::ZERO {
            purchases::add_paid(&mut transaction, *id, share.paisa()).await?;
        }
    }
    let left = owed_total.checked_sub(amount).map_err(|_| too_large())?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::SupplierPay,
        &format!("Paid {name}"),
        Some(&format!("{}; still owed {}", amount.shown(), left.shown())),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Paid {
        created: true,
        supplier: name,
        still_owed_paisa: left.paisa(),
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReorderItem)]
struct ReorderItem {
    variant_id: Uuid,
    title: String,
    thumbnail: Option<String>,
    /// Free to sell now (never below 0).
    available: i64,
    /// Sold in the last 30 days, cancelled orders left out.
    sold_30: i64,
    /// How many to buy.
    suggest: i64,
    /// One piece, the last time it was bought.
    last_cost_paisa: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReorderGroup)]
struct Group {
    /// `""`: never bought here, so no supplier is known.
    supplier: String,
    /// Best sellers first.
    items: Vec<ReorderItem>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Reorder)]
struct Reorder {
    /// By the supplier who sold them last, names in order, the unknown supplier last.
    groups: Vec<Group>,
    count: usize,
}

#[utoipa::path(
    get,
    operation_id = "purchases_reorder",
    path = "/admin/purchases/reorder",
    responses((status = 200, body = Reorder), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// What to buy: counted goods on the website with five or fewer free.
pub async fn reorder(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    let low = purchases::running_low(&db).await?;
    let count = low.len();
    let mut groups: Vec<Group> = Vec::new();
    for row in low {
        let supplier = row.supplier.unwrap_or_default();
        let item = ReorderItem {
            variant_id: row.variant_id,
            title: row.title,
            thumbnail: row.thumbnail,
            available: row.available.max(0),
            sold_30: row.sold_30,
            suggest: purchase::reorder_suggestion(row.sold_30, row.available),
            last_cost_paisa: row.last_cost_paisa,
        };
        match groups.iter_mut().find(|g| g.supplier == supplier) {
            Some(group) => group.items.push(item),
            None => groups.push(Group {
                supplier,
                items: vec![item],
            }),
        }
    }
    for group in &mut groups {
        group.items.sort_by(|a, b| {
            b.sold_30
                .cmp(&a.sold_30)
                .then_with(|| a.title.cmp(&b.title))
        });
    }
    groups.sort_by(|a, b| {
        a.supplier
            .is_empty()
            .cmp(&b.supplier.is_empty())
            .then_with(|| a.supplier.to_lowercase().cmp(&b.supplier.to_lowercase()))
    });
    Ok(Json(Reorder { groups, count }))
}
