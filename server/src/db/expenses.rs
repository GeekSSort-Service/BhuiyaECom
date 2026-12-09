//! Running costs. A deleted one is only marked: History and later reports keep their footing.

use chrono::NaiveDate;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Expense {
    pub id: Uuid,
    pub spent_on: NaiveDate,
    pub category: String,
    pub amount_paisa: i64,
    pub note: Option<String>,
}

macro_rules! columns {
    () => {
        "id, spent_on, category, amount_paisa, note"
    };
}

pub struct Values<'a> {
    pub spent_on: NaiveDate,
    pub category: &'a str,
    pub amount_paisa: i64,
    pub note: Option<&'a str>,
}

/// `None`: this key was used before, so nothing was added.
pub async fn insert(
    db: &mut PgConnection,
    key: Uuid,
    values: &Values<'_>,
    staff: Uuid,
) -> sqlx::Result<Option<Expense>> {
    sqlx::query_as(concat!(
        "INSERT INTO expenses (id, idempotency_key, spent_on, category, amount_paisa, note, staff_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (idempotency_key) DO NOTHING RETURNING ",
        columns!()
    ))
    .bind(Uuid::now_v7())
    .bind(key)
    .bind(values.spent_on)
    .bind(values.category)
    .bind(values.amount_paisa)
    .bind(values.note)
    .bind(staff)
    .fetch_optional(db)
    .await
}

pub async fn by_key(db: &mut PgConnection, key: Uuid) -> sqlx::Result<Option<Expense>> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM expenses WHERE idempotency_key = $1"
    ))
    .bind(key)
    .fetch_optional(db)
    .await
}

/// Held until the transaction ends, so two corrections cannot cross.
pub async fn lock(db: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Expense>> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM expenses WHERE id = $1 AND deleted_at IS NULL FOR UPDATE"
    ))
    .bind(id)
    .fetch_optional(db)
    .await
}

pub async fn update(db: &mut PgConnection, id: Uuid, values: &Values<'_>) -> sqlx::Result<Expense> {
    sqlx::query_as(concat!(
        "UPDATE expenses SET spent_on = $2, category = $3, amount_paisa = $4, note = $5, updated_at = now()
         WHERE id = $1 RETURNING ",
        columns!()
    ))
    .bind(id)
    .bind(values.spent_on)
    .bind(values.category)
    .bind(values.amount_paisa)
    .bind(values.note)
    .fetch_one(db)
    .await
}

pub async fn delete(db: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    sqlx::query("UPDATE expenses SET deleted_at = now() WHERE id = $1")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}

/// The month that starts on `first`, newest day first.
pub async fn month(db: &PgPool, first: NaiveDate) -> sqlx::Result<Vec<Expense>> {
    sqlx::query_as(concat!(
        "SELECT ",
        columns!(),
        " FROM expenses
          WHERE deleted_at IS NULL AND spent_on >= $1 AND spent_on < $1 + interval '1 month'
          ORDER BY spent_on DESC, created_at DESC, id DESC"
    ))
    .bind(first)
    .fetch_all(db)
    .await
}

/// The latest amount of every kind, of any month.
pub async fn last_amounts(db: &PgPool) -> sqlx::Result<Vec<(String, i64)>> {
    sqlx::query_as(
        "SELECT DISTINCT ON (category) category, amount_paisa FROM expenses
         WHERE deleted_at IS NULL ORDER BY category, spent_on DESC, created_at DESC, id DESC",
    )
    .fetch_all(db)
    .await
}
