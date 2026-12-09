//! The size guide of a product, for its page on the website. Anyone with the publishable key.

use axum::Json;
use axum::extract::{Path, State};
use axum::response::IntoResponse;
use serde_json::json;
use sqlx::PgPool;

use crate::db;
use crate::http::error::ApiError;
use crate::http::wire;

/// `GET /store/kc/products/{id}/size-guide`: `{"size_guide": null}` when the product has none.
pub async fn of_product(
    State(db): State<PgPool>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let guide = match wire::parse_id(wire::PRODUCT, &id) {
        Some(product) => db::size_guides::of_product(&db, product).await?,
        None => None,
    };
    let guide = guide.map(|(title, columns, rows, note)| {
        json!({ "title": title, "columns": columns.0, "rows": rows.0, "note": note })
    });
    Ok(Json(json!({ "size_guide": guide })))
}
