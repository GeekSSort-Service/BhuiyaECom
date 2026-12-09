//! Who may sign in. The owner's alone.

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::http::header;
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::accounts::{self, AccountError};
use crate::db;
use crate::db::staff::{Role, Staff};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewStaff {
    #[serde(deserialize_with = "extract::trimmed")]
    #[validate(length(min = 1_u64, max = 60_u64))]
    pub name: String,
    #[serde(deserialize_with = "extract::email")]
    #[validate(email, length(max = 120_u64))]
    pub email: String,
    /// The least access unless more is asked for.
    #[serde(default = "cashier")]
    pub role: Role,
}

fn cashier() -> Role {
    Role::Cashier
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = StaffChange)]
pub struct Change {
    role: Option<Role>,
    disabled: Option<bool>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StaffList)]
struct Listed {
    staff: Vec<Staff>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StaffOne)]
struct Changed {
    staff: Staff,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = StaffAdded)]
struct Added {
    staff: Staff,
    password: String,
}

#[derive(Serialize, utoipa::ToSchema)]
struct NewPassword {
    email: String,
    password: String,
}

#[utoipa::path(
    get,
    operation_id = "staff_list",
    path = "/admin/staff",
    responses((status = 200, body = Listed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(Listed {
        staff: db::staff::list(&db).await?,
    }))
}

#[utoipa::path(
    post,
    operation_id = "staff_add",
    path = "/admin/staff",
    request_body = NewStaff,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewStaff>,
) -> Result<impl IntoResponse, ApiError> {
    let (staff, password) =
        accounts::add(&db, &new.email, &new.name, new.role, Some(by.staff.id)).await?;
    // the password is shown this once: nothing on the way may keep it
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(Added { staff, password }),
    ))
}

#[utoipa::path(
    post,
    operation_id = "staff_change",
    path = "/admin/staff/{id}",
    params(("id" = String, Path)),
    request_body = Change,
    responses((status = 200, body = Changed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let id = login_id(&id)?;
    if id == by.staff.id {
        if change.role.is_some_and(|role| role != Role::Owner) {
            return Err(ApiError::invalid(
                "You cannot take the owner role away from your own login",
            )
            .at("role"));
        }
        if change.disabled == Some(true) {
            return Err(ApiError::invalid("You cannot remove your own login").at("disabled"));
        }
    }
    let staff = accounts::change(&db, by.staff.id, id, change.role, change.disabled).await?;
    Ok(Json(Changed { staff }))
}

#[utoipa::path(
    post,
    operation_id = "staff_password",
    path = "/admin/staff/{id}/password",
    params(("id" = String, Path)),
    responses((status = 200, body = NewPassword), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn password(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let id = login_id(&id)?;
    if id == by.staff.id {
        return Err(ApiError::invalid(
            "You cannot set your own password here. Another owner can give you a new one.",
        ));
    }
    let (email, password) = accounts::new_password(&db, id, Some(by.staff.id)).await?;
    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(NewPassword { email, password }),
    ))
}

fn login_id(text: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(text).map_err(|_| AccountError::NoSuchLogin.into())
}
