//! Popups (spec/07 §2.2, §3.2, rules 2, 5 and 6; spec/08 §2.15): a small offer that pops up for shoppers. The owner's.
//! The website reads the live ones at `/store/popups` and picks which to show.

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

use super::banners::{Picture, Showing, dates_checked, link, moment, picture, uploaded};
use crate::db::content::{self, Popup, PopupValues};
use crate::db::{self as database};
use crate::domain::activity::Kind;
use crate::domain::content as rules;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};

#[derive(Clone, Copy, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PopupTrigger)]
pub enum Trigger {
    /// After a short wait on the page.
    Delay,
    /// When the shopper is leaving.
    ExitIntent,
    /// After an order is placed.
    AfterOrder,
}

impl Trigger {
    fn as_str(self) -> &'static str {
        match self {
            Trigger::Delay => "delay",
            Trigger::ExitIntent => "exit_intent",
            Trigger::AfterOrder => "after_order",
        }
    }
}

#[derive(Clone, Copy, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PopupPage)]
pub enum Page {
    All,
    Home,
    Product,
    Category,
    Blog,
}

impl Page {
    fn as_str(self) -> &'static str {
        match self {
            Page::All => "all",
            Page::Home => "home",
            Page::Product => "product",
            Page::Category => "category",
            Page::Blog => "blog",
        }
    }
}

/// Four colours (the old system's other four are not offered: spec/07 rule 6).
#[derive(Clone, Copy, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PopupTheme)]
pub enum Theme {
    Green,
    Lime,
    /// Black.
    Ink,
    White,
}

impl Theme {
    fn as_str(self) -> &'static str {
        match self {
            Theme::Green => "green",
            Theme::Lime => "lime",
            Theme::Ink => "ink",
            Theme::White => "white",
        }
    }
}

#[derive(Clone, Copy, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PopupPicturePlace)]
pub enum PicturePlace {
    Top,
    Side,
}

#[derive(Clone, Copy, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PopupAlign)]
pub enum Align {
    Left,
    Center,
}

#[derive(Clone, Copy, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = PopupButton)]
pub enum Button {
    Filled,
    Outline,
}

/// How it looks. Each part left out keeps what there is (top, left, filled for a new one).
#[derive(Clone, Copy, Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
#[schema(as = PopupStyleChange)]
pub struct StyleChange {
    picture: Option<PicturePlace>,
    align: Option<Align>,
    button: Option<Button>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PopupStyle)]
struct Style {
    #[schema(value_type = PicturePlace)]
    picture: String,
    #[schema(value_type = Align)]
    align: String,
    #[schema(value_type = Button)]
    button: String,
}

fn style_of(p: &Popup) -> Style {
    Style {
        picture: p.style_picture.clone(),
        align: p.style_align.clone(),
        button: p.style_button.clone(),
    }
}

fn apply_style(v: &mut PopupValues, style: StyleChange) {
    if let Some(picture) = style.picture {
        v.style_picture = match picture {
            PicturePlace::Top => "top",
            PicturePlace::Side => "side",
        }
        .to_owned();
    }
    if let Some(align) = style.align {
        v.style_align = match align {
            Align::Left => "left",
            Align::Center => "center",
        }
        .to_owned();
    }
    if let Some(button) = style.button {
        v.style_button = match button {
            Button::Filled => "filled",
            Button::Outline => "outline",
        }
        .to_owned();
    }
}

fn pages_of(chosen: &[Page]) -> Vec<String> {
    let names: Vec<&str> = chosen.iter().map(|p| p.as_str()).collect();
    rules::popup_pages(&names)
        .unwrap_or_else(|| vec!["all"])
        .into_iter()
        .map(str::to_owned)
        .collect()
}

/// Empty text is none; `limit` letters at most.
fn text(
    value: Option<String>,
    limit: usize,
    (field, what): (&'static str, &'static str),
) -> Result<Option<String>, ApiError> {
    match value.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty()) {
        Some(t) if t.chars().count() > limit => Err(ApiError::invalid(what).at(field)),
        kept => Ok(kept),
    }
}

/// The popup as it will be kept, once every rule holds.
fn settled(mut v: PopupValues, typed_name: Option<&str>) -> Result<PopupValues, ApiError> {
    v.headline = v.headline.trim().to_owned();
    if v.headline.is_empty() || v.headline.chars().count() > 200 {
        return Err(
            ApiError::invalid("Type what the popup says (up to 200 letters)").at("headline"),
        );
    }
    if let Some(typed) = typed_name {
        v.name = rules::popup_name(Some(typed), &v.headline);
    }
    if v.name.chars().count() > 200 {
        return Err(ApiError::invalid("The name: up to 200 letters").at("name"));
    }
    if !(0_i32..=600_i32).contains(&v.delay_seconds) {
        return Err(ApiError::invalid("Wait from 0 to 600 seconds").at("delay_seconds"));
    }
    if !(0_i32..=365_i32).contains(&v.frequency_days) {
        return Err(ApiError::invalid("Stay away from 0 to 365 days").at("frequency_days"));
    }
    v.body = text(
        v.body,
        1000,
        ("body", "The words under the headline: up to 1000 letters"),
    )?;
    v.cta_label = text(
        v.cta_label,
        40,
        ("cta_label", "Button words: up to 40 letters"),
    )?;
    v.code = match v.code.as_deref().and_then(rules::popup_code) {
        Some(code) if code.chars().count() > 40 => {
            return Err(ApiError::invalid("The code: up to 40 letters").at("code"));
        }
        code => code,
    };
    dates_checked(v.starts_at, v.ends_at)?;
    Ok(v)
}

/// The popup's code must be one of the shop's codes that is on (not a customer's loyalty voucher): a typo would
/// promise shoppers a discount the bag then refuses.
async fn code_is_live(db: impl sqlx::PgExecutor<'_>, code: &str) -> Result<(), ApiError> {
    if database::discounts::is_on(db, code).await? {
        Ok(())
    } else {
        Err(ApiError::invalid(format!(
            "There is no discount code {code} that is on: make it under Discount codes first"
        ))
        .at("code"))
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Popup)]
struct Shown {
    id: Uuid,
    /// The owner's name for it.
    name: String,
    active: bool,
    #[schema(value_type = Trigger)]
    trigger: String,
    delay_seconds: i32,
    #[schema(value_type = Vec<Page>)]
    pages: Vec<String>,
    /// After closing, stay away this many days; 0: every visit.
    frequency_days: i32,
    headline: String,
    body: Option<String>,
    image: Option<Picture>,
    /// One of the shop's discount codes; checked to be there and on when it is saved new or changed.
    code: Option<String>,
    cta_label: Option<String>,
    cta_url: Option<String>,
    #[schema(value_type = Theme)]
    theme: String,
    style: Style,
    starts_at: Option<DateTime<Utc>>,
    ends_at: Option<DateTime<Utc>>,
    state: Showing,
}

fn shown(p: Popup, public_url: &str, now: DateTime<Utc>) -> Shown {
    Shown {
        id: p.id,
        state: rules::state(p.active, p.starts_at, p.ends_at, now).into(),
        style: style_of(&p),
        name: p.name,
        active: p.active,
        trigger: p.trigger,
        delay_seconds: p.delay_seconds,
        pages: p.pages,
        frequency_days: p.frequency_days,
        headline: p.headline,
        body: p.body,
        image: picture(p.image, public_url),
        code: p.code,
        cta_label: p.cta_label,
        cta_url: p.cta_url,
        theme: p.theme,
        starts_at: p.starts_at,
        ends_at: p.ends_at,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Popups)]
struct List {
    popups: Vec<Shown>,
}

#[utoipa::path(
    get,
    operation_id = "popups_list",
    path = "/admin/popups",
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let now = Utc::now();
    Ok(Json(List {
        popups: content::popups(&db)
            .await?
            .into_iter()
            .map(|p| shown(p, &settings.public_url, now))
            .collect(),
    }))
}

const fn six() -> i32 {
    6
}

const fn seven() -> i32 {
    7
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewPopup {
    /// Left out: the first 60 letters of the headline.
    #[serde(default)]
    name: Option<String>,
    headline: String,
    #[serde(default)]
    body: Option<String>,
    trigger: Trigger,
    /// For `delay`: 0 to 600, 6 when left out.
    #[serde(default = "six")]
    delay_seconds: i32,
    /// Left out or empty: every page.
    #[serde(default)]
    pages: Vec<Page>,
    /// 0 to 365, 7 when left out.
    #[serde(default = "seven")]
    frequency_days: i32,
    /// The `path` from `POST /admin/uploads`.
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    cta_label: Option<String>,
    /// A page of the shop or an `https://` address.
    #[serde(default)]
    cta_url: Option<String>,
    /// Green when left out.
    #[serde(default)]
    theme: Option<Theme>,
    #[serde(default)]
    style: Option<StyleChange>,
    /// Left out: hidden.
    #[serde(default)]
    active: bool,
    #[serde(default)]
    #[schema(value_type = Option<String>, format = DateTime)]
    starts_at: Option<String>,
    #[serde(default)]
    #[schema(value_type = Option<String>, format = DateTime)]
    ends_at: Option<String>,
    /// Made by the screen for one press of Save.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PopupOne)]
struct One {
    popup: Shown,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = PopupAdded)]
struct Added {
    /// False when this key had already been used.
    created: bool,
    popup: Shown,
}

#[utoipa::path(
    post,
    operation_id = "popups_add",
    path = "/admin/popups",
    request_body = NewPopup,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewPopup>,
) -> Result<impl IntoResponse, ApiError> {
    let mut values = PopupValues {
        name: String::new(),
        active: new.active,
        trigger: new.trigger.as_str().to_owned(),
        delay_seconds: new.delay_seconds,
        pages: pages_of(&new.pages),
        frequency_days: new.frequency_days,
        headline: new.headline,
        body: new.body,
        image: uploaded(new.image, "image")?,
        code: new.code,
        cta_label: new.cta_label,
        cta_url: link(new.cta_url, "cta_url")?,
        theme: new.theme.unwrap_or(Theme::Green).as_str().to_owned(),
        style_picture: "top".to_owned(),
        style_align: "left".to_owned(),
        style_button: "filled".to_owned(),
        starts_at: moment(new.starts_at, "starts_at")?,
        ends_at: moment(new.ends_at, "ends_at")?,
    };
    if let Some(style) = new.style {
        apply_style(&mut values, style);
    }
    let values = settled(values, Some(new.name.as_deref().unwrap_or_default()))?;
    if let Some(code) = &values.code {
        code_is_live(&db, code).await?;
    }
    let now = Utc::now();
    let mut transaction = db.begin().await?;
    let Some(made) = content::insert_popup(&mut transaction, new.key, &values, by.staff.id).await?
    else {
        let before = content::popup_by_key(&mut transaction, new.key)
            .await?
            .ok_or_else(|| ApiError::internal(&"a popup key without its popup"))?;
        return Ok(Json(Added {
            created: false,
            popup: shown(before, &settings.public_url, now),
        }));
    };
    database::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::PopupAdd,
        &format!("Popup added: {}", made.name),
        Some(if made.active {
            "showing in the shop"
        } else {
            "hidden for now"
        }),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Added {
        created: true,
        popup: shown(made, &settings.public_url, now),
    }))
}

/// Only what is sent changes; `null` takes a value away.
#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct PopupChange {
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    name: Option<String>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    headline: Option<String>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    body: Option<Option<String>>,
    trigger: Option<Trigger>,
    delay_seconds: Option<i32>,
    pages: Option<Vec<Page>>,
    frequency_days: Option<i32>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    image: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    code: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    cta_label: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>)]
    cta_url: Option<Option<String>>,
    theme: Option<Theme>,
    style: Option<StyleChange>,
    active: Option<bool>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>, format = DateTime)]
    starts_at: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present")]
    #[schema(value_type = Option<String>, format = DateTime)]
    ends_at: Option<Option<String>>,
}

fn missing() -> ApiError {
    ApiError::not_found("That popup is not there")
}

/// What a change did, in words for History.
fn what_changed(before: &PopupValues, after: &PopupValues) -> String {
    let mut said = Vec::new();
    if before.active != after.active {
        said.push(if after.active {
            "now showing in the shop".to_owned()
        } else {
            "now hidden".to_owned()
        });
    }
    let fields = [
        ("name", before.name != after.name),
        (
            "words",
            before.headline != after.headline || before.body != after.body,
        ),
        ("code", before.code != after.code),
        (
            "when it appears",
            before.trigger != after.trigger
                || before.delay_seconds != after.delay_seconds
                || before.pages != after.pages
                || before.frequency_days != after.frequency_days,
        ),
        ("picture", before.image != after.image),
        (
            "button",
            before.cta_label != after.cta_label || before.cta_url != after.cta_url,
        ),
        (
            "look",
            before.theme != after.theme
                || before.style_picture != after.style_picture
                || before.style_align != after.style_align
                || before.style_button != after.style_button,
        ),
        (
            "dates",
            before.starts_at != after.starts_at || before.ends_at != after.ends_at,
        ),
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
    operation_id = "popups_change",
    path = "/admin/popups/{id}",
    params(("id" = String, Path)),
    request_body = PopupChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<String>,
    Body(new): Body<PopupChange>,
) -> Result<impl IntoResponse, ApiError> {
    let id = Uuid::parse_str(&id).map_err(|_| missing())?;
    // what was sent is checked before anything is locked
    let image = new.image.map(|p| uploaded(p, "image")).transpose()?;
    let cta_url = new.cta_url.map(|t| link(t, "cta_url")).transpose()?;
    let starts_at = new.starts_at.map(|t| moment(t, "starts_at")).transpose()?;
    let ends_at = new.ends_at.map(|t| moment(t, "ends_at")).transpose()?;

    let mut transaction = db.begin().await?;
    let before: PopupValues = content::lock_popup(&mut transaction, id)
        .await?
        .ok_or_else(missing)?
        .into();
    let mut after = before.clone();
    if let Some(headline) = new.headline {
        after.headline = headline;
    }
    if let Some(body) = new.body {
        after.body = body;
    }
    if let Some(trigger) = new.trigger {
        after.trigger = trigger.as_str().to_owned();
    }
    if let Some(delay) = new.delay_seconds {
        after.delay_seconds = delay;
    }
    if let Some(pages) = new.pages {
        after.pages = pages_of(&pages);
    }
    if let Some(days) = new.frequency_days {
        after.frequency_days = days;
    }
    if let Some(image) = image {
        after.image = image;
    }
    if let Some(code) = new.code {
        after.code = code;
    }
    if let Some(cta_label) = new.cta_label {
        after.cta_label = cta_label;
    }
    if let Some(cta_url) = cta_url {
        after.cta_url = cta_url;
    }
    if let Some(theme) = new.theme {
        after.theme = theme.as_str().to_owned();
    }
    if let Some(style) = new.style {
        apply_style(&mut after, style);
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
    let after = settled(after, new.name.as_deref())?;
    // only a new or changed code: an old popup whose code was switched off since can still be edited
    if let Some(code) = after
        .code
        .as_ref()
        .filter(|code| before.code.as_ref() != Some(*code))
    {
        code_is_live(&mut *transaction, code).await?;
    }

    let saved = content::update_popup(&mut transaction, id, &after).await?;
    database::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::PopupChange,
        &format!("Popup changed: {}", saved.name),
        Some(&what_changed(&before, &after)),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(One {
        popup: shown(saved, &settings.public_url, Utc::now()),
    }))
}

#[utoipa::path(
    delete,
    operation_id = "popups_remove",
    path = "/admin/popups/{id}",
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
    let before = content::lock_popup(&mut transaction, id)
        .await?
        .ok_or_else(missing)?;
    content::delete_popup(&mut transaction, id).await?;
    database::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::PopupRemove,
        &format!("Popup deleted: {}", before.name),
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// What the website reads (spec/07 §3.2).
#[derive(Serialize)]
struct Live {
    id: Uuid,
    trigger: String,
    delay_seconds: i32,
    pages: Vec<String>,
    frequency_days: i32,
    headline: String,
    body: Option<String>,
    /// A full address.
    image: Option<String>,
    code: Option<String>,
    cta_label: Option<String>,
    cta_url: Option<String>,
    theme: String,
    style: Style,
}

/// Who may call: anyone with the publishable key. The popups showing now, newest first.
pub async fn for_website(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let popups: Vec<Live> = content::live_popups(&db)
        .await?
        .into_iter()
        .map(|p| Live {
            id: p.id,
            style: style_of(&p),
            trigger: p.trigger,
            delay_seconds: p.delay_seconds,
            pages: p.pages,
            frequency_days: p.frequency_days,
            headline: p.headline,
            body: p.body,
            image: p.image.map(|path| format!("{}{path}", settings.public_url)),
            code: p.code,
            cta_label: p.cta_label,
            cta_url: p.cta_url,
            theme: p.theme,
        })
        .collect();
    Ok(Json(serde_json::json!({ "popups": popups })))
}
