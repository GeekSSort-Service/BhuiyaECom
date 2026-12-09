//! History. `record` takes the change's own transaction, so there is never a change without its line.

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::domain::activity::Kind;

/// Adds one line. Long texts are cut, never refused: History must not stop the change itself.
pub async fn record(
    db: impl PgExecutor<'_>,
    by: Option<Uuid>,
    kind: Kind,
    title: &str,
    detail: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query(
        "INSERT INTO activity (id, staff_id, kind, area, title, detail)
         VALUES ($1, $2, $3, $4, left($5, 200), left($6, 300))",
    )
    .bind(Uuid::now_v7())
    .bind(by)
    .bind(kind.as_str())
    .bind(kind.area())
    .bind(title)
    .bind(detail)
    .execute(db)
    .await?;
    Ok(())
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Line {
    pub id: Uuid,
    pub by: Option<String>,
    pub kind: String,
    pub area: String,
    pub title: String,
    pub detail: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// What to look for. `None` lets everything through. Days are Dhaka days, both included.
#[derive(Default)]
pub struct Filter {
    pub area: Option<String>,
    /// Part of the title or detail, as typed.
    pub words: Option<String>,
    pub staff: Option<Uuid>,
    pub from: Option<NaiveDate>,
    pub to: Option<NaiveDate>,
}

macro_rules! matching {
    () => {
        "FROM activity a LEFT JOIN staff_users s ON s.id = a.staff_id
         WHERE ($1::text IS NULL OR a.area = $1)
           AND ($2::text IS NULL OR position(lower($2) IN lower(a.title || ' ' || coalesce(a.detail, ''))) > 0)
           AND ($3::uuid IS NULL OR a.staff_id = $3)
           AND ($4::date IS NULL OR a.created_at >= $4::date::timestamp AT TIME ZONE 'Asia/Dhaka')
           AND ($5::date IS NULL OR a.created_at < ($5::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka')"
    };
}

/// One page, newest first, and how many match in all.
pub async fn page(
    db: &PgPool,
    filter: &Filter,
    limit: i64,
    offset: i64,
) -> sqlx::Result<(Vec<Line>, i64)> {
    let count = sqlx::query_scalar(concat!("SELECT count(*) ", matching!()))
        .bind(&filter.area)
        .bind(&filter.words)
        .bind(filter.staff)
        .bind(filter.from)
        .bind(filter.to)
        .fetch_one(db)
        .await?;
    let lines = sqlx::query_as(concat!(
        "SELECT a.id, s.name AS by, a.kind, a.area, a.title, a.detail, a.created_at ",
        matching!(),
        " ORDER BY a.created_at DESC, a.id DESC LIMIT $6 OFFSET $7"
    ))
    .bind(&filter.area)
    .bind(&filter.words)
    .bind(filter.staff)
    .bind(filter.from)
    .bind(filter.to)
    .bind(limit)
    .bind(offset)
    .fetch_all(db)
    .await?;
    Ok((lines, count))
}

/// The people who appear in History.
pub async fn people(db: &PgPool) -> sqlx::Result<Vec<(Uuid, String)>> {
    sqlx::query_as(
        "SELECT s.id, s.name FROM staff_users s
         WHERE EXISTS (SELECT 1 FROM activity a WHERE a.staff_id = s.id) ORDER BY s.name, s.id",
    )
    .fetch_all(db)
    .await
}

/// `Soap`, or `Soap (Large)` when the product has named variants. `None` if there is no such variant.
pub async fn variant_label(db: &mut PgConnection, variant: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "SELECT CASE WHEN v.title = 'Default' THEN p.title ELSE p.title || ' (' || v.title || ')' END
         FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1",
    )
    .bind(variant)
    .fetch_optional(db)
    .await
}

pub async fn product_title(db: &mut PgConnection, product: Uuid) -> sqlx::Result<String> {
    sqlx::query_scalar("SELECT title FROM products WHERE id = $1")
        .bind(product)
        .fetch_one(db)
        .await
}
