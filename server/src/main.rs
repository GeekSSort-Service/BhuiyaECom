//! The server program.
//!
//! Without a command it serves. `migrate` brings the database up to date: separate, so that the server starts (and
//! `/health` answers) while the database is down. `staff-add` and `staff-password` are for the first owner, and for an
//! owner who has lost their password.

use std::sync::Arc;

use anyhow::{Context, bail};
use geekcommerce::config::{Config, ConfigError};
use geekcommerce::db::staff::Role;
use geekcommerce::http::{NewStaff, Settings};
use sqlx::PgPool;
use validator::Validate;

const USAGE: &str = "run without a command to serve, or with `migrate`, \
    `staff-add <email> <owner|cashier> <name>`, `staff-password <email>`, or `openapi`";

enum Command {
    Serve,
    Migrate,
    StaffAdd(NewStaff),
    StaffPassword(String),
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt::init();

    let arguments: Vec<String> = std::env::args().skip(1).collect();
    // needs no database and no settings
    if arguments == ["openapi"] {
        print!("{}", geekcommerce::http::admin_openapi()?);
        return Ok(());
    }
    let command = command(arguments)?;
    let config = Config::from_lookup(|name| std::env::var(name).ok())?;
    // the library's own message can quote parts of the address, password included, so it is dropped
    let invalid = |_| ConfigError::Invalid("DATABASE_URL");
    match command {
        // only the server that answers requests has a limit on how long a statement may run (see db::serving_pool)
        Command::Serve => {
            let pool = geekcommerce::db::serving_pool(&config.database_url).map_err(invalid)?;
            serve(&config, pool).await
        }
        Command::Migrate => {
            let pool = geekcommerce::db::pool(&config.database_url).map_err(invalid)?;
            migrate(&pool).await
        }
        Command::StaffAdd(new) => {
            let pool = geekcommerce::db::pool(&config.database_url).map_err(invalid)?;
            staff_add(&pool, new).await
        }
        Command::StaffPassword(email) => {
            let pool = geekcommerce::db::pool(&config.database_url).map_err(invalid)?;
            staff_password(&pool, &email).await
        }
    }
}

fn command(arguments: Vec<String>) -> anyhow::Result<Command> {
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    Ok(match arguments.as_slice() {
        [] => Command::Serve,
        ["migrate"] => Command::Migrate,
        ["staff-add", email, role, name @ ..] if !name.is_empty() => {
            let new = NewStaff {
                name: name.join(" ").trim().to_owned(),
                email: email.trim().to_lowercase(),
                role: Role::try_from((*role).to_owned())
                    .ok()
                    .context("the role is `owner` or `cashier`")?,
            };
            new.validate().context("the e-mail or name is not valid")?;
            Command::StaffAdd(new)
        }
        ["staff-password", email] => Command::StaffPassword(email.trim().to_lowercase()),
        [unknown, ..] => bail!("unknown command `{unknown}`: {USAGE}"),
    })
}

async fn migrate(pool: &PgPool) -> anyhow::Result<()> {
    geekcommerce::db::migrate(pool)
        .await
        .context("the database could not be brought up to date")?;
    tracing::info!("the database is up to date");
    Ok(())
}

async fn staff_add(pool: &PgPool, new: NewStaff) -> anyhow::Result<()> {
    let (staff, password) =
        geekcommerce::accounts::add(pool, &new.email, &new.name, new.role, None).await?;
    // printed for the person at the keyboard, once; never logged
    println!("Added {} as {}.", staff.email, staff.role.as_str());
    println!("Password (shown only now): {password}");
    Ok(())
}

async fn staff_password(pool: &PgPool, email: &str) -> anyhow::Result<()> {
    let found = geekcommerce::db::staff::by_email(pool, email)
        .await?
        .context("no login has that e-mail")?;
    let (email, password) =
        geekcommerce::accounts::new_password(pool, found.staff.id, None).await?;
    println!("New password for {email}, shown only now: {password}");
    println!("Their open sessions have ended.");
    Ok(())
}

fn settings(config: &Config) -> Settings {
    if config.publishable_key.is_none() {
        tracing::warn!("PUBLISHABLE_KEY is not set: every /store address will refuse");
    }
    Settings {
        publishable_key: config.publishable_key.clone(),
        upload_dir: config.upload_dir.clone(),
        public_url: config.public_url.clone(),
        admin_origins: config.admin_origins.clone(),
        api_docs: config.api_docs,
        couriers: config.couriers.clone(),
        meta: std::sync::Arc::new(meta()),
        messaging: config.messaging.clone(),
    }
}

/// Meta's ad figures when its keys are set; otherwise the Ads page says which to add.
fn meta() -> geekcommerce::meta::Meta {
    let meta = geekcommerce::meta::Meta::from_lookup(|name| std::env::var(name).ok());
    if meta.account().is_none() {
        tracing::info!(
            "Meta is not connected: add META_ADS_TOKEN and META_AD_ACCOUNT_ID to show ad spend from Meta"
        );
    }
    meta
}

async fn serve(config: &Config, pool: PgPool) -> anyhow::Result<()> {
    let listener = geekcommerce::server::listen(config.bind_addr)
        .await
        .with_context(|| format!("could not listen on {}", config.bind_addr))?;
    // listened for from here on, before anything says the server is up
    let stop = geekcommerce::server::stop_requested()
        .context("could not listen for the request to stop")?;

    // loyalty points for delivered orders that have not earned yet (spec/06 L9)
    tokio::spawn(award_points(pool.clone()));
    tracing::info!(address = %config.bind_addr, "listening");
    for (channel, link) in [
        ("SMS", config.messaging.sms_connection()),
        ("e-mail", config.messaging.email_connection()),
        ("Telegram", config.messaging.telegram_connection()),
        ("Meta's purchase event", config.messaging.meta_connection()),
    ] {
        if !link.connected {
            tracing::warn!(
                "{channel} is not connected: add {} on the server",
                link.needs
            );
        }
    }
    // the outbox worker: sends what the shop's actions queued, outside their transactions
    tokio::spawn(geekcommerce::jobs::run(
        pool.clone(),
        std::sync::Arc::new(config.messaging.clone()),
    ));
    let settings = settings(config);
    let couriers = Arc::new(geekcommerce::couriers::Couriers::new(
        settings.couriers.clone(),
    ));
    // parcels on their way are checked with their courier every 30 minutes
    geekcommerce::jobs::courier_checks(
        pool.clone(),
        Arc::clone(&couriers),
        geekcommerce::jobs::COURIER_CHECK,
    );
    let app = geekcommerce::http::router_with(pool, settings, couriers);
    geekcommerce::server::serve(listener, app, stop, geekcommerce::server::STOP_GRACE)
        .await
        .context("the server stopped")
}

/// Every 30 minutes, gives delivered orders their loyalty points. Each order earns once (a unique row), so this may
/// run beside whatever marks an order delivered.
async fn award_points(pool: PgPool) {
    let mut every = tokio::time::interval(std::time::Duration::from_secs(30 * 60));
    loop {
        every.tick().await;
        match geekcommerce::db::loyalty::award_missing(&pool).await {
            Ok(0) => {}
            Ok(orders) => tracing::info!(orders, "loyalty points given"),
            Err(error) => tracing::warn!(%error, "loyalty points could not be given"),
        }
    }
}
