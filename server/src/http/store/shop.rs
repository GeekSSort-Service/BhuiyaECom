//! The region, and the fixed empty answers that only keep the website's pages quiet.

use axum::Json;
use axum::extract::Path;
use serde_json::{Value, json};

use crate::http::error::ApiError;

pub fn region_body() -> Value {
    json!({ "id": "reg_bd", "name": "Bangladesh", "currency_code": "bdt", "countries": [{ "iso_2": "bd" }] })
}

pub async fn regions() -> Json<Value> {
    Json(json!({ "regions": [region_body()], "count": 1_u32, "offset": 0_u32, "limit": 50_u32 }))
}

pub async fn region(Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    if id == "reg_bd" {
        Ok(Json(json!({ "region": region_body() })))
    } else {
        Err(ApiError::not_found("Region not found"))
    }
}

fn empty_page(name: &str, limit: u32) -> Json<Value> {
    Json(json!({ name: [], "count": 0_u32, "offset": 0_u32, "limit": limit }))
}

pub async fn collections() -> Json<Value> {
    empty_page("collections", 100)
}

pub async fn product_tags() -> Json<Value> {
    empty_page("product_tags", 50)
}

pub async fn popular() -> Json<Value> {
    Json(json!({ "product_ids": [] }))
}

pub async fn bought_together() -> Json<Value> {
    Json(json!({ "product_ids": [], "sold": 0_u32 }))
}
