//! Who is asking, and may they. An admin address added without one of these two checks has no signed-in person to
//! work with, and `http::router` puts every admin address behind one except the sign-in itself.

use axum::extract::{Request, State};
use axum::http::{HeaderMap, header};
use axum::middleware::Next;
use axum::response::Response;
use sqlx::PgPool;

use super::error::ApiError;
use crate::db;
use crate::db::staff::{Role, Staff};

#[derive(Clone)]
pub struct SignedIn {
    pub staff: Staff,
    pub token: String,
}

/// Lets a signed-in member of staff through. The role is read now, not remembered from the sign-in.
pub async fn require_staff(
    State(db): State<PgPool>,
    mut request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let token = bearer(request.headers()).ok_or_else(please_sign_in)?;
    let staff = db::session::holder(&db, &token)
        .await?
        .ok_or_else(please_sign_in)?;
    request.extensions_mut().insert(SignedIn { staff, token });
    Ok(next.run(request).await)
}

/// Used inside [`require_staff`]. Without a signed-in owner the answer is no.
pub async fn require_owner(request: Request, next: Next) -> Result<Response, ApiError> {
    match request.extensions().get::<SignedIn>() {
        Some(signed_in) if signed_in.staff.role == Role::Owner => Ok(next.run(request).await),
        Some(_) => Err(ApiError::only_owner()),
        None => Err(please_sign_in()),
    }
}

fn please_sign_in() -> ApiError {
    ApiError::unauthorized("Please sign in")
}

fn bearer(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .map(str::to_owned)
}
