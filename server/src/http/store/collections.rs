//! `GET /store/collections`: the owner's active collections, for the website's menu row and collection pages. Their
//! products come from `GET /store/products?collection_id[]=`.

use axum::Json;
use axum::extract::{Query, State};
use serde::Serialize;
use sqlx::PgPool;

use super::Params;
use crate::db::collections;
use crate::http::error::ApiError;
use crate::http::wire;

#[derive(Serialize)]
struct List {
    collections: Vec<Collection>,
    count: i64,
    offset: u32,
    limit: u32,
}

#[derive(Serialize)]
struct Collection {
    id: String,
    handle: String,
    title: String,
    description: String,
    metadata: Metadata,
}

#[derive(Serialize)]
struct Metadata {
    in_menu: bool,
}

pub async fn list(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl axum::response::IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(100, 100)?;
    let handles: Option<Vec<String>> = params
        .all("handle")
        .map(|values| values.into_iter().map(str::to_owned).collect());
    let (found, count) =
        collections::shown(&db, handles.as_deref(), i64::from(limit), i64::from(offset)).await?;
    Ok(Json(List {
        collections: found
            .into_iter()
            .map(|c| Collection {
                id: wire::id(wire::COLLECTION, c.id),
                handle: c.handle,
                title: c.title,
                description: c.description,
                metadata: Metadata { in_menu: c.in_menu },
            })
            .collect(),
        count,
        offset,
        limit,
    }))
}
