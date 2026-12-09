//! `GET /store/product-categories`.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Query, State};
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;
use uuid::Uuid;

use super::Params;
use crate::db::catalogue::{self, Category};
use crate::http::Settings;
use crate::http::error::ApiError;
use crate::http::wire;

#[derive(Serialize)]
struct List {
    product_categories: Vec<Shown>,
    count: usize,
    offset: u32,
    limit: u32,
}

#[derive(Serialize, Clone)]
struct Ref {
    id: String,
    name: String,
    handle: String,
    rank: i32,
}

#[derive(Serialize)]
struct Shown {
    id: String,
    name: String,
    handle: String,
    description: String,
    rank: i32,
    parent_category_id: Option<String>,
    parent_category: Option<Ref>,
    category_children: Vec<Ref>,
    metadata: serde_json::Map<String, serde_json::Value>,
    updated_at: DateTime<Utc>,
}

fn reference(c: &Category) -> Ref {
    Ref {
        id: wire::id(wire::CATEGORY, c.id),
        name: c.name.clone(),
        handle: c.handle.clone(),
        rank: c.position,
    }
}

/// The category's pictures as full addresses: `kc_image` (home page) and `kc_hero_image` (home banner), each only
/// when set.
fn metadata(c: &Category, public_url: &str) -> serde_json::Map<String, serde_json::Value> {
    [("kc_image", &c.image), ("kc_hero_image", &c.hero_image)]
        .into_iter()
        .filter_map(|(key, path)| {
            path.as_ref()
                .map(|path| (key.to_owned(), format!("{public_url}{path}").into()))
        })
        .collect()
}

pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(100, 1000)?;
    let handle = params.one("handle");

    // a shop has a few dozen categories: read them all and arrange them here
    let all = catalogue::categories(&db, false).await?;
    let chosen: Vec<&Category> = all
        .iter()
        .filter(|c| handle.is_none_or(|h| c.handle == h))
        .collect();
    let children = |of: Uuid| {
        all.iter()
            .filter(|c| c.parent_id == Some(of))
            .map(reference)
            .collect()
    };
    let count = chosen.len();
    let skip = usize::try_from(offset).unwrap_or(usize::MAX);
    let take = usize::try_from(limit).unwrap_or(usize::MAX);

    let product_categories = chosen
        .into_iter()
        .skip(skip)
        .take(take)
        .map(|c| Shown {
            id: wire::id(wire::CATEGORY, c.id),
            name: c.name.clone(),
            handle: c.handle.clone(),
            description: c.description.clone(),
            rank: c.position,
            parent_category_id: c.parent_id.map(|id| wire::id(wire::CATEGORY, id)),
            parent_category: all
                .iter()
                .find(|p| Some(p.id) == c.parent_id)
                .map(reference),
            category_children: children(c.id),
            metadata: metadata(c, &settings.public_url),
            updated_at: c.updated_at,
        })
        .collect();

    Ok(Json(List {
        product_categories,
        count,
        offset,
        limit,
    }))
}
