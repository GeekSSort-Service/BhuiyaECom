//! Password hashes, session tokens and the passwords given to new staff. Nothing here is ever logged.

use argon2::{Argon2, PasswordHasher, PasswordVerifier};
use tokio::sync::OnceCell;
use tokio::task::spawn_blocking;

use crate::domain::password::given_password;

#[derive(Debug, thiserror::Error)]
pub enum SecretError {
    #[error("the password could not be hashed")]
    Hash,
    #[error("the system gave no random numbers")]
    Random,
}

/// Argon2id, with its own random salt. Slow on purpose, so it runs aside from the other requests.
pub async fn hash_password(password: String) -> Result<String, SecretError> {
    spawn_blocking(move || {
        Argon2::default()
            .hash_password(password.as_bytes())
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(|_| SecretError::Hash)?
    .map_err(|_| SecretError::Hash)
}

/// Is this the password behind `hash`? With no hash (no such account) the same work is still done, so the time taken
/// does not say which e-mail addresses exist.
pub async fn verify_password(password: String, hash: Option<String>) -> Result<bool, SecretError> {
    static NOBODY: OnceCell<String> = OnceCell::const_new();
    let (hash, real) = match hash {
        Some(hash) => (hash, true),
        None => {
            let made = NOBODY
                .get_or_try_init(|| async { hash_password(token()?).await })
                .await?;
            (made.clone(), false)
        }
    };
    let matches = spawn_blocking(move || {
        Argon2::default()
            .verify_password(password.as_bytes(), hash.as_str())
            .is_ok()
    })
    .await
    .map_err(|_| SecretError::Hash)?;
    Ok(matches && real)
}

/// 256 random bits, written as 64 characters.
pub fn token() -> Result<String, SecretError> {
    let mut random = [0_u8; 32];
    getrandom::fill(&mut random).map_err(|_| SecretError::Random)?;
    Ok(random.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub fn new_given_password() -> Result<String, SecretError> {
    let mut random = [0_u8; 64];
    getrandom::fill(&mut random).map_err(|_| SecretError::Random)?;
    given_password(&random).ok_or(SecretError::Random)
}
