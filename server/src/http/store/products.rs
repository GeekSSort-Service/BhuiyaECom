//! `GET /store/products`: every product read the website makes.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Query, State};
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;

use super::Params;
use crate::db::catalogue::{self, Filter, Order, Whole};
use crate::db::sales::{self, Offers};
use crate::domain::money::{Money, MoneyError};
use crate::http::Settings;
use crate::http::error::ApiError;
use crate::http::wire::{self, Taka};

#[derive(Serialize)]
struct List {
    products: Vec<Product>,
    count: i64,
    offset: u32,
    limit: u32,
}

#[derive(Serialize)]
struct Product {
    id: String,
    handle: String,
    title: String,
    subtitle: Option<String>,
    description: Option<String>,
    thumbnail: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    collection_id: Option<()>,
    collection: Option<()>,
    categories: Vec<CategoryRef>,
    tags: [(); 0],
    images: Vec<Image>,
    videos: Vec<Video>,
    options: Vec<ProductOption>,
    variants: Vec<Variant>,
    metadata: serde_json::Map<String, serde_json::Value>,
}

#[derive(Serialize)]
struct CategoryRef {
    id: String,
    name: String,
    handle: String,
    rank: i32,
}

#[derive(Serialize)]
struct Image {
    id: String,
    url: String,
}

#[derive(Serialize)]
struct Video {
    id: String,
    url: String,
}

#[derive(Serialize)]
struct ProductOption {
    id: String,
    title: &'static str,
    values: Vec<OptionValue>,
}

#[derive(Serialize)]
struct OptionValue {
    id: String,
    value: String,
}

#[derive(Serialize)]
struct VariantOption {
    id: String,
    option_id: String,
    value: String,
}

#[derive(Serialize)]
struct Variant {
    id: String,
    title: String,
    sku: Option<String>,
    manage_inventory: bool,
    allow_backorder: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    inventory_quantity: Option<i32>,
    options: Vec<VariantOption>,
    images: [(); 0],
    calculated_price: Price,
}

#[derive(Serialize)]
struct Price {
    calculated_amount: Taka,
    original_amount: Taka,
    currency_code: &'static str,
    calculated_price: PriceKind,
}

#[derive(Serialize)]
struct PriceKind {
    price_list_type: Option<&'static str>,
}

pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(12, 100)?;
    let order = match params.one("order") {
        None | Some("-created_at") => Order::Newest,
        Some("created_at") => Order::Oldest,
        Some("price") => Order::PriceLowToHigh,
        Some("-price") => Order::PriceHighToLow,
        Some(_) => return Err(ApiError::invalid("Invalid request: unknown order")),
    };
    let ids = |name: &str, kind: &str| {
        params.all(name).map(|values| {
            // an id of the wrong shape matches nothing, it does not switch the filter off
            values
                .iter()
                .filter_map(|v| wire::parse_id(kind, v))
                .collect::<Vec<_>>()
        })
    };
    let filter = Filter {
        status: Some("published".to_owned()),
        handles: params
            .all("handle")
            .map(|values| values.into_iter().map(str::to_owned).collect()),
        ids: ids("id", wire::PRODUCT),
        category_ids: ids("category_id", wire::CATEGORY),
        search: params.one("q").map(str::to_owned),
        order,
        has_video: params.one("has_video") == Some("true"),
        in_stock: params.one("in_stock") == Some("true"),
        on_sale: params.one("on_sale") == Some("true"),
        admin: false,
    };

    // there are no collections or tags yet, so nothing is in one
    let asks_for_what_is_not_there =
        params.all("collection_id").is_some() || params.all("tag_id").is_some();
    let (found, count) = if asks_for_what_is_not_there {
        (Vec::new(), 0)
    } else {
        catalogue::page(&db, &filter, i64::from(limit), i64::from(offset)).await?
    };

    // the automatic sales live now: a variant on sale shows the sale price, with its regular price crossed out
    let ids: Vec<uuid::Uuid> = found.iter().map(|whole| whole.product.id).collect();
    let offers = sales::offers(&db, &ids).await?;
    Ok(Json(List {
        products: found
            .into_iter()
            .map(|whole| product(whole, &offers, &settings.public_url))
            .collect::<Result<_, _>>()
            .map_err(|error| ApiError::internal(&error))?,
        count,
        offset,
        limit,
    }))
}

fn product(whole: Whole, offers: &Offers, public_url: &str) -> Result<Product, MoneyError> {
    let Whole {
        product,
        variants,
        images,
        videos,
        categories,
    } = whole;
    let videos: Vec<Video> = videos
        .into_iter()
        .map(|video| Video {
            id: wire::id(wire::VIDEO, video.id),
            url: format!("{public_url}{}", video.url),
        })
        .collect();
    let images: Vec<Image> = images
        .into_iter()
        .map(|image| Image {
            id: wire::id(wire::IMAGE, image.id),
            url: format!("{public_url}{}", image.url),
        })
        .collect();

    // the website's buy box picks a variant by an "option": with more than one variant, their names are that option
    let option_id = format!("opt_{}", product.id.simple());
    let several = variants.len() > 1;
    let value_id = |variant: uuid::Uuid| format!("optval_{}", variant.simple());
    let options = if several {
        vec![ProductOption {
            id: option_id.clone(),
            title: "Option",
            values: variants
                .iter()
                .map(|v| OptionValue {
                    id: value_id(v.id),
                    value: v.title.clone(),
                })
                .collect(),
        }]
    } else {
        Vec::new()
    };

    let mut shown = Vec::with_capacity(variants.len());
    for v in variants {
        let priced = offers.price(product.id, Money::from_paisa(v.price_paisa))?;
        let paid = priced.price.paisa();
        // during a sale the regular price is the one crossed out; else the old price, when it is higher
        let was = if priced.sale.is_some() {
            Some(v.price_paisa)
        } else {
            v.compare_at_paisa.filter(|was| *was > paid)
        };
        shown.push(Variant {
            id: wire::id(wire::VARIANT, v.id),
            sku: v.sku,
            manage_inventory: v.stock_tracked,
            allow_backorder: false,
            inventory_quantity: v
                .stock_tracked
                .then(|| v.on_hand.saturating_sub(v.reserved).max(0_i32)),
            options: several
                .then(|| VariantOption {
                    id: value_id(v.id),
                    option_id: option_id.clone(),
                    value: v.title.clone(),
                })
                .into_iter()
                .collect(),
            images: [],
            calculated_price: Price {
                calculated_amount: Taka::paisa(paid),
                original_amount: Taka::paisa(was.unwrap_or(paid)),
                currency_code: crate::domain::locale::CURRENCY_LOWER,
                calculated_price: PriceKind {
                    price_list_type: was.map(|_| "sale"),
                },
            },
            title: v.title,
        });
    }
    let variants = shown;

    let metadata = crate::http::admin::page_details::metadata(
        &crate::db::page_details::details_of(product.page_details),
        product.restricted,
    );
    Ok(Product {
        id: wire::id(wire::PRODUCT, product.id),
        handle: product.handle,
        title: product.title,
        subtitle: product.subtitle,
        description: product.description,
        thumbnail: images.first().map(|image| image.url.clone()),
        created_at: product.created_at,
        updated_at: product.updated_at,
        collection_id: None,
        collection: None,
        categories: categories
            .into_iter()
            .map(|c| CategoryRef {
                id: wire::id(wire::CATEGORY, c.id),
                name: c.name,
                handle: c.handle,
                rank: c.position,
            })
            .collect(),
        tags: [],
        images,
        videos,
        options,
        variants,
        metadata,
    })
}
