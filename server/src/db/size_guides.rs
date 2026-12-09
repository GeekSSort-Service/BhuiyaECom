//! Size guides and the categories that show them.

use sqlx::types::Json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Guide {
    pub id: Uuid,
    pub title: String,
    pub columns: Json<Vec<String>>,
    pub rows: Json<Vec<Vec<String>>>,
    pub note: String,
    pub category_ids: Vec<Uuid>,
}

pub async fn all(db: &PgPool) -> sqlx::Result<Vec<Guide>> {
    sqlx::query_as(
        "SELECT g.id, g.title, g.columns, g.rows, g.note,
                ARRAY(SELECT c.id FROM categories c WHERE c.size_guide_id = g.id ORDER BY c.position, c.name, c.id) AS category_ids
         FROM size_guides g ORDER BY g.created_at, g.id",
    )
    .fetch_all(db)
    .await
}

/// Every category as (id, name with its parent's, its own guide).
pub async fn categories(db: &PgPool) -> sqlx::Result<Vec<(Uuid, String, Option<Uuid>)>> {
    sqlx::query_as(
        "SELECT c.id, COALESCE(p.name || ' › ', '') || c.name, c.size_guide_id
         FROM categories c LEFT JOIN categories p ON p.id = c.parent_id
         ORDER BY COALESCE(p.position, c.position), COALESCE(p.name, c.name), c.parent_id IS NOT NULL, c.position, c.name",
    )
    .fetch_all(db)
    .await
}

pub struct Table<'a> {
    pub title: &'a str,
    pub columns: &'a [String],
    pub rows: &'a [Vec<String>],
    pub note: &'a str,
}

/// `None`: this press was saved already, nothing was made.
pub async fn insert(
    transaction: &mut PgConnection,
    request: Uuid,
    table: &Table<'_>,
) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar(
        "INSERT INTO size_guides (id, request_id, title, columns, rows, note) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT ON CONSTRAINT size_guides_once DO NOTHING RETURNING id",
    )
    .bind(Uuid::now_v7())
    .bind(request)
    .bind(table.title)
    .bind(Json(table.columns))
    .bind(Json(table.rows))
    .bind(table.note)
    .fetch_optional(transaction)
    .await
}

/// `false`: there is no such guide.
pub async fn update(
    transaction: &mut PgConnection,
    id: Uuid,
    table: &Table<'_>,
) -> sqlx::Result<bool> {
    let done = sqlx::query(
        "UPDATE size_guides SET title = $2, columns = $3, rows = $4, note = $5, updated_at = now() WHERE id = $1",
    )
    .bind(id)
    .bind(table.title)
    .bind(Json(table.columns))
    .bind(Json(table.rows))
    .bind(table.note)
    .execute(transaction)
    .await?;
    Ok(done.rows_affected() == 1)
}

/// Gives the guide exactly these categories. `false`: one of them is not there.
pub async fn assign(
    transaction: &mut PgConnection,
    guide: Uuid,
    categories: &[Uuid],
) -> sqlx::Result<bool> {
    sqlx::query(
        "UPDATE categories SET size_guide_id = NULL WHERE size_guide_id = $1 AND NOT id = ANY($2)",
    )
    .bind(guide)
    .bind(categories)
    .execute(&mut *transaction)
    .await?;
    let done = sqlx::query("UPDATE categories SET size_guide_id = $1 WHERE id = ANY($2)")
        .bind(guide)
        .bind(categories)
        .execute(transaction)
        .await?;
    let mut wanted = categories.to_vec();
    wanted.sort_unstable();
    wanted.dedup();
    Ok(usize::try_from(done.rows_affected()).is_ok_and(|found| found == wanted.len()))
}

/// The guide's name, when there was one to remove.
pub async fn remove(transaction: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("DELETE FROM size_guides WHERE id = $1 RETURNING title")
        .bind(id)
        .fetch_optional(transaction)
        .await
}

/// The guide a published product shows: its category's own, else the parent category's.
pub async fn of_product(
    db: &PgPool,
    product: Uuid,
) -> sqlx::Result<Option<(String, Json<Vec<String>>, Json<Vec<Vec<String>>>, String)>> {
    sqlx::query_as(
        "SELECT g.title, g.columns, g.rows, g.note
         FROM products p
         JOIN product_categories pc ON pc.product_id = p.id
         JOIN categories c ON c.id = pc.category_id
         LEFT JOIN categories parent ON parent.id = c.parent_id
         JOIN size_guides g ON g.id = COALESCE(c.size_guide_id, parent.size_guide_id)
         WHERE p.id = $1 AND p.status = 'published' AND p.deleted_at IS NULL
         ORDER BY c.size_guide_id IS NULL, c.position, c.name, c.id LIMIT 1",
    )
    .bind(product)
    .fetch_optional(db)
    .await
}
