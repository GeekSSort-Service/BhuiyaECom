//! Tells the numbers waiting for a sold-out item that it is back. It looks at the stock itself, so every way stock can
//! return counts: a purchase, a returned parcel, a cancelled order, a count.

use serde_json::json;
use sqlx::PgPool;

use super::send::Messaging;
use crate::db;
use crate::domain::messages::template;

/// Told in one round.
const BATCH: i64 = 20;

/// Whether the shop's server tells people by itself: SMS is connected and the message is switched on. When not, they
/// stay on the list for the shop to ring.
pub async fn automatic(db: &PgPool, messaging: &Messaging) -> sqlx::Result<bool> {
    let Some(template) = template("sms.back_in_stock") else {
        return Ok(false);
    };
    Ok(messaging.sms_connection().connected && db::messages::wording(db, template).await?.enabled)
}

/// Returns how many were told.
pub async fn tell(db: &PgPool, messaging: &Messaging) -> sqlx::Result<usize> {
    if !automatic(db, messaging).await? {
        return Ok(0);
    }
    let mut transaction = db.begin().await?;
    let back = db::stock_waits::take_back(&mut transaction, BATCH).await?;
    for id in &back {
        db::messages::queue(
            &mut transaction,
            "back_in_stock",
            json!({ "wait_id": id }),
            Some(*id),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(back.len())
}
