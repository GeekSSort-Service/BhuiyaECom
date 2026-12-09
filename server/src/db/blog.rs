//! Blog posts (spec/07 2.3, 3.3). On the website: published, and the date has come (rule 7).

use std::collections::HashSet;

use chrono::{DateTime, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Post {
    pub id: Uuid,
    pub title: String,
    pub slug: String,
    pub excerpt: Option<String>,
    /// Empty in lists.
    pub content: String,
    pub words: i32,
    pub cover_image: Option<String>,
    pub tags: Vec<String>,
    pub author: Option<String>,
    pub lang: String,
    pub status: String,
    pub published_at: Option<DateTime<Utc>>,
    pub seo_title: Option<String>,
    pub seo_description: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

const COLUMNS: &str = "id, title, slug, excerpt, content, words, cover_image, tags, author, lang, status, \
                       published_at, seo_title, seo_description, created_at, updated_at";
const LIST_COLUMNS: &str = "id, title, slug, excerpt, ''::text AS content, words, cover_image, tags, author, lang, \
                            status, published_at, seo_title, seo_description, created_at, updated_at";

/// Everything a post holds that a person writes.
#[derive(Clone, Copy)]
pub struct Fields<'a> {
    pub title: &'a str,
    pub slug: &'a str,
    pub excerpt: Option<&'a str>,
    pub content: &'a str,
    pub words: i32,
    pub cover_image: Option<&'a str>,
    pub tags: &'a [String],
    pub author: Option<&'a str>,
    pub lang: &'a str,
    pub status: &'a str,
    /// A published post with none gets the database's time now.
    pub published_at: Option<DateTime<Utc>>,
    pub seo_title: Option<&'a str>,
    pub seo_description: Option<&'a str>,
}

/// False when this key was used already: nothing was saved.
pub async fn insert(
    transaction: &mut PgConnection,
    id: Uuid,
    key: Uuid,
    post: &Fields<'_>,
) -> sqlx::Result<bool> {
    let made = sqlx::query(
        "INSERT INTO blog_posts (id, idempotency_key, title, slug, excerpt, content, words, cover_image, tags, author,
                                 lang, status, published_at, seo_title, seo_description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                 CASE WHEN $12 = 'published' THEN COALESCE($13, now()) ELSE $13 END, $14, $15)
         ON CONFLICT ON CONSTRAINT blog_posts_once DO NOTHING",
    )
    .bind(id)
    .bind(key)
    .bind(post.title)
    .bind(post.slug)
    .bind(post.excerpt)
    .bind(post.content)
    .bind(post.words)
    .bind(post.cover_image)
    .bind(post.tags)
    .bind(post.author)
    .bind(post.lang)
    .bind(post.status)
    .bind(post.published_at)
    .bind(post.seo_title)
    .bind(post.seo_description)
    .execute(transaction)
    .await?;
    Ok(made.rows_affected() == 1)
}

pub async fn change(
    transaction: &mut PgConnection,
    id: Uuid,
    post: &Fields<'_>,
) -> sqlx::Result<Post> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "UPDATE blog_posts SET title = $2, slug = $3, excerpt = $4, content = $5, words = $6, cover_image = $7,
                tags = $8, author = $9, lang = $10, status = $11,
                published_at = CASE WHEN $11 = 'published' THEN COALESCE($12, now()) ELSE $12 END,
                seo_title = $13, seo_description = $14, updated_at = now()
         WHERE id = $1 RETURNING {COLUMNS}"
    )))
    .bind(id)
    .bind(post.title)
    .bind(post.slug)
    .bind(post.excerpt)
    .bind(post.content)
    .bind(post.words)
    .bind(post.cover_image)
    .bind(post.tags)
    .bind(post.author)
    .bind(post.lang)
    .bind(post.status)
    .bind(post.published_at)
    .bind(post.seo_title)
    .bind(post.seo_description)
    .fetch_one(transaction)
    .await
}

pub async fn by_key(db: impl PgExecutor<'_>, key: Uuid) -> sqlx::Result<Option<Post>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM blog_posts WHERE idempotency_key = $1"
    )))
    .bind(key)
    .fetch_optional(db)
    .await
}

pub async fn one(db: impl PgExecutor<'_>, id: Uuid) -> sqlx::Result<Option<Post>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM blog_posts WHERE id = $1"
    )))
    .bind(id)
    .fetch_optional(db)
    .await
}

/// The post, held until the transaction ends.
pub async fn lock(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Post>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM blog_posts WHERE id = $1 FOR UPDATE"
    )))
    .bind(id)
    .fetch_optional(transaction)
    .await
}

/// The addresses `base` and `base-…` that other posts have. A slug has no `%` or `_`, so `LIKE` needs no escaping.
pub async fn taken_slugs(
    transaction: &mut PgConnection,
    base: &str,
    except: Option<Uuid>,
) -> sqlx::Result<HashSet<String>> {
    let found: Vec<String> = sqlx::query_scalar(
        "SELECT slug FROM blog_posts
         WHERE (slug = $1 OR slug LIKE $1 || '-%') AND ($2::uuid IS NULL OR id <> $2)",
    )
    .bind(base)
    .bind(except)
    .fetch_all(transaction)
    .await?;
    Ok(found.into_iter().collect())
}

/// The title of the deleted post; `None` when there was none.
pub async fn delete(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("DELETE FROM blog_posts WHERE id = $1 RETURNING title")
        .bind(id)
        .fetch_optional(transaction)
        .await
}

pub struct AdminFilter {
    pub words: Option<String>,
    pub status: Option<&'static str>,
    pub limit: i64,
    pub offset: i64,
}

/// Newest first, without the text.
pub async fn admin_list(db: &PgPool, filter: &AdminFilter) -> sqlx::Result<(Vec<Post>, i64)> {
    const WHERE: &str = "WHERE ($1::text IS NULL OR title ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR status = $2)";
    let words = filter.words.as_deref().map(|w| {
        w.replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_")
    });
    let posts = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {LIST_COLUMNS} FROM blog_posts {WHERE} ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4"
    )))
    .bind(&words)
    .bind(filter.status)
    .bind(filter.limit)
    .bind(filter.offset)
    .fetch_all(db)
    .await?;
    let count = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM blog_posts {WHERE}"
    )))
    .bind(&words)
    .bind(filter.status)
    .fetch_one(db)
    .await?;
    Ok((posts, count))
}

/// `(all, published, drafts)`
pub async fn counts(db: &PgPool) -> sqlx::Result<(i64, i64, i64)> {
    sqlx::query_as(
        "SELECT count(*), count(*) FILTER (WHERE status = 'published'), count(*) FILTER (WHERE status = 'draft')
         FROM blog_posts",
    )
    .fetch_one(db)
    .await
}

/// Every topic used on a post, in order.
pub async fn tags(db: &PgPool) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar("SELECT DISTINCT unnest(tags) AS tag FROM blog_posts ORDER BY tag")
        .fetch_all(db)
        .await
}

const ON_WEBSITE: &str = "status = 'published' AND published_at <= now()";

/// The website's list, newest date first, without the text. `tag` is matched exactly.
pub async fn website_list(
    db: &PgPool,
    tag: Option<&str>,
    lang: Option<&str>,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Post>, i64)> {
    let filter = format!(
        "WHERE {ON_WEBSITE} AND ($1::text IS NULL OR $1 = ANY(tags)) AND ($2::text IS NULL OR lang = $2)"
    );
    let posts = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {LIST_COLUMNS} FROM blog_posts {filter} ORDER BY published_at DESC, id DESC LIMIT $3 OFFSET $4"
    )))
    .bind(tag)
    .bind(lang)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    let count = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM blog_posts {filter}"
    )))
    .bind(tag)
    .bind(lang)
    .fetch_one(db)
    .await?;
    Ok((posts, count))
}

pub async fn website_one(db: &PgPool, slug: &str) -> sqlx::Result<Option<Post>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM blog_posts WHERE slug = $1 AND {ON_WEBSITE}"
    )))
    .bind(slug)
    .fetch_optional(db)
    .await
}
