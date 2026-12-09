//! "Does the database answer?"

use std::sync::Arc;
use std::time::{Duration, Instant};

use sqlx::postgres::PgConnectOptions;
use sqlx::{Connection, PgConnection};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Health {
    Ok,
    /// The database refused or failed.
    Down,
    /// No answer within the time limit.
    Slow,
}

/// Asks over one connection of its own, never more than one: the address that uses it is public.
///
/// It does not borrow from the shared pool, because the pool keeps retrying a refused connection until its time
/// limit, and a database that is down would look the same as a slow one.
///
/// Callers who arrive while a check is running take its answer. Queueing them one behind another would count the wait
/// as the database being slow, so a burst of requests would raise a false alarm.
pub struct HealthCheck {
    options: Arc<PgConnectOptions>,
    limit: Duration,
    state: Arc<Mutex<State>>,
}

#[derive(Default)]
struct State {
    connection: Option<PgConnection>,
    /// The last answer and when it came.
    last: Option<(Instant, Health)>,
}

impl HealthCheck {
    pub fn new(options: Arc<PgConnectOptions>, limit: Duration) -> Self {
        Self {
            options,
            limit,
            state: Arc::default(),
        }
    }

    pub async fn check(&self) -> Health {
        let arrived = Instant::now();
        let mut state = Arc::clone(&self.state).lock_owned().await;

        // answered while this caller was waiting: that answer is theirs too. An older one is never reused.
        if let Some((answered, health)) = state.last
            && answered >= arrived
        {
            return health;
        }

        // A task of its own, so a caller who goes away does not abandon the check others are waiting for.
        let options = Arc::clone(&self.options);
        let limit = self.limit;
        let asked = tokio::spawn(async move {
            let health = ask(&options, &mut state.connection, limit).await;
            state.last = Some((Instant::now(), health));
            health
        });
        asked.await.unwrap_or(Health::Down)
    }
}

async fn ask(
    options: &PgConnectOptions,
    kept: &mut Option<PgConnection>,
    limit: Duration,
) -> Health {
    match tokio::time::timeout(limit, ping(options, kept)).await {
        Ok(Ok(())) => Health::Ok,
        Ok(Err(error)) => {
            tracing::warn!(%error, "the database health check failed");
            Health::Down
        }
        Err(_) => {
            tracing::warn!("the database did not answer the health check in time");
            Health::Slow
        }
    }
}

async fn ping(
    options: &PgConnectOptions,
    kept: &mut Option<PgConnection>,
) -> Result<(), sqlx::Error> {
    // The connection is taken out while it is used and put back only after an answer, so one that failed, or was
    // abandoned at the time limit, is never used again.
    if let Some(mut connection) = kept.take()
        && select_one(&mut connection).await.is_ok()
    {
        *kept = Some(connection);
        return Ok(());
    }

    // no connection yet, or the old one is dead (a database restart): try a new one before calling it down
    let mut connection = PgConnection::connect_with(options).await?;
    select_one(&mut connection).await?;
    *kept = Some(connection);
    Ok(())
}

async fn select_one(connection: &mut PgConnection) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT 1").execute(connection).await?;
    Ok(())
}
