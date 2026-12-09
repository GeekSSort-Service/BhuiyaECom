//! Adding logins and giving them passwords: used by the admin screens and by the program's own commands.

use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::db::staff::{Role, Staff};
use crate::domain::activity::Kind;
use crate::secrets::{self, SecretError};

#[derive(Debug, thiserror::Error)]
pub enum AccountError {
    #[error("This e-mail already signs in here. Use another e-mail.")]
    EmailTaken,
    #[error("No such login")]
    NoSuchLogin,
    #[error("Only the owner can do this")]
    NotOwner,
    #[error(transparent)]
    Secret(#[from] SecretError),
    #[error(transparent)]
    Database(sqlx::Error),
}

impl From<sqlx::Error> for AccountError {
    fn from(error: sqlx::Error) -> Self {
        let taken = error
            .as_database_error()
            .and_then(|database| database.constraint())
            == Some("staff_users_email_unique");
        if taken {
            AccountError::EmailTaken
        } else {
            AccountError::Database(error)
        }
    }
}

/// A new login with a made-up password, returned this once and stored only as a hash.
pub async fn add(
    db: &PgPool,
    email: &str,
    name: &str,
    role: Role,
    by: Option<Uuid>,
) -> Result<(Staff, String), AccountError> {
    let password = secrets::new_given_password()?;
    let hash = secrets::hash_password(password.clone()).await?;
    let mut transaction = db.begin().await?;
    let staff = db::staff::add(&mut *transaction, email, name, role, &hash).await?;
    let title = format!("Login added: {}", staff.email);
    db::activity::record(
        &mut *transaction,
        by,
        Kind::StaffAdd,
        &title,
        Some(staff.role.as_str()),
    )
    .await?;
    transaction.commit().await?;
    Ok((staff, password))
}

/// Gives a login a new password and ends its sessions. `by` is the owner doing it, or `None` for the program's own
/// command (whoever can run it already controls the server).
pub async fn new_password(
    db: &PgPool,
    id: Uuid,
    by: Option<Uuid>,
) -> Result<(String, String), AccountError> {
    let password = secrets::new_given_password()?;
    let hash = secrets::hash_password(password.clone()).await?;

    let mut transaction = db.begin().await?;
    if let Some(actor) = by
        && !db::staff::lock_as_owner(&mut transaction, actor).await?
    {
        return Err(AccountError::NotOwner);
    }
    let email = db::staff::set_password_hash(&mut *transaction, id, &hash)
        .await?
        .ok_or(AccountError::NoSuchLogin)?;
    db::session::end_all(&mut *transaction, id).await?;
    let title = format!("New password for {email}");
    db::activity::record(&mut *transaction, by, Kind::StaffPassword, &title, None).await?;
    transaction.commit().await?;
    Ok((email, password))
}

/// An owner changes someone's role, or removes or brings back a login. Removing ends the sessions at once.
pub async fn change(
    db: &PgPool,
    by: Uuid,
    id: Uuid,
    role: Option<Role>,
    disabled: Option<bool>,
) -> Result<Staff, AccountError> {
    let mut transaction = db.begin().await?;
    if !db::staff::lock_as_owner(&mut transaction, by).await? {
        return Err(AccountError::NotOwner);
    }
    let staff = db::staff::change(&mut *transaction, id, role, disabled)
        .await?
        .ok_or(AccountError::NoSuchLogin)?;
    if disabled == Some(true) {
        db::session::end_all(&mut *transaction, id).await?;
    }
    let mut what = Vec::new();
    if let Some(role) = role {
        what.push(format!("made {}", role.as_str()));
    }
    match disabled {
        Some(true) => what.push("removed".to_owned()),
        Some(false) => what.push("let in again".to_owned()),
        None => {}
    }
    if !what.is_empty() {
        let title = format!("Login changed: {}", staff.email);
        db::activity::record(
            &mut *transaction,
            Some(by),
            Kind::StaffChange,
            &title,
            Some(&what.join(", ")),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(staff)
}
