//! After confirmation: booking a courier, delivered by hand, returned, the goods back on the shelf, and the couriers'
//! reports (spec/02). Every status change is allowed by `domain::order::transition` first (CLAUDE.md rule 4); stock
//! moves only through `db::stock` (rule 3).
//!
//! Booking asks a courier over the network, which never happens inside a transaction (rule 6). So it goes in three
//! steps: claim the parcel (a row in `shipments`, unique per order: the idempotency key of rule 5), ask the courier
//! with nothing held, then record the answer, the status and the stock in one transaction.

use std::collections::BTreeMap;

use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use crate::couriers::{Booking, CourierError, Couriers, Parcel};
use crate::db;
use crate::domain::activity::Kind;
use crate::domain::courier::{self, Courier};
use crate::domain::money::Money;
use crate::domain::order::{Actor, Outcome, Refusal, Status, StockEffect, transition};
use crate::orders::write_status;

/// How long a claim may wait for its courier before another press may take it over. Well past the courier's time
/// limit, so a claim taken over is one whose program stopped, not one still waiting for an answer.
const CLAIM_STALE_SECONDS: i32 = 120;

#[derive(Debug, thiserror::Error)]
pub enum ShipError {
    #[error("Order not found")]
    NotFound,
    #[error(transparent)]
    Refused(#[from] Refusal),
    #[error("{0}")]
    Invalid(String),
    #[error("This order is being booked right now. Refresh the page in a minute")]
    Busy,
    /// The courier said no, or gave no clear answer.
    #[error("{0}")]
    Courier(String),
    #[error(transparent)]
    Database(#[from] sqlx::Error),
}

/// The order, held for the rest of the transaction so that two presses at once go one after the other.
struct Held {
    from: Status,
    restocked: bool,
    number: i64,
}

async fn hold(transaction: &mut PgConnection, order: Uuid) -> Result<Held, ShipError> {
    let (status, restocked, number): (String, bool, i64) = sqlx::query_as(
        "SELECT status, restocked_at IS NOT NULL, number FROM orders WHERE id = $1 FOR UPDATE",
    )
    .bind(order)
    .fetch_optional(&mut *transaction)
    .await?
    .ok_or(ShipError::NotFound)?;
    let from = Status::parse(&status).ok_or(Refusal::NotAllowed)?;
    Ok(Held {
        from,
        restocked,
        number,
    })
}

/// The parcel row of an order: (id, state, courier, waiting longer than a claim may).
async fn parcel_of(
    transaction: &mut PgConnection,
    order: Uuid,
) -> sqlx::Result<Option<(Uuid, String, String, bool)>> {
    sqlx::query_as(
        "SELECT id, state, courier, started_at < now() - make_interval(secs => $2) FROM shipments WHERE order_id = $1",
    )
    .bind(order)
    .bind(CLAIM_STALE_SECONDS)
    .fetch_optional(transaction)
    .await
}

/// The pieces each line took off the shelf (or will): what was held for it, in the order of variants.
async fn held_lines(
    transaction: &mut PgConnection,
    order: Uuid,
) -> sqlx::Result<Vec<(Uuid, i32, String)>> {
    sqlx::query_as(
        "SELECT variant_id, reserved_quantity, title FROM order_items WHERE order_id = $1 ORDER BY variant_id, id",
    )
    .bind(order)
    .fetch_all(transaction)
    .await
}

async fn take_off_shelf(
    transaction: &mut PgConnection,
    order: Uuid,
    staff: Option<Uuid>,
) -> sqlx::Result<()> {
    for (variant, held, _) in held_lines(transaction, order).await? {
        if held > 0_i32 {
            db::stock::ship(transaction, variant, held, order, staff).await?;
        }
    }
    Ok(())
}

/// Is booking with this courier switched on by the owner? On unless switched off.
async fn switched_on(transaction: &mut PgConnection, which: Courier) -> sqlx::Result<bool> {
    let on: Option<bool> =
        sqlx::query_scalar("SELECT \"on\" FROM courier_accounts WHERE courier = $1")
            .bind(which.as_str())
            .fetch_optional(transaction)
            .await?;
    Ok(on.unwrap_or(true))
}

/// The store number the owner saved, else the server's.
pub async fn store_id(
    db: impl sqlx::PgExecutor<'_>,
    couriers: &Couriers,
    which: Courier,
) -> sqlx::Result<String> {
    let saved: Option<String> =
        sqlx::query_scalar("SELECT store_id FROM courier_accounts WHERE courier = $1")
            .bind(which.as_str())
            .fetch_optional(db)
            .await?;
    Ok(saved
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| couriers.server_store_id(which).to_owned()))
}

async fn parcel(
    transaction: &mut PgConnection,
    order: Uuid,
    note: &str,
) -> Result<Parcel, ShipError> {
    let (number, first, last, phone, address, area, district, due): (
        i64,
        String,
        String,
        String,
        String,
        String,
        String,
        i64,
    ) = sqlx::query_as(
        "SELECT number, first_name, last_name, phone, address, area, district, due_paisa FROM orders WHERE id = $1",
    )
    .bind(order)
    .fetch_one(&mut *transaction)
    .await?;
    let lines: Vec<(String, i32)> = sqlx::query_as(
        "SELECT title, quantity FROM order_items WHERE order_id = $1 ORDER BY position, id",
    )
    .bind(order)
    .fetch_all(&mut *transaction)
    .await?;
    let pieces = lines.iter().fold(0_i64, |sum, (_, quantity)| {
        sum.saturating_add(i64::from(*quantity))
    });
    let name = format!("{first} {last}").trim().to_owned();
    Ok(Parcel {
        invoice: courier::invoice(number),
        name: if name.is_empty() {
            "Customer".to_owned()
        } else {
            name
        },
        phone,
        address: [address, area, district]
            .into_iter()
            .filter(|part| !part.trim().is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        // cash on delivery: the total, less a delivery charge already paid in advance
        cash: courier::cash_to_collect(Money::from_paisa(due))
            .map_err(|_| ShipError::Invalid("The order's total is too large".to_owned()))?,
        note: note.to_owned(),
        pieces,
        description: lines
            .iter()
            .map(|(title, quantity)| format!("{title} x{quantity}"))
            .collect::<Vec<_>>()
            .join(", "),
    })
}

/// Books the order's parcel with `which`. `Ok(false)`: it was already booked (pressing twice books once).
pub async fn book(
    db: &PgPool,
    couriers: &Couriers,
    order: Uuid,
    which: Courier,
    note: &str,
    staff: Uuid,
) -> Result<bool, ShipError> {
    // 1. claim
    let mut transaction = db.begin().await?;
    let held = hold(&mut transaction, order).await?;
    if transition(held.from, Status::Booked, Actor::Staff, held.restocked)? == Outcome::Unchanged {
        return Ok(false);
    }
    if !couriers.offered().contains(&which) {
        return Err(ShipError::Invalid(format!(
            "{} is not offered by this shop",
            which.label()
        )));
    }
    if !switched_on(&mut transaction, which).await? {
        return Err(ShipError::Invalid(format!(
            "{} is switched off in Courier settings",
            which.label()
        )));
    }
    let claim = match parcel_of(&mut transaction, order).await? {
        None => {
            let claim = Uuid::now_v7();
            sqlx::query(
                "INSERT INTO shipments (id, order_id, courier, state, rider_note, staff_id) VALUES ($1, $2, $3, 'booking', $4, $5)",
            )
            .bind(claim)
            .bind(order)
            .bind(which.as_str())
            .bind(note)
            .bind(staff)
            .execute(&mut *transaction)
            .await?;
            claim
        }
        // a claim whose program stopped before the courier answered
        Some((claim, state, _, true)) if state == "booking" => {
            sqlx::query(
                "UPDATE shipments SET courier = $2, rider_note = $3, staff_id = $4, started_at = now() WHERE id = $1",
            )
            .bind(claim)
            .bind(which.as_str())
            .bind(note)
            .bind(staff)
            .execute(&mut *transaction)
            .await?;
            claim
        }
        Some((_, state, _, _)) if state == "booking" => return Err(ShipError::Busy),
        // the order's status says it is not booked, yet a parcel is recorded: the books disagree
        Some(_) => return Err(Refusal::AlreadyBooked.into()),
    };
    let parcel = parcel(&mut transaction, order, note).await?;
    let store = store_id(&mut *transaction, couriers, which).await?;
    transaction.commit().await?;

    // 2. ask, with nothing held
    let answer = couriers.book(which, &parcel, &store).await;

    // 3. record
    let booking = match answer {
        Ok(booking) => booking,
        Err(error) => return Err(failed(db, claim, which, error).await),
    };
    record(db, order, claim, which, &booking, staff, held.number).await?;
    Ok(true)
}

/// The courier did not take the parcel. A clear no frees the claim so that Book can be pressed again; an unclear
/// answer keeps it for a while, because the parcel may exist at the courier (spec/02 §8.7).
async fn failed(db: &PgPool, claim: Uuid, which: Courier, error: CourierError) -> ShipError {
    let message = match &error {
        CourierError::Unclear(message) => format!(
            "{message}. Book can be pressed again in {} minutes.",
            CLAIM_STALE_SECONDS.checked_div(60).unwrap_or_default()
        ),
        other => other.to_string(),
    };
    if !matches!(error, CourierError::Unclear(_)) {
        let freed = sqlx::query("DELETE FROM shipments WHERE id = $1 AND state = 'booking'")
            .bind(claim)
            .execute(db)
            .await;
        if let Err(problem) = freed {
            tracing::error!(%problem, courier = which.as_str(), "a refused booking's claim could not be freed");
        }
    }
    tracing::warn!(courier = which.as_str(), %message, "a booking did not go through");
    ShipError::Courier(message)
}

async fn record(
    db: &PgPool,
    order: Uuid,
    claim: Uuid,
    which: Courier,
    booking: &Booking,
    staff: Uuid,
    number: i64,
) -> Result<(), ShipError> {
    let mut transaction = db.begin().await?;
    let held = hold(&mut transaction, order).await?;
    sqlx::query(
        "UPDATE shipments SET state = 'booked', placeholder = $2, consignment_id = $3, tracking_code = $4,
                tracking_url = $5, courier_status = $6, booked_at = now()
         WHERE id = $1",
    )
    .bind(claim)
    .bind(booking.placeholder)
    .bind(&booking.consignment_id)
    .bind(&booking.tracking_code)
    .bind(&booking.tracking_url)
    .bind(&booking.status)
    .execute(&mut *transaction)
    .await?;
    // cancel and delivered-by-hand wait for a claim, so the order is where it was; if not, the parcel is still
    // recorded and staff are told
    let stock = match transition(held.from, Status::Booked, Actor::Staff, held.restocked) {
        Ok(Outcome::Changed { stock }) => stock,
        Ok(Outcome::Unchanged) | Err(_) => {
            transaction.commit().await?;
            return Err(ShipError::Courier(format!(
                "The parcel IS booked with {} (tracking {}), but the order changed meanwhile. Look at it before doing more.",
                which.label(),
                booking.tracking_code
            )));
        }
    };
    if stock == StockEffect::TakeOffShelf {
        take_off_shelf(&mut transaction, order, Some(staff)).await?;
    }
    write_status(
        &mut transaction,
        order,
        held.from,
        Status::Booked,
        &format!("staff:{staff}"),
        None,
    )
    .await?;
    let title = format!("Order #{number} booked with {}", which.label());
    let detail = if booking.placeholder {
        format!("not connected: placeholder {}", booking.tracking_code)
    } else {
        format!("tracking {}", booking.tracking_code)
    };
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderBooked,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(())
}

/// Delivered by hand: the cash is collected. With no parcel booked the goods leave the shelf now and the hand-over is
/// recorded as the order's parcel. `Ok(false)`: it was already delivered.
pub async fn deliver_by_hand(
    db: &PgPool,
    order: Uuid,
    courier_name: Option<&str>,
    tracking: Option<&str>,
    staff: Uuid,
) -> Result<bool, ShipError> {
    let mut transaction = db.begin().await?;
    let held = hold(&mut transaction, order).await?;
    let stock = match transition(held.from, Status::Delivered, Actor::Staff, held.restocked)? {
        Outcome::Unchanged => return Ok(false),
        Outcome::Changed { stock } => stock,
    };
    let parcel = parcel_of(&mut transaction, order).await?;
    if parcel
        .as_ref()
        .is_some_and(|(_, state, _, _)| state == "booking")
    {
        return Err(ShipError::Busy);
    }
    let name = courier_name
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(|name| {
            Courier::parse(name).map_or_else(|| name.to_owned(), |c| c.as_str().to_owned())
        });
    let tracking = tracking.map(str::trim).filter(|code| !code.is_empty());
    match parcel {
        None => {
            sqlx::query(
                "INSERT INTO shipments (id, order_id, courier, state, consignment_id, tracking_code, courier_status,
                                        booked_at, staff_id)
                 VALUES ($1, $2, $3, 'by_hand', NULL, $4, 'delivered by hand', now(), $5)",
            )
            .bind(Uuid::now_v7())
            .bind(order)
            .bind(name.as_deref().unwrap_or("manual"))
            .bind(tracking)
            .bind(staff)
            .execute(&mut *transaction)
            .await?;
        }
        // a hand-entered correction is written in the same step (spec/02 §8.14)
        Some((id, _, _, _)) => {
            sqlx::query(
                "UPDATE shipments SET courier_status = 'delivered by hand',
                        tracking_code = COALESCE($2, tracking_code), checked_at = now()
                 WHERE id = $1",
            )
            .bind(id)
            .bind(tracking)
            .execute(&mut *transaction)
            .await?;
        }
    }
    if stock == StockEffect::TakeOffShelf {
        take_off_shelf(&mut transaction, order, Some(staff)).await?;
    }
    write_status(
        &mut transaction,
        order,
        held.from,
        Status::Delivered,
        &format!("staff:{staff}"),
        Some("delivered by hand"),
    )
    .await?;
    let title = format!("Order #{} marked delivered by hand", held.number);
    let detail = format!(
        "{}{}: cash collected",
        name.as_deref()
            .map_or_else(|| "no courier given".to_owned(), courier::label),
        tracking
            .map(|code| format!(" · tracking {code}"))
            .unwrap_or_default()
    );
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderDelivered,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

/// The parcel came back (the courier did not say so, or not yet). The goods are not on the shelf until someone counts
/// them in with [`restock`]. `Ok(false)`: it was already returned.
pub async fn mark_returned(
    db: &PgPool,
    order: Uuid,
    note: Option<&str>,
    staff: Uuid,
) -> Result<bool, ShipError> {
    let mut transaction = db.begin().await?;
    let held = hold(&mut transaction, order).await?;
    if transition(held.from, Status::Returned, Actor::Staff, held.restocked)? == Outcome::Unchanged
    {
        return Ok(false);
    }
    sqlx::query(
        "UPDATE shipments SET courier_status = 'returned (marked by staff)' WHERE order_id = $1",
    )
    .bind(order)
    .execute(&mut *transaction)
    .await?;
    write_status(
        &mut transaction,
        order,
        held.from,
        Status::Returned,
        &format!("staff:{staff}"),
        note,
    )
    .await?;
    let title = format!("Order #{} marked returned", held.number);
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderReturned,
        &title,
        note,
    )
    .await?;
    transaction.commit().await?;
    Ok(true)
}

#[derive(Debug, Default)]
pub struct Restocked {
    pub changed: bool,
    pub pieces: i64,
    /// Products that are not counted: nothing to add for them.
    pub uncounted: Vec<String>,
}

/// A returned parcel's goods are back on the shelf: once, however often it is pressed.
pub async fn restock(db: &PgPool, order: Uuid, staff: Uuid) -> Result<Restocked, ShipError> {
    let mut transaction = db.begin().await?;
    let held = hold(&mut transaction, order).await?;
    if held.from != Status::Returned {
        return Err(ShipError::Invalid(
            "Only a parcel that came back can be put back on the shelf".to_owned(),
        ));
    }
    if held.restocked {
        return Ok(Restocked::default());
    }
    // marked first, in the same transaction: a second press waits on the order row and then finds it done
    sqlx::query("UPDATE orders SET restocked_at = now(), updated_at = now() WHERE id = $1")
        .bind(order)
        .execute(&mut *transaction)
        .await?;
    let mut done = Restocked {
        changed: true,
        ..Restocked::default()
    };
    let mut uncounted = BTreeMap::new();
    for (variant, quantity, title) in held_lines(&mut transaction, order).await? {
        if quantity > 0_i32
            && db::stock::came_back(&mut transaction, variant, quantity, order, staff).await?
        {
            done.pieces = done.pieces.saturating_add(i64::from(quantity));
        } else {
            uncounted.insert(title, ());
        }
    }
    done.uncounted = uncounted.into_keys().collect();
    let title = format!("Returned parcel #{}", held.number);
    let mut detail = format!("{} pieces back on the shelf", done.pieces);
    if !done.uncounted.is_empty() {
        detail.push_str(&format!("; not counted: {}", done.uncounted.join(", ")));
    }
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::OrderRestocked,
        &title,
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(done)
}

/// What one round of asking the couriers found.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Synced {
    /// Parcels asked about.
    pub tried: i64,
    /// Orders whose status changed.
    pub changed: i64,
    /// Parcels the courier could not tell about.
    pub failed: i64,
}

/// Asks the couriers about every parcel on its way and applies what they say (spec/02 J1). Placeholder parcels and
/// couriers without keys are not asked. A courier's report can never reopen a delivered or returned order.
pub async fn sync(db: &PgPool, couriers: &Couriers) -> sqlx::Result<Synced> {
    let parcels: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT s.order_id, s.courier, s.consignment_id FROM shipments s JOIN orders o ON o.id = s.order_id
         WHERE s.state = 'booked' AND NOT s.placeholder AND o.status IN ('booked', 'in_transit')
         ORDER BY s.booked_at, s.id",
    )
    .fetch_all(db)
    .await?;
    let mut synced = Synced::default();
    for (order, name, consignment) in parcels {
        let Some(which) = Courier::parse(&name).filter(|c| couriers.connected(*c)) else {
            continue;
        };
        synced.tried = synced.tried.saturating_add(1);
        let word = match couriers.status(which, &consignment).await {
            Ok(word) => word,
            Err(error) => {
                synced.failed = synced.failed.saturating_add(1);
                tracing::warn!(%order, courier = which.as_str(), %error, "a courier could not tell a parcel's status");
                continue;
            }
        };
        if apply_report(db, order, which, &word).await? {
            synced.changed = synced.changed.saturating_add(1);
        }
    }
    if synced.tried >= 3 && synced.failed >= synced.tried {
        tracing::error!(
            tried = synced.tried,
            "courier status check is failing for every parcel"
        );
    }
    Ok(synced)
}

/// A courier's own call about a parcel (webhook, spec/02 E12, E13). Only a parcel booked through the shop with this
/// courier and still on its way is looked at: a late report about a delivered or returned order changes nothing, not
/// even the courier's last word kept with it. `None`: no such parcel on its way; `Some(changed)` otherwise.
pub async fn webhook_report(
    db: &PgPool,
    which: Courier,
    consignment: &str,
    word: &str,
) -> sqlx::Result<Option<bool>> {
    let order: Option<Uuid> = sqlx::query_scalar(
        "SELECT s.order_id FROM shipments s JOIN orders o ON o.id = s.order_id
         WHERE s.courier = $1 AND s.consignment_id = $2 AND s.state = 'booked' AND NOT s.placeholder
           AND o.status IN ('booked', 'in_transit')",
    )
    .bind(which.as_str())
    .bind(consignment)
    .fetch_optional(db)
    .await?;
    match order {
        None => Ok(None),
        Some(order) => apply_report(db, order, which, word).await.map(Some),
    }
}

/// One courier's word about one parcel. Returns whether the order's status changed.
pub async fn apply_report(
    db: &PgPool,
    order: Uuid,
    which: Courier,
    word: &str,
) -> Result<bool, sqlx::Error> {
    let mut transaction = db.begin().await?;
    let held = match hold(&mut transaction, order).await {
        Ok(held) => held,
        Err(ShipError::Database(error)) => return Err(error),
        Err(_) => return Ok(false),
    };
    // finished meanwhile (delivered by hand, returned): a late word must not overwrite what is kept
    if !matches!(held.from, Status::Booked | Status::InTransit) {
        transaction.rollback().await?;
        return Ok(false);
    }
    sqlx::query("UPDATE shipments SET courier_status = $2, checked_at = now() WHERE order_id = $1")
        .bind(order)
        .bind(courier::cut(word, 200))
        .execute(&mut *transaction)
        .await?;
    let changed = match courier::report(which, word) {
        None => false,
        Some(to) => match transition(held.from, to, Actor::Courier, held.restocked) {
            Ok(Outcome::Changed { .. }) => {
                write_status(
                    &mut transaction,
                    order,
                    held.from,
                    to,
                    &format!("courier:{}", which.as_str()),
                    Some(word),
                )
                .await?;
                true
            }
            Ok(Outcome::Unchanged) | Err(_) => false,
        },
    };
    transaction.commit().await?;
    Ok(changed)
}
