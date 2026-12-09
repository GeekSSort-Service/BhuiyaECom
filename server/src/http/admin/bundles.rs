//! Bundles (spec/04 4.12, spec/08 §2.19): the owner's. Several products sold together at one price: a whole percent
//! off their regular prices, or one price in whole taka. Nothing is copied into the products or the bags: the website,
//! the bag and the order work the price out when they read it, so a bundle switched off, changed or deleted stops at
//! once, and a bag holding it is told before an order is placed. Each change is one transaction with its History line.

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::bundles::{Bundle, Fields, Which};
use crate::domain::activity::Kind;
use crate::domain::bundle::{
    self as rule, Deal, FEWEST_PARTS, LONGEST_TITLE, MOST_OF_ONE_PART, MOST_PARTS, MOST_PERCENT,
    SHORTEST_TITLE,
};
use crate::domain::money::Money;
use crate::domain::sale::whole_taka;
use crate::http::Settings;
use crate::http::admin::uploads::is_uploaded_path;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

/// Ten million taka: the most a bundle may cost.
const MOST_PAISA: i64 = 1_000_000_000;
const LONGEST_DESCRIPTION: usize = 1000;
const LONGEST_BADGE: usize = 40;
const THEMES: [&str; 7] = ["green", "lime", "rose", "sky", "sun", "cobalt", "ink"];

fn missing() -> ApiError {
    ApiError::not_found("That bundle is not there")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BundlePart)]
struct ShownPart {
    product_id: Uuid,
    variant_id: Uuid,
    product_title: String,
    variant_title: String,
    thumbnail: Option<String>,
    quantity: i32,
    /// One piece at its own price.
    regular_paisa: i64,
    /// One piece bought on its own today (a sale's price when one is on).
    today_paisa: i64,
    /// One piece in the bundle, while it can be priced.
    bundle_unit_paisa: Option<i64>,
    /// Removed or unpublished since: the bundle cannot be sold.
    gone: bool,
    /// A medicine that is not sold online: the bundle is hidden on the website.
    restricted: bool,
    /// Enough free pieces for one bundle.
    in_stock: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BundlePrice)]
struct ShownPrice {
    /// The parts at their own prices.
    original_paisa: i64,
    /// What a customer pays for the bundle.
    total_paisa: i64,
    saving_paisa: i64,
    saving_percent: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Bundle)]
struct Shown {
    id: Uuid,
    title: String,
    /// The website's address: `/bundles/<handle>`.
    handle: String,
    description: Option<String>,
    /// The stored picture path (from `POST /admin/uploads`).
    image: Option<String>,
    /// Where a browser finds the picture.
    image_url: Option<String>,
    badge: Option<String>,
    /// `green`, `lime`, `rose`, `sky`, `sun`, `cobalt` or `ink`.
    theme: String,
    /// `percent` or `fixed_price`.
    deal: String,
    /// Whole percent off, for `percent`.
    percent: Option<i32>,
    /// The bundle's price in whole taka (as paisa), for `fixed_price`.
    price_paisa: Option<i64>,
    /// The owner's switch.
    active: bool,
    /// Smaller first on the website.
    rank: i32,
    starts_at: Option<DateTime<Utc>>,
    ends_at: Option<DateTime<Utc>>,
    /// `off`, `scheduled`, `live` or `ended`.
    status: &'static str,
    items: Vec<ShownPart>,
    /// Null when it cannot be priced now (see `problem`).
    priced: Option<ShownPrice>,
    /// Why the website does not offer it now, in words; null when nothing is wrong.
    problem: Option<String>,
    /// Every part has enough for one bundle.
    in_stock: bool,
    created_at: DateTime<Utc>,
}

fn shown(bundle: Bundle, public_url: &str) -> Result<Shown, ApiError> {
    let now = Utc::now();
    let priced = bundle
        .priced()
        .map_err(|error| ApiError::internal(&error))?;
    let problem = match &priced {
        Err(not) => Some(rule::problem_words(*not).to_owned()),
        Ok(_) if bundle.restricted() => Some(
            "Has a medicine that is not sold online, so it is hidden on the website".to_owned(),
        ),
        Ok(_) => None,
    };
    let units: Option<&Vec<Money>> = priced.as_ref().ok().map(|priced| &priced.units);
    let items = bundle
        .parts
        .iter()
        .enumerate()
        .map(|(place, part)| ShownPart {
            product_id: part.product_id,
            variant_id: part.variant_id,
            product_title: part.product_title.clone(),
            variant_title: part.variant_title.clone(),
            thumbnail: part
                .thumbnail
                .as_ref()
                .map(|path| format!("{public_url}{path}")),
            quantity: part.quantity,
            regular_paisa: part.regular_paisa,
            today_paisa: part.today_paisa,
            bundle_unit_paisa: units
                .and_then(|units| units.get(place))
                .map(|unit| unit.paisa()),
            gone: !part.sellable,
            restricted: part.restricted,
            in_stock: part.enough(1, 0),
        })
        .collect();
    Ok(Shown {
        status: bundle.status(now).as_str(),
        in_stock: bundle.in_stock(),
        priced: priced.ok().map(|priced| ShownPrice {
            original_paisa: priced.original.paisa(),
            total_paisa: priced.total.paisa(),
            saving_paisa: priced.saving.paisa(),
            saving_percent: priced.saving_percent,
        }),
        problem,
        items,
        image_url: bundle
            .image
            .as_ref()
            .map(|path| format!("{public_url}{path}")),
        id: bundle.id,
        title: bundle.title,
        handle: bundle.handle,
        description: bundle.description,
        image: bundle.image,
        badge: bundle.badge,
        theme: bundle.theme,
        deal: bundle.deal,
        percent: bundle.percent,
        price_paisa: bundle.price_paisa,
        active: bundle.active,
        rank: bundle.rank,
        starts_at: bundle.starts_at,
        ends_at: bundle.ends_at,
        created_at: bundle.created_at,
    })
}

async fn read_one(db: &mut PgConnection, id: Uuid, public_url: &str) -> Result<Shown, ApiError> {
    let bundle = db::bundles::one(db, id).await?.ok_or_else(missing)?;
    shown(bundle, public_url)
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Bundles)]
struct List {
    /// Smallest rank first, then newest; deleted ones are not listed.
    bundles: Vec<Shown>,
}

#[utoipa::path(
    get,
    operation_id = "bundles_list",
    path = "/admin/bundles",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<std::sync::Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let found = {
        let mut connection = db.acquire().await?;
        db::bundles::read(&mut connection, Which::All).await?
    };
    let bundles = found
        .into_iter()
        .map(|bundle| shown(bundle, &settings.public_url))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(List { bundles }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BundleOne)]
struct One {
    bundle: Shown,
}

fn parse(id: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(id).map_err(|_| missing())
}

#[utoipa::path(
    get,
    operation_id = "bundles_one",
    path = "/admin/bundles/{id}",
    params(("id" = String, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    State(settings): State<std::sync::Arc<Settings>>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let id = parse(&id)?;
    let mut connection = db.acquire().await?;
    Ok(Json(One {
        bundle: read_one(&mut connection, id, &settings.public_url).await?,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = BundleItemInput)]
pub struct ItemInput {
    variant_id: Uuid,
    /// 1 to 20 pieces in one bundle.
    quantity: i32,
}

/// What it costs, checked: `percent` 1 to 90, or `fixed_price` in whole taka.
fn deal(kind: &str, percent: Option<i64>, price_paisa: Option<i64>) -> Result<Deal, ApiError> {
    match kind {
        "percent" => {
            let percent = percent
                .filter(|p| *p >= 1)
                .ok_or_else(|| ApiError::invalid("Type how much it takes off"))?;
            if percent > i64::from(MOST_PERCENT) {
                return Err(ApiError::invalid(
                    "A bundle of more than 90% off is not allowed here",
                ));
            }
            u32::try_from(percent)
                .map(Deal::Percent)
                .map_err(|_| ApiError::invalid("Type how much it takes off"))
        }
        "fixed_price" => {
            let price = price_paisa
                .filter(|p| *p >= 100)
                .map(Money::from_paisa)
                .ok_or_else(|| ApiError::invalid("Type the bundle's price"))?;
            if !whole_taka(price) {
                return Err(ApiError::invalid("Type the price in whole taka"));
            }
            if price.paisa() > MOST_PAISA {
                return Err(ApiError::invalid("That price is too large"));
            }
            Ok(Deal::Price(price))
        }
        _ => Err(ApiError::invalid("Choose % off or one bundle price")),
    }
}

/// Text that may be left empty: empty is none.
fn optional(text: Option<String>, longest: usize, what: &str) -> Result<Option<String>, ApiError> {
    let text = text.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
    if text.as_ref().is_some_and(|t| t.chars().count() > longest) {
        return Err(ApiError::invalid(format!(
            "{what} is at most {longest} letters"
        )));
    }
    Ok(text)
}

/// Everything a bundle holds, checked together. The parts are checked to be there by [`parts_there`].
fn checked(mut fields: Fields) -> Result<Fields, ApiError> {
    fields.title = fields.title.trim().to_owned();
    let letters = fields.title.chars().count();
    if letters < SHORTEST_TITLE {
        return Err(ApiError::invalid("Give the bundle a name"));
    }
    if letters > LONGEST_TITLE {
        return Err(ApiError::invalid("A name is at most 120 letters"));
    }
    fields.description = optional(fields.description, LONGEST_DESCRIPTION, "The description")?;
    fields.badge = optional(fields.badge, LONGEST_BADGE, "The badge")?;
    fields.image = optional(fields.image, 500, "The picture")?;
    if fields
        .image
        .as_deref()
        .is_some_and(|path| !is_uploaded_path(path))
    {
        return Err(ApiError::invalid("Upload the picture first"));
    }
    if !THEMES.contains(&fields.theme.as_str()) {
        return Err(ApiError::invalid("Choose one of the colours"));
    }
    if fields.items.len() < FEWEST_PARTS {
        return Err(ApiError::invalid("Choose at least 2 products"));
    }
    if fields.items.len() > MOST_PARTS {
        return Err(ApiError::invalid("A bundle has at most 8 products"));
    }
    if fields
        .items
        .iter()
        .any(|(_, quantity)| !(1_i32..=MOST_OF_ONE_PART).contains(quantity))
    {
        return Err(ApiError::invalid("Each product is 1 to 20 pieces"));
    }
    let mut variants: Vec<Uuid> = fields.items.iter().map(|(variant, _)| *variant).collect();
    variants.sort_unstable();
    variants.dedup();
    if variants.len() != fields.items.len() {
        return Err(ApiError::invalid("A product is in the bundle twice"));
    }
    if let (Some(starts), Some(ends)) = (fields.starts_at, fields.ends_at)
        && ends <= starts
    {
        return Err(ApiError::invalid("The end must be after the start"));
    }
    Ok(fields)
}

async fn parts_there(transaction: &mut PgConnection, fields: &Fields) -> Result<(), ApiError> {
    let variants: Vec<Uuid> = fields.items.iter().map(|(variant, _)| *variant).collect();
    let there = db::bundles::variants_there(transaction, &variants).await?;
    if usize::try_from(there).ok() != Some(variants.len()) {
        return Err(ApiError::invalid("A product in the bundle is not there"));
    }
    Ok(())
}

/// `৳400 for 2 products, live` or `20% off 3 products, off`, for History.
fn describe(bundle: &Shown) -> String {
    let deal = match (bundle.percent, bundle.price_paisa) {
        (Some(percent), _) => format!("{percent}% off"),
        (None, price) => format!(
            "{} for",
            Money::from_paisa(price.unwrap_or_default()).shown()
        ),
    };
    format!("{deal} {} products, {}", bundle.items.len(), bundle.status)
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewBundle {
    #[serde(deserialize_with = "extract::trimmed")]
    title: String,
    #[serde(default)]
    description: Option<String>,
    /// A path from `POST /admin/uploads`.
    #[serde(default)]
    image: Option<String>,
    /// A short word on the card, e.g. "Best value".
    #[serde(default)]
    badge: Option<String>,
    /// Green when not sent.
    #[serde(default)]
    theme: Option<String>,
    /// `percent` or `fixed_price`.
    deal: String,
    /// 1 to 90, for `percent`.
    #[serde(default)]
    percent: Option<i64>,
    /// Whole taka in paisa, for `fixed_price`.
    #[serde(default)]
    price_paisa: Option<i64>,
    /// On when not sent.
    #[serde(default)]
    active: Option<bool>,
    #[serde(default)]
    rank: Option<i32>,
    /// Empty: from now.
    #[serde(default)]
    starts_at: Option<DateTime<Utc>>,
    /// Empty: never ends.
    #[serde(default)]
    ends_at: Option<DateTime<Utc>>,
    /// 2 to 8 different variants.
    items: Vec<ItemInput>,
    /// Made by the screen for one press of "Save" on a new bundle.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BundleAdded)]
struct Added {
    /// False when this key had already been used: nothing new was saved.
    created: bool,
    bundle: Shown,
}

#[utoipa::path(
    post,
    operation_id = "bundles_add",
    path = "/admin/bundles",
    request_body = NewBundle,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<std::sync::Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewBundle>,
) -> Result<impl IntoResponse, ApiError> {
    let fields = checked(Fields {
        deal: deal(&new.deal, new.percent, new.price_paisa)?,
        title: new.title,
        description: new.description,
        image: new.image,
        badge: new.badge,
        theme: new.theme.unwrap_or_else(|| "green".to_owned()),
        active: new.active.unwrap_or(true),
        rank: new.rank.unwrap_or(0_i32),
        starts_at: new.starts_at,
        ends_at: new.ends_at,
        items: new
            .items
            .iter()
            .map(|item| (item.variant_id, item.quantity))
            .collect(),
    })?;

    let id = Uuid::now_v7();
    let mut transaction = db.begin().await?;
    if let Some(earlier) = db::bundles::by_key(&mut transaction, new.key).await? {
        transaction.rollback().await?;
        let mut connection = db.acquire().await?;
        return Ok(Json(Added {
            created: false,
            bundle: read_one(&mut connection, earlier, &settings.public_url).await?,
        }));
    }
    parts_there(&mut transaction, &fields).await?;
    // two bundles with the same name at once: the second waits, then takes the next free address
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('bundles_handle'))")
        .execute(&mut *transaction)
        .await?;
    let handle =
        db::bundles::free_handle(&mut transaction, &rule::handle_of(&fields.title), None).await?;
    let made =
        db::bundles::insert(&mut transaction, id, new.key, &handle, &fields, by.staff.id).await?;
    if !made {
        // the same press, sent twice at the same moment: the first one saved it
        transaction.rollback().await?;
        let earlier = {
            let mut connection = db.acquire().await?;
            db::bundles::by_key(&mut connection, new.key)
                .await?
                .ok_or_else(missing)?
        };
        let mut connection = db.acquire().await?;
        return Ok(Json(Added {
            created: false,
            bundle: read_one(&mut connection, earlier, &settings.public_url).await?,
        }));
    }
    let bundle = read_one(&mut transaction, id, &settings.public_url).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BundleAdd,
        &format!("Bundle {} made", fields.title),
        Some(&describe(&bundle)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        bundle,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct BundleChange {
    /// Only what is sent changes.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    title: Option<String>,
    /// `null` or empty clears it.
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    #[schema(value_type = Option<String>)]
    description: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    #[schema(value_type = Option<String>)]
    image: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    #[schema(value_type = Option<String>)]
    badge: Option<Option<String>>,
    #[serde(default)]
    theme: Option<String>,
    /// With `percent` or `price_paisa`.
    #[serde(default)]
    deal: Option<String>,
    #[serde(default)]
    percent: Option<i64>,
    #[serde(default)]
    price_paisa: Option<i64>,
    /// Switches it on or off.
    #[serde(default)]
    active: Option<bool>,
    #[serde(default)]
    rank: Option<i32>,
    /// `null` clears it: from now.
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<DateTime<Utc>>)]
    starts_at: Option<Option<DateTime<Utc>>>,
    /// `null` clears it: never ends.
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<DateTime<Utc>>)]
    ends_at: Option<Option<DateTime<Utc>>>,
    /// The whole list of parts, replacing the old one.
    #[serde(default)]
    items: Option<Vec<ItemInput>>,
}

#[utoipa::path(
    post,
    operation_id = "bundles_change",
    path = "/admin/bundles/{id}",
    params(("id" = String, Path)),
    request_body = BundleChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Takes effect at once. A bag holding the bundle as it was is told when the order is placed, and the bundle is taken
/// out of it; orders already placed keep their prices. The website address is kept, so links do not break.
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<std::sync::Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<BundleChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = parse(&id)?;
    let mut transaction = db.begin().await?;
    let before = db::bundles::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    let was_deal = before.deal_rule().ok_or_else(missing)?;
    let wanted_deal = match &change.deal {
        Some(kind) => deal(kind, change.percent, change.price_paisa)?,
        None => was_deal,
    };
    let fields = checked(Fields {
        title: change.title.clone().unwrap_or_else(|| before.title.clone()),
        description: change
            .description
            .clone()
            .unwrap_or_else(|| before.description.clone()),
        image: change.image.clone().unwrap_or_else(|| before.image.clone()),
        badge: change.badge.clone().unwrap_or_else(|| before.badge.clone()),
        theme: change.theme.clone().unwrap_or_else(|| before.theme.clone()),
        deal: wanted_deal,
        active: change.active.unwrap_or(before.active),
        rank: change.rank.unwrap_or(before.rank),
        starts_at: change.starts_at.unwrap_or(before.starts_at),
        ends_at: change.ends_at.unwrap_or(before.ends_at),
        items: match &change.items {
            Some(items) => items
                .iter()
                .map(|item| (item.variant_id, item.quantity))
                .collect(),
            None => before
                .parts
                .iter()
                .map(|part| (part.variant_id, part.quantity))
                .collect(),
        },
    })?;
    let before_items: Vec<(Uuid, i32)> = before
        .parts
        .iter()
        .map(|part| (part.variant_id, part.quantity))
        .collect();
    let same = fields.title == before.title
        && fields.description == before.description
        && fields.image == before.image
        && fields.badge == before.badge
        && fields.theme == before.theme
        && fields.deal == was_deal
        && fields.active == before.active
        && fields.rank == before.rank
        && fields.starts_at == before.starts_at
        && fields.ends_at == before.ends_at
        && fields.items == before_items;
    if same {
        // asking for what is already so writes nothing
        transaction.rollback().await?;
        let mut connection = db.acquire().await?;
        return Ok(Json(One {
            bundle: read_one(&mut connection, id, &settings.public_url).await?,
        }));
    }
    if fields.items != before_items {
        parts_there(&mut transaction, &fields).await?;
    }
    db::bundles::update(&mut transaction, id, &fields).await?;

    let after = read_one(&mut transaction, id, &settings.public_url).await?;
    let only_switched = fields.active != before.active
        && fields.deal == was_deal
        && fields.items == before_items
        && fields.title == before.title;
    let title = if only_switched {
        format!(
            "Bundle {} switched {}",
            fields.title,
            if fields.active { "on" } else { "off" }
        )
    } else {
        format!("Bundle {} changed", fields.title)
    };
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BundleChange,
        &title,
        Some(&describe(&after)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(One { bundle: after }))
}

#[utoipa::path(
    delete,
    operation_id = "bundles_remove",
    path = "/admin/bundles/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Off the website at once; a bag holding it is told when the order is placed. Orders that had it keep its name.
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = parse(&id)?;
    let mut transaction = db.begin().await?;
    let before = db::bundles::lock(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    db::bundles::delete(&mut transaction, id).await?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BundleDelete,
        &format!("Bundle {} deleted", before.title),
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
