//! The blog (spec/07 2.3, 3.3; spec/08 §2.17, §2.18). The owner's. A post's text is HTML from the editor: the server
//! cleans it before saving (`domain::blog::clean_html`), so the website can show it as it is.

use std::collections::HashSet;

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, TimeDelta, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::blog::{AdminFilter, Fields, Post};
use crate::domain::activity::Kind;
use crate::domain::blog;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

const MOST_TAGS: usize = 20;
const LONGEST_TAG: usize = 40;
/// The text as it arrives, before cleaning; what is saved is at most 200,000 letters.
const LONGEST_TEXT: usize = 400_000;
const LONGEST_SAVED: usize = 200_000;
/// Two posts saved with one title at the same moment: each try after a clash sees the other's address.
const TRIES: usize = 10;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BlogPost)]
pub struct Shown {
    id: Uuid,
    title: String,
    /// The web address: `/blog/<slug>`.
    slug: String,
    excerpt: Option<String>,
    /// Cleaned HTML. Left out in lists.
    #[serde(skip_serializing_if = "Option::is_none")]
    content: Option<String>,
    words: i32,
    reading_minutes: usize,
    cover_image: Option<String>,
    tags: Vec<String>,
    author: Option<String>,
    /// `en` or `bn`
    lang: String,
    /// `draft` or `published`; published with a date still to come is scheduled.
    status: String,
    published_at: Option<DateTime<Utc>>,
    seo_title: Option<String>,
    seo_description: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl Shown {
    /// Without its text, for a list.
    fn listed(post: Post) -> Self {
        Shown {
            content: None,
            ..post.into()
        }
    }
}

impl From<Post> for Shown {
    fn from(post: Post) -> Self {
        Shown {
            reading_minutes: blog::reading_minutes(usize::try_from(post.words).unwrap_or(0)),
            id: post.id,
            title: post.title,
            slug: post.slug,
            excerpt: post.excerpt,
            content: Some(post.content),
            words: post.words,
            cover_image: post.cover_image,
            tags: post.tags,
            author: post.author,
            lang: post.lang,
            status: post.status,
            published_at: post.published_at,
            seo_title: post.seo_title,
            seo_description: post.seo_description,
            created_at: post.created_at,
            updated_at: post.updated_at,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BlogCounts)]
struct Counts {
    all: i64,
    published: i64,
    drafts: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BlogList)]
struct List {
    /// Newest first, without their text.
    posts: Vec<Shown>,
    /// Of this search.
    count: i64,
    limit: u32,
    offset: u32,
    /// Of every post, whatever the search.
    counts: Counts,
    /// Every topic used, for suggestions.
    tags: Vec<String>,
}

#[utoipa::path(
    get,
    operation_id = "blog_list",
    path = "/admin/blog-posts",
    params(
        ("q" = Option<String>, Query, description = "words in the title"),
        ("status" = Option<String>, Query, description = "draft or published"),
        ("limit" = Option<u32>, Query, description = "20 if left out, at most 100"),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = List), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(20, 100)?;
    // as the old admin: another status is no filter
    let status = match params.one("status") {
        Some("draft") => Some("draft"),
        Some("published") => Some("published"),
        _ => None,
    };
    let (posts, count) = db::blog::admin_list(
        &db,
        &AdminFilter {
            words: params
                .one("q")
                .map(str::trim)
                .filter(|w| !w.is_empty())
                .map(str::to_owned),
            status,
            limit: i64::from(limit),
            offset: i64::from(offset),
        },
    )
    .await?;
    let (all, published, drafts) = db::blog::counts(&db).await?;
    Ok(Json(List {
        posts: posts.into_iter().map(Shown::listed).collect(),
        count,
        limit,
        offset,
        counts: Counts {
            all,
            published,
            drafts,
        },
        tags: db::blog::tags(&db).await?,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BlogPostOne)]
struct One {
    post: Shown,
}

#[utoipa::path(
    get,
    operation_id = "blog_one",
    path = "/admin/blog-posts/{id}",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    let post = db::blog::one(&db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That post is not there"))?;
    Ok(Json(One { post: post.into() }))
}

/// Text that may be left empty: empty is none.
fn optional(
    text: Option<&str>,
    longest: usize,
    (field, words): Words,
) -> Result<Option<&str>, ApiError> {
    let text = text.filter(|t| !t.is_empty());
    if text.is_some_and(|t| t.chars().count() > longest) {
        return Err(ApiError::invalid(words).at(field));
    }
    Ok(text)
}

fn title(text: &str) -> Result<&str, ApiError> {
    if (1..=200).contains(&text.chars().count()) {
        Ok(text)
    } else {
        Err(ApiError::invalid("Give the post a title (up to 200 letters)").at("title"))
    }
}

fn lang(text: &str) -> Result<&'static str, ApiError> {
    match text {
        "en" => Ok("en"),
        "bn" => Ok("bn"),
        _ => Err(ApiError::invalid("The language is en or bn").at("lang")),
    }
}

fn status(text: &str) -> Result<&'static str, ApiError> {
    match text {
        "draft" => Ok("draft"),
        "published" => Ok("published"),
        _ => Err(ApiError::invalid("A post is draft or published").at("status")),
    }
}

fn date(text: Option<&str>) -> Result<Option<DateTime<Utc>>, ApiError> {
    text.filter(|t| !t.is_empty())
        .map(|t| {
            DateTime::parse_from_rfc3339(t)
                .map(|d| d.with_timezone(&Utc))
                .map_err(|_| {
                    ApiError::invalid("The publish date must be a date like 2026-11-30T10:00:00Z")
                        .at("published_at")
                })
        })
        .transpose()
}

/// A web address (`https://…`) or an uploaded picture (`/static/…`), nothing that could run.
fn cover(text: Option<&str>) -> Result<Option<&str>, ApiError> {
    let Some(url) = optional(
        text,
        500,
        ("cover_image", "The cover picture's address is too long"),
    )?
    else {
        return Ok(None);
    };
    let lower = url.to_ascii_lowercase();
    let known = lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("/static/");
    if known
        && !url
            .chars()
            .any(|c| c.is_whitespace() || "\"'<>\\".contains(c))
    {
        Ok(Some(url))
    } else {
        Err(
            ApiError::invalid("The cover picture must be an uploaded picture or a web address")
                .at("cover_image"),
        )
    }
}

/// Without spaces around them, empty ones and repeats dropped, in the order given.
fn tags(given: &[String]) -> Result<Vec<String>, ApiError> {
    let refused = || ApiError::invalid("Up to 20 topics, each up to 40 letters").at("tags");
    if given.len() > MOST_TAGS {
        return Err(refused());
    }
    let mut kept: Vec<String> = Vec::new();
    for tag in given.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        if tag.chars().count() > LONGEST_TAG {
            return Err(refused());
        }
        if !kept.iter().any(|k| k == tag) {
            kept.push(tag.to_owned());
        }
    }
    Ok(kept)
}

/// The text cleaned, and its words counted.
fn article(html: &str) -> Result<(String, i32), ApiError> {
    let too_long = || ApiError::invalid("The post is too long").at("content");
    if html.len() > LONGEST_TEXT {
        return Err(too_long());
    }
    let clean = blog::clean_html(html);
    if clean.chars().count() > LONGEST_SAVED {
        return Err(too_long());
    }
    let words = i32::try_from(blog::words(&clean)).map_err(|_| too_long())?;
    Ok((clean, words))
}

/// What went wrong with one try at saving.
enum Failure {
    /// Another post took the address in the meantime: try again.
    SlugTaken,
    Refused(ApiError),
}

impl From<sqlx::Error> for Failure {
    fn from(error: sqlx::Error) -> Self {
        let rule = error.as_database_error().and_then(|e| e.constraint());
        if rule == Some("blog_posts_slug_unique") {
            Failure::SlugTaken
        } else {
            Failure::Refused(error.into())
        }
    }
}

impl From<ApiError> for Failure {
    fn from(error: ApiError) -> Self {
        Failure::Refused(error)
    }
}

/// The first free address made from `wanted` (spec/07 2.3.1); `except` is the post being changed.
async fn free_slug(
    transaction: &mut PgConnection,
    wanted: &str,
    except: Option<Uuid>,
) -> Result<String, Failure> {
    let base = blog::slug(wanted);
    let taken: HashSet<String> = db::blog::taken_slugs(transaction, &base, except).await?;
    Ok(blog::free_slug(&base, &taken)
        .unwrap_or_else(|| format!("{base}-{}", Utc::now().timestamp_millis())))
}

/// Runs `attempt` again while another post takes the address it chose.
async fn retried<T, F, Fut>(mut attempt: F) -> Result<T, ApiError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, Failure>>,
{
    for _ in 1..TRIES {
        match attempt().await {
            Ok(done) => return Ok(done),
            Err(Failure::SlugTaken) => {}
            Err(Failure::Refused(error)) => return Err(error),
        }
    }
    match attempt().await {
        Ok(done) => Ok(done),
        Err(Failure::SlugTaken) => Err(ApiError::duplicate(
            "That web address is being used by another post. Try again.",
        )
        .at("slug")),
        Err(Failure::Refused(error)) => Err(error),
    }
}

/// When a published post goes out, for History, in Bangladesh time.
fn going_out(published_at: Option<DateTime<Utc>>) -> String {
    match published_at {
        Some(at) if at > Utc::now() => {
            let dhaka = TimeDelta::try_hours(6)
                .and_then(|six| at.naive_utc().checked_add_signed(six))
                .unwrap_or(at.naive_utc());
            format!("scheduled for {}", dhaka.format("%-d %b %Y, %H:%M"))
        }
        _ => "published".to_owned(),
    }
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct NewBlogPost {
    /// Made by the screen for a new post.
    key: Uuid,
    /// 1 to 200 letters.
    #[serde(deserialize_with = "extract::trimmed")]
    title: String,
    /// Made from the title when left out; a taken one gets `-2`, `-3`, ….
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    slug: Option<String>,
    /// Up to 500 letters.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    excerpt: Option<String>,
    /// HTML; anything not allowed is taken out.
    #[serde(default)]
    content: String,
    /// An uploaded picture or an `https://` address.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    cover_image: Option<String>,
    /// Up to 20, each up to 40 letters.
    #[serde(default)]
    tags: Option<Vec<String>>,
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    author: Option<String>,
    /// `en` (if left out) or `bn`.
    #[serde(default)]
    lang: Option<String>,
    /// `draft` (if left out) or `published`.
    #[serde(default)]
    status: Option<String>,
    /// `2026-11-30T10:00:00Z`. A published post without one goes out now; a date to come schedules it.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    published_at: Option<String>,
    /// Up to 120 letters.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    seo_title: Option<String>,
    /// Up to 300 letters.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    seo_description: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BlogPostAdded)]
struct Added {
    /// False when this key had already been used: nothing new was saved.
    created: bool,
    post: Shown,
}

/// The box a too-long text belongs to, and what to say under it.
type Words = (&'static str, &'static str);
const EXCERPT_WORDS: Words = ("excerpt", "The short description is up to 500 letters");
const AUTHOR_WORDS: Words = ("author", "The writer's name is up to 100 letters");
const SEO_TITLE_WORDS: Words = ("seo_title", "The title on Google is up to 120 letters");
const SEO_DESCRIPTION_WORDS: Words = (
    "seo_description",
    "The description on Google is up to 300 letters",
);

async fn add_once(
    db: &PgPool,
    staff: Uuid,
    key: Uuid,
    wanted_slug: &str,
    fields: Fields<'_>,
) -> Result<(bool, Post), Failure> {
    let mut transaction = db.begin().await?;
    let slug = free_slug(&mut transaction, wanted_slug, None).await?;
    let id = Uuid::now_v7();
    let made = db::blog::insert(
        &mut transaction,
        id,
        key,
        &Fields {
            slug: &slug,
            ..fields
        },
    )
    .await?;
    if !made {
        transaction.rollback().await?;
        let earlier = db::blog::by_key(db, key)
            .await?
            .ok_or_else(|| ApiError::not_found("That post was deleted"))?;
        return Ok((false, earlier));
    }
    let saved = db::blog::one(&mut *transaction, id)
        .await?
        .ok_or_else(|| ApiError::internal(&"a saved post was not found"))?;
    let detail = if saved.status == "published" {
        going_out(saved.published_at)
    } else {
        "draft".to_owned()
    };
    db::activity::record(
        &mut *transaction,
        Some(staff),
        Kind::BlogAdd,
        &format!("Blog post {}: added", saved.title),
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok((true, saved))
}

#[utoipa::path(
    post,
    operation_id = "blog_add",
    path = "/admin/blog-posts",
    request_body = NewBlogPost,
    responses((status = 200, body = Added), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn add(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(new): Body<NewBlogPost>,
) -> Result<impl IntoResponse, ApiError> {
    let title = title(&new.title)?;
    let (content, words) = article(&new.content)?;
    let tags = tags(new.tags.as_deref().unwrap_or_default())?;
    let fields = Fields {
        title,
        slug: "",
        excerpt: optional(new.excerpt.as_deref(), 500, EXCERPT_WORDS)?,
        content: &content,
        words,
        cover_image: cover(new.cover_image.as_deref())?,
        tags: &tags,
        author: optional(new.author.as_deref(), 100, AUTHOR_WORDS)?,
        lang: lang(new.lang.as_deref().unwrap_or("en"))?,
        status: status(new.status.as_deref().unwrap_or("draft"))?,
        published_at: date(new.published_at.as_deref())?,
        seo_title: optional(new.seo_title.as_deref(), 120, SEO_TITLE_WORDS)?,
        seo_description: optional(new.seo_description.as_deref(), 300, SEO_DESCRIPTION_WORDS)?,
    };
    let wanted_slug = new
        .slug
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or(title);
    let (created, post) =
        retried(|| add_once(&db, by.staff.id, new.key, wanted_slug, fields)).await?;
    Ok(Json(Added {
        created,
        post: post.into(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct BlogPostChange {
    /// Only what is sent changes; `null` clears a field that may be empty.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    title: Option<String>,
    /// Empty: made from the title again. Changing it breaks links shared before.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    excerpt: Option<Option<String>>,
    #[serde(default)]
    content: Option<String>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    cover_image: Option<Option<String>>,
    #[serde(default)]
    tags: Option<Vec<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    author: Option<Option<String>>,
    #[serde(default)]
    lang: Option<String>,
    /// Publishing for the first time with no date goes out now; again, it keeps its date.
    #[serde(default)]
    status: Option<String>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    published_at: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    seo_title: Option<Option<String>>,
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    seo_description: Option<Option<String>>,
}

/// A change with every sent value checked; `None` keeps what the post has.
struct Checked<'a> {
    title: Option<&'a str>,
    slug: Option<&'a str>,
    excerpt: Option<Option<&'a str>>,
    content: Option<(String, i32)>,
    cover_image: Option<Option<&'a str>>,
    tags: Option<Vec<String>>,
    author: Option<Option<&'a str>>,
    lang: Option<&'static str>,
    status: Option<&'static str>,
    published_at: Option<Option<DateTime<Utc>>>,
    seo_title: Option<Option<&'a str>>,
    seo_description: Option<Option<&'a str>>,
    /// The names of the fields sent, for History.
    sent: Vec<&'static str>,
}

/// A sent text that may be cleared.
fn text(
    value: &Option<Option<String>>,
    longest: usize,
    words: Words,
) -> Result<Option<Option<&str>>, ApiError> {
    value
        .as_ref()
        .map(|v| optional(v.as_deref(), longest, words))
        .transpose()
}

fn checked(change: &BlogPostChange) -> Result<Checked<'_>, ApiError> {
    let mut sent = Vec::new();
    for (name, is_sent) in [
        ("title", change.title.is_some()),
        ("web address", change.slug.is_some()),
        ("short description", change.excerpt.is_some()),
        ("text", change.content.is_some()),
        ("cover picture", change.cover_image.is_some()),
        ("topics", change.tags.is_some()),
        ("writer", change.author.is_some()),
        ("language", change.lang.is_some()),
        ("status", change.status.is_some()),
        ("date", change.published_at.is_some()),
        ("title on Google", change.seo_title.is_some()),
        ("description on Google", change.seo_description.is_some()),
    ] {
        if is_sent {
            sent.push(name);
        }
    }
    Ok(Checked {
        title: change.title.as_deref().map(title).transpose()?,
        slug: change.slug.as_deref(),
        excerpt: text(&change.excerpt, 500, EXCERPT_WORDS)?,
        content: change.content.as_deref().map(article).transpose()?,
        cover_image: change
            .cover_image
            .as_ref()
            .map(|c| cover(c.as_deref()))
            .transpose()?,
        tags: change.tags.as_deref().map(tags).transpose()?,
        author: text(&change.author, 100, AUTHOR_WORDS)?,
        lang: change.lang.as_deref().map(lang).transpose()?,
        status: change.status.as_deref().map(status).transpose()?,
        published_at: change
            .published_at
            .as_ref()
            .map(|d| date(d.as_deref()))
            .transpose()?,
        seo_title: text(&change.seo_title, 120, SEO_TITLE_WORDS)?,
        seo_description: text(&change.seo_description, 300, SEO_DESCRIPTION_WORDS)?,
        sent,
    })
}

async fn change_once(
    db: &PgPool,
    staff: Uuid,
    id: Uuid,
    change: &Checked<'_>,
) -> Result<Post, Failure> {
    let mut transaction = db.begin().await?;
    let now = db::blog::lock(&mut transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That post is not there (deleted?)"))?;
    let title = change.title.unwrap_or(&now.title);
    let slug = match change.slug {
        Some(sent) if sent != now.slug => {
            let wanted = if sent.is_empty() { title } else { sent };
            free_slug(&mut transaction, wanted, Some(id)).await?
        }
        _ => now.slug.clone(),
    };
    let status = change.status.unwrap_or(&now.status);
    let (content, words) = change
        .content
        .as_ref()
        .map_or((now.content.as_str(), now.words), |(c, w)| (c.as_str(), *w));
    let changed = db::blog::change(
        &mut transaction,
        id,
        &Fields {
            title,
            slug: &slug,
            excerpt: change.excerpt.unwrap_or(now.excerpt.as_deref()),
            content,
            words,
            cover_image: change.cover_image.unwrap_or(now.cover_image.as_deref()),
            tags: change.tags.as_deref().unwrap_or(&now.tags),
            author: change.author.unwrap_or(now.author.as_deref()),
            lang: change.lang.unwrap_or(&now.lang),
            status,
            published_at: change.published_at.unwrap_or(now.published_at),
            seo_title: change.seo_title.unwrap_or(now.seo_title.as_deref()),
            seo_description: change
                .seo_description
                .unwrap_or(now.seo_description.as_deref()),
        },
    )
    .await?;

    // a draft's saves are not each written down: only what changes the website
    let said = match (now.status.as_str(), changed.status.as_str()) {
        ("draft", "published") => Some((Kind::BlogPublish, going_out(changed.published_at), None)),
        ("published", "draft") => Some((Kind::BlogPublish, "taken off the blog".to_owned(), None)),
        ("published", _) => Some((
            Kind::BlogChange,
            "changed".to_owned(),
            Some(format!("Fields: {}", change.sent.join(", "))),
        )),
        _ => None,
    };
    if let Some((kind, did, detail)) = said {
        db::activity::record(
            &mut *transaction,
            Some(staff),
            kind,
            &format!("Blog post {}: {did}", changed.title),
            detail.as_deref(),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(changed)
}

#[utoipa::path(
    post,
    operation_id = "blog_change",
    path = "/admin/blog-posts/{id}",
    params(("id" = Uuid, Path)),
    request_body = BlogPostChange,
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(change): Body<BlogPostChange>,
) -> Result<impl IntoResponse, ApiError> {
    let checked = checked(&change)?;
    let post = retried(|| change_once(&db, by.staff.id, id, &checked)).await?;
    Ok(Json(One { post: post.into() }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = BlogPostDeleted)]
struct Deleted {
    id: Uuid,
    deleted: bool,
}

#[utoipa::path(
    delete,
    operation_id = "blog_remove",
    path = "/admin/blog-posts/{id}",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = Deleted), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Deletes the post for good; its web address is free again.
pub async fn remove(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    let mut transaction = db.begin().await?;
    let title = db::blog::delete(&mut transaction, id)
        .await?
        .ok_or_else(|| ApiError::not_found("That post is not there (deleted already?)"))?;
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::BlogDelete,
        &format!("Blog post {title}: deleted"),
        None,
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Deleted { id, deleted: true }))
}
