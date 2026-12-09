//! Staff logins.

use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Cashier,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::Owner => "owner",
            Role::Cashier => "cashier",
        }
    }
}

impl TryFrom<String> for Role {
    type Error = &'static str;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        match value.as_str() {
            "owner" => Ok(Role::Owner),
            "cashier" => Ok(Role::Cashier),
            _ => Err("unknown role"),
        }
    }
}

/// A login as it may be shown: never the password hash.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, utoipa::ToSchema)]
pub struct Staff {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    #[sqlx(try_from = "String")]
    pub role: Role,
    pub disabled: bool,
}

#[derive(sqlx::FromRow)]
pub struct StaffWithHash {
    #[sqlx(flatten)]
    pub staff: Staff,
    pub password_hash: String,
}

pub async fn by_email(db: &PgPool, email: &str) -> sqlx::Result<Option<StaffWithHash>> {
    sqlx::query_as(
        "SELECT id, email, name, role, disabled_at IS NOT NULL AS disabled, password_hash
         FROM staff_users WHERE email = $1",
    )
    .bind(email)
    .fetch_optional(db)
    .await
}

pub async fn list(db: &PgPool) -> sqlx::Result<Vec<Staff>> {
    sqlx::query_as(
        "SELECT id, email, name, role, disabled_at IS NOT NULL AS disabled
         FROM staff_users ORDER BY created_at, id",
    )
    .fetch_all(db)
    .await
}

/// `email` must already be trimmed and lower case. Fails with the `staff_users_email_unique` rule if it is taken.
pub async fn add(
    db: impl PgExecutor<'_>,
    email: &str,
    name: &str,
    role: Role,
    password_hash: &str,
) -> sqlx::Result<Staff> {
    sqlx::query_as(
        "INSERT INTO staff_users (id, email, name, role, password_hash) VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, name, role, disabled_at IS NOT NULL AS disabled",
    )
    .bind(Uuid::now_v7())
    .bind(email)
    .bind(name)
    .bind(role.as_str())
    .bind(password_hash)
    .fetch_one(db)
    .await
}

/// Changes to logins happen one at a time, and only for someone who is still an owner at that moment. Without this,
/// two owners removing each other at once would leave none.
pub async fn lock_as_owner(transaction: &mut PgConnection, actor: Uuid) -> sqlx::Result<bool> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('staff_owners'))")
        .execute(&mut *transaction)
        .await?;
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM staff_users WHERE id = $1 AND role = 'owner' AND disabled_at IS NULL)",
    )
    .bind(actor)
    .fetch_one(transaction)
    .await
}

pub async fn change(
    db: impl PgExecutor<'_>,
    id: Uuid,
    role: Option<Role>,
    disabled: Option<bool>,
) -> sqlx::Result<Option<Staff>> {
    sqlx::query_as(
        "UPDATE staff_users SET
             role = COALESCE($2, role),
             disabled_at = CASE WHEN $3::boolean IS NULL THEN disabled_at
                                WHEN $3 THEN COALESCE(disabled_at, now()) END
         WHERE id = $1
         RETURNING id, email, name, role, disabled_at IS NOT NULL AS disabled",
    )
    .bind(id)
    .bind(role.map(Role::as_str))
    .bind(disabled)
    .fetch_optional(db)
    .await
}

/// Returns the login's e-mail, or `None` if there is no such login.
pub async fn set_password_hash(
    db: impl PgExecutor<'_>,
    id: Uuid,
    password_hash: &str,
) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("UPDATE staff_users SET password_hash = $2 WHERE id = $1 RETURNING email")
        .bind(id)
        .bind(password_hash)
        .fetch_optional(db)
        .await
}
