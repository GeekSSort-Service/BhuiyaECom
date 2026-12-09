//! Messages from the website's contact form, for the owner (spec/08 §2.23, spec/06 3.7): open, overdue and resolved,
//! staff notes, and replies by SMS or e-mail. A reply is saved with its outgoing message in the `outbox`, in one
//! transaction; it is delivered once an SMS or e-mail provider is connected.

use axum::Json;
use axum::extract::{Extension, Path, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::support::{Filter, Reply, Tab, Ticket};
use crate::domain::activity::Kind;
use crate::domain::support::{self, Channel};
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupportReply)]
struct ShownReply {
    /// sms or email
    channel: String,
    message: String,
    /// Who wrote it.
    by: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupportTicket)]
struct Shown {
    id: Uuid,
    /// What the customer was told, `T-261130-0A1F`.
    number: String,
    name: String,
    phone: String,
    email: Option<String>,
    order_number: Option<String>,
    /// order, delivery, product, refund or other
    topic: String,
    message: String,
    /// open or resolved
    status: String,
    /// The reply was promised by then.
    due_at: DateTime<Utc>,
    resolved_at: Option<DateTime<Utc>>,
    /// Only staff see it.
    staff_note: Option<String>,
    created_at: DateTime<Utc>,
    /// Oldest first.
    replies: Vec<ShownReply>,
}

fn shown(ticket: Ticket, replies: &[Reply]) -> Shown {
    Shown {
        replies: replies
            .iter()
            .filter(|reply| reply.ticket_id == ticket.id)
            .map(|reply| ShownReply {
                channel: reply.channel.clone(),
                message: reply.message.clone(),
                by: reply.by.clone(),
                created_at: reply.created_at,
            })
            .collect(),
        id: ticket.id,
        number: ticket.number,
        name: ticket.name,
        phone: ticket.phone,
        email: ticket.email,
        order_number: ticket.order_number,
        topic: ticket.topic,
        message: ticket.message,
        status: ticket.status,
        due_at: ticket.due_at,
        resolved_at: ticket.resolved_at,
        staff_note: ticket.staff_note,
        created_at: ticket.created_at,
    }
}

async fn one(db: &PgPool, id: Uuid) -> Result<Shown, ApiError> {
    let ticket = db::support::by_id(db, id).await?.ok_or_else(not_found)?;
    let replies = db::support::replies(db, &[id]).await?;
    Ok(shown(ticket, &replies))
}

fn not_found() -> ApiError {
    ApiError::not_found("Message not found")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupportCounts)]
struct Counts {
    open: i64,
    /// Open and past the promised time; also counted in `open`.
    overdue: i64,
    resolved: i64,
    all: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupportTickets)]
struct Listed {
    /// Open ones first, the most urgent first; then the newest resolved.
    tickets: Vec<Shown>,
    /// How many match the filters.
    count: i64,
    /// How many are in each tab, whatever the search.
    counts: Counts,
}

#[utoipa::path(
    get,
    operation_id = "support_list",
    path = "/admin/support-tickets",
    params(
        ("status" = Option<String>, Query, description = "open (the default), overdue, resolved or all"),
        ("q" = Option<String>, Query, description = "part of the number, name, phone, order number or message"),
        ("limit" = Option<u32>, Query),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = Listed), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn list(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(20, 100)?;
    let tab = match params.one("status").unwrap_or("open") {
        "open" => Tab::Open,
        "overdue" => Tab::Overdue,
        "resolved" => Tab::Resolved,
        "all" => Tab::All,
        _ => return Err(ApiError::invalid("Invalid request: unknown status")),
    };
    let filter = Filter {
        tab,
        words: params
            .one("q")
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(str::to_owned),
    };
    let (tickets, count) =
        db::support::page(&db, &filter, i64::from(limit), i64::from(offset)).await?;
    let ids: Vec<Uuid> = tickets.iter().map(|t| t.id).collect();
    let replies = db::support::replies(&db, &ids).await?;
    let (open, overdue, resolved) = db::support::counts(&db).await?;
    Ok(Json(Listed {
        tickets: tickets.into_iter().map(|t| shown(t, &replies)).collect(),
        count,
        counts: Counts {
            open,
            overdue,
            resolved,
            all: open.saturating_add(resolved),
        },
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct TicketChange {
    /// open or resolved
    #[serde(default)]
    status: Option<String>,
    /// Up to 3000 letters. Empty or `null` takes it away; left out keeps it.
    #[serde(default, deserialize_with = "extract::present_trimmed")]
    staff_note: Option<Option<String>>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupportTicketOne)]
struct OneShown {
    ticket: Shown,
}

fn resolved_from(word: &str) -> Result<bool, ApiError> {
    match word {
        "resolved" => Ok(true),
        "open" => Ok(false),
        _ => Err(ApiError::invalid(
            "Invalid request: status is open or resolved",
        )),
    }
}

fn title(ticket: &Ticket) -> String {
    format!("Support {} from {}", ticket.number, ticket.name)
}

#[utoipa::path(
    post,
    operation_id = "support_change",
    path = "/admin/support-tickets/{id}",
    params(("id" = Uuid, Path)),
    request_body = TicketChange,
    responses((status = 200, body = OneShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Resolves or reopens, and sets the staff note. One History line.
pub async fn change(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(change): Body<TicketChange>,
) -> Result<impl IntoResponse, ApiError> {
    let resolved = change.status.as_deref().map(resolved_from).transpose()?;
    let note = change
        .staff_note
        .as_ref()
        .map(|note| note.as_deref().filter(|text| !text.is_empty()));
    if let Some(problem) = note.flatten().and_then(support::note_problem) {
        return Err(ApiError::invalid(problem));
    }

    let mut transaction = db.begin().await?;
    let before = db::support::lock(&mut transaction, id)
        .await?
        .ok_or_else(not_found)?;
    let was_resolved = before.status == "resolved";
    let now_resolved = resolved.unwrap_or(was_resolved);
    let new_note = note.unwrap_or(before.staff_note.as_deref());

    let mut said: Vec<String> = Vec::new();
    if now_resolved != was_resolved {
        said.push(if now_resolved { "Resolved" } else { "Reopened" }.to_owned());
    }
    if new_note != before.staff_note.as_deref() {
        said.push(match new_note {
            Some(text) => format!("Note: {text}"),
            None => "Note taken away".to_owned(),
        });
    }
    if !said.is_empty() {
        db::support::set(&mut transaction, id, now_resolved, new_note).await?;
        db::activity::record(
            &mut *transaction,
            Some(by.staff.id),
            Kind::TicketChange,
            &title(&before),
            Some(&said.join(" · ")),
        )
        .await?;
    }
    transaction.commit().await?;
    Ok(Json(OneShown {
        ticket: one(&db, id).await?,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct TicketReply {
    /// What the customer receives, 1 to 1000 letters.
    #[serde(deserialize_with = "extract::trimmed")]
    message: String,
    /// sms, or email when the customer gave an address
    channel: String,
    /// Also mark the message resolved.
    #[serde(default)]
    resolve: bool,
    /// Made by the screen for one press of Send.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = SupportReplied)]
struct Replied {
    /// False when this key had already been used: nothing new was saved or queued.
    created: bool,
    ticket: Shown,
}

#[utoipa::path(
    post,
    operation_id = "support_reply",
    path = "/admin/support-tickets/{id}/reply",
    params(("id" = Uuid, Path)),
    request_body = TicketReply,
    responses((status = 200, body = Replied), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Saves the reply and queues it for sending, in one transaction with History and, if asked, resolving.
pub async fn reply(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
    Body(reply): Body<TicketReply>,
) -> Result<impl IntoResponse, ApiError> {
    if let Some(problem) = support::reply_problem(&reply.message) {
        return Err(ApiError::invalid(problem));
    }
    let channel = Channel::parse(&reply.channel)
        .ok_or_else(|| ApiError::invalid("Invalid request: channel is sms or email"))?;

    let mut transaction = db.begin().await?;
    let ticket = db::support::lock(&mut transaction, id)
        .await?
        .ok_or_else(not_found)?;
    if channel == Channel::Email && ticket.email.is_none() {
        return Err(ApiError::invalid("This customer gave no e-mail address"));
    }
    let made = db::support::insert_reply(
        &mut transaction,
        reply.key,
        id,
        channel.as_str(),
        &reply.message,
        by.staff.id,
    )
    .await?;
    let Some(reply_id) = made else {
        transaction.rollback().await?;
        let earlier = db::support::reply_ticket(&db, reply.key)
            .await?
            .ok_or_else(|| ApiError::internal(&"a reply key clashed with nothing"))?;
        return Ok(Json(Replied {
            created: false,
            ticket: one(&db, earlier).await?,
        }));
    };
    // delivered by the outbox worker once an SMS or e-mail provider is connected
    db::support::queue(
        &mut transaction,
        "support_reply",
        json!({ "reply_id": reply_id, "ticket_id": id, "channel": channel.as_str() }),
    )
    .await?;
    let mut detail = format!(
        "By {}: {}",
        match channel {
            Channel::Sms => "SMS",
            Channel::Email => "e-mail",
        },
        reply.message
    );
    if reply.resolve && ticket.status != "resolved" {
        db::support::set(&mut transaction, id, true, ticket.staff_note.as_deref()).await?;
        detail.insert_str(0, "Resolved · ");
    }
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::TicketReply,
        &title(&ticket),
        Some(&detail),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(Replied {
        created: true,
        ticket: one(&db, id).await?,
    }))
}
