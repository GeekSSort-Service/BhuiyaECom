//! Placing an order: one transaction (CLAUDE.md rule 6). Either the order, its lines, the held stock, the history, the
//! message to send and the finished cart are all written, or none of them is.

use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use crate::carts::{self, CartError};
use crate::db;
use crate::db::cart::{Cart, Line};
use crate::domain;
use crate::domain::activity::Kind;
use crate::domain::discount::Off;
use crate::domain::money::Money;
use crate::domain::order::{
    Actor, AdvanceMethod, CallResult, Channel, Outcome, Refusal, Status, StockEffect, transition,
};
use crate::domain::phone::Phone;
use crate::domain::totals::{self, Totals, Zone};

#[derive(Debug, thiserror::Error)]
pub enum PlaceError {
    #[error("Your bag is empty")]
    Empty,
    #[error(
        "A valid Papua New Guinea mobile number (for example 7000 0000) is needed to place an order"
    )]
    Phone,
    #[error("Please give your name, address and district")]
    Incomplete,
    #[error("Please choose the delivery option for your district")]
    Delivery,
    #[error("An item in your bag is no longer available")]
    Gone,
    #[error("Some variant does not have the required inventory")]
    OutOfStock,
    /// The code was switched off or deleted after it was put on the bag. It has been taken off the bag.
    #[error("The promotion code {0} is invalid now; the total of your bag has changed")]
    CodeGone(String),
    /// The items no longer reach the code's minimum (spec/08 §2.7 "More options"). It has been taken off the bag.
    #[error(
        "The promotion code {0} needs items worth at least {1}; the total of your bag has changed"
    )]
    CodeMinimum(String, String),
    /// The bundle was switched off, changed or can no longer be sold since it was put in the bag. It has been taken
    /// out of the bag.
    #[error(
        "The bundle {0} is no longer available and was taken out of your bag; please check your bag"
    )]
    BundleGone(String),
    #[error("the order's sums could not be made: {0}")]
    Sums(#[from] totals::TotalsError),
    #[error(transparent)]
    Cart(#[from] CartError),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// The delivery details, checked.
struct Buyer {
    first_name: String,
    last_name: String,
    phone: Phone,
    address: String,
    district: String,
    zone: Zone,
}

fn buyer(cart: &Cart) -> Result<Buyer, PlaceError> {
    let text = |field: &Option<String>| field.as_deref().unwrap_or_default().trim().to_owned();
    let phone = Phone::parse(&text(&cart.phone)).map_err(|_| PlaceError::Phone)?;
    let (first_name, address, district) = (
        text(&cart.first_name),
        text(&cart.address),
        text(&cart.district),
    );
    if first_name.is_empty() || address.is_empty() || district.is_empty() {
        return Err(PlaceError::Incomplete);
    }
    // the charge follows the district; a choice that does not match it is refused, never silently changed
    let zone = Zone::of_district(&district);
    let chosen = match cart.delivery_zone.as_deref() {
        Some("inside_dhaka") => Zone::InsideDhaka,
        Some("outside_dhaka") => Zone::OutsideDhaka,
        _ => return Err(PlaceError::Delivery),
    };
    if chosen != zone {
        return Err(PlaceError::Delivery);
    }
    Ok(Buyer {
        first_name,
        last_name: text(&cart.last_name),
        phone,
        address,
        district,
        zone,
    })
}

pub enum Placed {
    New(Uuid),
    /// This cart had already become an order.
    Already(Uuid),
}

/// The order this cart became, if it did.
pub async fn of_cart(db: &PgPool, token: &str) -> Result<Option<Uuid>, CartError> {
    Ok(carts::find(db, token).await?.completed_order_id)
}

/// Idempotent per cart: the cart row is held, so of two requests at the same moment one makes the order and the other
/// waits and finds it. `orders.cart_id` is unique besides.
pub async fn place(db: &PgPool, token: &str) -> Result<Placed, PlaceError> {
    // refuses a malformed id before a transaction is opened
    carts::find(db, token).await?;
    let mut transaction = db.begin().await?;
    let cart = db::cart::find_locked(&mut transaction, token)
        .await?
        .ok_or(CartError::NotFound)?;
    if let Some(order) = cart.completed_order_id {
        return Ok(Placed::Already(order));
    }

    // the bundles in the bag are held, so that the owner switching one off or changing it waits until this order is
    // written
    db::bundles::hold_for_cart(&mut transaction, cart.id).await?;
    let lines = db::cart::lines(&mut transaction, cart.id).await?;
    if lines.is_empty() {
        return Err(PlaceError::Empty);
    }
    // never charged at a price that no longer holds: the shopper is told once, and the bag shows what is left
    let mut gone: Vec<Uuid> = lines
        .iter()
        .filter(|line| line.bundle_gone)
        .filter_map(|line| line.bundle_group)
        .collect();
    if let Some(first) = lines.iter().find(|line| line.bundle_gone) {
        let title = first.bundle_title.clone().unwrap_or_default();
        gone.sort_unstable();
        gone.dedup();
        db::cart::remove_groups(&mut transaction, cart.id, &gone).await?;
        db::cart::touch(&mut *transaction, cart.id).await?;
        transaction.commit().await?;
        return Err(PlaceError::BundleGone(title));
    }
    let buyer = buyer(&cart)?;
    if lines.iter().any(|line| !line.sellable) {
        return Err(PlaceError::Gone);
    }

    // a code with a number of uses (a loyalty voucher, a use limit) has one taken now, before anything else holds it,
    // only when it can be given (dates, minimum); the order failing later gives it back with everything else
    let items = items_total(&lines)?;
    let taken = match cart.discount_code_id {
        Some(id) => db::discounts::use_once(&mut transaction, id, items.paisa()).await?,
        None => false,
    };
    // the code as it is now, held so that the owner switching it off waits until this order is written
    let code = match cart.discount_code_id {
        Some(id) => db::discounts::of_cart_held(&mut transaction, id).await?,
        None => None,
    };
    let off = match &code {
        None => None,
        Some(code) => match code.off().filter(|_| {
            if code.uses_left.is_some() {
                taken
            } else {
                code.usable() && code.fits(items)
            }
        }) {
            Some(off) => Some(off),
            None if code.usable() && !code.fits(items) => {
                db::discounts::set_on_cart(&mut *transaction, cart.id, None).await?;
                transaction.commit().await?;
                let least = Money::from_paisa(code.min_order_paisa.unwrap_or_default()).shown();
                return Err(PlaceError::CodeMinimum(code.code.clone(), least));
            }
            None => {
                // the shopper is told once, and the bag shows the new total; nothing else is written
                db::discounts::set_on_cart(&mut *transaction, cart.id, None).await?;
                transaction.commit().await?;
                return Err(PlaceError::CodeGone(code.code.clone()));
            }
        },
    };

    let given = code.as_ref().filter(|_| off.is_some());
    let order = record(
        &mut transaction,
        &cart,
        &lines,
        &buyer,
        off,
        given,
        "shopper",
    )
    .await?;
    announce(&mut transaction, order).await?;

    transaction.commit().await?;
    Ok(Placed::New(order))
}

/// Writes the order of a held cart whose lines and buyer have been checked: the sums of this moment, the lines with
/// their stock held, the first line of its history (`actor`) and the finished cart.
async fn record(
    transaction: &mut PgConnection,
    cart: &Cart,
    lines: &[Line],
    buyer: &Buyer,
    off: Option<Off>,
    code: Option<&db::discounts::Code>,
    actor: &str,
) -> Result<Uuid, PlaceError> {
    // the prices, charges, discount and tax of this moment, worked out here
    let charges = db::settings::delivery(&mut *transaction).await?;
    let tax = db::settings::tax(&mut *transaction).await?;
    let money = tax_lines(lines, &tax)?;
    let priced = totals::priced(&money, Some(buyer.zone), charges, tax.included, off)?;

    let order = Uuid::now_v7();
    write_order(
        &mut *transaction,
        order,
        cart,
        buyer,
        priced.totals,
        tax.included,
        code,
    )
    .await?;
    write_lines(&mut *transaction, order, lines, &priced.lines).await?;

    sqlx::query(
        "INSERT INTO order_events (id, order_id, to_status, actor) VALUES ($1, $2, 'pending', $3)",
    )
    .bind(Uuid::now_v7())
    .bind(order)
    .bind(actor)
    .execute(&mut *transaction)
    .await?;
    sqlx::query("UPDATE carts SET completed_order_id = $2, updated_at = now() WHERE id = $1")
        .bind(cart.id)
        .bind(order)
        .execute(&mut *transaction)
        .await?;
    Ok(order)
}

/// The "we have your order" message, sent later by the outbox worker; written in the order's transaction so that an
/// order can never be without it.
async fn announce(transaction: &mut PgConnection, order: Uuid) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO outbox (id, kind, payload) VALUES ($1, 'order_placed', jsonb_build_object('order_id', $2::text))",
    )
    .bind(Uuid::now_v7())
    .bind(order.to_string())
    .execute(transaction)
    .await?;
    Ok(())
}

/// An order the shop types in itself.
pub struct Typed<'a> {
    /// Made by the screen once for each new order: sending the same one again finds the order it made.
    pub request: Uuid,
    pub channel: Channel,
    pub name: &'a str,
    pub phone: &'a str,
    pub address: &'a str,
    pub district: &'a str,
    pub note: &'a str,
    /// The buyer has already agreed: the order starts confirmed.
    pub confirmed: bool,
    pub items: &'a [(Uuid, i32)],
}

/// Idempotent per `request`, through the unique cart secret: of two saves at the same moment one makes the order and
/// the other waits and finds it. Priced and held exactly like a website order.
pub async fn enter(db: &PgPool, staff: Uuid, typed: &Typed<'_>) -> Result<Placed, PlaceError> {
    let phone = Phone::parse(typed.phone).map_err(|_| PlaceError::Phone)?;
    let (name, address, district) = (
        typed.name.trim(),
        typed.address.trim(),
        typed.district.trim(),
    );
    if name.is_empty() || address.is_empty() || district.is_empty() {
        return Err(PlaceError::Incomplete);
    }
    if typed.items.is_empty() {
        return Err(PlaceError::Empty);
    }
    let buyer = Buyer {
        first_name: name.to_owned(),
        last_name: String::new(),
        phone,
        address: address.to_owned(),
        district: district.to_owned(),
        zone: Zone::of_district(district),
    };

    let mut transaction = db.begin().await?;
    // website carts are `cart_…`, so the website can never open this one
    let token = format!("staff_{}", typed.request);
    db::cart::create_typed(
        &mut transaction,
        &token,
        typed.channel.as_str(),
        typed.note.trim(),
    )
    .await?;
    let cart = db::cart::find_locked(&mut transaction, &token)
        .await?
        .ok_or(CartError::NotFound)?;
    if let Some(order) = cart.completed_order_id {
        return Ok(Placed::Already(order));
    }
    for (variant, quantity) in typed.items {
        carts::add(&mut transaction, cart.id, *variant, *quantity).await?;
    }
    let lines = db::cart::lines(&mut transaction, cart.id).await?;
    if lines.iter().any(|line| !line.sellable) {
        return Err(PlaceError::Gone);
    }

    let actor = format!("staff:{staff}");
    let order = record(&mut transaction, &cart, &lines, &buyer, None, None, &actor).await?;
    if typed.confirmed {
        // already agreed: no "we will call you" message, only "confirmed"
        if let Outcome::Changed { .. } =
            transition(Status::Pending, Status::Confirmed, Actor::Staff, false)
                .map_err(|_| PlaceError::Gone)?
        {
            write_status(
                &mut transaction,
                order,
                Status::Pending,
                Status::Confirmed,
                &actor,
                None,
            )
            .await?;
        }
    } else {
        announce(&mut transaction, order).await?;
    }
    let number: i64 = sqlx::query_scalar("SELECT number FROM orders WHERE id = $1")
        .bind(order)
        .fetch_one(&mut *transaction)
        .await?;
    let title = format!("Order #{number} typed in ({})", typed.channel.as_str());
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderEntered,
        &title,
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(Placed::New(order))
}

/// What the items of the bag cost before delivery and any discount: what a code's minimum is measured against.
pub fn items_total(lines: &[Line]) -> Result<Money, totals::TotalsError> {
    let mut whole = Money::ZERO;
    for line in lines {
        let quantity =
            u32::try_from(line.quantity).map_err(|_| totals::TotalsError::ZeroQuantity)?;
        whole = whole.checked_add(Money::from_paisa(line.price_paisa).checked_times(quantity)?)?;
    }
    Ok(whole)
}

/// Each line's money, with the rate it is taxed at now (none while the shop charges no tax).
pub fn tax_lines(
    lines: &[Line],
    tax: &db::settings::Tax,
) -> Result<Vec<totals::Line>, totals::TotalsError> {
    lines
        .iter()
        .map(|line| {
            let own = line.product_tax_bp.and_then(|r| u32::try_from(r).ok());
            Ok(totals::Line {
                unit_price: Money::from_paisa(line.price_paisa),
                quantity: u32::try_from(line.quantity)
                    .map_err(|_| totals::TotalsError::ZeroQuantity)?,
                tax_rate: domain::tax::rate_for(tax.on, tax.rate_bp, own),
            })
        })
        .collect()
}

/// The status is the table's default, `pending`: a new order has had no change of status.
async fn write_order(
    transaction: &mut PgConnection,
    order: Uuid,
    cart: &Cart,
    buyer: &Buyer,
    sums: Totals,
    tax_included: bool,
    code: Option<&db::discounts::Code>,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO orders (id, idempotency_key, cart_id, first_name, last_name, phone, address, area, district,
                             division, email, note, sms_ok, source, attribution, subtotal_paisa, discount_paisa,
                             delivery_paisa, total_paisa, tax_paisa, tax_included, discount_code_id, discount_code)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16, $17, $18, $19, $20,
                 $21, $22)",
    )
    .bind(order)
    // the cart is the key (DATABASE.md): one cart, one order
    .bind(cart.id)
    .bind(&buyer.first_name)
    .bind(&buyer.last_name)
    .bind(buyer.phone.as_str())
    .bind(&buyer.address)
    .bind(cart.area.as_deref().unwrap_or_default().trim())
    .bind(&buyer.district)
    .bind(cart.division.as_deref().unwrap_or_default().trim())
    .bind(&cart.email)
    .bind(cart.note.as_deref().unwrap_or_default())
    .bind(cart.sms_ok)
    .bind(&cart.source)
    .bind(&cart.attribution)
    .bind(sums.items.paisa())
    .bind(sums.discount.paisa())
    .bind(sums.delivery.paisa())
    .bind(sums.total.paisa())
    .bind(sums.tax.paisa())
    .bind(tax_included)
    .bind(code.map(|c| c.id))
    .bind(code.map(|c| c.code.as_str()))
    .execute(transaction)
    .await?;
    Ok(())
}

/// Holds the stock and copies what is being sold as it is now, with each line's share of the discount and its tax.
async fn write_lines(
    transaction: &mut PgConnection,
    order: Uuid,
    lines: &[Line],
    money: &[totals::LineSums],
) -> Result<(), PlaceError> {
    // always in the same order of variants, so that two orders for the same things cannot wait on each other
    let mut ordered: Vec<(i32, (&Line, &totals::LineSums))> =
        (0_i32..).zip(lines.iter().zip(money)).collect();
    ordered.sort_by_key(|(_, (line, _))| line.variant_id);

    for (position, (line, sum)) in ordered {
        let held = db::stock::reserve(transaction, line.variant_id, line.quantity, order)
            .await?
            .ok_or(PlaceError::OutOfStock)?;
        sqlx::query(
            "INSERT INTO order_items (id, order_id, variant_id, product_id, product_handle, thumbnail, title,
                                      variant_title, sku, quantity, reserved_quantity, unit_price_paisa,
                                      compare_at_paisa, unit_cost_paisa, position, tax_paisa, discount_paisa, sale_id,
                                      bundle_id, bundle_title, bundle_group)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)",
        )
        .bind(Uuid::now_v7())
        .bind(order)
        .bind(line.variant_id)
        .bind(line.product_id)
        .bind(&line.product_handle)
        .bind(&line.thumbnail)
        .bind(&line.product_title)
        .bind(&line.variant_title)
        .bind(&line.sku)
        .bind(line.quantity)
        .bind(held)
        .bind(line.price_paisa)
        .bind(line.was_paisa())
        .bind(line.cost_paisa)
        .bind(position)
        .bind(sum.tax.paisa())
        .bind(sum.discount.paisa())
        .bind(line.sale_id)
        .bind(line.bundle_id)
        .bind(line.bundle_id.and(line.bundle_title.as_deref()))
        .bind(line.bundle_group)
        .execute(&mut *transaction)
        .await?;
    }
    Ok(())
}

#[derive(Debug, thiserror::Error)]
pub enum DecideError {
    #[error("Order not found")]
    NotFound,
    #[error(transparent)]
    Refused(#[from] Refusal),
    /// A change that moves stock in a way the order desk does not do yet.
    #[error("The order cannot be changed this way")]
    Unsupported,
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// Why a call could not be written down.
#[derive(Debug, thiserror::Error)]
pub enum CallError {
    #[error("Order not found")]
    NotFound,
    #[error("This order is no longer waiting for a call")]
    NotWaiting,
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// Writes down a call that left the order waiting. `request` is one press of the button: a repeat writes nothing.
pub async fn record_call(
    db: &PgPool,
    order: Uuid,
    staff: Uuid,
    request: Uuid,
    result: CallResult,
    note: &str,
) -> Result<(), CallError> {
    let mut transaction = db.begin().await?;
    // the order is held, so a confirm at the same moment cannot slip in between the check and the call
    let status: String = sqlx::query_scalar("SELECT status FROM orders WHERE id = $1 FOR UPDATE")
        .bind(order)
        .fetch_optional(&mut *transaction)
        .await?
        .ok_or(CallError::NotFound)?;
    let repeat: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM order_calls WHERE request_id = $1)")
            .bind(request)
            .fetch_one(&mut *transaction)
            .await?;
    if repeat {
        return Ok(());
    }
    if Status::parse(&status) != Some(Status::Pending) {
        return Err(CallError::NotWaiting);
    }
    sqlx::query(
        "INSERT INTO order_calls (id, order_id, request_id, outcome, note, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (request_id) DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(order)
    .bind(request)
    .bind(result.as_str())
    .bind(note)
    .bind(staff)
    .execute(&mut *transaction)
    .await?;
    transaction.commit().await?;
    Ok(())
}

/// Why an advance could not be recorded or given back.
#[derive(Debug, thiserror::Error)]
pub enum AdvanceError {
    #[error("Order not found")]
    NotFound,
    #[error("The parcel is already booked or being booked, so the advance cannot be changed")]
    TooLate,
    #[error("An advance is already recorded for this order")]
    Already,
    #[error("This order has free delivery, so there is no delivery charge to take")]
    FreeDelivery,
    #[error("This transaction ID was already used for another order")]
    Used,
    #[error("This bKash transaction ID was already used for counter sale KC-{0}")]
    UsedAtCounter(i64),
    #[error("Refresh the page and try again")]
    Stale,
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// The order, held until the transaction ends: (status, order number, delivery charge). Booking holds the same row
/// while it works out the cash to collect, so the two cannot cross.
async fn held_for_advance(
    transaction: &mut PgConnection,
    order: Uuid,
) -> Result<(Status, i64, i64), AdvanceError> {
    let (status, number, delivery): (String, i64, i64) = sqlx::query_as(
        "SELECT status, number, delivery_paisa FROM orders WHERE id = $1 FOR UPDATE",
    )
    .bind(order)
    .fetch_optional(transaction)
    .await?
    .ok_or(AdvanceError::NotFound)?;
    let status = Status::parse(&status).ok_or(AdvanceError::Stale)?;
    Ok((status, number, delivery))
}

async fn set_advance(transaction: &mut PgConnection, order: Uuid, paisa: i64) -> sqlx::Result<()> {
    sqlx::query("UPDATE orders SET advance_paisa = $2, updated_at = now() WHERE id = $1")
        .bind(order)
        .bind(paisa)
        .execute(transaction)
        .await
        .map(|_| ())
}

/// The buyer paid the delivery charge in advance. The amount is the order's own delivery charge, never one that was
/// typed. `request` is one press of the button: a repeat writes nothing.
pub async fn take_advance(
    db: &PgPool,
    order: Uuid,
    staff: Uuid,
    request: Uuid,
    method: AdvanceMethod,
    trx: &str,
) -> Result<(), AdvanceError> {
    let mut transaction = db.begin().await?;
    let (status, number, delivery) = held_for_advance(&mut transaction, order).await?;
    let earlier: Option<Uuid> =
        sqlx::query_scalar("SELECT order_id FROM order_advances WHERE request_id = $1")
            .bind(request)
            .fetch_optional(&mut *transaction)
            .await?;
    match earlier {
        Some(done) if done == order => return Ok(()),
        Some(_) => return Err(AdvanceError::Stale),
        None => {}
    }
    if !status.takes_advance() || has_parcel(&mut transaction, order).await? {
        return Err(AdvanceError::TooLate);
    }
    let in_force: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM order_advances WHERE order_id = $1 AND returned_at IS NULL)",
    )
    .bind(order)
    .fetch_one(&mut *transaction)
    .await?;
    if in_force {
        return Err(AdvanceError::Already);
    }
    if delivery <= 0 {
        return Err(AdvanceError::FreeDelivery);
    }
    if method == AdvanceMethod::Bkash {
        let sale: Option<i64> =
            sqlx::query_scalar("SELECT number FROM counter_sales WHERE bkash_trx = $1")
                .bind(trx)
                .fetch_optional(&mut *transaction)
                .await?;
        if let Some(sale) = sale {
            return Err(AdvanceError::UsedAtCounter(sale));
        }
    }
    let saved = sqlx::query(
        "INSERT INTO order_advances (id, order_id, request_id, amount_paisa, method, trx_id, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(Uuid::now_v7())
    .bind(order)
    .bind(request)
    .bind(delivery)
    .bind(method.as_str())
    .bind(trx)
    .bind(staff)
    .execute(&mut *transaction)
    .await;
    if let Err(error) = saved {
        let broke = error.as_database_error().and_then(|e| e.constraint());
        return Err(match broke {
            // the same ID typed on two orders at the same moment
            Some("order_advances_trx_once") => AdvanceError::Used,
            Some("order_advances_request_unique") => AdvanceError::Stale,
            _ => error.into(),
        });
    }
    set_advance(&mut transaction, order, delivery).await?;
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderAdvance,
        &format!("Order #{number}: advance received"),
        Some(&format!(
            "{} {} {trx}",
            Money::from_paisa(delivery).shown(),
            method.label()
        )),
    )
    .await?;
    transaction.commit().await?;
    Ok(())
}

/// The advance was sent back to the buyer, or typed by mistake. Pressing again changes nothing.
pub async fn give_advance_back(db: &PgPool, order: Uuid, staff: Uuid) -> Result<(), AdvanceError> {
    let mut transaction = db.begin().await?;
    let (status, number, _) = held_for_advance(&mut transaction, order).await?;
    let in_force: Option<(Uuid, i64, String)> = sqlx::query_as(
        "SELECT id, amount_paisa, trx_id FROM order_advances WHERE order_id = $1 AND returned_at IS NULL",
    )
    .bind(order)
    .fetch_optional(&mut *transaction)
    .await?;
    let Some((advance, amount, trx)) = in_force else {
        return Ok(());
    };
    // a returned order keeps its parcel's record; an open one with a parcel row is being booked
    if !status.gives_advance_back()
        || (status.takes_advance() && has_parcel(&mut transaction, order).await?)
    {
        return Err(AdvanceError::TooLate);
    }
    sqlx::query("UPDATE order_advances SET returned_at = now(), returned_by = $2 WHERE id = $1")
        .bind(advance)
        .bind(staff)
        .execute(&mut *transaction)
        .await?;
    set_advance(&mut transaction, order, 0).await?;
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderAdvance,
        &format!("Order #{number}: advance removed"),
        Some(&format!("{} {trx}", Money::from_paisa(amount).shown())),
    )
    .await?;
    transaction.commit().await?;
    Ok(())
}

/// A member of staff confirms or cancels. The one place an order's status is written (CLAUDE.md rule 4), after
/// [`transition`] has allowed it. Returns whether anything changed: asking for what is already so writes nothing.
pub async fn decide(
    db: &PgPool,
    order: Uuid,
    to: Status,
    staff: Uuid,
    note: Option<&str>,
) -> Result<bool, DecideError> {
    let mut transaction = db.begin().await?;
    // the order is held, so of two presses at the same moment the second sees what the first did
    let (status, restocked): (String, bool) = sqlx::query_as(
        "SELECT status, restocked_at IS NOT NULL FROM orders WHERE id = $1 FOR UPDATE",
    )
    .bind(order)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(DecideError::NotFound)?;
    let from = Status::parse(&status).ok_or(DecideError::Unsupported)?;

    let stock = match transition(from, to, Actor::Staff, restocked)? {
        Outcome::Unchanged => return Ok(false),
        Outcome::Changed { stock } => stock,
    };
    // a parcel booked, or being booked right now, cannot be called back by cancelling (spec/02 §8.10)
    if to == Status::Cancelled && has_parcel(&mut transaction, order).await? {
        return Err(Refusal::WithCourier.into());
    }
    match stock {
        StockEffect::None => {}
        StockEffect::Release => release_all(&mut transaction, order, staff).await?,
        // booking and delivery go through `shipping`, which also records the parcel
        StockEffect::TakeOffShelf => return Err(DecideError::Unsupported),
    }

    write_status(
        &mut transaction,
        order,
        from,
        to,
        &format!("staff:{staff}"),
        note,
    )
    .await?;
    let number: i64 = sqlx::query_scalar("SELECT number FROM orders WHERE id = $1")
        .bind(order)
        .fetch_one(&mut *transaction)
        .await?;
    let kind = if to == Status::Cancelled {
        Kind::OrderCancelled
    } else {
        Kind::OrderConfirmed
    };
    let title = format!("Order #{number} {}", to.as_str());
    db::activity::record(&mut *transaction, Some(staff), kind, &title, note).await?;
    transaction.commit().await?;
    Ok(true)
}

/// Frees what each line really held, whatever the product's settings are now.
async fn release_all(transaction: &mut PgConnection, order: Uuid, staff: Uuid) -> sqlx::Result<()> {
    // in the order of variants, like placing, so the two cannot wait on each other
    let held: Vec<(Uuid, i32)> = sqlx::query_as(
        "SELECT variant_id, reserved_quantity FROM order_items
         WHERE order_id = $1 AND reserved_quantity > 0 ORDER BY variant_id",
    )
    .bind(order)
    .fetch_all(&mut *transaction)
    .await?;
    for (variant, quantity) in held {
        db::stock::release(transaction, variant, quantity, order, staff).await?;
    }
    Ok(())
}

/// Has this order a parcel, booked or being booked?
pub(crate) async fn has_parcel(transaction: &mut PgConnection, order: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM shipments WHERE order_id = $1)")
        .bind(order)
        .fetch_one(transaction)
        .await
}

/// Writes a change of status that [`transition`] has allowed: the status, the order's own history and the message to
/// send. `by` is `staff:<id>` or `courier:<name>`. The caller holds the order row and gives the transaction.
pub(crate) async fn write_status(
    transaction: &mut PgConnection,
    order: Uuid,
    from: Status,
    to: Status,
    by: &str,
    note: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query(
        "UPDATE orders SET status = $2, updated_at = now(),
                delivered_at = CASE WHEN $2 = 'delivered' THEN now() ELSE delivered_at END
         WHERE id = $1",
    )
    .bind(order)
    .bind(to.as_str())
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO order_events (id, order_id, from_status, to_status, actor, note) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(Uuid::now_v7())
    .bind(order)
    .bind(from.as_str())
    .bind(to.as_str())
    .bind(by)
    .bind(note)
    .execute(&mut *transaction)
    .await?;
    sqlx::query(
        "INSERT INTO outbox (id, kind, payload) VALUES ($1, 'order_' || $2, jsonb_build_object('order_id', $3::text))",
    )
    .bind(Uuid::now_v7())
    .bind(to.as_str())
    .bind(order.to_string())
    .execute(&mut *transaction)
    .await?;
    // a delivered order earns its loyalty points now, in the same transaction (giving twice is refused by the database)
    if to == Status::Delivered {
        db::loyalty::award(&mut *transaction, order).await?;
        // asked for a review a day later; the order's own id is the key, so an order is asked about once
        sqlx::query(
            "INSERT INTO outbox (id, kind, payload, idempotency_key, run_at)
             VALUES ($1, 'review_request', jsonb_build_object('order_id', $2::text), $3, now() + interval '1 day')
             ON CONFLICT (idempotency_key) DO NOTHING",
        )
        .bind(Uuid::now_v7())
        .bind(order.to_string())
        .bind(order)
        .execute(&mut *transaction)
        .await?;
    }
    Ok(())
}
