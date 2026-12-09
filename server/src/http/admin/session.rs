//! Signing in and out.

use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Extension, State};
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use crate::db;
use crate::db::staff::Staff;
use crate::http::auth::SignedIn;
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::limit::Limiter;
use crate::secrets;

/// 8 wrong passwords for one e-mail in 15 minutes, 30 sign-ins from one address in 10 minutes. The old shop had no
/// limit on staff at all.
pub struct LoginLimits {
    by_account: Limiter,
    by_address: Limiter,
}

impl Default for LoginLimits {
    fn default() -> Self {
        Self {
            by_account: Limiter::new(8, Duration::from_secs(15 * 60)),
            by_address: Limiter::new(30, Duration::from_secs(10 * 60)),
        }
    }
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct Login {
    #[serde(deserialize_with = "extract::email")]
    #[validate(length(max = 254_u64))]
    email: String,
    #[validate(length(max = 200_u64))]
    password: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SessionStarted)]
struct Started {
    token: String,
    expires_at: DateTime<Utc>,
    staff: Staff,
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct Me {
    staff: Staff,
    /// When this sign-in runs out: 10 hours after signing in.
    session_ends_at: Option<DateTime<Utc>>,
}

#[utoipa::path(
    post,
    operation_id = "session_login",
    path = "/admin/login",
    request_body = Login,
    responses((status = 200, body = Started), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError))
)]
pub async fn login(
    State(db): State<PgPool>,
    State(limits): State<Arc<LoginLimits>>,
    ClientIp(address): ClientIp,
    Body(login): Body<Login>,
) -> Result<impl IntoResponse, ApiError> {
    let now = Instant::now();
    if !limits.by_address.attempt(&address, now) || !limits.by_account.attempt(&login.email, now) {
        return Err(ApiError::too_many());
    }

    let found = db::staff::by_email(&db, &login.email).await?;
    let hash = found.as_ref().map(|found| found.password_hash.clone());
    let right = secrets::verify_password(login.password, hash).await?;

    // one answer for every way of failing, so that it does not say which addresses have an account
    let wrong = || ApiError::unauthorized("Wrong email or password");
    let found = found
        .filter(|found| right && !found.staff.disabled)
        .ok_or_else(wrong)?;

    let token = secrets::token()?;
    let expires_at = db::session::start(&db, found.staff.id, &found.password_hash, &token)
        .await?
        .ok_or_else(wrong)?;
    limits.by_account.forget(&login.email);

    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(Started {
            token,
            expires_at,
            staff: found.staff,
        }),
    ))
}

#[utoipa::path(
    post,
    operation_id = "session_logout",
    path = "/admin/logout",
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn logout(
    State(db): State<PgPool>,
    Extension(signed_in): Extension<SignedIn>,
) -> Result<StatusCode, ApiError> {
    db::session::end(&db, &signed_in.token).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    operation_id = "session_me",
    path = "/admin/me",
    responses((status = 200, body = Me), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn me(
    State(db): State<PgPool>,
    Extension(signed_in): Extension<SignedIn>,
) -> Result<Json<Me>, ApiError> {
    Ok(Json(Me {
        session_ends_at: db::session::ends_at(&db, &signed_in.token).await?,
        staff: signed_in.staff,
    }))
}

#[utoipa::path(
    post,
    operation_id = "session_logout_everywhere",
    path = "/admin/logout-everywhere",
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Ends every session of the person asking, this one too: for a phone that was lost or a computer left signed in.
pub async fn logout_everywhere(
    State(db): State<PgPool>,
    Extension(signed_in): Extension<SignedIn>,
) -> Result<StatusCode, ApiError> {
    db::session::end_all(&db, signed_in.staff.id).await?;
    Ok(StatusCode::NO_CONTENT)
}
