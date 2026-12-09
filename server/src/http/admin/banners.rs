//! Banners (spec/07 §2.1, §3.1, rules 1 and 3; spec/08 §2.16): pictures at chosen places of the website, and words in
//! the menu. The owner's. The website reads the live ones at `/store/banners`.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db::content::{self, Banner, BannerValues};
use crate::db::{self as database};
use crate::domain::activity::Kind;
use crate::domain::content::{self as rules, Slot, State as Now};
use crate::http::Settings;
use crate::http::admin::uploads;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

/// The places a banner can go (spec/07 §2.1.1). Two of them are no longer on the home page and are refused for a new
/// banner: `after_reviews`, `after_order_story`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = BannerPlace)]
pub enum Place {
    AfterHero,
    AfterBestSellers,
    AfterWhy,
    AfterCategories,
    AfterReviews,
    AfterTrending,
    AfterShelves,
    AfterOrderStory,
    AfterNewArrivals,
    AfterFaq,
    AfterBlog,
    Strip,
    Deals,
    Brands,
    Offers,
    Concerns,
    App,
    Pill,
    Slide,
}

impl Place {
    #[cfg(test)]
    const ALL: [Place; 19] = [
        Place::AfterHero,
        Place::AfterBestSellers,
        Place::AfterWhy,
        Place::AfterCategories,
        Place::AfterReviews,
        Place::AfterTrending,
        Place::AfterShelves,
        Place::AfterOrderStory,
        Place::AfterNewArrivals,
        Place::AfterFaq,
        Place::AfterBlog,
        Place::Strip,
        Place::Deals,
        Place::Brands,
        Place::Offers,
        Place::Concerns,
        Place::App,
        Place::Pill,
        Place::Slide,
    ];

    fn as_str(self) -> &'static str {
        match self {
            Place::AfterHero => "after_hero",
            Place::AfterBestSellers => "after_best_sellers",
            Place::AfterWhy => "after_why",
            Place::AfterCategories => "after_categories",
            Place::AfterReviews => "after_reviews",
            Place::AfterTrending => "after_trending",
            Place::AfterShelves => "after_shelves",
            Place::AfterOrderStory => "after_order_story",
            Place::AfterNewArrivals => "after_new_arrivals",
            Place::AfterFaq => "after_faq",
            Place::AfterBlog => "after_blog",
            Place::Strip => "strip",
            Place::Deals => "deals",
            Place::Brands => "brands",
            Place::Offers => "offers",
            Place::Concerns => "concerns",
            Place::App => "app",
            Place::Pill => "pill",
            Place::Slide => "slide",
        }
    }
}

/// Where a banner or popup stands now.
#[derive(Clone, Copy, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = ShowingState)]
pub enum Showing {
    /// Switched off.
    Off,
    /// On, its start still to come.
    Scheduled,
    Live,
    /// On, its end passed.
    Ended,
}

impl From<Now> for Showing {
    fn from(state: Now) -> Self {
        match state {
            Now::Off => Showing::Off,
            Now::Scheduled => Showing::Scheduled,
            Now::Live => Showing::Live,
            Now::Ended => Showing::Ended,
        }
    }
}

/// An uploaded picture.
#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ContentPicture)]
pub struct Picture {
    /// What is kept and sent back.
    path: String,
    /// Where a browser finds it.
    url: String,
}

pub(super) fn picture(path: Option<String>, public_url: &str) -> Option<Picture> {
    path.map(|path| Picture {
        url: format!("{public_url}{path}"),
        path,
    })
}

/// A picture sent by the screen: the path `POST /admin/uploads` gave. Empty is none.
pub(super) fn uploaded(
    path: Option<String>,
    field: &'static str,
) -> Result<Option<String>, ApiError> {
    match path.map(|p| p.trim().to_owned()).filter(|p| !p.is_empty()) {
        None => Ok(None),
        Some(path) if uploads::is_uploaded_path(&path) => Ok(Some(path)),
        Some(_) => Err(ApiError::invalid(
            "Upload the picture here: only pictures sent to this shop can be shown",
        )
        .at(field)),
    }
}

/// A start or stop moment: `2026-12-01T10:00:00+06:00`. Empty is none (spec/07 open question 6: a wrong one is
/// refused).
pub(super) fn moment(
    text: Option<String>,
    field: &'static str,
) -> Result<Option<DateTime<Utc>>, ApiError> {
    match text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(text) => DateTime::parse_from_rfc3339(text)
            .map(|at| Some(at.with_timezone(&Utc)))
            .map_err(|_| ApiError::invalid("Check the dates: a date and time is needed").at(field)),
    }
}

/// Where a tap goes. Empty is nowhere.
pub(super) fn link(text: Option<String>, field: &'static str) -> Result<Option<String>, ApiError> {
    match text.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(text) if rules::is_link(&text) && text.chars().count() <= 500 => Ok(Some(text)),
        Some(_) => Err(ApiError::invalid(
            "A link is a page of the shop, starting with /, or an address starting with https://",
        )
        .at(field)),
    }
}

pub(super) fn dates_checked(
    starts_at: Option<DateTime<Utc>>,
    ends_at: Option<DateTime<Utc>>,
) -> Result<(), ApiError> {
    if rules::dates_in_order(starts_at, ends_at) {
        Ok(())
    } else {
        Err(ApiError::invalid("Check the dates: it must stop after it starts").at("ends_at"))
    }
}

fn place(key: &str) -> Result<Slot, ApiError> {
    rules::slot_named(key).ok_or_else(|| ApiError::invalid("Choose where it shows").at("placement"))
}

/// The banner as it will be kept, once every rule holds. `new_place`: the place was chosen now, so it must be one
/// that shows.
fn settled(mut v: BannerValues, new_place: bool) -> Result<BannerValues, ApiError> {
    let slot = place(&v.placement)?;
    if new_place && !slot.shown {
        return Err(
            ApiError::invalid("That place is no longer on the home page: choose another")
                .at("placement"),
        );
    }
    v.title = v.title.trim().to_owned();
    if v.title.is_empty() || v.title.chars().count() > 200 {
        return Err(ApiError::invalid(if slot.picture {
            "Say what the picture shows (up to 200 letters)"
        } else {
            "Type the pill's word (up to 200 letters)"
        })
        .at("title"));
    }
    if !slot.picture {
        v.image = None;
    } else if v.image.is_none() {
        return Err(ApiError::invalid("Choose the picture first").at("image"));
    }
    if !slot.phone_picture {
        v.image_mobile = None;
    }
    v.button_label = if rules::has_button(slot) {
        v.button_label
            .map(|b| b.trim().to_owned())
            .filter(|b| !b.is_empty())
    } else {
        None
    };
    if v.button_label
        .as_ref()
        .is_some_and(|b| b.chars().count() > 40)
    {
        return Err(ApiError::invalid("Button words: up to 40 letters").at("button_label"));
    }
    dates_checked(v.starts_at, v.ends_at)?;
    if !(0_i32..=9_999_i32).contains(&v.rank) {
        return Err(ApiError::invalid("The position is a number from 0 to 9999").at("rank"));
    }
    Ok(v)
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Banner)]
struct Shown {
    id: Uuid,
    /// The owner's name for it, the picture's alt text, a slide's headline, a pill's words.
    title: String,
    /// `null` only for a pill.
    image: Option<Picture>,
    image_mobile: Option<Picture>,
    link: Option<String>,
    /// Only a slide has one; `null`: the website's "Shop now".
    button_label: Option<String>,
    #[schema(value_type = Place)]
    placement: String,
    active: bool,
    starts_at: Option<DateTime<Utc>>,
    ends_at: Option<DateTime<Utc>>,
    /// Lower shows first.
    rank: i32,
    state: Showing,
}

fn shown(b: Banner, public_url: &str, now: DateTime<Utc>) -> Shown {
    Shown {
        id: b.id,
        state: rules::state(b.active, b.starts_at, b.ends_at, now).into(),
        title: b.title,
        image: picture(b.image, public_url),
        image_mobile: picture(b.image_mobile, public_url),
        link: b.link,
        button_label: b.button_label,
        placement: b.placement,
        active: b.active,
        starts_at: b.starts_at,
        ends_at: b.ends_at,
        rank: b.rank,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Banners)]
struct List {
    banners: Vec<Shown>,
}

#[utoipa::path(
    get,
    operation_id = "banners_list",
    path = "/admin/banners",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let now = Utc::now();
    Ok(Json(List {
        banners: content::banners(&db)
            .await?
            .into_iter()
            .map(|b| shown(b, &settings.public_url, now))
            .collect(),
    }))
}

const fn yes() -> bool {
    true
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewBanner {
    #[serde(deserialize_with = "extract::trimmed")]
    title: String,
    /// The `path` from `POST /admin/uploads`. Needed everywhere but in the menu (`pill`).
    #[serde(default)]
    image: Option<String>,
    /// Only where the place offers it.
    #[serde(default)]
    image_mobile: Option<String>,
    /// `/categories/winter`, `/products/...`, `/store` or `https://...`; empty: not a link.
    #[serde(default)]
    link: Option<String>,
    /// Only for a slide, up to 40 letters.
    #[serde(default)]
    button_label: Option<String>,
    placement: Place,
    /// Left out: showing.
    #[serde(default = "yes")]
    active: bool,
    #[serde(default)]
    #[schema(value_type = Option<String>, format = DateTime)]
    starts_at: Option<String>,
    #[serde(default)]
    #[schema(value_type = Option<String>, format = DateTime)]
    ends_at: Option<String>,
    /// Lower shows first, 0 to 9999.
    #[serde(default)]
    rank: i32,
    /// Made by the screen for one press of Save.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BannerOne)]
struct One {
    banner: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BannerAdded)]
struct Added {
    /// False when this key had already been used.
    created: bool,
    banner: Shown,
}

#[utoipa::path(
    post,
    operation_id = "banners_add",
    path = "/admin/banners",
    request_body = NewBanner,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewBanner>,
) -> Result<impl IntoResponse, ApiError> {
    let values = settled(
        BannerValues {
            title: new.title,
            image: uploaded(new.image, "image")?,
            image_mobile: uploaded(new.image_mobile, "image_mobile")?,
            link: link(new.link, "link")?,
            button_label: new.button_label,
            placement: new.placement.as_str().to_owned(),
            active: new.active,
            starts_at: moment(new.starts_at, "starts_at")?,
            ends_at: moment(new.ends_at, "ends_at")?,
            rank: new.rank,
        },
        true,
    )?;
    let now = Utc::now();
    let mut transaction = db.begin().await?;
    let Some(made) =
        content::insert_banner(&mut transaction, new.key, &values, by.staff.id).await?
    else {
        let before = content::banner_by_key(&mut transaction, new.key)
            .await?
            .ok_or_else(|| ApiError::internal(&"a banner key without its banner"))?;
        return Ok(Json(Added {
            created: false,
            banner: shown(before, &settings.public_url, now),
        }));
    };
    database::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BannerAdd,
        &format!("Banner added: {}", made.title),
        Some(&format!("Place: {}", made.placement)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        banner: shown(made, &settings.public_url, now),
    }))
}

/// Only what is sent changes; `null` takes a value away.
#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct BannerChange {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    title: Option<String>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    image: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    image_mobile: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    link: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    button_label: Option<Option<String>>,
    placement: Option<Place>,
    active: Option<bool>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>, format = DateTime)]
    starts_at: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>, format = DateTime)]
    ends_at: Option<Option<String>>,
    rank: Option<i32>,
}

fn missing() -> ApiError {
    ApiError::not_found("That banner is not there")
}

/// What a change did, in words for History.
fn what_changed(before: &BannerValues, after: &BannerValues) -> String {
    let mut said = Vec::new();
    if before.active != after.active {
        said.push(if after.active {
            "now showing in the shop".to_owned()
        } else {
            "now hidden".to_owned()
        });
    }
    let fields = [
        ("title", before.title != after.title),
        (
            "picture",
            before.image != after.image || before.image_mobile != after.image_mobile,
        ),
        ("link", before.link != after.link),
        ("button words", before.button_label != after.button_label),
        ("place", before.placement != after.placement),
        (
            "dates",
            before.starts_at != after.starts_at || before.ends_at != after.ends_at,
        ),
        ("position", before.rank != after.rank),
    ];
    let changed: Vec<&str> = fields
        .into_iter()
        .filter(|(_, changed)| *changed)
        .map(|(name, _)| name)
        .collect();
    if !changed.is_empty() {
        said.push(format!("changed: {}", changed.join(", ")));
    }
    if said.is_empty() {
        "nothing changed".to_owned()
    } else {
        said.join("; ")
    }
}

#[utoipa::path(
    post,
    operation_id = "banners_change",
    path = "/admin/banners/{id}",
    params(("id" = String, Path)),
    request_body = BannerChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(new): Body<BannerChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    // what was sent is checked before anything is locked
    let image = new.image.map(|p| uploaded(p, "image")).transpose()?;
    let image_mobile = new
        .image_mobile
        .map(|p| uploaded(p, "image_mobile"))
        .transpose()?;
    let new_link = new.link.map(|t| link(t, "link")).transpose()?;
    let starts_at = new.starts_at.map(|t| moment(t, "starts_at")).transpose()?;
    let ends_at = new.ends_at.map(|t| moment(t, "ends_at")).transpose()?;

    let mut transaction = db.begin().await?;
    let before: BannerValues = content::lock_banner(&mut transaction, id)
        .await?
        .ok_or_else(missing)?
        .into();
    let mut after = before.clone();
    if let Some(title) = new.title {
        after.title = title;
    }
    if let Some(image) = image {
        after.image = image;
    }
    if let Some(image_mobile) = image_mobile {
        after.image_mobile = image_mobile;
    }
    if let Some(new_link) = new_link {
        after.link = new_link;
    }
    if let Some(button_label) = new.button_label {
        after.button_label = button_label;
    }
    let moved = new
        .placement
        .is_some_and(|p| p.as_str() != before.placement);
    if let Some(placement) = new.placement {
        after.placement = placement.as_str().to_owned();
    }
    if let Some(active) = new.active {
        after.active = active;
    }
    if let Some(starts_at) = starts_at {
        after.starts_at = starts_at;
    }
    if let Some(ends_at) = ends_at {
        after.ends_at = ends_at;
    }
    if let Some(rank) = new.rank {
        after.rank = rank;
    }
    let after = settled(after, moved)?;

    let saved = content::update_banner(&mut transaction, id, &after).await?;
    database::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BannerChange,
        &format!("Banner changed: {}", saved.title),
        Some(&what_changed(&before, &after)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(One {
        banner: shown(saved, &settings.public_url, Utc::now()),
    }))
}

#[utoipa::path(
    delete,
    operation_id = "banners_remove",
    path = "/admin/banners/{id}",
    params(("id" = String, Path)),
    responses((status = 204), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    let mut transaction = db.begin().await?;
    let before = content::lock_banner(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    content::delete_banner(&mut transaction, id).await?;
    database::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BannerRemove,
        &format!("Banner deleted: {}", before.title),
        Some(&format!("Place: {}", before.placement)),
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// What the website reads (spec/07 §3.1 `LiveBanner`).
#[derive(Serialize)]
struct Live {
    id: Uuid,
    title: String,
    /// A full address; `""` for a pill.
    image: String,
    image_mobile: Option<String>,
    link: Option<String>,
    placement: String,
    button_label: Option<String>,
}

/// Who may call: anyone with the publishable key. The banners showing now, in the owner's order.
pub async fn for_website(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let url = |path: String| format!("{}{path}", settings.public_url);
    let banners: Vec<Live> = content::live_banners(&db)
        .await?
        .into_iter()
        .map(|b| Live {
            id: b.id,
            title: b.title,
            image: b.image.map(url).unwrap_or_default(),
            image_mobile: b.image_mobile.map(url),
            link: b.link,
            placement: b.placement,
            button_label: b.button_label,
        })
        .collect();
    Ok(Json(serde_json::json!({ "banners": banners })))
}

#[cfg(test)]
mod tests {
    use super::Place;
    use crate::domain::content::SLOTS;

    #[test]
    fn the_api_places_are_the_rule_places_in_the_same_order() {
        let api: Vec<&str> = Place::ALL.into_iter().map(Place::as_str).collect();
        let rules: Vec<&str> = SLOTS.into_iter().map(|slot| slot.key).collect();
        assert_eq!(api, rules);
    }
}
