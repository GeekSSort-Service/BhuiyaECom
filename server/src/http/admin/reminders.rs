//! Reminders (CRM) (spec/08 §2.9, spec/06 3.6 and rule M), the owner's: who is about to run out of a product they had
//! delivered, reminding them (SMS through the outbox, WhatsApp, a call), notes, follow-ups, stopping reminders, how long
//! products last, and the settings of the daily automatic SMS.

use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;
use validator::Validate;

use crate::db;
use crate::db::crm::{Contact, Line, NewContact};
use crate::domain::activity::Kind;
use crate::domain::crm::{self, How, Said, Settings as CrmSettings, Tab};
use crate::domain::messages::{self, Look, Values, short_title};
use crate::domain::phone::Phone;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;
use crate::jobs::send::Messaging;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderContacted)]
struct Contacted {
    /// sms, whatsapp or call
    how: String,
    at: DateTime<Utc>,
    /// Who; `null`: the automatic reminder.
    by: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderLine)]
struct LineShown {
    phone: String,
    name: String,
    product_id: Uuid,
    order_id: Uuid,
    /// The order number.
    number: i64,
    /// The Dhaka day it was delivered.
    bought_on: NaiveDate,
    quantity: i64,
    /// Negative: it ran out that many days ago.
    days_left: i64,
    /// Delivered orders with this product.
    times: i64,
    title: String,
    thumbnail: Option<String>,
    contacted: Option<Contacted>,
    stopped: bool,
    /// Agreed to SMS and not stopped.
    can_sms: bool,
    /// The reminder SMS as it would go (also for WhatsApp).
    message: String,
}

fn contacted(c: &Contact) -> Contacted {
    Contacted {
        how: c.how.clone(),
        at: c.created_at,
        by: c.by.clone(),
    }
}

/// The refill SMS for a line, in the shop's wording.
struct Wording {
    subject: String,
    body: String,
    look: Look,
}

impl Wording {
    async fn load(db: &PgPool) -> Result<Wording, ApiError> {
        let template = messages::template("sms.refill")
            .ok_or_else(|| ApiError::internal(&"the refill wording is missing"))?;
        let wording = db::messages::wording(db, template).await?;
        let mut connection = db.acquire().await?;
        Ok(Wording {
            subject: wording.subject,
            body: wording.body,
            // a text message: no logo, so no address is needed
            look: db::messages::look(&mut connection, "").await?,
        })
    }

    fn text(&self, messaging: &Messaging, line: &Line) -> String {
        let Some(template) = messages::template("sms.refill") else {
            return String::new();
        };
        let mut values = Values::default();
        values
            .text("shop_name", self.look.shop_name.clone())
            .text("shop_phone", self.look.shop_phone.clone())
            .text("customer_name", line.bought.name.clone())
            .text("product", short_title(&line.bought.title))
            .text(
                "link",
                crate::jobs::product_link(messaging, &line.bought.handle, &self.look),
            );
        messages::render(template, &self.subject, &self.body, &values, &self.look)
            .or_else(|_| {
                messages::render(
                    template,
                    template.subject,
                    template.body,
                    &values,
                    &self.look,
                )
            })
            .map(|r| r.text)
            .unwrap_or_default()
    }
}

fn line_shown(line: &Line, text: String) -> LineShown {
    let b = &line.bought;
    LineShown {
        phone: b.phone.clone(),
        name: b.name.clone(),
        product_id: b.product_id,
        order_id: b.order_id,
        number: b.number,
        bought_on: b.bought_on,
        quantity: b.quantity,
        days_left: line.days_left,
        times: b.times,
        title: b.title.clone(),
        thumbnail: b.thumbnail.clone(),
        contacted: line.contacted.as_ref().map(contacted),
        stopped: line.stopped,
        can_sms: line.can_sms,
        message: text,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderLastContact)]
struct LastContact {
    how: String,
    at: DateTime<Utc>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderCustomer)]
struct CustomerShown {
    phone: String,
    name: String,
    /// Website orders that count as sales and counter sales with this phone.
    orders: i64,
    /// Of them: website orders, and counter sales.
    web_orders: i64,
    counter_sales: i64,
    pieces: i64,
    spent_paisa: i64,
    first_at: DateTime<Utc>,
    last_at: DateTime<Utc>,
    /// stopped, due (call today), planned, quiet or active
    status: &'static str,
    stopped: bool,
    last_contact: Option<LastContact>,
    /// The open follow-up's day.
    follow_up: Option<NaiveDate>,
}

fn customer_shown(c: db::crm::Customer, log: &[Contact], today: NaiveDate) -> CustomerShown {
    let said: Vec<Said> = log.iter().filter_map(Contact::said).collect();
    let stopped = crm::stopped(&said);
    let follow_up = crm::open_follow_up(&said);
    let last = log
        .iter()
        .rev()
        .find(|c| How::parse(&c.how).is_some_and(How::reminds));
    let last_day = last.map(|c| c.day);
    CustomerShown {
        status: crm::status(stopped, follow_up, last_day, today).as_str(),
        phone: c.phone,
        name: c.name,
        orders: c.orders,
        web_orders: c.web_orders,
        counter_sales: c.counter_sales,
        pieces: c.pieces,
        spent_paisa: c.spent_paisa,
        first_at: c.first_at,
        last_at: c.last_at,
        stopped,
        last_contact: last.map(|c| LastContact {
            how: c.how.clone(),
            at: c.created_at,
        }),
        follow_up,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderCounts)]
struct Counts {
    now: i64,
    reminded: i64,
    later: i64,
    customers: i64,
    /// Follow-ups due today or earlier.
    due: i64,
    /// Products sold that have no "lasts about" yet.
    missing: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderSettings)]
struct SettingsShown {
    auto: bool,
    days_before: i32,
    counter_sms: bool,
}

impl From<CrmSettings> for SettingsShown {
    fn from(s: CrmSettings) -> Self {
        SettingsShown {
            auto: s.auto,
            days_before: s.days_before,
            counter_sms: s.counter_sms,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderCameBack)]
struct CameBack {
    /// Customers reminded in the last 90 days.
    reminded: i64,
    /// Of them, bought the product again within 30 days.
    returned: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderSms)]
struct SmsState {
    connected: bool,
    /// What to add on the server.
    needs: &'static str,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = RemindersRead)]
struct Read {
    /// now, reminded, later or customers
    tab: &'static str,
    /// The now, reminded and later tabs.
    lines: Vec<LineShown>,
    /// The customers tab.
    customers: Vec<CustomerShown>,
    /// In this tab, after the search.
    count: i64,
    offset: u32,
    limit: u32,
    counts: Counts,
    settings: SettingsShown,
    came_back: CameBack,
    sms: SmsState,
}

fn len(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

fn page<T>(rows: Vec<T>, offset: u32, limit: u32) -> Vec<T> {
    rows.into_iter()
        .skip(usize::try_from(offset).unwrap_or(usize::MAX))
        .take(usize::try_from(limit).unwrap_or(usize::MAX))
        .collect()
}

#[utoipa::path(
    get,
    operation_id = "reminders_read",
    path = "/admin/reminders",
    params(
        ("tab" = Option<String>, Query, description = "now (the default), reminded, later or customers"),
        ("q" = Option<String>, Query, description = "part of the phone, name or product"),
        ("where" = Option<String>, Query, description = "customers tab: repeat, due or quiet"),
        ("bought" = Option<String>, Query, description = "customers tab: website (bought on the website) or counter (bought at the counter)"),
        ("sort" = Option<String>, Query, description = "customers tab: spent or orders; else newest buyer first"),
        ("limit" = Option<u32>, Query),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn read(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(50, 200)?;
    let tab = match params.one("tab").unwrap_or("now") {
        "reminded" => "reminded",
        "later" => "later",
        "customers" => "customers",
        _ => "now",
    };
    let q = params
        .one("q")
        .map(|q| q.trim().to_lowercase())
        .filter(|q| !q.is_empty());
    let crm_settings = db::crm::settings(&db).await?;
    let (today, _) = db::crm::dhaka_now(&db).await?;
    let mut connection = db.acquire().await?;
    let lines = db::crm::lines(&mut connection, None, &crm_settings, today).await?;
    let customers = db::crm::customers(&mut connection, None).await?;
    let mut contacts = db::crm::contacts(&mut connection, None).await?;
    drop(connection);

    let in_tab = |t: Tab| lines.iter().filter(move |l| l.tab == Some(t));
    let customer_rows: Vec<CustomerShown> = customers
        .into_iter()
        .map(|c| {
            let log = contacts.remove(&c.phone).unwrap_or_default();
            customer_shown(c, &log, today)
        })
        .collect();
    let due = len(customer_rows.iter().filter(|c| c.status == "due").count());
    let (_, missing, _) = db::crm::lasts(&db, None).await?;
    let counts = Counts {
        now: len(in_tab(Tab::Now).count()),
        reminded: len(in_tab(Tab::Reminded).count()),
        later: len(in_tab(Tab::Later).count()),
        customers: len(customer_rows.len()),
        due,
        missing,
    };
    let matches = |text: &str| {
        q.as_ref()
            .is_none_or(|q| text.to_lowercase().contains(q.as_str()))
    };

    let (shown_lines, shown_customers, count) = if tab == "customers" {
        let mut rows: Vec<CustomerShown> = customer_rows
            .into_iter()
            .filter(|c| matches(&c.phone) || matches(&c.name))
            .filter(|c| match params.one("where") {
                Some("repeat") => c.orders > 1,
                Some("due") => c.status == "due",
                Some("quiet") => c.status == "quiet",
                _ => true,
            })
            .filter(|c| match params.one("bought") {
                Some("website") => c.web_orders > 0,
                Some("counter") => c.counter_sales > 0,
                _ => true,
            })
            .collect();
        match params.one("sort") {
            Some("spent") => rows.sort_by_key(|c| std::cmp::Reverse(c.spent_paisa)),
            Some("orders") => rows.sort_by_key(|c| std::cmp::Reverse(c.orders)),
            _ => {}
        }
        let count = len(rows.len());
        (Vec::new(), page(rows, offset, limit), count)
    } else {
        let wanted = match tab {
            "reminded" => Tab::Reminded,
            "later" => Tab::Later,
            _ => Tab::Now,
        };
        let mut rows: Vec<&Line> = in_tab(wanted)
            .filter(|l| {
                matches(&l.bought.phone) || matches(&l.bought.name) || matches(&l.bought.title)
            })
            .collect();
        if wanted == Tab::Reminded {
            // newest reminder first
            rows.sort_by(|a, b| {
                let at = |l: &Line| l.contacted.as_ref().map(|c| c.created_at);
                at(b).cmp(&at(a))
            });
        }
        let count = len(rows.len());
        let wording = Wording::load(&db).await?;
        let shown = page(rows, offset, limit)
            .into_iter()
            .map(|l| line_shown(l, wording.text(&settings.messaging, l)))
            .collect();
        (shown, Vec::new(), count)
    };
    let (reminded, returned) = db::crm::came_back(&db).await?;
    let sms = settings.messaging.sms_connection();
    Ok(Json(Read {
        tab,
        lines: shown_lines,
        customers: shown_customers,
        count,
        offset,
        limit,
        counts,
        settings: crm_settings.into(),
        came_back: CameBack { reminded, returned },
        sms: SmsState {
            connected: sms.connected,
            needs: sms.needs,
        },
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct ContactBody {
    /// A new one for each press of a button.
    key: Uuid,
    #[serde(deserialize_with = "extract::trimmed")]
    phone: String,
    /// sms, whatsapp, call, note, stop, resume or followup
    how: String,
    /// sms, whatsapp and call: the line reminded about.
    #[serde(default)]
    product_id: Option<Uuid>,
    #[serde(default)]
    order_id: Option<Uuid>,
    /// note: up to 500 letters.
    #[serde(default, deserialize_with = "extract::trimmed_if_sent")]
    note: Option<String>,
    /// followup: the Dhaka day, `YYYY-MM-DD`; `null` clears the follow-up.
    #[serde(default)]
    due_on: Option<NaiveDate>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderContactDone)]
struct ContactDone {
    /// `false`: this press was already counted.
    created: bool,
    /// What happened, for the screen.
    said: String,
}

#[utoipa::path(
    post,
    operation_id = "reminders_contact",
    path = "/admin/reminders",
    request_body = ContactBody,
    responses((status = 200, body = ContactDone), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Records what was done about a customer. "sms" queues the reminder SMS in the same transaction.
pub async fn contact(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(body): Body<ContactBody>,
) -> Result<impl IntoResponse, ApiError> {
    let phone = Phone::parse(&body.phone)
        .map_err(|_| ApiError::invalid("That mobile number is not valid (like 7000 0000)"))?;
    let phone = phone.as_str();
    let how =
        How::parse(&body.how).ok_or_else(|| ApiError::invalid("Invalid request: unknown how"))?;
    let note = body.note.filter(|n| !n.is_empty());
    if note.as_ref().is_some_and(|n| n.chars().count() > 500) {
        return Err(ApiError::invalid("A note is 500 letters at most"));
    }
    if how == How::Note && note.is_none() {
        return Err(ApiError::invalid("Write the note first"));
    }
    if db::crm::key_used(&db, body.key).await? {
        return Ok(Json(ContactDone {
            created: false,
            said: how.said(body.due_on),
        }));
    }
    let crm_settings = db::crm::settings(&db).await?;
    let (today, _) = db::crm::dhaka_now(&db).await?;

    let mut transaction = db.begin().await?;
    db::crm::hold_customer(&mut transaction, phone).await?;
    let mut detail = note.clone();
    let (product_id, order_id) = if how.reminds() {
        let lines = db::crm::lines(&mut transaction, Some(phone), &crm_settings, today).await?;
        let line = lines
            .iter()
            .find(|l| {
                Some(l.bought.product_id) == body.product_id
                    && Some(l.bought.order_id) == body.order_id
            })
            .ok_or_else(|| {
                ApiError::not_found(
                    "This customer has bought again or the list has changed. Refresh the page.",
                )
            })?;
        if how == How::Sms {
            if !settings.messaging.sms_connection().connected {
                return Err(ApiError::invalid(
                    "SMS is not connected: add SMS_API_KEY on the server",
                ));
            }
            if line.stopped {
                return Err(ApiError::invalid("This customer asked not to be reminded"));
            }
            if !line.can_sms {
                return Err(ApiError::invalid(
                    "This customer did not agree to SMS. Call or use WhatsApp instead.",
                ));
            }
            if line.contacted.as_ref().is_some_and(|c| c.how == "sms") {
                return Err(ApiError::duplicate(
                    "This customer already had a reminder SMS about this",
                ));
            }
        }
        detail = Some(line.bought.title.clone());
        (body.product_id, body.order_id)
    } else {
        (None, None)
    };
    let due_on = if how == How::Followup {
        body.due_on
    } else {
        None
    };
    let made = db::crm::add_contact(
        &mut transaction,
        &NewContact {
            key: Some(body.key),
            phone,
            how,
            product_id,
            order_id,
            note: if how == How::Note {
                note.as_deref()
            } else {
                None
            },
            due_on,
            by: Some(by.staff.id),
        },
    )
    .await?;
    if !made {
        // the same press, at the same moment
        transaction.rollback().await?;
        return Ok(Json(ContactDone {
            created: false,
            said: how.said(due_on),
        }));
    }
    if how == How::Sms {
        db::messages::queue(
            &mut transaction,
            "crm_reminder",
            json!({ "phone": phone, "product_id": product_id, "order_id": order_id }),
            Some(body.key),
        )
        .await?;
    }
    let kind = match how {
        How::Sms => Kind::CrmSms,
        How::Whatsapp => Kind::CrmWhatsapp,
        How::Call => Kind::CrmCall,
        How::Note => Kind::CrmNote,
        How::Stop => Kind::CrmStop,
        How::Resume => Kind::CrmResume,
        How::Followup => Kind::CrmFollowup,
    };
    let said = how.said(due_on);
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        kind,
        &format!("{said}: {phone}"),
        detail.as_deref(),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(ContactDone {
        created: true,
        said,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderOrder)]
struct RecentOrder {
    id: Uuid,
    number: i64,
    created_at: DateTime<Utc>,
    total_paisa: i64,
    status: String,
    pieces: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderLogRow)]
struct LogRow {
    id: Uuid,
    how: String,
    note: Option<String>,
    due_on: Option<NaiveDate>,
    /// `null`: automatic.
    by: Option<String>,
    created_at: DateTime<Utc>,
    product: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderCard)]
struct Card {
    customer: CustomerShown,
    /// What they have and when it runs out.
    shelf: Vec<LineShown>,
    /// The 10 newest orders.
    recent: Vec<RecentOrder>,
    /// The 50 newest things said, newest first.
    log: Vec<LogRow>,
}

#[utoipa::path(
    get,
    operation_id = "reminders_customer",
    path = "/admin/reminders/customer",
    params(("phone" = String, Query)),
    responses((status = 200, body = Card), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// One customer's card.
pub async fn customer(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let phone = Phone::parse(params.one("phone").unwrap_or_default())
        .map_err(|_| ApiError::invalid("That mobile number is not valid (like 7000 0000)"))?;
    let phone = phone.as_str();
    let crm_settings = db::crm::settings(&db).await?;
    let (today, _) = db::crm::dhaka_now(&db).await?;
    let mut connection = db.acquire().await?;
    let found = db::crm::customers(&mut connection, Some(phone)).await?;
    let Some(found) = found.into_iter().next() else {
        return Err(ApiError::not_found("No order has that number"));
    };
    let mut contacts = db::crm::contacts(&mut connection, Some(phone)).await?;
    let log = contacts.remove(phone).unwrap_or_default();
    let lines = db::crm::lines(&mut connection, Some(phone), &crm_settings, today).await?;
    drop(connection);
    let wording = Wording::load(&db).await?;
    let recent = db::crm::recent_orders(&db, phone).await?;
    Ok(Json(Card {
        customer: customer_shown(found, &log, today),
        shelf: lines
            .iter()
            .map(|l| line_shown(l, wording.text(&settings.messaging, l)))
            .collect(),
        recent: recent
            .into_iter()
            .map(
                |(id, number, created_at, total_paisa, status, pieces)| RecentOrder {
                    id,
                    number,
                    created_at,
                    total_paisa,
                    status,
                    pieces,
                },
            )
            .collect(),
        log: log
            .into_iter()
            .rev()
            .take(50)
            .map(|c| LogRow {
                id: c.id,
                how: c.how,
                note: c.note,
                due_on: c.due_on,
                by: c.by,
                created_at: c.created_at,
                product: c.product,
            })
            .collect(),
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct SettingsChange {
    /// Send the SMS by itself every day at 11:00 (Dhaka).
    auto: bool,
    /// 0 to 30.
    days_before: i32,
    /// Also text customers who bought at the counter.
    counter_sms: bool,
}

#[utoipa::path(
    post,
    operation_id = "reminders_settings",
    path = "/admin/reminders/settings",
    request_body = SettingsChange,
    responses((status = 200, body = SettingsShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn change_settings(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<SettingsChange>,
) -> Result<impl IntoResponse, ApiError> {
    if !(0_i32..=crm::MOST_DAYS_BEFORE).contains(&change.days_before) {
        return Err(ApiError::invalid("Remind 0 to 30 days before"));
    }
    let wanted = CrmSettings {
        auto: change.auto,
        days_before: change.days_before,
        counter_sms: change.counter_sms,
    };
    db::crm::save_settings(&db, &wanted, by.staff.id).await?;
    Ok(Json(SettingsShown::from(wanted)))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderLastsItem)]
struct LastsShown {
    id: Uuid,
    title: String,
    thumbnail: Option<String>,
    /// Pieces sold (orders that count as sales).
    sold: i64,
    /// Days one piece lasts; `null`: not set.
    days: Option<i32>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderLasts)]
struct LastsList {
    items: Vec<LastsShown>,
    /// Sold products with no value yet.
    missing: i64,
    /// Products with a value.
    filled: i64,
}

#[utoipa::path(
    get,
    operation_id = "reminders_lasts",
    path = "/admin/reminders/lasts",
    params(("q" = Option<String>, Query, description = "part of the title; without it, only products not set yet")),
    responses((status = 200, body = LastsList), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// How long products last, best sellers first.
pub async fn lasts(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let q = params.one("q").map(str::trim).filter(|q| !q.is_empty());
    let (items, missing, filled) = db::crm::lasts(&db, q).await?;
    Ok(Json(LastsList {
        items: items
            .into_iter()
            .map(|l| LastsShown {
                id: l.id,
                title: l.title,
                thumbnail: l.thumbnail,
                sold: l.sold,
                days: l.days,
            })
            .collect(),
        missing,
        filled,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct LastsChange {
    product_id: Uuid,
    /// 1 to 730; `null` clears it.
    #[serde(default)]
    days: Option<i32>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = ReminderLastsSaved)]
struct LastsSaved {
    title: String,
    before: Option<i32>,
    days: Option<i32>,
}

#[utoipa::path(
    post,
    operation_id = "reminders_set_lasts",
    path = "/admin/reminders/lasts",
    request_body = LastsChange,
    responses((status = 200, body = LastsSaved), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn set_lasts(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<LastsChange>,
) -> Result<impl IntoResponse, ApiError> {
    if change.days.is_some_and(|d| !(1_i32..=730_i32).contains(&d)) {
        return Err(ApiError::invalid("One piece lasts 1 to 730 days"));
    }
    let (title, before) = db::crm::set_lasts(&db, change.product_id, change.days, by.staff.id)
        .await?
        .ok_or_else(|| ApiError::not_found("Product not found"))?;
    Ok(Json(LastsSaved {
        title,
        before,
        days: change.days,
    }))
}
