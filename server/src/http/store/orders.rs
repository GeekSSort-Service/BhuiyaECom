//! Placing an order and reading it on the thank-you page.

use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, header};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{Map, Value, json};
use sqlx::PgPool;
use uuid::Uuid;

use super::cart::{Address, option_name};
use super::checkout::CASH_ON_DELIVERY;
use crate::db;
use crate::db::order::{Item, Order, Shipment};
use crate::domain::courier;
use crate::domain::money::Money;
use crate::domain::phone::Phone;
use crate::domain::totals::Zone;
use crate::http::Settings;
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;
use crate::http::limit::Limiter;
use crate::http::wire::{self, Taka};
use crate::orders::{self, PlaceError, Placed};

pub const ORDER: &str = wire::ORDER;
const LINE: &str = "ordli";
const HOLDER: &str = "x-kc-order-cart";

/// At most 20 new orders from one address in 10 minutes: enough for a family or an office behind one address, too few
/// to fill the order desk with rubbish.
pub struct OrderLimit(Limiter);

impl Default for OrderLimit {
    fn default() -> Self {
        OrderLimit(Limiter::new(20, Duration::from_secs(10 * 60)))
    }
}

impl From<PlaceError> for ApiError {
    fn from(error: PlaceError) -> Self {
        let message = error.to_string();
        match error {
            PlaceError::OutOfStock => {
                ApiError::not_allowed("Some variant does not have the required inventory")
            }
            PlaceError::Empty
            | PlaceError::Phone
            | PlaceError::Incomplete
            | PlaceError::Delivery
            | PlaceError::Gone
            | PlaceError::CodeGone(_)
            | PlaceError::CodeMinimum(..)
            | PlaceError::BundleGone(_) => ApiError::invalid(message),
            PlaceError::Sums(error) => ApiError::internal(&error),
            PlaceError::Cart(error) => error.into(),
            PlaceError::Database(error) => error.into(),
        }
    }
}

#[derive(Serialize)]
struct Shown {
    id: String,
    display_id: i64,
    created_at: DateTime<Utc>,
    status: &'static str,
    currency_code: &'static str,
    item_subtotal: Taka,
    discount_total: Taka,
    shipping_total: Taka,
    tax_total: Taka,
    total: Taka,
    customer_id: Option<()>,
    metadata: Value,
    shipping_address: Address,
    shipping_methods: Vec<Method>,
    payment_collections: Value,
    items: Vec<Line>,
}

#[derive(Serialize)]
struct Method {
    name: &'static str,
    amount: Taka,
}

#[derive(Serialize)]
struct Line {
    id: String,
    title: String,
    product_title: String,
    product_handle: String,
    product_id: String,
    variant_id: String,
    thumbnail: Option<String>,
    quantity: i32,
    unit_price: Taka,
    compare_at_unit_price: Option<Taka>,
    is_tax_inclusive: bool,
    tax_lines: [(); 0],
    metadata: Map<String, Value>,
}

/// Where the parcel is, in the words the website reads its stage from (spec/01 §3.7): `delivered`, `returned`, else
/// "on the way". `None` before the order leaves the shop, and for a cancelled order.
fn parcel(status: &str, shipment: Option<Shipment>) -> Value {
    if !matches!(status, "booked" | "in_transit" | "delivered" | "returned") {
        return Value::Null;
    }
    // a parcel row is made at booking; without one the stage is still told
    let (name, code, url) = shipment.map_or((None, None, None), |s| {
        (
            Some(courier::label(&s.courier)),
            s.tracking_code,
            s.tracking_url,
        )
    });
    json!({ "name": name, "status": status, "tracking_code": code, "tracking_url": url })
}

fn shown(order: Order, items: Vec<Item>, shipment: Option<Shipment>, public_url: &str) -> Shown {
    // the prices held the tax: what the customer pays is the price shown
    let inclusive = order.tax_included && order.tax_paisa > 0;
    // the website's words: "canceled" with one l; whether it was confirmed is told apart in the metadata
    let (status, confirmation) = match order.status.as_str() {
        "cancelled" => ("canceled", "cancelled"),
        "pending" => ("pending", "pending"),
        _ => ("pending", "confirmed"),
    };
    let zone = Zone::of_district(&order.district);
    let mut metadata = match parcel(&order.status, shipment) {
        Value::Null => json!({ "kc_confirmation": confirmation }),
        courier => json!({ "kc_confirmation": confirmation, "kc_courier": courier }),
    };
    if order.due_paisa < order.total_paisa
        && let Some(object) = metadata.as_object_mut()
    {
        let paid = Money::from_paisa(order.total_paisa.saturating_sub(order.due_paisa));
        object.insert(
            "kc_advance".to_owned(),
            json!({ "paid": Taka(paid), "to_pay": Taka::paisa(order.due_paisa) }),
        );
    }
    Shown {
        id: wire::id(ORDER, order.id),
        display_id: order.number,
        created_at: order.created_at,
        status,
        currency_code: crate::domain::locale::CURRENCY_LOWER,
        item_subtotal: Taka::paisa(order.subtotal_paisa),
        discount_total: Taka::paisa(order.discount_paisa),
        shipping_total: Taka::paisa(order.delivery_paisa),
        tax_total: Taka::paisa(order.tax_paisa),
        total: Taka::paisa(order.total_paisa),
        customer_id: None,
        metadata,
        shipping_address: Address {
            first_name: order.first_name,
            last_name: order.last_name,
            phone: order.phone,
            address_1: order.address,
            address_2: order.area,
            city: order.district,
            province: order.division,
            postal_code: String::new(),
            country_code: "bd".to_owned(),
        },
        shipping_methods: vec![Method {
            name: option_name(zone),
            amount: Taka::paisa(order.delivery_paisa),
        }],
        payment_collections: json!([{ "payments": [{ "provider_id": CASH_ON_DELIVERY }] }]),
        items: items
            .into_iter()
            .map(|item| Line {
                id: wire::id(LINE, item.id),
                title: item.title.clone(),
                product_title: item.title,
                product_handle: item.product_handle,
                product_id: wire::id(wire::PRODUCT, item.product_id),
                variant_id: wire::id(wire::VARIANT, item.variant_id),
                thumbnail: item.thumbnail.map(|path| format!("{public_url}{path}")),
                quantity: item.quantity,
                unit_price: Taka::paisa(item.unit_price_paisa),
                compare_at_unit_price: item.compare_at_paisa.map(Taka::paisa),
                is_tax_inclusive: inclusive,
                tax_lines: [],
                metadata: super::bundles::marks(
                    item.bundle_id,
                    item.bundle_title,
                    item.bundle_group,
                ),
            })
            .collect(),
    }
}

async fn whole(db: &PgPool, order: Order, public_url: &str) -> Result<Shown, ApiError> {
    let items = db::order::items(db, &[order.id]).await?;
    let shipment = db::order::shipments(db, &[order.id])
        .await?
        .into_iter()
        .next();
    Ok(shown(order, items, shipment, public_url))
}

#[derive(Serialize)]
struct Completed {
    r#type: &'static str,
    order: Shown,
}

/// `POST /store/carts/{id}/complete`: whoever holds the cart. No body is read.
pub async fn complete(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    State(limit): State<Arc<OrderLimit>>,
    ClientIp(address): ClientIp,
    Path(token): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    // asking again for an order already made is not limited and makes nothing
    let id: Uuid = match orders::of_cart(&db, &token).await? {
        Some(order) => order,
        None => {
            if !limit.0.attempt(&address, Instant::now()) {
                return Err(ApiError::too_many());
            }
            match orders::place(&db, &token).await? {
                Placed::New(order) | Placed::Already(order) => order,
            }
        }
    };
    let order = db::order::by_id(&db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("Order not found"))?;
    Ok(Json(Completed {
        r#type: "order",
        order: whole(&db, order, &settings.public_url).await?,
    }))
}

/// `GET /store/orders/{id}`: only the holder of the cart the order came from. A wrong holder and an unknown order get
/// the same answer, so order ids cannot be probed.
pub async fn read(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let missing = || ApiError::not_found("Order not found");
    let id = wire::parse_id(ORDER, &id).ok_or_else(missing)?;
    let holder = headers
        .get(HOLDER)
        .and_then(|value| value.to_str().ok())
        .filter(|value| !value.is_empty())
        .ok_or_else(missing)?;
    let order = db::order::for_cart_holder(&db, id, holder)
        .await?
        .ok_or_else(missing)?;

    #[derive(Serialize)]
    struct One {
        order: Shown,
    }
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(One {
            order: whole(&db, order, &settings.public_url).await?,
        }),
    ))
}

// ---- guest tracking (spec/02 E14, spec/01 X1) ----------------------------------------------------------------------

#[derive(Serialize)]
struct Step {
    key: &'static str,
    label: String,
    at: Option<DateTime<Utc>>,
    done: bool,
}

#[derive(Serialize)]
struct Parcel {
    name: String,
    tracking_code: Option<String>,
    tracking_url: Option<String>,
    status: String,
}

#[derive(Serialize)]
struct TrackedItem {
    title: String,
    quantity: i32,
    thumbnail: Option<String>,
}

#[derive(Serialize)]
struct Tracked {
    display_id: i64,
    name: String,
    city: String,
    total: Taka,
    currency_code: &'static str,
    cancelled: bool,
    steps: [Step; 4],
    courier: Option<Parcel>,
    items: Vec<TrackedItem>,
}

/// The order number as typed: `#123`, `ORD123`, `123`, Bangla digits too. Digits only; nothing or 0 is no number.
fn typed_number(sent: Option<&Value>) -> Option<i64> {
    let text = match sent? {
        Value::Number(number) => number.to_string(),
        Value::String(text) => text.clone(),
        _ => return None,
    };
    let digits: String = text
        .chars()
        .filter_map(|c| c.to_digit(10).or_else(|| bangla_digit(c)))
        .filter_map(|d| char::from_digit(d, 10))
        .collect();
    digits.parse::<i64>().ok().filter(|n| *n > 0)
}

fn bangla_digit(c: char) -> Option<u32> {
    let zero = u32::from('০');
    u32::from(c).checked_sub(zero).filter(|d| *d <= 9)
}

/// `POST /store/kc/track` `{phone, order}`: a guest's order by its number and the phone it was placed with. Anyone with
/// the publishable key; 20 tries per 10 minutes per address, each counted before looking. A wrong phone and an unknown
/// number get the same answer, so neither can be probed. The answer never carries the phone or the street address.
pub async fn track(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    State(limits): State<Arc<super::reviews::Limits>>,
    ClientIp(address): ClientIp,
    body: Result<Json<Value>, axum::extract::rejection::JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    if !limits.tracking.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let asked = body.map(|Json(v)| v).unwrap_or(Value::Null);
    let phone = asked
        .get("phone")
        .and_then(Value::as_str)
        .and_then(|typed| Phone::parse(typed.trim()).ok());
    let number = typed_number(asked.get("order"));
    let (Some(phone), Some(number)) = (phone, number) else {
        return Err(ApiError::invalid(
            "Enter your mobile number and order number",
        ));
    };
    let order = db::order::by_number_and_phone(&db, number, phone.as_str())
        .await?
        .ok_or_else(|| ApiError::not_found("No order found with that phone and order number"))?;

    let confirmed_at = db::order::confirmed_at(&db, order.id).await?;
    let parcel = db::order::shipments(&db, &[order.id])
        .await?
        .into_iter()
        .find(|s| s.state == "booked" || s.state == "by_hand");
    let items = db::order::items(&db, &[order.id]).await?;
    let public_url = &settings.public_url;
    let status = order.status.as_str();
    let confirmed = matches!(
        status,
        "confirmed" | "booked" | "in_transit" | "delivered" | "returned"
    );
    let courier_label = parcel.as_ref().map(|p| courier::label(&p.courier));
    let steps = [
        Step {
            key: "placed",
            label: "Order placed".to_owned(),
            at: Some(order.created_at),
            done: true,
        },
        Step {
            key: "confirmed",
            label: "Confirmed".to_owned(),
            at: confirmed_at,
            done: confirmed || parcel.is_some(),
        },
        Step {
            key: "shipped",
            label: courier_label
                .as_ref()
                .map_or_else(|| "Handed to courier".to_owned(), |l| format!("With {l}")),
            at: parcel.as_ref().and_then(|p| p.booked_at),
            done: parcel.is_some(),
        },
        Step {
            key: "delivered",
            label: "Delivered".to_owned(),
            at: order.delivered_at.filter(|_| status == "delivered"),
            done: status == "delivered",
        },
    ];
    let courier = parcel.map(|p| Parcel {
        name: courier_label.unwrap_or_default(),
        // a test parcel recorded while the courier was not connected has no real code to follow
        tracking_code: p.tracking_code.filter(|_| !p.placeholder),
        tracking_url: p.tracking_url.filter(|_| !p.placeholder),
        status: if p.courier_status.trim().is_empty() {
            order.status.clone()
        } else {
            p.courier_status
        },
    });

    #[derive(Serialize)]
    struct Found {
        order: Tracked,
    }
    Ok((
        [(header::CACHE_CONTROL, "private, no-store")],
        Json(Found {
            order: Tracked {
                display_id: order.number,
                name: order.first_name,
                city: order.district,
                total: Taka::paisa(order.total_paisa),
                currency_code: crate::domain::locale::CURRENCY_LOWER,
                cancelled: status == "cancelled",
                steps,
                courier,
                items: items
                    .into_iter()
                    .map(|item| TrackedItem {
                        title: item.title,
                        quantity: item.quantity,
                        thumbnail: item.thumbnail.map(|path| format!("{public_url}{path}")),
                    })
                    .collect(),
            },
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::typed_number;
    use serde_json::json;

    #[test]
    fn the_order_number_is_read_however_it_is_typed() {
        assert_eq!(typed_number(Some(&json!(123_i64))), Some(123));
        assert_eq!(typed_number(Some(&json!("#123"))), Some(123));
        assert_eq!(typed_number(Some(&json!(" ORD 1-23 "))), Some(123));
        assert_eq!(typed_number(Some(&json!("১২৩"))), Some(123));
        assert_eq!(typed_number(Some(&json!("0"))), None);
        assert_eq!(typed_number(Some(&json!("abc"))), None);
        assert_eq!(typed_number(Some(&json!(null))), None);
        assert_eq!(typed_number(None), None);
    }
}
