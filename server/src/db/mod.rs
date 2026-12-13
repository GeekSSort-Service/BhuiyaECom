//! Database queries.

pub mod activity;
pub mod ads;
pub mod blog;
pub mod bundles;
pub mod cart;
pub mod catalogue;
pub mod collections;
pub mod content;
pub mod counter;
pub mod crm;
pub mod customers;
pub mod dashboard;
pub mod discounts;
pub mod expenses;
mod health;
pub mod import;
pub mod inventory;
pub mod labels;
pub mod loyalty;
pub mod messages;
pub mod order;
pub mod page_details;
pub mod purchases;
pub mod reports;
pub mod reviews;
pub mod sales;
pub mod session;
pub mod settings;
pub mod size_guides;
pub mod staff;
pub mod stock;
pub mod stock_waits;
pub mod support;
pub mod tax;
pub mod website_words;

use std::time::Duration;

pub use health::{Health, HealthCheck};
use sqlx::PgPool;
use sqlx::migrate::{MigrateError, Migrator};
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};

/// The files in `migrations/`, built into the program.
static MIGRATOR: Migrator = sqlx::migrate!();

/// Brings the database up to date. Safe to run again: only what is missing is applied.
pub async fn migrate(pool: &PgPool) -> Result<(), MigrateError> {
    MIGRATOR.run(pool).await
}

/// The shared connections. Nothing connects until the first query, so the program starts (and `/health` answers)
/// while the database is down. No statement limit: this is the pool for `migrate` and the staff commands.
pub fn pool(database_url: &str) -> Result<PgPool, sqlx::Error> {
    Ok(pool_with(database_url.parse()?))
}

/// [`pool`] from already parsed connection options.
pub fn pool_with(options: PgConnectOptions) -> PgPool {
    PgPoolOptions::new()
        .acquire_timeout(Duration::from_secs(5))
        .connect_lazy_with(options)
}

/// The pool the server answers requests with.
pub fn serving_pool(database_url: &str) -> Result<PgPool, sqlx::Error> {
    Ok(serving_pool_with(database_url.parse()?))
}

/// [`serving_pool`] from already parsed connection options. A statement that runs for more than 15 seconds is a bug or
/// abuse (reports are capped at 366 days and 100,000 rows, http/admin/reports.rs), and a transaction left open and idle
/// for a minute holds locks for nothing. A query that really needs longer says so itself with `SET LOCAL statement_timeout`;
/// this limit is not raised for everyone.
pub fn serving_pool_with(options: PgConnectOptions) -> PgPool {
    pool_with(options.options([
        ("statement_timeout", "15s"),
        ("idle_in_transaction_session_timeout", "60s"),
    ]))
}
