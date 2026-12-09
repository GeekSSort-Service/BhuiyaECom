//! The language of the admin screens (spec/08 §1.7): one for the whole shop. Read by everyone signed in, so the till
//! follows the owner's choice; changed by the owner (Settings → Appearance).

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use crate::db;
use crate::domain::language::Language;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdminLanguage)]
struct Shown {
    /// `en` (the start) or `bn`.
    #[schema(value_type = String, example = "bn")]
    language: &'static str,
}

fn shown(language: Language) -> Json<Shown> {
    Json(Shown {
        language: language.code(),
    })
}

#[utoipa::path(
    get,
    operation_id = "language_read",
    path = "/admin/language",
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(shown(db::settings::language(&db).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct LanguageChange {
    /// `en` or `bn`.
    language: String,
}

#[utoipa::path(
    post,
    operation_id = "language_change",
    path = "/admin/language",
    request_body = LanguageChange,
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Every screen of every member of staff follows on its next load. The same language again changes nothing.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<LanguageChange>,
) -> Result<impl IntoResponse, ApiError> {
    let wanted = Language::from_code(&change.language)
        .ok_or_else(|| ApiError::invalid("Choose English or Bangla").at("language"))?;
    db::settings::save_language(&db, wanted, by.staff.id).await?;
    Ok(shown(wanted))
}
