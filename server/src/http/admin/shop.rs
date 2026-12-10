//! The shop's name, its contact details and the facts the admin cannot change. Read by everyone signed in; changed by
//! the owner. The website reads the details at `/store/kc/shop-details`.

use std::collections::BTreeMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use crate::db;
use crate::domain::shop_details::{self, FIELDS};
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::{ApiError, FieldProblem};
use crate::http::extract::{self, Body};

const LONGEST_NAME: usize = 60;

/// One list of the details for the reply, the change and the website, so they cannot drift apart. A test checks it
/// against `domain::shop_details::FIELDS`.
macro_rules! details {
    ($($key:ident),* $(,)?) => {
        /// The shop's contact details (spec/07 §2.5). `null`: not set. Phones, e-mail and links are cleaned on saving.
        #[derive(Serialize, utoipa::ToSchema)]
        #[schema(as = ShopDetails)]
        struct Details {
            $($key: Option<String>,)*
        }

        impl Details {
            fn of(shop: &db::settings::Shop) -> Self {
                Details { $($key: detail(shop, stringify!($key)),)* }
            }
        }

        /// The name and any of the details. Left out keeps it, `null` takes it away (an empty detail too).
        #[derive(Deserialize, Validate, utoipa::ToSchema)]
        #[schema(as = ShopChange)]
        pub struct Change {
            #[serde(default, deserialize_with = "extract::present_trimmed")]
            shop_name: Option<Option<String>>,
            $(#[serde(default, deserialize_with = "extract::present_trimmed")]
            $key: Option<Option<String>>,)*
        }

        impl Change {
            /// The name, and the details sent, by key, in the order of the list.
            fn split(self) -> (Option<Option<String>>, Vec<(&'static str, Option<String>)>) {
                let mut sent = Vec::new();
                $(if let Some(value) = self.$key {
                    sent.push((stringify!($key), value));
                })*
                (self.shop_name, sent)
            }
        }
    };
}

details!(
    phone, alt_phone, whatsapp, email, address, area_en, area_bn, map_url, hours_en, hours_bn,
    facebook, instagram, youtube, tiktok, tagline_en, tagline_bn, about_en, about_bn,
);

fn detail(shop: &db::settings::Shop, key: &str) -> Option<String> {
    shop_details::find(key)
        .and_then(|field| shop.detail(field))
        .map(str::to_owned)
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ShopSettings)]
struct Shown {
    /// `null` until the owner names the shop.
    shop_name: Option<String>,
    #[serde(flatten)]
    details: Details,
    /// Fixed: taka.
    currency: &'static str,
    /// Fixed: a business day is a Dhaka day.
    time_zone: &'static str,
    payments: Vec<&'static str>,
    /// Whether the website's key is set, so shoppers can order.
    website_open: bool,
}

async fn shown(db: &PgPool, settings: &Settings) -> Result<Json<Shown>, ApiError> {
    let shop = db::settings::shop(db).await?;
    Ok(Json(Shown {
        details: Details::of(&shop),
        shop_name: shop.name,
        currency: crate::domain::locale::CURRENCY,
        time_zone: crate::domain::locale::TIME_ZONE,
        payments: vec!["cash_on_delivery"],
        website_open: settings.publishable_key.is_some(),
    }))
}

#[utoipa::path(
    get,
    operation_id = "shop_read",
    path = "/admin/settings",
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    shown(&db, &settings).await
}

#[utoipa::path(
    post,
    operation_id = "shop_change",
    path = "/admin/settings",
    request_body = Change,
    responses((status = 200, body = Shown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<Change>,
) -> Result<impl IntoResponse, ApiError> {
    let (name, sent) = change.split();
    if name.is_none() && sent.is_empty() {
        return Err(ApiError::invalid("Invalid request: nothing to change"));
    }
    // a name sent empty is refused: take it away with null
    let name = match name {
        Some(Some(name)) if name.is_empty() || name.chars().count() > LONGEST_NAME => {
            return Err(
                ApiError::invalid("The shop name is 1 to 60 characters long").at("shop_name"),
            );
        }
        other => other,
    };
    // every box is checked before anything is saved, and every wrong one is named
    let mut details = Vec::new();
    let mut problems = Vec::new();
    let mut boxes = Vec::new();
    for (key, typed) in sent {
        let Some(field) = shop_details::find(key) else {
            continue;
        };
        match field.clean(typed.as_deref().unwrap_or_default()) {
            Ok(clean) => details.push((field, clean)),
            Err(problem) => {
                problems.push(format!("{} ({})", field.label, problem.words()));
                // under its own box the words start a sentence: "Too long"
                let mut letters = problem.words().chars();
                let message: String = letters
                    .next()
                    .map(|first| first.to_uppercase().chain(letters).collect())
                    .unwrap_or_default();
                boxes.push(FieldProblem {
                    field: field.key.into(),
                    message: message.into(),
                });
            }
        }
    }
    if !problems.is_empty() {
        return Err(
            ApiError::invalid(format!("Please check: {}", problems.join("; "))).with_fields(boxes),
        );
    }
    let wanted = db::settings::ShopChange { name, details };
    db::settings::change_shop(&db, &wanted, by.staff.id).await?;
    shown(&db, &settings).await
}

/// `GET /store/kc/shop-details`: every detail for the website's contact page and footer; `""` when not set, so the website
/// keeps its own wording (spec/01 S1).
pub async fn for_website(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    #[derive(Serialize)]
    struct ForWebsite {
        shop_details: BTreeMap<&'static str, String>,
    }
    let shop = db::settings::shop(&db).await?;
    let shop_details = FIELDS
        .iter()
        .map(|field| (field.key, shop.detail(field).unwrap_or_default().to_owned()))
        .collect();
    Ok(Json(ForWebsite { shop_details }))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn the_api_lists_exactly_the_details_the_rules_know() {
        let shop = db::settings::Shop::default();
        let shown = serde_json::to_value(Details::of(&shop)).unwrap();
        let keys: Vec<&str> = shown
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        let mut known: Vec<&str> = FIELDS.iter().map(|f| f.key).collect();
        known.sort_unstable();
        assert_eq!(keys, known);

        let every: serde_json::Map<String, serde_json::Value> = FIELDS
            .iter()
            .map(|f| (f.key.to_owned(), serde_json::Value::from("x")))
            .collect();
        let change: Change = serde_json::from_value(every.into()).unwrap();
        let sent: Vec<&str> = change.split().1.into_iter().map(|(key, _)| key).collect();
        assert_eq!(sent, FIELDS.iter().map(|f| f.key).collect::<Vec<_>>());
    }
}
