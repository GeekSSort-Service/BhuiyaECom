//! Banners and popups. A deleted one is only marked, so History keeps its footing.

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

/// A banner as kept, besides its id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BannerValues {
    pub title: String,
    /// A `/static/...` path. `None` only for a pill.
    pub image: Option<String>,
    pub image_mobile: Option<String>,
    pub link: Option<String>,
    pub button_label: Option<String>,
    pub placement: String,
    pub active: bool,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub rank: i32,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Banner {
    pub id: Uuid,
    pub title: String,
    pub image: Option<String>,
    pub image_mobile: Option<String>,
    pub link: Option<String>,
    pub button_label: Option<String>,
    pub placement: String,
    pub active: bool,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
    pub rank: i32,
}

impl From<Banner> for BannerValues {
    fn from(b: Banner) -> Self {
        BannerValues {
            title: b.title,
            image: b.image,
            image_mobile: b.image_mobile,
            link: b.link,
            button_label: b.button_label,
            placement: b.placement,
            active: b.active,
            starts_at: b.starts_at,
            ends_at: b.ends_at,
            rank: b.rank,
        }
    }
}

macro_rules! banner_columns {
    () => {
        "id, title, image, image_mobile, link, button_label, placement, active, starts_at, ends_at, rank"
    };
}

/// `None`: this key was used before, so nothing was added.
pub async fn insert_banner(
    db: &mut PgConnection,
    key: Uuid,
    v: &BannerValues,
    staff: Uuid,
) -> sqlx::Result<Option<Banner>> {
    sqlx::query_as(concat!(
        "INSERT INTO banners (id, idempotency_key, title, image, image_mobile, link, button_label, placement, active,
                              starts_at, ends_at, rank, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING ",
        banner_columns!()
    ))
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(&v.title)
    .bind(&v.image)
    .bind(&v.image_mobile)
    .bind(&v.link)
    .bind(&v.button_label)
    .bind(&v.placement)
    .bind(v.active)
    .bind(v.starts_at)
    .bind(v.ends_at)
    .bind(v.rank)
    .bind(staff)
    .fetch_optional(db)
    .await
}

pub async fn banner_by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Banner>> {
    sqlx::query_as(concat!(
        "SELECT ",
        banner_columns!(),
        " FROM banners WHERE idempotency_key = $1"
    ))
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Held until the transaction ends, so two changes cannot cross.
pub async fn lock_banner(db: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Banner>> {
    sqlx::query_as(concat!(
        "SELECT ",
        banner_columns!(),
        " FROM banners WHERE id = $1 AND deleted_at IS NULL FOR UPDATE"
    ))
    .bind(id)
    .fetch_optional(db)
    .await
}

pub async fn update_banner(
    db: &mut PgConnection,
    id: Uuid,
    v: &BannerValues,
) -> sqlx::Result<Banner> {
    sqlx::query_as(concat!(
        "UPDATE banners SET title = $2, image = $3, image_mobile = $4, link = $5, button_label = $6, placement = $7,
                active = $8, starts_at = $9, ends_at = $10, rank = $11, updated_at = now()
          WHERE id = $1 RETURNING ",
        banner_columns!()
    ))
    .bind(id)
    .bind(&v.title)
    .bind(&v.image)
    .bind(&v.image_mobile)
    .bind(&v.link)
    .bind(&v.button_label)
    .bind(&v.placement)
    .bind(v.active)
    .bind(v.starts_at)
    .bind(v.ends_at)
    .bind(v.rank)
    .fetch_one(db)
    .await
}

pub async fn delete_banner(db: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE banners SET deleted_at = now() WHERE id = $1")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

/// For the owner: lower rank first, then newest (spec/07 §3.1), at most 200.
pub async fn banners(db: &PgPool) -> sqlx::Result<Vec<Banner>> {
    sqlx::query_as(concat!(
        "SELECT ",
        banner_columns!(),
        " FROM banners WHERE deleted_at IS NULL ORDER BY rank, created_at DESC, id DESC LIMIT 200"
    ))
    .fetch_all(db)
    .await
}

/// For the website: on and inside their dates now, both ends counted (spec/07 rule 1), in the owner's order, at most
/// 100.
pub async fn live_banners(db: &PgPool) -> sqlx::Result<Vec<Banner>> {
    sqlx::query_as(concat!(
        "SELECT ",
        banner_columns!(),
        " FROM banners
          WHERE deleted_at IS NULL AND active
            AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at >= now())
          ORDER BY rank, created_at DESC, id DESC LIMIT 100"
    ))
    .fetch_all(db)
    .await
}

/// A popup as kept, besides its id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PopupValues {
    pub name: String,
    pub active: bool,
    pub trigger: String,
    pub delay_seconds: i32,
    pub pages: Vec<String>,
    pub frequency_days: i32,
    pub headline: String,
    pub body: Option<String>,
    pub image: Option<String>,
    pub code: Option<String>,
    pub cta_label: Option<String>,
    pub cta_url: Option<String>,
    pub theme: String,
    pub style_picture: String,
    pub style_align: String,
    pub style_button: String,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Popup {
    pub id: Uuid,
    pub name: String,
    pub active: bool,
    pub trigger: String,
    pub delay_seconds: i32,
    pub pages: Vec<String>,
    pub frequency_days: i32,
    pub headline: String,
    pub body: Option<String>,
    pub image: Option<String>,
    pub code: Option<String>,
    pub cta_label: Option<String>,
    pub cta_url: Option<String>,
    pub theme: String,
    pub style_picture: String,
    pub style_align: String,
    pub style_button: String,
    pub starts_at: Option<DateTime<Utc>>,
    pub ends_at: Option<DateTime<Utc>>,
}

impl From<Popup> for PopupValues {
    fn from(p: Popup) -> Self {
        PopupValues {
            name: p.name,
            active: p.active,
            trigger: p.trigger,
            delay_seconds: p.delay_seconds,
            pages: p.pages,
            frequency_days: p.frequency_days,
            headline: p.headline,
            body: p.body,
            image: p.image,
            code: p.code,
            cta_label: p.cta_label,
            cta_url: p.cta_url,
            theme: p.theme,
            style_picture: p.style_picture,
            style_align: p.style_align,
            style_button: p.style_button,
            starts_at: p.starts_at,
            ends_at: p.ends_at,
        }
    }
}

macro_rules! popup_columns {
    () => {
        "id, name, active, trigger, delay_seconds, pages, frequency_days, headline, body, image, code, cta_label, cta_url,
         theme, style_picture, style_align, style_button, starts_at, ends_at"
    };
}

/// `None`: this key was used before, so nothing was added.
pub async fn insert_popup(
    db: &mut PgConnection,
    key: Uuid,
    v: &PopupValues,
    staff: Uuid,
) -> sqlx::Result<Option<Popup>> {
    sqlx::query_as(concat!(
        "INSERT INTO popups (id, idempotency_key, name, active, trigger, delay_seconds, pages, frequency_days, headline,
                             body, image, code, cta_label, cta_url, theme, style_picture, style_align, style_button,
                             starts_at, ends_at, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
         ON CONFLICT (idempotency_key) DO NOTHING RETURNING ",
        popup_columns!()
    ))
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(&v.name)
    .bind(v.active)
    .bind(&v.trigger)
    .bind(v.delay_seconds)
    .bind(&v.pages)
    .bind(v.frequency_days)
    .bind(&v.headline)
    .bind(&v.body)
    .bind(&v.image)
    .bind(&v.code)
    .bind(&v.cta_label)
    .bind(&v.cta_url)
    .bind(&v.theme)
    .bind(&v.style_picture)
    .bind(&v.style_align)
    .bind(&v.style_button)
    .bind(v.starts_at)
    .bind(v.ends_at)
    .bind(staff)
    .fetch_optional(db)
    .await
}

pub async fn popup_by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Popup>> {
    sqlx::query_as(concat!(
        "SELECT ",
        popup_columns!(),
        " FROM popups WHERE idempotency_key = $1"
    ))
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Held until the transaction ends, so two changes cannot cross.
pub async fn lock_popup(db: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Popup>> {
    sqlx::query_as(concat!(
        "SELECT ",
        popup_columns!(),
        " FROM popups WHERE id = $1 AND deleted_at IS NULL FOR UPDATE"
    ))
    .bind(id)
    .fetch_optional(db)
    .await
}

pub async fn update_popup(db: &mut PgConnection, id: Uuid, v: &PopupValues) -> sqlx::Result<Popup> {
    sqlx::query_as(concat!(
        "UPDATE popups SET name = $2, active = $3, trigger = $4, delay_seconds = $5, pages = $6, frequency_days = $7,
                headline = $8, body = $9, image = $10, code = $11, cta_label = $12, cta_url = $13, theme = $14,
                style_picture = $15, style_align = $16, style_button = $17, starts_at = $18, ends_at = $19,
                updated_at = now()
          WHERE id = $1 RETURNING ",
        popup_columns!()
    ))
    .bind(id)
    .bind(&v.name)
    .bind(v.active)
    .bind(&v.trigger)
    .bind(v.delay_seconds)
    .bind(&v.pages)
    .bind(v.frequency_days)
    .bind(&v.headline)
    .bind(&v.body)
    .bind(&v.image)
    .bind(&v.code)
    .bind(&v.cta_label)
    .bind(&v.cta_url)
    .bind(&v.theme)
    .bind(&v.style_picture)
    .bind(&v.style_align)
    .bind(&v.style_button)
    .bind(v.starts_at)
    .bind(v.ends_at)
    .fetch_one(db)
    .await
}

pub async fn delete_popup(db: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE popups SET deleted_at = now() WHERE id = $1")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

/// For the owner: newest first, at most 200.
pub async fn popups(db: &PgPool) -> sqlx::Result<Vec<Popup>> {
    sqlx::query_as(concat!(
        "SELECT ",
        popup_columns!(),
        " FROM popups WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 200"
    ))
    .fetch_all(db)
    .await
}

/// For the website: on and inside their dates now (spec/07 rule 2), newest first, at most 50.
pub async fn live_popups(db: &PgPool) -> sqlx::Result<Vec<Popup>> {
    sqlx::query_as(concat!(
        "SELECT ",
        popup_columns!(),
        " FROM popups
          WHERE deleted_at IS NULL AND active
            AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at >= now())
          ORDER BY created_at DESC, id DESC LIMIT 50"
    ))
    .fetch_all(db)
    .await
}
