//! Signed-in sessions. Only the SHA-256 of a token is kept, so a copy of the database signs nobody in.

use chrono::{DateTime, Utc};
use sqlx::{PgExecutor, PgPool};
use uuid::Uuid;

use super::staff::Staff;

/// Starts a session of 10 hours, but only if the password that was just checked is still the login's password and the
/// login is not removed (either may have changed while the check ran).
pub async fn start(
    db: &PgPool,
    staff: Uuid,
    checked_password_hash: &str,
    token: &str,
) -> sqlx::Result<Option<DateTime<Utc>>> {
    sqlx::query_scalar(
        "INSERT INTO sessions (id, user_id, token_hash, expires_at)
         SELECT $1, id, sha256($4), now() + interval '10 hours' FROM staff_users
         WHERE id = $2 AND password_hash = $3 AND disabled_at IS NULL
         FOR SHARE
         RETURNING expires_at",
    )
    .bind(Uuid::now_v7())
    .bind(staff)
    .bind(checked_password_hash)
    .bind(token.as_bytes())
    .fetch_optional(db)
    .await
}

/// Who holds this token now: not signed out, not expired, login not removed.
pub async fn holder(db: &PgPool, token: &str) -> sqlx::Result<Option<Staff>> {
    sqlx::query_as(
        "SELECT u.id, u.email, u.name, u.role, false AS disabled
         FROM sessions s JOIN staff_users u ON u.id = s.user_id
         WHERE s.token_hash = sha256($1) AND s.revoked_at IS NULL AND s.expires_at > now() AND u.disabled_at IS NULL",
    )
    .bind(token.as_bytes())
    .fetch_optional(db)
    .await
}

pub async fn end(db: &PgPool, token: &str) -> sqlx::Result<()> {
    sqlx::query("UPDATE sessions SET revoked_at = now() WHERE token_hash = sha256($1) AND revoked_at IS NULL")
        .bind(token.as_bytes())
        .execute(db)
        .await?;
    Ok(())
}

pub async fn end_all(db: impl PgExecutor<'_>, staff: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL")
        .bind(staff)
        .execute(db)
        .await?;
    Ok(())
}

/// When this token's session ends, if it is still good.
pub async fn ends_at(db: &PgPool, token: &str) -> sqlx::Result<Option<DateTime<Utc>>> {
    sqlx::query_scalar(
        "SELECT expires_at FROM sessions WHERE token_hash = sha256($1) AND revoked_at IS NULL AND expires_at > now()",
    )
    .bind(token.as_bytes())
    .fetch_optional(db)
    .await
}
