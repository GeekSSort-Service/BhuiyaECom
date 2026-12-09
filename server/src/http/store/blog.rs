//! The website's blog (spec/01 S9, S10; spec/07 3.3): published posts whose date has come. `content` is HTML the
//! server has cleaned.

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;

use super::Params;
use crate::db;
use crate::db::blog::Post;
use crate::domain::blog;
use crate::http::error::ApiError;

#[derive(Serialize)]
struct Listed {
    id: String,
    title: String,
    slug: String,
    excerpt: Option<String>,
    cover_image: Option<String>,
    tags: Vec<String>,
    author: Option<String>,
    lang: String,
    published_at: Option<DateTime<Utc>>,
    updated_at: DateTime<Utc>,
    seo_title: Option<String>,
    seo_description: Option<String>,
    reading_minutes: usize,
}

impl From<Post> for Listed {
    fn from(post: Post) -> Self {
        Listed {
            id: format!("post_{}", post.id.simple()),
            reading_minutes: blog::reading_minutes(usize::try_from(post.words).unwrap_or(0)),
            title: post.title,
            slug: post.slug,
            excerpt: post.excerpt,
            cover_image: post.cover_image,
            tags: post.tags,
            author: post.author,
            lang: post.lang,
            published_at: post.published_at,
            updated_at: post.updated_at,
            seo_title: post.seo_title,
            seo_description: post.seo_description,
        }
    }
}

#[derive(Serialize)]
struct Full {
    #[serde(flatten)]
    listed: Listed,
    content: String,
    status: String,
    created_at: DateTime<Utc>,
}

/// `GET /store/blog-posts?tag=&lang=&limit=&offset=`: newest date first, without the text. `limit` 12 if left out, at
/// most 50. `tag` is matched exactly; `lang` is a filter only when it is `en` or `bn`.
pub async fn list(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(12, 50)?;
    let lang = params.one("lang").filter(|l| ["en", "bn"].contains(l));
    let (posts, count) = db::blog::website_list(
        &db,
        params.one("tag"),
        lang,
        i64::from(limit),
        i64::from(offset),
    )
    .await?;
    let posts: Vec<Listed> = posts.into_iter().map(Listed::from).collect();
    Ok(Json(serde_json::json!({
        "posts": posts, "count": count, "limit": limit, "offset": offset
    })))
}

/// `GET /store/blog-posts/{slug}`: one post with its text.
pub async fn one(
    State(db): State<PgPool>,
    Path(slug): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let post = db::blog::website_one(&db, &slug)
        .await?
        .ok_or_else(|| ApiError::not_found("Post not found"))?;
    let content = post.content.clone();
    let status = post.status.clone();
    let created_at = post.created_at;
    Ok(Json(serde_json::json!({
        "post": Full { listed: post.into(), content, status, created_at }
    })))
}
