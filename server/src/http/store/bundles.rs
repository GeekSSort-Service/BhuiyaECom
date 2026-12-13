//! Bundles on the website (spec/01 S11 and X10, spec/04 4.12): the live ones, and "add bundle to bag". Anyone with the
//! publishable key. Every amount is worked out here.

use std::sync::Arc;
use std::time::Instant;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::response::IntoResponse;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use super::Params;
use super::reviews::Limits;
use crate::carts::{self, CartError};
use crate::db;
use crate::db::bundles::{Bundle, Which};
use crate::http::Settings;
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::http::wire::{self, Taka};

pub const BUNDLE: &str = "bnd";
const GROUP: &str = "bgrp";

/// The marks a bundle's line carries in the bag and the order: `kc_bundle_id`, `kc_bundle_title`, `kc_bundle_group`.
pub fn marks(id: Option<Uuid>, title: Option<String>, group: Option<Uuid>) -> Map<String, Value> {
    let mut marks = Map::new();
    if let (Some(id), Some(group)) = (id, group) {
        marks.insert("kc_bundle_id".to_owned(), wire::id(BUNDLE, id).into());
        marks.insert(
            "kc_bundle_title".to_owned(),
            title.unwrap_or_default().into(),
        );
        marks.insert("kc_bundle_group".to_owned(), wire::id(GROUP, group).into());
    }
    marks
}

#[derive(Serialize)]
struct Line {
    product_id: String,
    variant_id: String,
    quantity: i32,
    title: String,
    variant_title: String,
    handle: String,
    thumbnail: Option<String>,
    /// One piece at its regular price.
    unit_price: Taka,
    /// One piece in the bundle.
    bundle_unit_price: Taka,
    in_stock: bool,
}

#[derive(Serialize)]
struct Shown {
    id: String,
    title: String,
    handle: String,
    description: Option<String>,
    image: Option<String>,
    badge: Option<String>,
    theme: String,
    /// `percent` or `fixed_price`.
    discount_type: String,
    /// A whole percent, or the bundle's price in taka.
    discount_value: Taka,
    lines: Vec<Line>,
    original_total: Taka,
    bundle_total: Taka,
    saving: Taka,
    saving_percent: i64,
    /// Every part can be had now.
    available: bool,
}

/// The bundle as the website shows it, when it is on offer now.
fn shown(bundle: Bundle, public_url: &str) -> Result<Option<Shown>, ApiError> {
    let Some(priced) = bundle
        .on_offer(Utc::now())
        .map_err(|error| ApiError::internal(&error))?
    else {
        return Ok(None);
    };
    let available = bundle.in_stock();
    let discount_value = match (bundle.percent, bundle.price_paisa) {
        (Some(percent), _) => Taka::paisa(i64::from(percent).saturating_mul(100)),
        (None, price) => Taka::paisa(price.unwrap_or_default()),
    };
    let lines = bundle
        .parts
        .iter()
        .zip(&priced.units)
        .map(|(part, unit)| Line {
            product_id: wire::id(wire::PRODUCT, part.product_id),
            variant_id: wire::id(wire::VARIANT, part.variant_id),
            quantity: part.quantity,
            title: part.product_title.clone(),
            variant_title: part.variant_title.clone(),
            handle: part.product_handle.clone(),
            thumbnail: part
                .thumbnail
                .as_ref()
                .map(|path| format!("{public_url}{path}")),
            unit_price: Taka::paisa(part.regular_paisa),
            bundle_unit_price: Taka(*unit),
            in_stock: part.enough(1, 0),
        })
        .collect();
    Ok(Some(Shown {
        id: wire::id(BUNDLE, bundle.id),
        image: bundle.image.map(|path| {
            if path.starts_with('/') {
                format!("{public_url}{path}")
            } else {
                path
            }
        }),
        title: bundle.title,
        handle: bundle.handle,
        description: bundle.description,
        badge: bundle.badge,
        theme: bundle.theme,
        discount_type: bundle.deal,
        discount_value,
        lines,
        original_total: Taka(priced.original),
        bundle_total: Taka(priced.total),
        saving: Taka(priced.saving),
        saving_percent: priced.saving_percent,
        available,
    }))
}

#[derive(Serialize)]
struct List {
    bundles: Vec<Shown>,
}

/// `GET /store/bundles?region_id=&product_id=&handle=`: the bundles on offer now, smallest rank first, then newest.
/// Never one with a medicine that is not sold online, nor one that saves nothing. An unknown region has none.
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    if params
        .one("region_id")
        .is_some_and(|region| region != crate::domain::locale::REGION_ID)
    {
        return Ok(Json(List {
            bundles: Vec::new(),
        }));
    }
    let product = match params.one("product_id") {
        Some(text) => match wire::parse_id(wire::PRODUCT, text) {
            Some(id) => Some(id),
            None => {
                return Ok(Json(List {
                    bundles: Vec::new(),
                }));
            }
        },
        None => None,
    };
    let handle = params.one("handle");
    let found = {
        let mut connection = db.acquire().await?;
        db::bundles::read(&mut connection, Which::All).await?
    };
    let mut bundles = Vec::new();
    for bundle in found {
        if handle.is_some_and(|handle| handle != bundle.handle)
            || product.is_some_and(|product| !bundle.parts.iter().any(|p| p.product_id == product))
        {
            continue;
        }
        if let Some(shown) = shown(bundle, &settings.public_url)? {
            bundles.push(shown);
        }
    }
    Ok(Json(List { bundles }))
}

#[derive(Deserialize, Validate)]
pub struct ForCart {
    #[validate(length(max = 100_u64))]
    cart_id: Option<String>,
}

#[derive(Serialize)]
struct Added {
    ok: bool,
    group: String,
    bundle_total: Taka,
}

/// `POST /store/bundles/{id}/add` `{cart_id}`: one bundle into the bag, as a new group of lines. 30 a minute per address.
pub async fn add(
    State(db): State<PgPool>,
    State(limits): State<Arc<Limits>>,
    ClientIp(address): ClientIp,
    Path(id): Path<String>,
    Body(body): Body<ForCart>,
) -> Result<impl IntoResponse, ApiError> {
    let token = body
        .cart_id
        .filter(|token| !token.is_empty())
        .ok_or_else(|| ApiError::invalid("cart_id is required"))?;
    if !limits.bundle_adds.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let bundle = wire::parse_id(BUNDLE, &id).ok_or(CartError::BundleGone)?;
    let (mut transaction, cart) =
        carts::open_for_change(&db, &token)
            .await
            .map_err(|error| match error {
                // as Medusa answered: a finished cart cannot be found for adding
                CartError::Completed => CartError::NotFound,
                other => other,
            })?;
    let (group, total) = carts::add_bundle(&mut transaction, cart.id, bundle).await?;
    db::cart::touch(&mut *transaction, cart.id).await?;
    transaction.commit().await?;
    Ok(Json(Added {
        ok: true,
        group: wire::id(GROUP, group),
        bundle_total: Taka(total),
    }))
}
