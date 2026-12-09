//! The admin's colour: one for the whole shop, so every screen (the till too) wears the shop's own colour. Read by
//! everyone signed in; changed by the owner (Settings → Appearance). The screens work out the lighter and darker shades
//! from it so that text stays readable.

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use crate::db;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdminColour)]
struct Shown {
    /// `#rrggbb`, small letters.
    #[schema(example = "#5442e0")]
    colour: String,
}

#[utoipa::path(
    get,
    operation_id = "colour_read",
    path = "/admin/colour",
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(Shown {
        colour: db::settings::colour(&db).await?,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ColourChange {
    /// `#rrggbb`.
    colour: String,
}

/// `#0F766E` → `#0f766e`; anything else is not a colour.
fn valid(typed: &str) -> Option<String> {
    let hex = typed.trim().strip_prefix('#')?;
    (hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()))
        .then(|| format!("#{}", hex.to_ascii_lowercase()))
}

#[utoipa::path(
    post,
    operation_id = "colour_change",
    path = "/admin/colour",
    request_body = ColourChange,
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Every screen follows on its next load. The same colour again changes nothing.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<ColourChange>,
) -> Result<impl IntoResponse, ApiError> {
    let wanted =
        valid(&change.colour).ok_or_else(|| ApiError::invalid("Choose a colour").at("colour"))?;
    db::settings::save_colour(&db, &wanted, by.staff.id).await?;
    Ok(Json(Shown { colour: wanted }))
}

#[cfg(test)]
mod tests {
    use super::valid;

    #[test]
    fn a_colour_is_six_hex_digits_after_a_hash() {
        assert_eq!(valid("#0F766E").as_deref(), Some("#0f766e"));
        assert_eq!(valid(" #abcdef ").as_deref(), Some("#abcdef"));
        for wrong in ["red", "#12345", "#1234567", "0f766e", "#gggggg", "", "#"] {
            assert_eq!(valid(wrong), None, "{wrong}");
        }
    }
}
