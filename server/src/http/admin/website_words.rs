//! The words on every product page and the shop window (spec/07 §2.5, §3.5, §3.6; spec/08 §2.22 "Banner picture and %
//! sticker" and "Words on every product page"). The owner's; the website reads `/store/kc/product-page` and
//! `/store/kc/display`.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use validator::Validate;

use super::banners::{Picture, picture, uploaded};
use crate::db;
use crate::domain::website_words::{Compare, Display, Help, Packs, ProductPage, Strip};
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ProductPageRead)]
struct PageRead {
    product_page: ProductPage,
}

#[utoipa::path(
    get,
    operation_id = "website_words_product_page",
    path = "/admin/product-page",
    responses((status = 200, body = PageRead), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn product_page(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(PageRead {
        product_page: db::website_words::product_page(&db).await?,
    }))
}

/// Each block sent replaces that block whole; a block left out stays as it is.
#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = ProductPageChange)]
pub struct PageChange {
    strip: Option<Strip>,
    compare: Option<Compare>,
    help: Option<Help>,
    packs: Option<Packs>,
}

#[utoipa::path(
    post,
    operation_id = "website_words_change_product_page",
    path = "/admin/product-page",
    request_body = PageChange,
    responses((status = 200, body = PageRead), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change_product_page(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<PageChange>,
) -> Result<impl IntoResponse, ApiError> {
    let refused =
        |problem: crate::domain::website_words::Problem| ApiError::invalid(problem.words());
    change
        .strip
        .as_ref()
        .map(Strip::check)
        .transpose()
        .map_err(refused)?;
    change
        .compare
        .as_ref()
        .map(Compare::check)
        .transpose()
        .map_err(refused)?;
    change
        .help
        .as_ref()
        .map(Help::check)
        .transpose()
        .map_err(refused)?;
    change
        .packs
        .as_ref()
        .map(Packs::check)
        .transpose()
        .map_err(refused)?;
    let saved = db::website_words::change_product_page(
        &db,
        |now| ProductPage {
            strip: change.strip.unwrap_or_else(|| now.strip.clone()),
            compare: change.compare.unwrap_or_else(|| now.compare.clone()),
            help: change.help.unwrap_or_else(|| now.help.clone()),
            packs: change.packs.unwrap_or_else(|| now.packs.clone()),
        },
        by.staff.id,
    )
    .await?;
    Ok(Json(PageRead {
        product_page: saved,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DisplaySettings)]
struct Window {
    /// The "% off" sticker over products on sale.
    discount_pill: bool,
    /// The first picture of the home banner; none: the website's own.
    hero_image: Option<Picture>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = DisplayRead)]
struct WindowRead {
    display: Window,
}

fn window(display: Display, public_url: &str) -> WindowRead {
    WindowRead {
        display: Window {
            discount_pill: display.discount_pill,
            hero_image: picture(display.hero_image, public_url),
        },
    }
}

#[utoipa::path(
    get,
    operation_id = "website_words_display",
    path = "/admin/display",
    responses((status = 200, body = WindowRead), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn display(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let display = db::website_words::display(&db).await?;
    Ok(Json(window(display, &settings.public_url)))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
#[schema(as = DisplayChange)]
pub struct WindowChange {
    discount_pill: Option<bool>,
    /// An uploaded picture's path; `null` or empty takes it away; left out keeps it.
    #[serde(default, deserialize_with = "extract::present")]
    hero_image: Option<Option<String>>,
}

#[utoipa::path(
    post,
    operation_id = "website_words_change_display",
    path = "/admin/display",
    request_body = WindowChange,
    responses((status = 200, body = WindowRead), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change_display(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<WindowChange>,
) -> Result<impl IntoResponse, ApiError> {
    let hero_image = change
        .hero_image
        .map(|p| uploaded(p, "hero_image"))
        .transpose()?;
    let saved = db::website_words::change_display(
        &db,
        |now| Display {
            discount_pill: change.discount_pill.unwrap_or(now.discount_pill),
            hero_image: hero_image.unwrap_or_else(|| now.hero_image.clone()),
        },
        by.staff.id,
    )
    .await?;
    Ok(Json(window(saved, &settings.public_url)))
}

/// `GET /store/kc/product-page`.
pub async fn product_page_for_website(
    State(db): State<PgPool>,
) -> Result<impl IntoResponse, ApiError> {
    Ok(Json(PageRead {
        product_page: db::website_words::product_page(&db).await?,
    }))
}

/// `GET /store/kc/display`: the picture as a full address, `""` when none.
pub async fn display_for_website(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let display = db::website_words::display(&db).await?;
    Ok(Json(serde_json::json!({
        "display": {
            "discount_pill": display.discount_pill,
            "hero_image": display
                .hero_image
                .map(|path| format!("{}{path}", settings.public_url))
                .unwrap_or_default(),
        }
    })))
}
