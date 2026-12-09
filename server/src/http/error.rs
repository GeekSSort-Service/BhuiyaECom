//! Every refusal is JSON with a `message` (openapi/store-phase1.yaml). A refused form may also name the boxes that are
//! wrong in `fields`, so a screen can show each problem under its own box; `message` stays the whole story for callers
//! that do not read `fields`.

use std::borrow::Cow;

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Serialize;

use crate::accounts::AccountError;
use crate::secrets::SecretError;

#[derive(Debug, Serialize, utoipa::ToSchema)]
#[schema(as = ApiError)]
pub struct ApiError {
    #[serde(skip)]
    status: StatusCode,
    r#type: &'static str,
    message: Cow<'static, str>,
    /// The boxes that are wrong, by the name the request used (`items[2].quantity` for a row), each with what to fix.
    /// Left out when the refusal is not about one box.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    fields: Vec<FieldProblem>,
}

/// One wrong box in a refused form.
#[derive(Debug, Serialize, utoipa::ToSchema)]
pub struct FieldProblem {
    /// The name the request used for it: `name`, `variants[0].price_paisa`, `items[2].quantity`.
    pub field: Cow<'static, str>,
    /// What to fix, in words that fit under the box.
    pub message: Cow<'static, str>,
}

impl ApiError {
    pub fn new(
        status: StatusCode,
        r#type: &'static str,
        message: impl Into<Cow<'static, str>>,
    ) -> Self {
        Self {
            status,
            r#type,
            message: message.into(),
            fields: Vec::new(),
        }
    }

    /// Names the box this refusal is about; its words under the box are the whole message.
    #[must_use]
    pub fn at(mut self, field: impl Into<Cow<'static, str>>) -> Self {
        let message = self.message.clone();
        self.fields.push(FieldProblem {
            field: field.into(),
            message,
        });
        self
    }

    /// Names the boxes this refusal is about, each with its own words.
    #[must_use]
    pub fn with_fields(mut self, fields: Vec<FieldProblem>) -> Self {
        self.fields = fields;
        self
    }

    pub fn invalid(message: impl Into<Cow<'static, str>>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "invalid_data", message)
    }

    pub fn not_allowed(message: &'static str) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "not_allowed", message)
    }

    pub fn duplicate(message: impl Into<Cow<'static, str>>) -> Self {
        Self::new(StatusCode::UNPROCESSABLE_ENTITY, "duplicate_error", message)
    }

    pub fn unauthorized(message: &'static str) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthorized", message)
    }

    pub fn only_owner() -> Self {
        Self::new(
            StatusCode::FORBIDDEN,
            "not_allowed",
            "Only the owner can do this",
        )
    }

    pub fn not_found(message: &'static str) -> Self {
        Self::new(StatusCode::NOT_FOUND, "not_found", message)
    }

    pub fn too_many() -> Self {
        Self::new(
            StatusCode::TOO_MANY_REQUESTS,
            "not_allowed",
            "Too many attempts. Please wait a few minutes.",
        )
    }

    /// The reason goes to the server's log, never to the caller.
    pub fn internal(reason: &dyn std::fmt::Display) -> Self {
        tracing::error!(%reason, "a request failed");
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "unknown_error",
            "An unknown error occurred.",
        )
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self)).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        Self::internal(&error)
    }
}

impl From<SecretError> for ApiError {
    fn from(error: SecretError) -> Self {
        Self::internal(&error)
    }
}

impl From<AccountError> for ApiError {
    fn from(error: AccountError) -> Self {
        let message = error.to_string();
        match error {
            AccountError::EmailTaken => {
                Self::new(StatusCode::UNPROCESSABLE_ENTITY, "duplicate_error", message).at("email")
            }
            AccountError::NoSuchLogin => Self::new(StatusCode::NOT_FOUND, "not_found", message),
            AccountError::NotOwner => Self::only_owner(),
            AccountError::Secret(error) => error.into(),
            AccountError::Database(error) => error.into(),
        }
    }
}

pub async fn not_available() -> ApiError {
    ApiError::not_found("Not available yet")
}

pub async fn method_not_allowed() -> ApiError {
    ApiError::new(
        StatusCode::METHOD_NOT_ALLOWED,
        "not_allowed",
        "Method not allowed",
    )
}
