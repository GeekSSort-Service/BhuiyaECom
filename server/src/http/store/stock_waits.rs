//! "Tell me when it is back" from the website. Anyone with the publishable key, 10 per address in 10 minutes. The answer
//! does not say whether the number was already waiting.

use std::sync::Arc;
use std::time::Instant;

use axum::Json;
use axum::extract::State;
use axum::extract::rejection::JsonRejection;
use axum::response::IntoResponse;
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;

use super::reviews::Limits;
use crate::db;
use crate::domain::phone::Phone;
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;
use crate::http::wire;

#[derive(Deserialize)]
pub struct Asked {
    variant_id: String,
    phone: String,
}

/// `POST /store/kc/stock-alerts`
pub async fn ask(
    State(db): State<PgPool>,
    State(limits): State<Arc<Limits>>,
    ClientIp(address): ClientIp,
    body: Result<Json<Asked>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let Json(asked) = body.map_err(|refusal| {
        ApiError::invalid(format!("Invalid request: {}", refusal.body_text()))
    })?;
    let phone = Phone::parse(asked.phone.trim())
        .map_err(|_| ApiError::invalid("Please enter a valid Papua New Guinea mobile number"))?;
    if !limits.stock_waits.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let missing = || ApiError::not_found("Product not found");
    let variant = wire::parse_id(wire::VARIANT, &asked.variant_id).ok_or_else(missing)?;
    if !db::stock_waits::sold_out(&db, variant)
        .await?
        .ok_or_else(missing)?
    {
        return Err(ApiError::invalid("This item is in stock"));
    }
    db::stock_waits::add(&db, variant, phone.as_str(), None).await?;
    Ok(Json(json!({ "ok": true })))
}
