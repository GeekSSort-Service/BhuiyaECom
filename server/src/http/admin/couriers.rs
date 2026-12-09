//! Courier settings (spec/08 §2.6, spec/02 E8-E11), the owner's: which couriers the shop offers, whether each is
//! connected (its keys are set on the server), on or off, its store number, a connection test, and "check courier
//! updates now". Keys are never sent here or shown: they live in the server's environment.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use crate::couriers::{CourierError, Couriers, Keys};
use crate::db;
use crate::domain::activity::Kind;
use crate::domain::courier::Courier;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::jobs::COURIER_CHECK;
use crate::shipping;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierAccount)]
struct Account {
    /// `steadfast`, `pathao` or `carrybee`.
    courier: String,
    label: String,
    /// Booked when no courier is chosen.
    default: bool,
    /// Switched on by the owner (booking with a courier switched off is refused).
    on: bool,
    /// Every key is set on the server. Not connected: Book records a placeholder and calls nobody.
    connected: bool,
    /// The settings still to add on the server, by name.
    missing: Vec<String>,
    needs_store_id: bool,
    /// The store number in force: saved here, else the server's.
    store_id: String,
    /// `saved`, `server` or `none`.
    store_id_from: String,
    /// The courier's test system, not real parcels (a server setting).
    sandbox: bool,
    /// For a courier that tells the shop of each change itself: the address to give it. `None`: it does not.
    updates: Option<Updates>,
}

/// The address a courier calls with each parcel's news (its webhook), so the order moves at once.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierUpdates)]
struct Updates {
    /// The shop's address for this courier's calls, to paste in the courier's own settings.
    address: String,
    /// The secret these calls are checked with is set on the server. Without it every call is refused.
    ready: bool,
    /// The setting to add on the server when it is not ready, by name (never its value).
    missing: Vec<String>,
}

fn updates(which: Courier, keys: &Keys, public_url: &str) -> Option<Updates> {
    let (path, secret, name) = match which {
        Courier::Steadfast => (
            "steadfast",
            keys.steadfast_webhook_token(),
            "STEADFAST_WEBHOOK_TOKEN",
        ),
        Courier::Carrybee => (
            "carrybee",
            keys.carrybee_webhook().0,
            "CARRYBEE_WEBHOOK_SECRET",
        ),
        Courier::Pathao => return None,
    };
    let ready = !secret.is_empty();
    Some(Updates {
        address: format!("{public_url}/hooks/{path}"),
        ready,
        missing: if ready {
            Vec::new()
        } else {
            vec![name.to_owned()]
        },
    })
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierSettings)]
struct View {
    couriers: Vec<Account>,
    /// How often parcels on their way are checked with the courier.
    check_every_minutes: u64,
}

async fn view(db: &PgPool, couriers: &Couriers, settings: &Settings) -> Result<View, ApiError> {
    let saved: Vec<(String, bool, String)> =
        sqlx::query_as("SELECT courier, \"on\", store_id FROM courier_accounts")
            .fetch_all(db)
            .await?;
    let offered = couriers.offered();
    let accounts = offered
        .iter()
        .enumerate()
        .map(|(n, which)| {
            let mine = saved.iter().find(|(name, _, _)| name == which.as_str());
            let saved_store = mine
                .map(|(_, _, store)| store.trim().to_owned())
                .filter(|store| !store.is_empty());
            let server_store = couriers.server_store_id(*which);
            let (store_id, from) = match saved_store {
                Some(store) => (store, "saved"),
                None if !server_store.is_empty() => (server_store.to_owned(), "server"),
                None => (String::new(), "none"),
            };
            Account {
                courier: which.as_str().to_owned(),
                label: which.label().to_owned(),
                default: n == 0,
                on: mine.is_none_or(|(_, on, _)| *on),
                connected: couriers.connected(*which),
                missing: couriers
                    .missing(*which)
                    .into_iter()
                    .map(str::to_owned)
                    .collect(),
                needs_store_id: which.needs_store_id(),
                store_id,
                store_id_from: from.to_owned(),
                sandbox: couriers.sandbox(*which),
                updates: updates(*which, &settings.couriers, &settings.public_url),
            }
        })
        .collect();
    Ok(View {
        couriers: accounts,
        check_every_minutes: COURIER_CHECK.as_secs().checked_div(60).unwrap_or_default(),
    })
}

fn courier_of(text: &str) -> Result<Courier, ApiError> {
    Courier::parse(text).ok_or_else(|| ApiError::not_found("No such courier"))
}

#[utoipa::path(
    get,
    operation_id = "couriers_read",
    path = "/admin/couriers",
    responses((status = 200, body = View), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(
    State(db): State<PgPool>,
    State(couriers): State<Arc<Couriers>>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(view(&db, &couriers, &settings).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = CourierChange)]
pub struct Change {
    on: bool,
    /// Empty: use the server's setting.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    #[validate(length(max = 40_u64))]
    store_id: Option<String>,
}

#[utoipa::path(
    post,
    operation_id = "couriers_change",
    path = "/admin/couriers/{courier}",
    params(("courier" = String, Path)),
    request_body = Change,
    responses((status = 200, body = View), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    State(couriers): State<Arc<Couriers>>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(courier): Path<String>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let which = courier_of(&courier)?;
    let mut transaction = db.begin().await?;
    let before: Option<(bool, String)> = sqlx::query_as(
        "SELECT \"on\", store_id FROM courier_accounts WHERE courier = $1 FOR UPDATE",
    )
    .bind(which.as_str())
    .fetch_optional(&mut *transaction)
    .await?;
    let (was_on, was_store) = before.unwrap_or((true, String::new()));
    // not sent: kept
    let store = change.store_id.unwrap_or_else(|| was_store.clone());
    let mut changed = Vec::new();
    if change.on != was_on {
        changed.push(if change.on {
            "switched on"
        } else {
            "switched off"
        });
    }
    if store != was_store {
        changed.push("store ID");
    }
    if !changed.is_empty() {
        sqlx::query(
            "INSERT INTO courier_accounts (courier, \"on\", store_id, updated_by) VALUES ($1, $2, $3, $4)
             ON CONFLICT (courier) DO UPDATE
             SET \"on\" = excluded.\"on\", store_id = excluded.store_id, updated_by = excluded.updated_by, updated_at = now()",
        )
        .bind(which.as_str())
        .bind(change.on)
        .bind(&store)
        .bind(by.staff.id)
        .execute(&mut *transaction)
        .await?;
        let title = format!("Courier settings: {}", which.label());
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::CourierChange,
            &title,
            Some(&changed.join(", ")),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(Json(view(&db, &couriers, &settings).await?))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierStore)]
struct Store {
    id: String,
    name: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierCheck)]
struct Check {
    /// The courier accepted the keys.
    ok: bool,
    /// Why not, in words for the owner.
    message: Option<String>,
    /// Not connected: the keys are not set on the server.
    not_connected: bool,
    /// Steadfast: the money held there.
    balance: Option<String>,
    no_store_id: bool,
    store_problem: Option<String>,
    stores: Vec<Store>,
}

#[utoipa::path(
    post,
    operation_id = "couriers_check",
    path = "/admin/couriers/{courier}/check",
    params(("courier" = String, Path)),
    responses((status = 200, body = Check), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn check(
    State(db): State<PgPool>,
    State(couriers): State<Arc<Couriers>>,
    Path(courier): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let which = courier_of(&courier)?;
    let store = shipping::store_id(&db, &couriers, which).await?;
    let found = couriers.check(which, &store).await;
    Ok(Json(match found {
        Ok(checked) => Check {
            ok: true,
            message: None,
            not_connected: false,
            balance: checked.balance,
            no_store_id: checked.no_store_id,
            store_problem: checked.store_problem,
            stores: checked
                .stores
                .into_iter()
                .map(|(id, name)| Store { id, name })
                .collect(),
        },
        Err(error) => Check {
            ok: false,
            not_connected: matches!(error, CourierError::NotConnected(_)),
            message: Some(error.to_string()),
            balance: None,
            no_store_id: false,
            store_problem: None,
            stores: Vec::new(),
        },
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = CourierSync)]
struct Synced {
    /// Parcels asked about (placeholders and couriers that are not connected are not asked).
    tried: i64,
    /// Orders whose status changed.
    changed: i64,
    /// Parcels the courier could not tell about.
    failed: i64,
}

#[utoipa::path(
    post,
    operation_id = "couriers_sync",
    path = "/admin/couriers/sync",
    responses((status = 200, body = Synced), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn sync(
    State(db): State<PgPool>,
    State(couriers): State<Arc<Couriers>>,
) -> Result<impl IntoResponse, ApiError> {
    let found = shipping::sync(&db, &couriers).await?;
    Ok(Json(Synced {
        tried: found.tried,
        changed: found.changed,
        failed: found.failed,
    }))
}
