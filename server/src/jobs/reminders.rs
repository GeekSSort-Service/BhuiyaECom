//! The automatic reminder SMS (spec/06 M15): once a day, after 11:00 in Dhaka, a text to each customer who agreed to
//! SMS and is about to run out of something. One SMS per customer. Nothing runs while SMS is not connected, so that
//! nobody is marked as reminded by a message that never went.

use std::collections::BTreeMap;

use serde_json::json;
use sqlx::PgPool;

use crate::db;
use crate::db::crm::NewContact;
use crate::domain::activity::Kind;
use crate::domain::crm::{self, How, Tab};
use crate::jobs::send::Messaging;

/// The hour (Dhaka) the reminders go out.
pub const HOUR: i32 = 11;

pub async fn daily(db: &PgPool, messaging: &Messaging) -> sqlx::Result<usize> {
    daily_from(db, messaging, HOUR).await
}

/// The same, from `hour` on (the tests use 0). Returns how many customers were texted.
pub async fn daily_from(db: &PgPool, messaging: &Messaging, hour: i32) -> sqlx::Result<usize> {
    if !messaging.sms_connection().connected {
        return Ok(0);
    }
    let settings = db::crm::settings(db).await?;
    if !settings.auto {
        return Ok(0);
    }
    let (today, now_hour) = db::crm::dhaka_now(db).await?;
    if now_hour < hour {
        return Ok(0);
    }
    let mut transaction = db.begin().await?;
    if db::crm::hold_daily_run(&mut transaction).await? == Some(today) {
        transaction.rollback().await?;
        return Ok(0);
    }
    let lines = db::crm::lines(&mut transaction, None, &settings, today).await?;
    // one text per customer, about the product that runs out first
    let mut per_phone: BTreeMap<String, Vec<&db::crm::Line>> = BTreeMap::new();
    for line in &lines {
        if line.tab == Some(Tab::Now)
            && line.can_sms
            && crm::auto_reminds(line.days_left, settings.days_before)
        {
            per_phone
                .entry(line.bought.phone.clone())
                .or_default()
                .push(line);
        }
    }
    let mut texted: usize = 0;
    for (phone, lines) in &per_phone {
        let mut any = false;
        for line in lines {
            // written before sending (spec/06 M15); the unique index makes a second run write nothing
            any |= db::crm::add_contact(
                &mut transaction,
                &NewContact {
                    key: None,
                    phone,
                    how: How::Sms,
                    product_id: Some(line.bought.product_id),
                    order_id: Some(line.bought.order_id),
                    note: None,
                    due_on: None,
                    by: None,
                },
            )
            .await?;
        }
        if let (true, Some(first)) = (any, lines.first()) {
            db::messages::queue(
                &mut transaction,
                "crm_reminder",
                json!({ "phone": phone, "product_id": first.bought.product_id, "order_id": first.bought.order_id }),
                None,
            )
            .await?;
            texted = texted.saturating_add(1);
        }
    }
    if texted > 0 {
        db::activity::record(
            &mut *transaction,
            None,
            Kind::CrmSms,
            "Automatic reminder SMS queued",
            Some(&format!("{texted} customers")),
        )
        .await?;
    }
    db::crm::daily_ran(&mut transaction, today).await?;
    transaction.commit().await?;
    Ok(texted)
}
