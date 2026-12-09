//! The order desk, the owner's. Amounts are paisa.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::carts::CartError;
use crate::couriers::{Couriers, History};
use crate::db;
use crate::db::order::{Earlier, Event, Filter, Item, Order, Shipment};
use crate::domain::counter;
use crate::domain::courier::{self, Courier};
use crate::domain::order::{AdvanceMethod, CallResult, Channel, Status};
use crate::domain::phone::Phone;
use crate::domain::risk;
use crate::domain::totals::INSIDE_DHAKA_DISTRICT;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;
use crate::orders::{self, AdvanceError, CallError, DecideError, PlaceError, Placed};
use crate::shipping::{self, ShipError};

impl From<DecideError> for ApiError {
    fn from(error: DecideError) -> Self {
        let message = error.to_string();
        match error {
            DecideError::NotFound => ApiError::not_found("Order not found"),
            DecideError::Refused(_) | DecideError::Unsupported => ApiError::invalid(message),
            DecideError::Database(error) => error.into(),
        }
    }
}

impl From<ShipError> for ApiError {
    fn from(error: ShipError) -> Self {
        let message = error.to_string();
        match error {
            ShipError::NotFound => ApiError::not_found("Order not found"),
            ShipError::Refused(_)
            | ShipError::Invalid(_)
            | ShipError::Busy
            | ShipError::Courier(_) => ApiError::invalid(message),
            ShipError::Database(error) => error.into(),
        }
    }
}

/// The order's parcel.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderParcel)]
struct Parcel {
    /// `steadfast`, `pathao`, `carrybee`, or a name typed by hand (`manual`: none given).
    courier: String,
    /// The name to show and print.
    label: String,
    /// `booking` (being asked now), `booked`, or `by_hand`.
    state: String,
    /// Recorded without asking the courier: its keys are not set on the server.
    placeholder: bool,
    consignment_id: Option<String>,
    tracking_code: Option<String>,
    tracking_url: Option<String>,
    /// The courier's own last word.
    courier_status: String,
    booked_at: Option<DateTime<Utc>>,
    checked_at: Option<DateTime<Utc>>,
}

fn parcel(shipment: &Shipment) -> Parcel {
    Parcel {
        courier: shipment.courier.clone(),
        label: courier::label(&shipment.courier),
        state: shipment.state.clone(),
        placeholder: shipment.placeholder,
        consignment_id: shipment.consignment_id.clone(),
        tracking_code: shipment.tracking_code.clone(),
        tracking_url: shipment.tracking_url.clone(),
        courier_status: shipment.courier_status.clone(),
        booked_at: shipment.booked_at,
        checked_at: shipment.checked_at,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Order)]
struct Shown {
    id: Uuid,
    number: i64,
    status: String,
    created_at: DateTime<Utc>,
    first_name: String,
    last_name: String,
    phone: String,
    address: String,
    area: String,
    district: String,
    division: String,
    email: Option<String>,
    note: String,
    subtotal_paisa: i64,
    discount_paisa: i64,
    /// The discount code that gave the discount.
    discount_code: Option<String>,
    delivery_paisa: i64,
    total_paisa: i64,
    /// The cash to collect on delivery: the total, less `advance`.
    due_paisa: i64,
    /// The delivery charge, when it was paid in advance.
    advance: Option<Advance>,
    /// `web` or `app` (the website), or `messenger`, `whatsapp`, `phone`, `other` (typed in by the shop).
    source: String,
    /// Cash on delivery: paid once delivered.
    paid: bool,
    delivered_at: Option<DateTime<Utc>>,
    /// A returned parcel's goods are back on the shelf.
    restocked_at: Option<DateTime<Utc>>,
    shipment: Option<Parcel>,
    items: Vec<Line>,
    /// What this mobile number did with its earlier orders.
    risk: Risk,
    #[serde(skip_serializing_if = "Option::is_none")]
    events: Option<Vec<Change>>,
    /// Calls that did not settle the order, oldest first.
    calls: Vec<Call>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderAdvance)]
struct Advance {
    amount_paisa: i64,
    /// `bkash` or `nagad`.
    method: String,
    trx_id: String,
    by: String,
    received_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderCall)]
struct Call {
    /// `no_answer` or `call_later`.
    outcome: String,
    note: String,
    by: String,
    created_at: DateTime<Utc>,
}

/// Before ringing: what the same mobile number did with the orders it placed before this one (spec/02 R50, without
/// the courier's record).
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderRisk)]
struct Risk {
    /// Earlier orders from this number, open ones too.
    earlier: i64,
    delivered: i64,
    /// Cancelled, or returned by the courier.
    refused: i64,
    /// `new` (first order), `low`, `medium` or `high`: worth a warning only when `high`.
    level: String,
}

fn risk_of(order: Uuid, earlier: &[Earlier]) -> Risk {
    let found =
        earlier
            .iter()
            .find(|e| e.order_id == order)
            .map_or_else(risk::Earlier::default, |e| risk::Earlier {
                orders: e.orders,
                delivered: e.delivered,
                refused: e.refused,
            });
    Risk {
        earlier: found.orders,
        delivered: found.delivered,
        refused: found.refused,
        level: risk::level(found).as_str().to_owned(),
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderLine)]
struct Line {
    title: String,
    variant_title: String,
    sku: Option<String>,
    quantity: i32,
    unit_price_paisa: i64,
    thumbnail: Option<String>,
    /// The bundle it was sold in.
    bundle: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderEvent)]
struct Change {
    from_status: Option<String>,
    to_status: String,
    by: String,
    note: Option<String>,
    created_at: DateTime<Utc>,
}

/// How many orders stand in each of the desk's tabs, whatever the list is narrowed to.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderCounts)]
struct Counts {
    all: i64,
    /// To confirm.
    pending: i64,
    /// To ship.
    confirmed: i64,
    /// Booked or on the way.
    with_courier: i64,
    returned: i64,
    delivered: i64,
    cancelled: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderList)]
struct List {
    counts: Counts,
    orders: Vec<Shown>,
    count: i64,
    offset: u32,
    limit: u32,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderOne)]
struct One {
    order: Shown,
}

/// What staff wrote down about the orders being shown.
struct Noted {
    calls: Vec<db::order::Call>,
    advances: Vec<db::order::Advance>,
}

async fn noted(db: &PgPool, orders: &[Uuid]) -> sqlx::Result<Noted> {
    Ok(Noted {
        calls: db::order::calls(db, orders).await?,
        advances: db::order::advances(db, orders).await?,
    })
}

fn shown(
    order: Order,
    items: &[Item],
    parcels: &[Shipment],
    earlier: &[Earlier],
    noted: &Noted,
    events: Option<Vec<Event>>,
    public_url: &str,
) -> Shown {
    let items = items
        .iter()
        .filter(|item| item.order_id == order.id)
        .map(|item| Line {
            title: item.title.clone(),
            variant_title: item.variant_title.clone(),
            sku: item.sku.clone(),
            quantity: item.quantity,
            unit_price_paisa: item.unit_price_paisa,
            bundle: item.bundle_title.clone(),
            thumbnail: item
                .thumbnail
                .as_ref()
                .map(|path| format!("{public_url}{path}")),
        })
        .collect();
    let shipment = parcels
        .iter()
        .find(|shipment| shipment.order_id == order.id)
        .map(parcel);
    let calls = noted
        .calls
        .iter()
        .filter(|call| call.order_id == order.id)
        .map(|call| Call {
            outcome: call.outcome.clone(),
            note: call.note.clone(),
            by: call.by.clone(),
            created_at: call.created_at,
        })
        .collect();
    let advance = noted
        .advances
        .iter()
        .find(|advance| advance.order_id == order.id)
        .map(|advance| Advance {
            amount_paisa: advance.amount_paisa,
            method: advance.method.clone(),
            trx_id: advance.trx_id.clone(),
            by: advance.by.clone(),
            received_at: advance.received_at,
        });
    Shown {
        advance,
        due_paisa: order.due_paisa,
        calls,
        risk: risk_of(order.id, earlier),
        paid: order.status == Status::Delivered.as_str(),
        delivered_at: order.delivered_at,
        restocked_at: order.restocked_at,
        shipment,
        id: order.id,
        number: order.number,
        status: order.status,
        created_at: order.created_at,
        first_name: order.first_name,
        last_name: order.last_name,
        phone: order.phone,
        address: order.address,
        area: order.area,
        district: order.district,
        division: order.division,
        email: order.email,
        note: order.note,
        subtotal_paisa: order.subtotal_paisa,
        discount_paisa: order.discount_paisa,
        discount_code: order.discount_code,
        delivery_paisa: order.delivery_paisa,
        total_paisa: order.total_paisa,
        source: order.source,
        items,
        events: events.map(|events| {
            events
                .into_iter()
                .map(|e| Change {
                    from_status: e.from_status,
                    to_status: e.to_status,
                    by: e.by,
                    note: e.note,
                    created_at: e.created_at,
                })
                .collect()
        }),
    }
}

/// `12`, `#12`, or `ORD12` as printed under the barcode on invoices, slips and labels.
/// What a person types in the search box: an order number (`12` or `#12`), a mobile number, or part of a name, an
/// address, a district or a product.
fn order_number(typed: &str) -> Result<i64, std::num::ParseIntError> {
    let bare = typed.trim_start_matches('#');
    let bare = match bare.get(..3) {
        Some(prefix) if prefix.eq_ignore_ascii_case("ord") => bare.get(3..).unwrap_or_default(),
        _ => bare,
    };
    bare.parse()
}

/// The With courier tab: booked or on the way.
const WITH_COURIER: &str = "with_courier";

fn filter(
    status: Option<&str>,
    typed: Option<&str>,
    area: Option<&str>,
) -> Result<Filter, ApiError> {
    let status = status
        .map(|word| {
            if word == WITH_COURIER {
                return Ok(vec![
                    Status::Booked.as_str().to_owned(),
                    Status::InTransit.as_str().to_owned(),
                ]);
            }
            Status::parse(word)
                .map(|status| vec![status.as_str().to_owned()])
                .ok_or_else(|| ApiError::invalid("Invalid request: unknown status"))
        })
        .transpose()?;
    let inside_dhaka = match area.map(str::trim).filter(|word| !word.is_empty()) {
        None => None,
        Some("inside") => Some(true),
        Some("outside") => Some(false),
        Some(_) => {
            return Err(ApiError::invalid(
                "Invalid request: area is inside or outside",
            ));
        }
    };
    let mut filter = Filter {
        status,
        inside_dhaka,
        ..Filter::default()
    };
    let Some(typed) = typed.map(str::trim).filter(|text| !text.is_empty()) else {
        return Ok(filter);
    };
    if let Ok(phone) = Phone::parse(typed) {
        filter.phone = Some(phone.as_str().to_owned());
    } else if let Ok(number) = order_number(typed) {
        filter.number = Some(number);
    } else {
        filter.words = Some(typed.to_owned());
    }
    Ok(filter)
}

#[utoipa::path(
    get,
    operation_id = "orders_list",
    path = "/admin/orders",
    params(("status" = Option<String>, Query, description = "a status, or `with_courier` (booked or on the way)"), ("q" = Option<String>, Query, description = "an order number, a mobile number, or part of a name, address, area, district or product"), ("area" = Option<String>, Query, description = "`inside` or `outside` Dhaka"), ("limit" = Option<u32>, Query), ("offset" = Option<u32>, Query)),
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(20, 100)?;
    let filter = filter(params.one("status"), params.one("q"), params.one("area"))?;
    let (found, count) = db::order::page(
        &db,
        &filter,
        INSIDE_DHAKA_DISTRICT,
        i64::from(limit),
        i64::from(offset),
    )
    .await?;
    let ids: Vec<Uuid> = found.iter().map(|order| order.id).collect();
    let items = db::order::items(&db, &ids).await?;
    let parcels = db::order::shipments(&db, &ids).await?;
    let earlier = db::order::earlier(&db, &ids).await?;
    let noted = noted(&db, &ids).await?;
    let tabs = db::order::tab_counts(&db).await?;
    let of = |status: Status| {
        tabs.iter()
            .find(|(name, _)| name == status.as_str())
            .map_or(0_i64, |(_, count)| *count)
    };
    let all = tabs
        .iter()
        .fold(0_i64, |sum, (_, count)| sum.saturating_add(*count));

    Ok(Json(List {
        counts: Counts {
            all,
            pending: of(Status::Pending),
            confirmed: of(Status::Confirmed),
            with_courier: of(Status::Booked).saturating_add(of(Status::InTransit)),
            returned: of(Status::Returned),
            delivered: of(Status::Delivered),
            cancelled: of(Status::Cancelled),
        },
        orders: found
            .into_iter()
            .map(|order| {
                shown(
                    order,
                    &items,
                    &parcels,
                    &earlier,
                    &noted,
                    None,
                    &settings.public_url,
                )
            })
            .collect(),
        count,
        offset,
        limit,
    }))
}

fn order_id(text: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(text).map_err(|_| ApiError::not_found("Order not found"))
}

async fn whole(db: &PgPool, settings: &Settings, id: Uuid) -> Result<Shown, ApiError> {
    let order = db::order::by_id(db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("Order not found"))?;
    let items = db::order::items(db, &[id]).await?;
    let events = db::order::events(db, id).await?;
    let parcels = db::order::shipments(db, &[id]).await?;
    let earlier = db::order::earlier(db, &[id]).await?;
    let noted = noted(db, &[id]).await?;
    Ok(shown(
        order,
        &items,
        &parcels,
        &earlier,
        &noted,
        Some(events),
        &settings.public_url,
    ))
}

#[utoipa::path(
    get,
    operation_id = "orders_one",
    path = "/admin/orders/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(One {
        order: whole(&db, &settings, order_id(&id)?).await?,
    }))
}

#[derive(Serialize, Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = TypedOrderItem)]
pub struct TypedItem {
    variant_id: Uuid,
    #[validate(range(min = 1_i32, max = 100_i32))]
    quantity: i32,
}

/// An order taken on Messenger, WhatsApp or the phone. No prices: the server works them out.
#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct TypedOrder {
    /// A new one for each new order; sending the same one again finds the order it made.
    request_id: Uuid,
    /// `messenger`, `whatsapp`, `phone` or `other`.
    channel: String,
    #[validate(length(max = 100_u64))]
    name: String,
    #[validate(length(max = 30_u64))]
    phone: String,
    #[validate(length(max = 500_u64))]
    address: String,
    #[validate(length(max = 100_u64))]
    district: String,
    #[serde(default)]
    #[validate(length(max = 500_u64))]
    note: String,
    /// The buyer has already agreed: the order starts confirmed.
    #[serde(default)]
    confirmed: bool,
    #[validate(length(min = 1_u64, max = 50_u64), nested)]
    items: Vec<TypedItem>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = TypedOrderMade)]
struct Made {
    id: Uuid,
    number: i64,
    total_paisa: i64,
    /// False when this save had already made the order.
    created: bool,
}

/// What to tell the person typing. Nothing of a refused order stays.
fn refused(error: PlaceError) -> ApiError {
    match error {
        PlaceError::Database(error) | PlaceError::Cart(CartError::Database(error)) => error.into(),
        PlaceError::Sums(error) => ApiError::internal(&error),
        PlaceError::Cart(CartError::OutOfStock) | PlaceError::OutOfStock => {
            ApiError::invalid("Not enough of an item is in stock")
        }
        PlaceError::Cart(CartError::Unavailable) | PlaceError::Gone => {
            ApiError::invalid("An item is not on sale. Publish it first")
        }
        PlaceError::Empty => ApiError::invalid("Add at least one item"),
        PlaceError::Incomplete => ApiError::invalid("Give the name, address and district"),
        other => ApiError::invalid(other.to_string()),
    }
}

/// Who may call: the owner, like the rest of the order desk.
#[utoipa::path(
    post,
    operation_id = "orders_enter",
    path = "/admin/orders",
    request_body = TypedOrder,
    responses((status = 200, body = Made), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn enter(
    State(db): State<PgPool>,
    Extension(who): Extension<SignedIn>,
    Body(typed): Body<TypedOrder>,
) -> Result<impl IntoResponse, ApiError> {
    let channel = Channel::parse(&typed.channel)
        .ok_or_else(|| ApiError::invalid("Choose where the order was taken"))?;
    let items: Vec<(Uuid, i32)> = typed
        .items
        .iter()
        .map(|item| (item.variant_id, item.quantity))
        .collect();
    let placed = orders::enter(
        &db,
        who.staff.id,
        &orders::Typed {
            request: typed.request_id,
            channel,
            name: &typed.name,
            phone: &typed.phone,
            address: &typed.address,
            district: &typed.district,
            note: &typed.note,
            confirmed: typed.confirmed,
            items: &items,
        },
    )
    .await
    .map_err(refused)?;
    let (id, created) = match placed {
        Placed::New(id) => (id, true),
        Placed::Already(id) => (id, false),
    };
    let order = db::order::by_id(&db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("Order not found"))?;
    Ok(Json(Made {
        id,
        number: order.number,
        total_paisa: order.total_paisa,
        created,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct Decision {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 500_u64))]
    note: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderDecided)]
struct Decided {
    /// False when it was already so.
    changed: bool,
    /// What the customer is told by SMS about this step: `queued` (an SMS is on its way), `not_connected` (written
    /// down, not sent: SMS is not connected on the server), `off` (this message is switched off in Messages) or
    /// `none` (nothing changed, or this step sends no SMS).
    sms: String,
    order: Shown,
}

/// What [`Decided::sms`] says for an order that has just reached `status`.
async fn sms_said(
    db: &PgPool,
    settings: &Settings,
    changed: bool,
    status: &str,
) -> Result<String, ApiError> {
    let template = crate::jobs::order_step(&format!("order_{status}"))
        .and_then(|step| crate::domain::messages::template(&format!("sms.{step}")));
    let said = match template {
        Some(template) if changed => {
            if !db::messages::wording(db, template).await?.enabled {
                "off"
            } else if settings.messaging.sms_connection().connected {
                "queued"
            } else {
                "not_connected"
            }
        }
        _ => "none",
    };
    Ok(said.to_owned())
}

/// The answer after an action: the order as it is now, and what the customer will hear.
async fn decided(
    db: &PgPool,
    settings: &Settings,
    changed: bool,
    id: Uuid,
) -> Result<Decided, ApiError> {
    let order = whole(db, settings, id).await?;
    Ok(Decided {
        changed,
        sms: sms_said(db, settings, changed, &order.status).await?,
        order,
    })
}

async fn decide(
    db: PgPool,
    settings: Arc<Settings>,
    by: SignedIn,
    id: String,
    to: Status,
    decision: Decision,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let note = decision.note.filter(|note| !note.is_empty());
    let changed = orders::decide(&db, id, to, by.staff.id, note.as_deref()).await?;
    Ok(Json(decided(&db, &settings, changed, id).await?))
}

#[utoipa::path(
    post,
    operation_id = "orders_confirm",
    path = "/admin/orders/{id}/confirm",
    params(("id" = String, Path)),
    request_body = Decision,
    responses((status = 200, body = Decided), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn confirm(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(decision): Body<Decision>,
) -> Result<impl IntoResponse, ApiError> {
    decide(db, settings, by, id, Status::Confirmed, decision).await
}

#[utoipa::path(
    post,
    operation_id = "orders_cancel",
    path = "/admin/orders/{id}/cancel",
    params(("id" = String, Path)),
    request_body = Decision,
    responses((status = 200, body = Decided), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn cancel(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(decision): Body<Decision>,
) -> Result<impl IntoResponse, ApiError> {
    decide(db, settings, by, id, Status::Cancelled, decision).await
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = OrderCallDone)]
pub struct CallDone {
    /// One press of the button, so that a repeat is one call.
    request_id: Uuid,
    /// `no_answer` or `call_later`.
    outcome: String,
    #[serde(default, deserialize_with = "extract::trimmed")]
    #[validate(length(max = 500_u64))]
    note: String,
}

/// Who may call: the owner, like the rest of the order desk.
#[utoipa::path(
    post,
    operation_id = "orders_call",
    path = "/admin/orders/{id}/calls",
    params(("id" = String, Path)),
    request_body = CallDone,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn call(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(done): Body<CallDone>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let result = CallResult::parse(&done.outcome)
        .ok_or_else(|| ApiError::invalid("Choose what came of the call"))?;
    orders::record_call(&db, id, by.staff.id, done.request_id, result, &done.note)
        .await
        .map_err(|error| match error {
            CallError::NotFound => ApiError::not_found("Order not found"),
            CallError::NotWaiting => ApiError::invalid(error.to_string()),
            CallError::Database(error) => error.into(),
        })?;
    Ok(Json(One {
        order: whole(&db, &settings, id).await?,
    }))
}

/// No amount is sent: the shop takes the order's own delivery charge.
#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = OrderAdvanceTaken)]
pub struct AdvanceTaken {
    /// One press of the button, so that a repeat records one advance.
    request_id: Uuid,
    /// `bkash` or `nagad`.
    method: String,
    #[validate(length(max = 40_u64))]
    trx_id: String,
}

impl From<AdvanceError> for ApiError {
    fn from(error: AdvanceError) -> Self {
        let message = error.to_string();
        match error {
            AdvanceError::NotFound => ApiError::not_found("Order not found"),
            AdvanceError::Used | AdvanceError::UsedAtCounter(_) => ApiError::duplicate(message),
            AdvanceError::Database(error) => error.into(),
            AdvanceError::TooLate
            | AdvanceError::Already
            | AdvanceError::FreeDelivery
            | AdvanceError::Stale => ApiError::invalid(message),
        }
    }
}

/// Who may call: the owner, like the rest of the order desk.
#[utoipa::path(
    post,
    operation_id = "orders_advance",
    path = "/admin/orders/{id}/advance",
    params(("id" = String, Path)),
    request_body = AdvanceTaken,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn advance(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(taken): Body<AdvanceTaken>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let method = AdvanceMethod::parse(&taken.method)
        .ok_or_else(|| ApiError::invalid("Choose how the money came"))?;
    let trx = counter::bkash_trx(&taken.trx_id)
        .ok_or_else(|| ApiError::invalid("Type the transaction ID: 8 to 12 letters and digits"))?;
    orders::take_advance(&db, id, by.staff.id, taken.request_id, method, &trx).await?;
    Ok(Json(One {
        order: whole(&db, &settings, id).await?,
    }))
}

/// Who may call: the owner.
#[utoipa::path(
    post,
    operation_id = "orders_advance_return",
    path = "/admin/orders/{id}/advance/return",
    params(("id" = String, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn advance_return(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    orders::give_advance_back(&db, id, by.staff.id).await?;
    Ok(Json(One {
        order: whole(&db, &settings, id).await?,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierHistory)]
struct SteadfastHistory {
    /// False: Steadfast's keys are not set on the server, and nothing was asked.
    connected: bool,
    /// Whole percent of finished parcels; null when none has finished.
    delivered_percent: Option<i64>,
    cancelled_percent: Option<i64>,
    /// `none`, `low` (1 to 5 parcels), `medium` (6 to 20), `high` (21 to 200) or `very_high`; "" when not asked.
    volume: String,
    reports: i64,
}

/// What Steadfast says of this order's mobile number, asked when the owner presses for it. It only advises: nothing
/// is stored or changed. Who may call: the owner.
#[utoipa::path(
    get,
    operation_id = "orders_courier_history",
    path = "/admin/orders/{id}/courier-history",
    params(("id" = String, Path)),
    responses((status = 200, body = SteadfastHistory), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn courier_history(
    State(db): State<PgPool>,
    State(couriers): State<Arc<Couriers>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let order = db::order::by_id(&db, order_id(&id)?)
        .await?
        .ok_or_else(|| ApiError::not_found("Order not found"))?;
    let connected = couriers.connected(Courier::Steadfast);
    let found = if connected {
        couriers
            .history(&order.phone)
            .await
            .map_err(|error| ApiError::invalid(error.to_string()))?
    } else {
        History::default()
    };
    Ok(Json(SteadfastHistory {
        connected,
        delivered_percent: found.delivered_percent,
        cancelled_percent: found.cancelled_percent,
        volume: found.volume,
        reports: found.reports,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct Booking {
    /// `steadfast`, `pathao` or `carrybee`. Not sent: the shop's default courier.
    #[serde(default)]
    courier: Option<String>,
    /// For the rider. Sent to the courier.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 300_u64))]
    note: Option<String>,
}

#[utoipa::path(
    post,
    operation_id = "orders_book",
    path = "/admin/orders/{id}/book",
    params(("id" = String, Path)),
    request_body = Booking,
    responses((status = 200, body = Decided), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn book(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    State(couriers): State<Arc<Couriers>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(booking): Body<Booking>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let which = match booking
        .courier
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        None => couriers
            .offered()
            .first()
            .copied()
            .ok_or_else(|| ApiError::invalid("No courier is offered"))?,
        Some(name) => Courier::parse(name)
            .ok_or_else(|| ApiError::invalid("Invalid request: unknown courier"))?,
    };
    let note = booking.note.unwrap_or_default();
    let changed = shipping::book(&db, &couriers, id, which, &note, by.staff.id).await?;
    Ok(Json(decided(&db, &settings, changed, id).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct HandDelivery {
    /// Which courier carried it, or any name typed by hand. Not sent: none given.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 40_u64))]
    courier: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 40_u64))]
    tracking: Option<String>,
}

#[utoipa::path(
    post,
    operation_id = "orders_delivered",
    path = "/admin/orders/{id}/delivered",
    params(("id" = String, Path)),
    request_body = HandDelivery,
    responses((status = 200, body = Decided), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn delivered(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(hand): Body<HandDelivery>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let changed = shipping::deliver_by_hand(
        &db,
        id,
        hand.courier.as_deref(),
        hand.tracking.as_deref(),
        by.staff.id,
    )
    .await?;
    Ok(Json(decided(&db, &settings, changed, id).await?))
}

#[utoipa::path(
    post,
    operation_id = "orders_returned",
    path = "/admin/orders/{id}/returned",
    params(("id" = String, Path)),
    request_body = Decision,
    responses((status = 200, body = Decided), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn returned(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(decision): Body<Decision>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let note = decision.note.filter(|note| !note.is_empty());
    let changed = shipping::mark_returned(&db, id, note.as_deref(), by.staff.id).await?;
    Ok(Json(decided(&db, &settings, changed, id).await?))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = OrderRestocked)]
struct Restocked {
    /// False when the goods were already back.
    changed: bool,
    /// Pieces added to the shelf now.
    pieces: i64,
    /// Products not counted in stock: nothing was added for them.
    uncounted: Vec<String>,
    order: Shown,
}

#[utoipa::path(
    post,
    operation_id = "orders_restock",
    path = "/admin/orders/{id}/restock",
    params(("id" = String, Path)),
    responses((status = 200, body = Restocked), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn restock(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let id = order_id(&id)?;
    let done = shipping::restock(&db, id, by.staff.id).await?;
    Ok(Json(Restocked {
        changed: done.changed,
        pieces: done.pieces,
        uncounted: done.uncounted,
        order: whole(&db, &settings, id).await?,
    }))
}
