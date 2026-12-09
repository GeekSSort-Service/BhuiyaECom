//! The E-mails page (spec/08 §2.12, spec/02 E20), the owner's: what the shop sends by SMS and e-mail, the wording of
//! each (editable, with placeholders, a preview and a test to oneself), whether each channel is connected, and the
//! send log with "try again".

use std::sync::Arc;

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
use crate::domain::activity::Kind;
use crate::domain::email::{self, ButtonKind, Extras, Part, Style};
use crate::domain::messages::{
    self, Channel, Look, TEMPLATES, Template, Values, WordingError, is_real_email, sms_size,
};
use crate::domain::phone::Phone;
use crate::domain::shop_details::FIELDS;
use crate::http::Settings;
use crate::http::admin::uploads;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::{self, Body};
use crate::http::store::Params;
use crate::jobs::send::Connection;

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageChannel)]
struct Shown {
    /// sms, email, telegram or meta (the Purchase event of each website order)
    channel: &'static str,
    /// `false`: nothing is sent; the screen says "Not connected: add <needs> on the server".
    connected: bool,
    /// bulksmsbd, alpha, resend, telegram, or placeholder
    via: &'static str,
    needs: &'static str,
}

fn shown_channel(channel: Channel, c: Connection) -> Shown {
    Shown {
        channel: channel.as_str(),
        connected: c.connected,
        via: c.via,
        needs: c.needs,
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessagePlaceholder)]
struct PlaceholderShown {
    /// Written `{name}`.
    name: &'static str,
    about: &'static str,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessagePreview)]
struct Preview {
    subject: String,
    /// E-mail only: the whole page.
    html: Option<String>,
    /// The SMS, or the e-mail's plain-text alternative.
    text: String,
    /// SMS: letters and the parts the gateway charges for.
    letters: u32,
    parts: u32,
    /// Bangla in it: 70 letters a part.
    unicode: bool,
    /// The shop's newest order, whose customer and items fill the preview; empty: made-up values (no order yet).
    order_number: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageTemplate)]
struct TemplateShown {
    /// `email.order_placed`
    key: &'static str,
    /// sms or email
    channel: &'static str,
    label: &'static str,
    /// When it goes out.
    when: &'static str,
    subject: String,
    body: String,
    enabled: bool,
    /// `false`: sent only when someone asks (an answer, a reminder), so always on.
    can_switch_off: bool,
    /// The owner's own wording.
    changed: bool,
    standard_subject: &'static str,
    standard_body: &'static str,
    /// E-mail only: the big line above the words.
    heading: String,
    /// none, facebook, whatsapp, call or link
    button: &'static str,
    /// Empty: the usual words.
    button_label: String,
    /// For `link`.
    button_url: String,
    placeholders: Vec<PlaceholderShown>,
    /// With made-up values.
    preview: Preview,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageCounts)]
struct Counts {
    waiting: i64,
    sent: i64,
    not_connected: i64,
    failed: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessagesRead)]
struct Read {
    channels: Vec<Shown>,
    /// The look of every e-mail.
    design: DesignShown,
    templates: Vec<TemplateShown>,
    counts: Counts,
}

fn known(key: &str) -> Result<&'static Template, ApiError> {
    messages::template(key).ok_or_else(|| ApiError::not_found("There is no such message"))
}

fn refused(error: WordingError) -> ApiError {
    ApiError::invalid(error.to_string())
}

/// What previews are filled with: the newest order's customer, items and total over the made-up values (which still
/// fill what an order does not have, such as a product to remind about), or the made-up values alone.
async fn filled(db: &PgPool, look: &Look) -> Result<Filled, ApiError> {
    let mut values = Values::sample(&look.shop_name, &look.shop_phone);
    let mut connection = db.acquire().await?;
    let Some(order) = db::messages::latest_order(&mut connection).await? else {
        return Ok(Filled {
            values,
            order: None,
        });
    };
    let Some(facts) = db::messages::order_facts(&mut connection, order).await? else {
        return Ok(Filled {
            values,
            order: None,
        });
    };
    let lines = db::messages::order_lines(&mut connection, order).await?;
    db::messages::fill_order(&mut values, &facts, &lines, None, None);
    Ok(Filled {
        values,
        order: Some(facts.number),
    })
}

struct Filled {
    values: Values,
    order: Option<i64>,
}

fn preview(
    template: &Template,
    subject: &str,
    body: &str,
    extras: &Extras,
    look: &Look,
    filled: &Filled,
) -> Result<Preview, ApiError> {
    let values = &filled.values;
    let done =
        messages::render_with(template, subject, body, extras, values, look).map_err(refused)?;
    let size = sms_size(&done.text);
    Ok(Preview {
        subject: done.subject,
        html: done.html,
        text: done.text,
        letters: size.letters,
        parts: size.parts,
        unicode: size.unicode,
        order_number: filled.order,
    })
}

async fn template_shown(
    db: &PgPool,
    template: &'static Template,
    look: &Look,
    filled: &Filled,
) -> Result<TemplateShown, ApiError> {
    let wording = db::messages::wording(db, template).await?;
    // a stored wording that no longer fits shows the standard one in the preview
    let shown = preview(
        template,
        &wording.subject,
        &wording.body,
        &wording.extras,
        look,
        filled,
    )
    .or_else(|_| {
        preview(
            template,
            template.subject,
            template.body,
            &Extras::default(),
            look,
            filled,
        )
    })?;
    Ok(TemplateShown {
        key: template.key,
        channel: template.channel.as_str(),
        label: template.label,
        when: template.when,
        subject: wording.subject,
        body: wording.body,
        enabled: wording.enabled,
        can_switch_off: !messages::always_on(template.key),
        changed: wording.changed,
        standard_subject: template.subject,
        standard_body: template.body,
        heading: wording.extras.heading,
        button: wording.extras.button.as_str(),
        button_label: wording.extras.label,
        button_url: wording.extras.url,
        placeholders: template
            .names
            .iter()
            .filter_map(|name| messages::placeholder(name))
            .map(|p| PlaceholderShown {
                name: p.name,
                about: p.about,
            })
            .collect(),
        preview: shown,
    })
}

async fn look(db: &PgPool, settings: &Settings) -> Result<Look, ApiError> {
    let mut connection = db.acquire().await?;
    Ok(db::messages::look(&mut connection, &settings.public_url).await?)
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageDesign)]
struct DesignShown {
    /// band, plain or soft
    style: &'static str,
    /// `#rrggbb`
    colour: String,
    /// The uploaded picture's path, and where a browser finds it.
    logo: Option<String>,
    logo_url: Option<String>,
    /// The shop details the footer shows: phone, address, whatsapp, facebook, instagram, youtube, tiktok.
    footer: Vec<&'static str>,
    /// The owner's own line at the bottom.
    note: String,
    /// The details that are filled in Shop settings: only these can show, or be a button.
    filled: Vec<&'static str>,
}

async fn design_shown(db: &PgPool, settings: &Settings) -> Result<DesignShown, ApiError> {
    let mut connection = db.acquire().await?;
    let chosen = db::messages::design(&mut connection).await?;
    let (_, contacts) = db::messages::contacts(&mut connection).await?;
    Ok(DesignShown {
        style: chosen.style.as_str(),
        colour: chosen.colour,
        logo_url: chosen
            .logo
            .as_ref()
            .map(|path| format!("{}{path}", settings.public_url)),
        logo: chosen.logo,
        footer: chosen.footer.iter().map(|p| p.as_str()).collect(),
        note: chosen.note,
        filled: Part::ALL
            .into_iter()
            .filter(|part| !contacts.of(*part).is_empty())
            .map(Part::as_str)
            .collect(),
    })
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct DesignChange {
    style: String,
    #[serde(deserialize_with = "extract::trimmed")]
    colour: String,
    /// A picture uploaded to this shop (JPG or PNG); left out: the shop's name is written instead.
    #[serde(default)]
    logo: Option<String>,
    footer: Vec<String>,
    #[serde(default, deserialize_with = "extract::trimmed")]
    note: String,
}

fn checked_design(change: &DesignChange) -> Result<db::messages::Chosen, ApiError> {
    let style = Style::parse(&change.style)
        .ok_or_else(|| ApiError::invalid("Choose a style: band, plain or soft").at("style"))?;
    let colour = change.colour.to_lowercase();
    if !messages::is_colour(&colour) {
        return Err(ApiError::invalid("A colour is written #rrggbb, like #0f766e").at("colour"));
    }
    let logo = change.logo.clone().filter(|path| !path.is_empty());
    if let Some(path) = &logo {
        if !uploads::is_uploaded_path(path) {
            return Err(ApiError::invalid("Upload the logo here first").at("logo"));
        }
        // some mail apps cannot show WebP
        if path.ends_with(".webp") {
            return Err(ApiError::invalid("The logo must be a JPG or PNG picture").at("logo"));
        }
    }
    let mut footer = Vec::new();
    for word in &change.footer {
        let part = Part::parse(word)
            .ok_or_else(|| ApiError::invalid("That cannot go in the footer").at("footer"))?;
        if !footer.contains(&part) {
            footer.push(part);
        }
    }
    if change.note.chars().count() > 200 {
        return Err(ApiError::invalid("The line is too long (200 letters at most)").at("note"));
    }
    Ok(db::messages::Chosen {
        style,
        colour,
        logo,
        footer,
        note: change.note.clone(),
    })
}

#[utoipa::path(
    post,
    operation_id = "messages_design",
    path = "/admin/messages/design",
    request_body = DesignChange,
    responses((status = 200, body = DesignShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The look of every e-mail: style, colour, logo and footer.
pub async fn design(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<DesignChange>,
) -> Result<impl IntoResponse, ApiError> {
    let new = checked_design(&change)?;
    db::messages::save_design(&db, &new, by.staff.id).await?;
    Ok(Json(design_shown(&db, &settings).await?))
}

/// An e-mail's heading and button, as typed.
#[derive(Default)]
struct TypedExtras<'a> {
    heading: &'a str,
    button: &'a str,
    label: &'a str,
    url: &'a str,
}

/// Checked and tidied. An SMS has none.
fn extras(template: &Template, typed: &TypedExtras<'_>) -> Result<Extras, ApiError> {
    if template.channel != Channel::Email {
        return Ok(Extras::default());
    }
    let heading = messages::one_line(typed.heading);
    if heading.chars().count() > 200 {
        return Err(
            ApiError::invalid("The heading is too long (200 letters at most)").at("heading"),
        );
    }
    messages::check_names(template, &heading).map_err(|e| refused(e).at("heading"))?;
    let button = if typed.button.is_empty() {
        ButtonKind::None
    } else {
        ButtonKind::parse(typed.button)
            .ok_or_else(|| ApiError::invalid("Choose what the button does").at("button"))?
    };
    if button == ButtonKind::None {
        return Ok(Extras {
            heading,
            ..Extras::default()
        });
    }
    let label = messages::one_line(typed.label);
    if label.chars().count() > 60 {
        return Err(
            ApiError::invalid("The button's words are too long (60 at most)").at("button_label"),
        );
    }
    let url = if button == ButtonKind::Link {
        let url = typed.url.trim();
        if !email::is_web_address(url) || url.chars().count() > 300 {
            return Err(
                ApiError::invalid("Type a web address, like https://yourshop.com").at("button_url"),
            );
        }
        url.to_owned()
    } else {
        String::new()
    };
    Ok(Extras {
        heading,
        button,
        label,
        url,
    })
}

/// A button must have somewhere to go when it is chosen.
async fn goes_somewhere(db: &PgPool, extras: &Extras) -> Result<(), ApiError> {
    if extras.button == ButtonKind::None {
        return Ok(());
    }
    let mut connection = db.acquire().await?;
    let (_, contacts) = db::messages::contacts(&mut connection).await?;
    if email::href(extras.button, &extras.url, &contacts).is_none() {
        return Err(ApiError::invalid(
            "Add it in Settings → Shop details first, so the button has somewhere to go",
        )
        .at("button"));
    }
    Ok(())
}

#[utoipa::path(
    get,
    operation_id = "messages_read",
    path = "/admin/messages",
    responses((status = 200, body = Read), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Everything the shop sends, whether each channel is connected, and how many messages are in each state.
pub async fn read(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
) -> Result<impl IntoResponse, ApiError> {
    let look = look(&db, &settings).await?;
    let filled = filled(&db, &look).await?;
    let mut templates = Vec::new();
    for template in &TEMPLATES {
        templates.push(template_shown(&db, template, &look, &filled).await?);
    }
    let (waiting, sent, not_connected, failed) = db::messages::counts(&db).await?;
    let m = &settings.messaging;
    Ok(Json(Read {
        channels: vec![
            shown_channel(Channel::Sms, m.sms_connection()),
            shown_channel(Channel::Email, m.email_connection()),
            shown_channel(Channel::Telegram, m.telegram_connection()),
            shown_channel(Channel::Meta, m.meta_connection()),
        ],
        design: design_shown(&db, &settings).await?,
        templates,
        counts: Counts {
            waiting,
            sent,
            not_connected,
            failed,
        },
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct PreviewAsk {
    key: String,
    #[serde(default, deserialize_with = "extract::trimmed")]
    subject: String,
    body: String,
    #[serde(default)]
    heading: String,
    #[serde(default)]
    button: String,
    #[serde(default)]
    button_label: String,
    #[serde(default)]
    button_url: String,
    /// A design still being chosen; left out: the saved one.
    #[serde(default)]
    design: Option<DesignChange>,
}

#[utoipa::path(
    post,
    operation_id = "messages_preview",
    path = "/admin/messages/preview",
    request_body = PreviewAsk,
    responses((status = 200, body = Preview), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// A wording being typed, filled with the newest order (made-up values when there is none). Nothing is saved.
pub async fn preview_one(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Body(ask): Body<PreviewAsk>,
) -> Result<impl IntoResponse, ApiError> {
    let template = known(&ask.key)?;
    let extras = extras(
        template,
        &TypedExtras {
            heading: &ask.heading,
            button: &ask.button,
            label: &ask.button_label,
            url: &ask.button_url,
        },
    )?;
    let look = match &ask.design {
        Some(draft) => {
            let draft = checked_design(draft)?;
            let mut connection = db.acquire().await?;
            db::messages::look_of(&mut connection, draft, &settings.public_url).await?
        }
        None => look(&db, &settings).await?,
    };
    let filled = filled(&db, &look).await?;
    Ok(Json(preview(
        template,
        &subject_for(template, &ask.subject),
        ask.body.trim(),
        &extras,
        &look,
        &filled,
    )?))
}

/// An SMS has no subject.
fn subject_for(template: &Template, typed: &str) -> String {
    if template.channel == Channel::Email {
        messages::one_line(typed)
    } else {
        String::new()
    }
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct WordingChange {
    #[serde(default, deserialize_with = "extract::trimmed")]
    subject: String,
    body: String,
    /// Off: this message is not sent at all.
    enabled: bool,
    #[serde(default)]
    heading: String,
    /// none, facebook, whatsapp, call or link
    #[serde(default)]
    button: String,
    #[serde(default)]
    button_label: String,
    #[serde(default)]
    button_url: String,
}

#[utoipa::path(
    post,
    operation_id = "messages_wording",
    path = "/admin/messages/templates/{key}",
    params(("key" = String, Path, description = "`email.order_placed`")),
    request_body = WordingChange,
    responses((status = 200, body = TemplateShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Saves the owner's wording. A placeholder this message cannot fill is refused, naming the ones it can.
pub async fn change(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(key): Path<String>,
    Body(change): Body<WordingChange>,
) -> Result<impl IntoResponse, ApiError> {
    let template = known(&key)?;
    let subject = subject_for(template, &change.subject);
    let body = change.body.trim().replace("\r\n", "\n");
    messages::check(template, &subject, &body).map_err(refused)?;
    if !change.enabled && messages::always_on(template.key) {
        return Err(ApiError::invalid(
            "This message goes only when you ask for it, so it cannot be switched off",
        ));
    }
    if template.channel == Channel::Email && subject.is_empty() {
        return Err(ApiError::invalid("Write the subject"));
    }
    let extras = extras(
        template,
        &TypedExtras {
            heading: &change.heading,
            button: &change.button,
            label: &change.button_label,
            url: &change.button_url,
        },
    )?;
    goes_somewhere(&db, &extras).await?;
    db::messages::save_wording(
        &db,
        template,
        &subject,
        &body,
        change.enabled,
        &extras,
        by.staff.id,
    )
    .await?;
    let look = look(&db, &settings).await?;
    let filled = filled(&db, &look).await?;
    Ok(Json(template_shown(&db, template, &look, &filled).await?))
}

#[utoipa::path(
    delete,
    operation_id = "messages_standard",
    path = "/admin/messages/templates/{key}",
    params(("key" = String, Path)),
    responses((status = 200, body = TemplateShown), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Back to the standard wording, switched on or off as a new shop has it.
pub async fn standard(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(key): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let template = known(&key)?;
    db::messages::standard_wording(&db, template, by.staff.id).await?;
    let look = look(&db, &settings).await?;
    let filled = filled(&db, &look).await?;
    Ok(Json(template_shown(&db, template, &look, &filled).await?))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct TestAsk {
    /// A new one for each press of the button.
    key: Uuid,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageTestQueued)]
struct TestQueued {
    /// `false`: this press was already counted.
    created: bool,
    /// Where it goes: the signed-in person's e-mail, or the shop's mobile number.
    to: String,
    /// The channel is not connected: the test is recorded, not sent.
    connected: bool,
}

#[utoipa::path(
    post,
    operation_id = "messages_test",
    path = "/admin/messages/templates/{key}/test",
    params(("key" = String, Path)),
    request_body = TestAsk,
    responses((status = 200, body = TestQueued), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Sends the saved wording, with made-up values, to the person asking: an e-mail to their login, an SMS to the shop's
/// phone (Shop settings). It goes through the queue like any other message.
pub async fn test(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    Extension(by): Extension<SignedIn>,
    Path(key): Path<String>,
    Body(ask): Body<TestAsk>,
) -> Result<impl IntoResponse, ApiError> {
    let template = known(&key)?;
    if !db::messages::wording(&db, template).await?.enabled {
        return Err(ApiError::invalid(
            "This message is switched off. Switch it on to send a test.",
        ));
    }
    let (to, connected) = match template.channel {
        Channel::Email => {
            if !is_real_email(&by.staff.email) {
                return Err(ApiError::invalid(
                    "Your login has no e-mail address to send to",
                ));
            }
            (
                by.staff.email.clone(),
                settings.messaging.email_connection().connected,
            )
        }
        Channel::Sms | Channel::Telegram | Channel::Meta => {
            let shop = db::settings::shop(&db).await?;
            let phone = FIELDS
                .iter()
                .find(|f| f.key == "phone")
                .and_then(|f| shop.detail(f))
                .and_then(|p| Phone::parse(p).ok())
                .ok_or_else(|| {
                    ApiError::invalid(
                        "Add the shop's mobile number in Shop settings to get a test SMS",
                    )
                })?;
            (
                phone.as_str().to_owned(),
                settings.messaging.sms_connection().connected,
            )
        }
    };
    let mut transaction = db.begin().await?;
    let created = db::messages::queue(
        &mut transaction,
        "test_message",
        json!({ "template": template.key, "to": to }),
        Some(ask.key),
    )
    .await?;
    transaction.commit().await?;
    Ok(Json(TestQueued {
        created,
        to,
        connected,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageLogged)]
struct Logged {
    id: Uuid,
    /// `sms.order_placed`; `telegram.…` for the owner's alerts.
    template: String,
    channel: String,
    /// A mobile number, an e-mail address, or `owner`.
    recipient: String,
    subject: String,
    text: String,
    /// waiting, sent, not_connected or failed
    status: String,
    attempts: i32,
    /// Why the last try failed.
    last_error: Option<String>,
    sent_via: Option<String>,
    created_at: DateTime<Utc>,
    sent_at: Option<DateTime<Utc>>,
    /// Waiting: when it is tried next.
    run_at: DateTime<Utc>,
}

impl From<db::messages::Logged> for Logged {
    fn from(l: db::messages::Logged) -> Self {
        Logged {
            id: l.id,
            template: l.template,
            channel: l.channel,
            recipient: l.recipient,
            subject: l.subject,
            text: l.body_text,
            status: l.status,
            attempts: l.attempts,
            last_error: l.last_error,
            sent_via: l.sent_via,
            created_at: l.created_at,
            sent_at: l.sent_at,
            run_at: l.run_at,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageLog)]
struct Log {
    rows: Vec<Logged>,
    count: i64,
    counts: Counts,
}

#[utoipa::path(
    get,
    operation_id = "messages_log",
    path = "/admin/messages/log",
    params(
        ("status" = Option<String>, Query, description = "waiting, sent, not_connected, failed or all (the default)"),
        ("channel" = Option<String>, Query, description = "sms, email, telegram or meta"),
        ("limit" = Option<u32>, Query),
        ("offset" = Option<u32>, Query)
    ),
    responses((status = 200, body = Log), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// What was sent, is waiting, or failed; newest first.
pub async fn log(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let (limit, offset) = params.page(50, 200)?;
    let status = match params.one("status").unwrap_or("all") {
        "all" => None,
        s @ ("waiting" | "sent" | "not_connected" | "failed") => Some(s),
        _ => return Err(ApiError::invalid("Invalid request: unknown status")),
    };
    let channel = match params.one("channel") {
        None => None,
        Some(c) => Some(
            Channel::parse(c)
                .ok_or_else(|| ApiError::invalid("Invalid request: unknown channel"))?
                .as_str(),
        ),
    };
    let (rows, count) =
        db::messages::log(&db, status, channel, i64::from(offset), i64::from(limit)).await?;
    let (waiting, sent, not_connected, failed) = db::messages::counts(&db).await?;
    Ok(Json(Log {
        rows: rows.into_iter().map(Logged::from).collect(),
        count,
        counts: Counts {
            waiting,
            sent,
            not_connected,
            failed,
        },
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = MessageOne)]
struct One {
    message: Logged,
    /// E-mail: the page as sent.
    html: Option<String>,
}

#[utoipa::path(
    get,
    operation_id = "messages_one",
    path = "/admin/messages/log/{id}",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn one(
    State(db): State<PgPool>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    let (message, html) = db::messages::one(&db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("There is no such message"))?;
    Ok(Json(One {
        message: message.into(),
        html,
    }))
}

#[utoipa::path(
    post,
    operation_id = "messages_retry",
    path = "/admin/messages/log/{id}/retry",
    params(("id" = Uuid, Path)),
    responses((status = 200, body = One), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// A failed (or not connected) message goes back in the queue, its tries counted from zero.
pub async fn retry(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, ApiError> {
    let mut transaction = db.begin().await?;
    let again = db::messages::retry(&mut transaction, id).await?;
    let Some((recipient, template)) = again else {
        transaction.rollback().await?;
        return match db::messages::one(&db, id).await? {
            None => Err(ApiError::not_found("There is no such message")),
            Some(_) => Err(ApiError::invalid(
                "Only a failed or not connected message can be tried again",
            )),
        };
    };
    db::activity::record(
        &mut *transaction,
        Some(by.staff.id),
        Kind::MessageRetry,
        "Message tried again",
        Some(&format!("{template} to {recipient}")),
    )
    .await?;
    transaction.commit().await?;
    let (message, html) = db::messages::one(&db, id)
        .await?
        .ok_or_else(|| ApiError::not_found("There is no such message"))?;
    Ok(Json(One {
        message: message.into(),
        html,
    }))
}
