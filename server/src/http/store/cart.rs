//! The cart. Whoever holds its id may call. Every amount is worked out here; nothing a browser says about money is
//! read.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Path, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::PgPool;
use uuid::Uuid;
use validator::{Validate, ValidationError};

use super::shop::region_body;
use crate::carts::{self, CartError, MOST_OF_ONE};
use crate::db;
use crate::db::cart::{Cart, Line};
use crate::db::discounts::Code;
use crate::domain::discount::{self, Off};
use crate::domain::money::Money;
use crate::domain::phone::Phone;
use crate::domain::totals::{self, DeliveryCharges, Zone};
use crate::http::Settings;
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::http::wire::{self, Taka};

pub const LINE: &str = "cali";

impl From<CartError> for ApiError {
    fn from(error: CartError) -> Self {
        let message = error.to_string();
        match error {
            CartError::NotFound => ApiError::not_found("Cart not found"),
            CartError::NoSuchLine => ApiError::not_found("Line item not found"),
            CartError::OutOfStock => {
                ApiError::not_allowed("Some variant does not have the required inventory")
            }
            CartError::BundleGone => ApiError::not_found("This bundle is no longer available"),
            CartError::BundleLocked => ApiError::not_allowed(
                "Bundle items can't be changed one by one. Remove the bundle and add it again.",
            ),
            CartError::Restricted => ApiError::not_allowed(
                "This medicine cannot be ordered online. Please call or message the shop.",
            ),
            CartError::Completed
            | CartError::BundleOutOfStock
            | CartError::Unavailable
            | CartError::TooMany
            | CartError::TooManyLines => ApiError::invalid(message),
            CartError::Secret(error) => error.into(),
            CartError::Database(error) => error.into(),
        }
    }
}

// ---- the delivery options ----

pub fn option_id(zone: Zone) -> &'static str {
    match zone {
        Zone::InsideDhaka => "so_inside_dhaka",
        Zone::OutsideDhaka => "so_outside_dhaka",
    }
}

pub fn option_name(zone: Zone) -> &'static str {
    match zone {
        Zone::InsideDhaka => "Port Moresby",
        Zone::OutsideDhaka => "Rest of PNG",
    }
}

pub fn zone_word(zone: Zone) -> &'static str {
    match zone {
        Zone::InsideDhaka => "inside_dhaka",
        Zone::OutsideDhaka => "outside_dhaka",
    }
}

pub fn zone_of_word(word: &str) -> Option<Zone> {
    [Zone::InsideDhaka, Zone::OutsideDhaka]
        .into_iter()
        .find(|zone| zone_word(*zone) == word)
}

// ---- what goes out ----

#[derive(Serialize)]
struct Shown {
    id: String,
    region_id: &'static str,
    currency_code: &'static str,
    region: Value,
    email: Option<String>,
    customer_id: Option<()>,
    completed_at: Option<DateTime<Utc>>,
    items: Vec<Item>,
    item_subtotal: Taka,
    subtotal: Taka,
    discount_total: Taka,
    shipping_total: Taka,
    tax_total: Taka,
    total: Taka,
    metadata: Map<String, Value>,
    /// The code typed, while it applies; at most one.
    promotions: Vec<Promotion>,
    shipping_methods: Vec<Method>,
    shipping_address: Option<Address>,
    payment_collection: Option<()>,
}

#[derive(Serialize)]
struct Promotion {
    id: String,
    code: String,
    is_automatic: bool,
    application_method: Applied,
}

#[derive(Serialize)]
struct Applied {
    /// `percentage` or `fixed`, as Medusa names them.
    r#type: &'static str,
    /// A whole percent, or taka.
    value: Taka,
    currency_code: &'static str,
}

const PROMOTION: &str = "promo";

fn promotion(code: &Code, off: Off) -> Promotion {
    let (kind, value) = match off {
        Off::Percent(percent) => (
            "percentage",
            Taka(Money::from_taka(i64::from(percent)).unwrap_or(Money::ZERO)),
        ),
        Off::Fixed(amount) => ("fixed", Taka(amount)),
    };
    Promotion {
        id: wire::id(PROMOTION, code.id),
        code: code.code.clone(),
        is_automatic: false,
        application_method: Applied {
            r#type: kind,
            value,
            currency_code: crate::domain::locale::CURRENCY_LOWER,
        },
    }
}

#[derive(Serialize)]
struct Method {
    shipping_option_id: &'static str,
    name: &'static str,
    amount: Taka,
}

#[derive(Serialize)]
struct Item {
    id: String,
    title: String,
    thumbnail: Option<String>,
    quantity: i32,
    unit_price: Taka,
    compare_at_unit_price: Option<Taka>,
    /// Price × quantity, before the discount.
    total: Taka,
    /// This line's share of the code's discount.
    discount_total: Taka,
    is_tax_inclusive: bool,
    tax_lines: [(); 0],
    metadata: Map<String, Value>,
    product_id: String,
    product_title: String,
    product_handle: String,
    variant_id: String,
    variant_title: String,
    variant: ItemVariant,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
struct ItemVariant {
    id: String,
    title: String,
    manage_inventory: bool,
    allow_backorder: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    inventory_quantity: Option<i32>,
}

#[derive(Serialize, Deserialize, Validate, Default)]
pub struct Address {
    #[serde(default)]
    #[validate(length(max = 100_u64))]
    pub first_name: String,
    #[serde(default)]
    #[validate(length(max = 100_u64))]
    pub last_name: String,
    #[serde(default)]
    #[validate(length(max = 30_u64))]
    pub phone: String,
    #[serde(default)]
    #[validate(length(max = 250_u64))]
    pub address_1: String,
    #[serde(default)]
    #[validate(length(max = 120_u64))]
    pub address_2: String,
    #[serde(default)]
    #[validate(length(max = 60_u64))]
    pub city: String,
    #[serde(default)]
    #[validate(length(max = 60_u64))]
    pub province: String,
    #[serde(default)]
    #[validate(length(max = 20_u64))]
    pub postal_code: String,
    #[serde(default)]
    #[validate(length(max = 2_u64))]
    pub country_code: String,
}

#[derive(Serialize)]
struct One {
    cart: Shown,
}

/// The cart's code and what it takes off, while it can be used. A code switched off, deleted or ended since it was
/// typed, or whose minimum the bag (`lines`) no longer reaches, is left out here; placing the order says so
/// (`orders::place`).
pub async fn code(
    db: &PgPool,
    cart: &Cart,
    lines: &[Line],
) -> Result<Option<(Code, Off)>, ApiError> {
    let Some(id) = cart.discount_code_id else {
        return Ok(None);
    };
    let items = crate::orders::items_total(lines).map_err(|error| ApiError::internal(&error))?;
    Ok(db::discounts::of_cart(db, id)
        .await?
        .filter(|code| code.usable() && code.fits(items))
        .and_then(|code| code.off().map(|off| (code, off))))
}

/// The cart's sums, as the order would have them if it were placed now (the same tax and discount as `orders::place`).
pub fn sums(
    cart: &Cart,
    lines: &[Line],
    charges: DeliveryCharges,
    tax: &db::settings::Tax,
    off: Option<Off>,
) -> Result<totals::Priced, ApiError> {
    let money = crate::orders::tax_lines(lines, tax).map_err(|error| ApiError::internal(&error))?;
    let zone = cart.delivery_zone.as_deref().and_then(zone_of_word);
    totals::priced(&money, zone, charges, tax.included, off)
        .map_err(|error| ApiError::internal(&error))
}

fn metadata(cart: &Cart) -> Map<String, Value> {
    let mut metadata = Map::new();
    if let Some(note) = &cart.note {
        metadata.insert("kc_note".to_owned(), note.clone().into());
    }
    metadata.insert("kc_sms_ok".to_owned(), cart.sms_ok.into());
    metadata.insert("kc_source".to_owned(), cart.source.clone().into());
    if let Some(phone) = cart.phone.as_deref().and_then(|p| Phone::parse(p).ok()) {
        metadata.insert("kc_phone".to_owned(), phone.as_str().into());
    }
    if let Some(attribution) = cart
        .attribution
        .as_deref()
        .and_then(|text| serde_json::from_str::<Value>(text).ok())
    {
        metadata.insert("kc_attr".to_owned(), attribution);
    }
    metadata
}

fn address(cart: &Cart) -> Option<Address> {
    let fields = [
        &cart.first_name,
        &cart.last_name,
        &cart.phone,
        &cart.address,
        &cart.area,
        &cart.district,
        &cart.division,
    ];
    if fields.iter().all(|field| field.is_none()) {
        return None;
    }
    let text = |field: &Option<String>| field.clone().unwrap_or_default();
    Some(Address {
        first_name: text(&cart.first_name),
        last_name: text(&cart.last_name),
        phone: text(&cart.phone),
        address_1: text(&cart.address),
        address_2: text(&cart.area),
        city: text(&cart.district),
        province: text(&cart.division),
        postal_code: String::new(),
        country_code: "bd".to_owned(),
    })
}

async fn show(db: &PgPool, public_url: &str, token: &str) -> Result<Shown, ApiError> {
    let cart = carts::find(db, token).await?;
    let lines = {
        let mut connection = db.acquire().await?;
        db::cart::lines(&mut connection, cart.id).await?
    };
    let charges = db::settings::delivery(db).await?;
    let tax = db::settings::tax(db).await?;
    let code = code(db, &cart, &lines).await?;
    let priced = sums(
        &cart,
        &lines,
        charges,
        &tax,
        code.as_ref().map(|(_, off)| *off),
    )?;
    let sums = priced.totals;
    let subtotal = sums
        .items
        .checked_add(sums.delivery)
        .map_err(|error| ApiError::internal(&error))?;
    let zone = cart.delivery_zone.as_deref().and_then(zone_of_word);

    let mut items = Vec::with_capacity(lines.len());
    for (line, money) in lines.into_iter().zip(priced.lines) {
        // a line that can no longer be bought is shown as sold out, so that the shopper sees it and takes it out
        let tracked = line.stock_tracked || !line.sellable;
        let left = if line.sellable { line.available } else { 0_i32 };
        let was = line.was_paisa();
        let marks =
            super::bundles::marks(line.bundle_id, line.bundle_title.clone(), line.bundle_group);
        items.push(Item {
            id: wire::id(LINE, line.id),
            title: line.product_title.clone(),
            thumbnail: line.thumbnail.map(|path| format!("{public_url}{path}")),
            quantity: line.quantity,
            unit_price: Taka::paisa(line.price_paisa),
            compare_at_unit_price: was.map(Taka::paisa),
            total: Taka(money.total),
            discount_total: Taka(money.discount),
            is_tax_inclusive: tax.on && tax.included,
            tax_lines: [],
            metadata: marks,
            product_id: wire::id(wire::PRODUCT, line.product_id),
            product_title: line.product_title,
            product_handle: line.product_handle,
            variant_id: wire::id(wire::VARIANT, line.variant_id),
            variant_title: line.variant_title.clone(),
            variant: ItemVariant {
                id: wire::id(wire::VARIANT, line.variant_id),
                title: line.variant_title,
                manage_inventory: tracked,
                allow_backorder: false,
                inventory_quantity: tracked.then_some(left),
            },
            created_at: line.created_at,
        });
    }

    Ok(Shown {
        id: token.to_owned(),
        region_id: crate::domain::locale::REGION_ID,
        currency_code: crate::domain::locale::CURRENCY_LOWER,
        region: region_body(),
        email: cart.email.clone(),
        customer_id: None,
        completed_at: cart.completed_at,
        items,
        item_subtotal: Taka(sums.items),
        subtotal: Taka(subtotal),
        discount_total: Taka(sums.discount),
        shipping_total: Taka(sums.delivery),
        tax_total: Taka(sums.tax),
        total: Taka(sums.total),
        metadata: metadata(&cart),
        promotions: code
            .iter()
            .map(|(code, off)| promotion(code, *off))
            .collect(),
        shipping_methods: zone
            .map(|zone| Method {
                shipping_option_id: option_id(zone),
                name: option_name(zone),
                amount: Taka(sums.delivery),
            })
            .into_iter()
            .collect(),
        shipping_address: address(&cart),
        payment_collection: None,
    })
}

async fn answer(db: &PgPool, settings: &Settings, token: &str) -> Result<Json<One>, ApiError> {
    Ok(Json(One {
        cart: show(db, &settings.public_url, token).await?,
    }))
}

// ---- what comes in ----

#[derive(Serialize, Deserialize, Validate)]
pub struct LineInput {
    variant_id: String,
    #[validate(range(min = 1_i32, max = MOST_OF_ONE))]
    quantity: i32,
}

impl LineInput {
    fn variant(&self) -> Result<Uuid, CartError> {
        wire::parse_id(wire::VARIANT, &self.variant_id).ok_or(CartError::Unavailable)
    }
}

#[derive(Deserialize, Validate)]
pub struct NewCart {
    region_id: String,
    #[serde(default)]
    #[validate(length(max = 50_u64), nested)]
    items: Vec<LineInput>,
}

#[derive(Deserialize, Validate)]
pub struct Update {
    region_id: Option<String>,
    #[validate(length(max = 254_u64))]
    email: Option<String>,
    #[validate(nested)]
    shipping_address: Option<Address>,
    metadata: Option<Map<String, Value>>,
    promo_codes: Option<Vec<String>>,
}

#[derive(Deserialize, Validate)]
pub struct Quantity {
    #[validate(range(min = 0_i32, max = MOST_OF_ONE))]
    quantity: i32,
}

#[derive(Deserialize, Validate)]
#[validate(schema(function = "known_option"))]
pub struct Chosen {
    option_id: String,
}

fn known_option(chosen: &Chosen) -> Result<(), ValidationError> {
    zone_of_option(&chosen.option_id)
        .map(|_| ())
        .ok_or_else(|| ValidationError::new("unknown_delivery_option"))
}

fn zone_of_option(id: &str) -> Option<Zone> {
    [Zone::InsideDhaka, Zone::OutsideDhaka]
        .into_iter()
        .find(|zone| option_id(*zone) == id)
}

fn known_region(id: &str) -> Result<(), ApiError> {
    if id == crate::domain::locale::REGION_ID {
        Ok(())
    } else {
        Err(ApiError::invalid("Invalid request: unknown region"))
    }
}

// ---- handlers ----

pub async fn create(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Body(new): Body<NewCart>,
) -> Result<impl IntoResponse, ApiError> {
    known_region(&new.region_id)?;
    let items = new
        .items
        .iter()
        .map(|item| Ok((item.variant()?, item.quantity)))
        .collect::<Result<Vec<_>, CartError>>()?;
    not_restricted(
        &db,
        &items
            .iter()
            .map(|(variant, _)| *variant)
            .collect::<Vec<_>>(),
    )
    .await?;
    let token = carts::create(&db, &items).await?;
    answer(&db, &settings, &token).await
}

pub async fn read(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(token): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    answer(&db, &settings, &token).await
}

/// The website's own keys, and only those; anything else is dropped without a word. What was not sent stays.
struct Kept {
    note: Option<String>,
    sms_ok: Option<bool>,
    source: Option<String>,
    attribution: Option<String>,
}

fn kept(metadata: Option<Map<String, Value>>) -> Kept {
    let metadata = metadata.unwrap_or_default();
    let text = |key: &str, longest: usize| {
        metadata
            .get(key)
            .and_then(Value::as_str)
            .map(|value| value.chars().take(longest).collect::<String>())
    };
    let attribution = metadata
        .get("kc_attr")
        .and_then(Value::as_object)
        .map(|given| {
            let strings: Map<String, Value> = given
                .iter()
                .take(20)
                .filter_map(|(name, value)| {
                    let value: String = value.as_str()?.chars().take(200).collect();
                    Some((name.chars().take(40).collect(), value.into()))
                })
                .collect();
            Value::Object(strings).to_string()
        });
    Kept {
        note: text("kc_note", 300),
        sms_ok: metadata.get("kc_sms_ok").and_then(Value::as_bool),
        source: text("kc_source", 3).filter(|source| source == "web" || source == "app"),
        attribution,
    }
}

pub async fn update(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(token): Path<String>,
    Body(update): Body<Update>,
) -> Result<impl IntoResponse, ApiError> {
    if let Some(region) = &update.region_id {
        known_region(region)?;
    }
    // checked before anything is written: a refused code changes nothing
    let code = match &update.promo_codes {
        Some(codes) => {
            let cart = carts::find(&db, &token).await?;
            let lines = {
                let mut connection = db.acquire().await?;
                db::cart::lines(&mut connection, cart.id).await?
            };
            let items =
                crate::orders::items_total(&lines).map_err(|error| ApiError::internal(&error))?;
            Some(wanted_code(&db, codes, items).await?)
        }
        None => None,
    };

    let (mut transaction, cart) = carts::open_for_change(&db, &token).await?;
    if let Some(code) = code {
        db::discounts::set_on_cart(&mut *transaction, cart.id, code).await?;
    }
    if let Some(email) = &update.email {
        sqlx::query("UPDATE carts SET email = $2 WHERE id = $1")
            .bind(cart.id)
            .bind(email)
            .execute(&mut *transaction)
            .await?;
    }
    if let Some(a) = &update.shipping_address {
        sqlx::query(
            "UPDATE carts SET first_name = $2, last_name = $3, phone = $4, address = $5, area = $6, district = $7,
                              division = $8
             WHERE id = $1",
        )
        .bind(cart.id)
        .bind(&a.first_name)
        .bind(&a.last_name)
        .bind(&a.phone)
        .bind(&a.address_1)
        .bind(&a.address_2)
        .bind(&a.city)
        .bind(&a.province)
        .execute(&mut *transaction)
        .await?;
    }
    let metadata = kept(update.metadata);
    sqlx::query(
        "UPDATE carts SET note = COALESCE($2, note), sms_ok = COALESCE($3, sms_ok), source = COALESCE($4, source),
                          attribution = COALESCE($5::jsonb, attribution)
         WHERE id = $1",
    )
    .bind(cart.id)
    .bind(metadata.note)
    .bind(metadata.sms_ok)
    .bind(metadata.source)
    .bind(metadata.attribution)
    .execute(&mut *transaction)
    .await?;
    db::cart::touch(&mut *transaction, cart.id).await?;
    transaction.commit().await?;

    answer(&db, &settings, &token).await
}

/// The whole set of codes the website wants on the cart (Medusa's `promo_codes`): none, or one usable code. The same
/// code twice counts once.
/// `items`: what the bag's items cost now, for a code with a minimum.
async fn wanted_code(
    db: &PgPool,
    codes: &[String],
    items: Money,
) -> Result<Option<Uuid>, ApiError> {
    let mut typed: Vec<String> = codes
        .iter()
        .map(|code| discount::typed(&code.chars().take(40).collect::<String>()))
        .filter(|code| !code.is_empty())
        .collect();
    typed.sort_unstable();
    typed.dedup();
    let code = match typed.as_slice() {
        [] => return Ok(None),
        [one] => one,
        _ => {
            return Err(ApiError::invalid(
                "Only one promotion code can be used on an order",
            ));
        }
    };
    let found = db::discounts::usable_by_code(db, code)
        .await?
        .filter(|found| found.off().is_some());
    match found {
        Some(found) if !found.fits(items) => Err(ApiError::invalid(format!(
            "The promotion code {code} needs items worth at least {}",
            Money::from_paisa(found.min_order_paisa.unwrap_or_default()).shown()
        ))),
        Some(found) => Ok(Some(found.id)),
        None => Err(ApiError::invalid(format!(
            "The promotion code {code} is invalid"
        ))),
    }
}

/// A prescription medicine is shown on the website but not sold online (spec/04 4.13.1). Only reads.
async fn not_restricted(db: &PgPool, variants: &[Uuid]) -> Result<(), ApiError> {
    if db::page_details::any_restricted(db, variants).await? {
        return Err(ApiError::new(
            axum::http::StatusCode::BAD_REQUEST,
            "not_allowed",
            "This medicine cannot be ordered online. Please call or message the shop.",
        ));
    }
    Ok(())
}

pub async fn add_line(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(token): Path<String>,
    Body(line): Body<LineInput>,
) -> Result<impl IntoResponse, ApiError> {
    let variant = line.variant()?;
    not_restricted(&db, &[variant]).await?;
    let (mut transaction, cart) = carts::open_for_change(&db, &token).await?;
    carts::add(&mut transaction, cart.id, variant, line.quantity).await?;
    db::cart::touch(&mut *transaction, cart.id).await?;
    transaction.commit().await?;
    answer(&db, &settings, &token).await
}

fn line_id(text: &str) -> Result<Uuid, CartError> {
    wire::parse_id(LINE, text).ok_or(CartError::NoSuchLine)
}

pub async fn update_line(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path((token, line)): Path<(String, String)>,
    Body(wanted): Body<Quantity>,
) -> Result<impl IntoResponse, ApiError> {
    let (mut transaction, cart) = carts::open_for_change(&db, &token).await?;
    carts::set_quantity(&mut transaction, cart.id, line_id(&line)?, wanted.quantity).await?;
    db::cart::touch(&mut *transaction, cart.id).await?;
    transaction.commit().await?;
    answer(&db, &settings, &token).await
}

#[derive(Serialize)]
struct Deleted {
    id: String,
    object: &'static str,
    deleted: bool,
    parent: Shown,
}

pub async fn delete_line(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path((token, line)): Path<(String, String)>,
) -> Result<impl IntoResponse, ApiError> {
    let (mut transaction, cart) = carts::open_for_change(&db, &token).await?;
    if let Some(id) = wire::parse_id(LINE, &line) {
        carts::remove(&mut transaction, cart.id, id).await?;
    }
    db::cart::touch(&mut *transaction, cart.id).await?;
    transaction.commit().await?;
    Ok(Json(Deleted {
        id: line,
        object: "line-item",
        deleted: true,
        parent: show(&db, &settings.public_url, &token).await?,
    }))
}

/// The website chooses as soon as a district is picked, before the address is saved, so the choice is not compared with
/// a saved district here. It is compared when the order is placed.
pub async fn choose_delivery(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Path(token): Path<String>,
    Body(chosen): Body<Chosen>,
) -> Result<impl IntoResponse, ApiError> {
    let zone = zone_of_option(&chosen.option_id)
        .ok_or_else(|| ApiError::invalid("Invalid request: unknown delivery option"))?;
    let (mut transaction, cart) = carts::open_for_change(&db, &token).await?;
    sqlx::query("UPDATE carts SET delivery_zone = $2 WHERE id = $1")
        .bind(cart.id)
        .bind(zone_word(zone))
        .execute(&mut *transaction)
        .await?;
    db::cart::touch(&mut *transaction, cart.id).await?;
    transaction.commit().await?;
    answer(&db, &settings, &token).await
}
