//! Ads (spec/05 4.10-4.12, spec/08 §2.24) and the live view of the website (spec/08 §2.25). The owner's.
//!
//! Orders are grouped by the advert that brought them, from what the website saved with each order; this works
//! without any account. The spend is Meta's when its keys are on the server and its figures are in taka, else what
//! was typed in Expenses › Ads; the two are never added together.

use std::collections::HashMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Extension, Query, State};
use axum::response::IntoResponse;
use chrono::{DateTime, Days, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use validator::Validate;

use super::history::day;
use crate::db;
use crate::domain::ads::{
    self, Attribution, Channel, Tally, campaign_key, cost_per_order, in_paisa, return_tenths,
};
use crate::domain::money::Money;
use crate::domain::order::Status;
use crate::http::Settings;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;
use crate::http::store::Params;
use crate::meta::Report;

/// The longest range one look covers.
const LONGEST: u64 = 366;
/// The range when none is asked for: the last 30 days.
const USUAL: u64 = 30;
/// ৳10,000 for one unit of another currency is surely a typing mistake.
const HIGHEST_RATE: i64 = 1_000_000;

fn too_large() -> ApiError {
    ApiError::internal(&"the ad figures are too large")
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsChannel)]
struct ChannelRow {
    /// `facebook`, `facebook_free`, `google_ads`, `search`, `other`, `direct`.
    channel: &'static str,
    label: &'static str,
    /// Paid for: compared with the ad spend.
    paid: bool,
    orders: i64,
    /// Not cancelled or returned.
    kept: i64,
    /// Cancelled or returned.
    cancelled: i64,
    sales_paisa: i64,
    /// Whole percent of the orders.
    cancel_percent: i64,
    /// The average order that stayed.
    average_paisa: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsCampaign)]
struct CampaignRow {
    /// As first typed in an advert's link (`utm_campaign`).
    campaign: String,
    channel: &'static str,
    label: &'static str,
    orders: i64,
    kept: i64,
    cancelled: i64,
    sales_paisa: i64,
    cancel_percent: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsSummary)]
struct Summary {
    /// The paid channels together.
    orders: i64,
    kept: i64,
    cancelled: i64,
    sales_paisa: i64,
    /// The one spend figure: from `spend_from`.
    spend_paisa: i64,
    /// `meta` (Meta's spend in taka) or `expenses` (Expenses › Ads).
    spend_from: &'static str,
    /// Expenses › Ads in the range, whatever `spend_from` is.
    expenses_paisa: i64,
    /// None when no paid order stayed.
    cost_per_order_paisa: Option<i64>,
    /// Sales for each taka spent, in tenths (27 is 2.7 times); none with no spend.
    return_tenths: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsReal)]
struct Real {
    orders: i64,
    kept: i64,
    cancelled: i64,
    sales_paisa: i64,
}

impl From<&Tally> for Real {
    fn from(t: &Tally) -> Self {
        Real {
            orders: t.orders,
            kept: t.kept,
            cancelled: t.cancelled,
            sales_paisa: t.sales.paisa(),
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsMetaCampaign)]
struct MetaCampaign {
    campaign: String,
    /// Hundredths of the account's currency (cents for dollars).
    spend_hundredths: i64,
    /// None until the owner gives the rate of a currency other than taka.
    spend_paisa: Option<i64>,
    clicks: i64,
    impressions: i64,
    reach: i64,
    /// What Meta's pixel says was bought.
    purchases: i64,
    /// The Facebook orders with this campaign's name; none when there are none.
    real: Option<Real>,
    return_tenths: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsMeta)]
struct MetaPart {
    /// The keys are on the server.
    connected: bool,
    /// The server settings still to add (`META_ADS_TOKEN`, `META_AD_ACCOUNT_ID`).
    missing: Vec<&'static str>,
    /// The ad account's digits.
    account: Option<String>,
    /// Meta's own words when it refused, or "Could not reach Meta".
    error: Option<String>,
    account_name: Option<String>,
    currency: Option<String>,
    /// Paisa for one unit of the account's currency, as the owner typed it.
    rate_paisa: Option<i64>,
    /// The account is not in taka and there is no rate yet.
    needs_rate: bool,
    /// Meta had more campaigns than were read (over 1000).
    cut_off: bool,
    spend_hundredths: i64,
    spend_paisa: Option<i64>,
    clicks: i64,
    impressions: i64,
    purchases: i64,
    /// Sales of Facebook orders against Meta's spend, in tenths.
    return_tenths: Option<i64>,
    /// Most spent first.
    campaigns: Vec<MetaCampaign>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsReport)]
struct AdsReport {
    from: NaiveDate,
    to: NaiveDate,
    days: u64,
    /// Orders placed in the range.
    total: i64,
    /// Orders with something saved about where they came from.
    tagged: i64,
    /// Most sales first.
    channels: Vec<ChannelRow>,
    /// Most sales first.
    campaigns: Vec<CampaignRow>,
    ads: Summary,
    meta: MetaPart,
}

/// The range asked for, or the last 30 Dhaka days.
fn range(params: &Params, today: NaiveDate) -> Result<(NaiveDate, NaiveDate, u64), ApiError> {
    let (from, to) = match (day(params, "from")?, day(params, "to")?) {
        (Some(from), Some(to)) => (from, to),
        (None, None) => (
            today
                .checked_sub_days(Days::new(USUAL.saturating_sub(1)))
                .ok_or_else(too_large)?,
            today,
        ),
        _ => return Err(ApiError::invalid("Choose both the first and the last day")),
    };
    if from > to {
        return Err(ApiError::invalid("The first day must come before the last"));
    }
    let days = to
        .signed_duration_since(from)
        .num_days()
        .checked_add(1)
        .and_then(|d| u64::try_from(d).ok())
        .ok_or_else(too_large)?;
    if days > LONGEST {
        return Err(ApiError::invalid("Choose at most a year at a time"));
    }
    Ok((from, to, days))
}

/// What the website saved (`kc_attr`); `None` when nothing useful is in it.
fn attribution(value: Option<&Value>) -> Option<Attribution> {
    let object = value?.as_object()?;
    let text = |name: &str| {
        object
            .get(name)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned)
    };
    let attr = Attribution {
        utm_source: text("utm_source"),
        utm_medium: text("utm_medium"),
        utm_campaign: text("utm_campaign"),
        fbclid: text("fbclid"),
        gclid: text("gclid"),
        referrer: text("ref"),
    };
    (attr != Attribution::default()).then_some(attr)
}

struct Grouped {
    total: i64,
    tagged: i64,
    channels: HashMap<Channel, Tally>,
    /// (channel, campaign key) → (name as first seen, tally), in the order first seen.
    campaigns: Vec<((Channel, String), String, Tally)>,
}

fn group(placed: &[db::ads::Placed]) -> Result<Grouped, ApiError> {
    let mut grouped = Grouped {
        total: 0,
        tagged: 0,
        channels: HashMap::new(),
        campaigns: Vec::new(),
    };
    for order in placed {
        let counts = Status::parse(&order.status).is_some_and(Status::counts_as_sale);
        let total = Money::from_paisa(order.total_paisa);
        let attr = attribution(order.attribution.as_ref());
        grouped.total = grouped.total.checked_add(1).ok_or_else(too_large)?;
        if attr.is_some() {
            grouped.tagged = grouped.tagged.checked_add(1).ok_or_else(too_large)?;
        }
        let channel = ads::channel_of(attr.as_ref());
        grouped
            .channels
            .entry(channel)
            .or_default()
            .add(total, counts)
            .map_err(|_| too_large())?;
        let name = attr.as_ref().and_then(|a| a.utm_campaign.clone());
        if let Some((name, key)) = name.and_then(|n| campaign_key(&n).map(|k| (n, k))) {
            let wanted = (channel, key);
            let position = grouped.campaigns.iter().position(|(k, _, _)| *k == wanted);
            let index = match position {
                Some(index) => index,
                None => {
                    grouped.campaigns.push((wanted, name, Tally::default()));
                    grouped.campaigns.len().saturating_sub(1)
                }
            };
            if let Some((_, _, tally)) = grouped.campaigns.get_mut(index) {
                tally.add(total, counts).map_err(|_| too_large())?;
            }
        }
    }
    Ok(grouped)
}

fn meta_part(
    report: Report,
    account: Option<&str>,
    rate: Option<i64>,
    grouped: &Grouped,
) -> Result<MetaPart, ApiError> {
    let mut part = MetaPart {
        connected: true,
        missing: Vec::new(),
        account: account.map(str::to_owned),
        error: None,
        account_name: None,
        currency: None,
        rate_paisa: rate,
        needs_rate: false,
        cut_off: false,
        spend_hundredths: 0,
        spend_paisa: None,
        clicks: 0,
        impressions: 0,
        purchases: 0,
        return_tenths: None,
        campaigns: Vec::new(),
    };
    let insights = match report {
        Report::NotConnected { missing } => {
            part.connected = false;
            part.missing = missing;
            return Ok(part);
        }
        Report::Failed(message) => {
            part.error = Some(message);
            return Ok(part);
        }
        Report::Ready(insights) => insights,
    };
    // Facebook orders by campaign, matched without regard to case
    let facebook: HashMap<&str, &Tally> = grouped
        .campaigns
        .iter()
        .filter(|((channel, _), _, _)| *channel == Channel::Facebook)
        .map(|((_, key), _, tally)| (key.as_str(), tally))
        .collect();
    let mut spend_paisa = Some(Money::ZERO);
    let add = |a: i64, b: i64| a.checked_add(b).ok_or_else(too_large);
    for c in &insights.campaigns {
        let converted = in_paisa(c.spend_hundredths, &insights.currency, rate);
        spend_paisa = match (spend_paisa, converted) {
            (Some(sum), Some(one)) => Some(sum.checked_add(one).map_err(|_| too_large())?),
            _ => None,
        };
        part.spend_hundredths = add(part.spend_hundredths, c.spend_hundredths)?;
        part.clicks = add(part.clicks, c.clicks)?;
        part.impressions = add(part.impressions, c.impressions)?;
        part.purchases = add(part.purchases, c.purchases)?;
        let real = campaign_key(&c.name).and_then(|key| facebook.get(key.as_str()).copied());
        part.campaigns.push(MetaCampaign {
            campaign: c.name.clone(),
            spend_hundredths: c.spend_hundredths,
            spend_paisa: converted.map(Money::paisa),
            clicks: c.clicks,
            impressions: c.impressions,
            reach: c.reach,
            purchases: c.purchases,
            real: real.map(Real::from),
            return_tenths: real
                .zip(converted)
                .and_then(|(t, spend)| return_tenths(t.sales, spend)),
        });
    }
    part.campaigns
        .sort_by_key(|c| std::cmp::Reverse(c.spend_hundredths));
    part.needs_rate = !insights
        .currency
        .eq_ignore_ascii_case(crate::domain::locale::CURRENCY)
        && rate.is_none();
    part.spend_paisa = spend_paisa.map(Money::paisa);
    let facebook_sales = grouped
        .channels
        .get(&Channel::Facebook)
        .map_or(Money::ZERO, |t| t.sales);
    part.return_tenths = spend_paisa.and_then(|spend| return_tenths(facebook_sales, spend));
    part.account_name = Some(insights.account_name);
    part.currency = Some(insights.currency);
    part.cut_off = insights.cut_off;
    Ok(part)
}

#[utoipa::path(
    get,
    operation_id = "ads_report",
    path = "/admin/ads",
    params(
        ("from" = Option<String>, Query, description = "First Dhaka day, `2026-11-01`; with `to`. Default: the last 30 days"),
        ("to" = Option<String>, Query, description = "Last Dhaka day, included")
    ),
    responses((status = 200, body = AdsReport), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Which adverts brought orders that stayed, and what they cost. May ask Meta (its answer is kept 15 minutes).
pub async fn report(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let today = db::dashboard::today(&db).await?;
    let (from, to, days) = range(&params, today)?;
    let placed = db::ads::orders(&db, from, to).await?;
    let expenses = db::ads::spend(&db, from, to).await?;
    let rate = db::ads::rate(&db).await?;
    let grouped = group(&placed)?;
    // asked after the database work, so no connection is held while waiting for Meta
    let asked = settings.meta.report(from, to).await;
    let meta = meta_part(asked, settings.meta.account(), rate, &grouped)?;

    let mut paid = Tally::default();
    for channel in Channel::ALL.into_iter().filter(|c| c.paid()) {
        if let Some(tally) = grouped.channels.get(&channel) {
            paid.join(tally).map_err(|_| too_large())?;
        }
    }
    let (spend, spend_from) = match meta.spend_paisa {
        Some(spend) if meta.connected && meta.error.is_none() => (Money::from_paisa(spend), "meta"),
        _ => (Money::from_paisa(expenses), "expenses"),
    };

    let mut channels: Vec<ChannelRow> = Channel::ALL
        .into_iter()
        .filter_map(|channel| {
            let t = grouped.channels.get(&channel)?;
            Some(ChannelRow {
                channel: channel.as_str(),
                label: channel.label(),
                paid: channel.paid(),
                orders: t.orders,
                kept: t.kept,
                cancelled: t.cancelled,
                sales_paisa: t.sales.paisa(),
                cancel_percent: t.cancel_percent(),
                average_paisa: t.average().map(Money::paisa),
            })
        })
        .collect();
    channels.sort_by(|a, b| {
        b.sales_paisa
            .cmp(&a.sales_paisa)
            .then(b.orders.cmp(&a.orders))
    });
    let mut campaigns: Vec<CampaignRow> = grouped
        .campaigns
        .iter()
        .map(|((channel, _), name, t)| CampaignRow {
            campaign: name.trim().to_owned(),
            channel: channel.as_str(),
            label: channel.label(),
            orders: t.orders,
            kept: t.kept,
            cancelled: t.cancelled,
            sales_paisa: t.sales.paisa(),
            cancel_percent: t.cancel_percent(),
        })
        .collect();
    campaigns.sort_by(|a, b| {
        b.sales_paisa
            .cmp(&a.sales_paisa)
            .then(b.orders.cmp(&a.orders))
    });

    Ok(Json(AdsReport {
        from,
        to,
        days,
        total: grouped.total,
        tagged: grouped.tagged,
        channels,
        campaigns,
        ads: Summary {
            orders: paid.orders,
            kept: paid.kept,
            cancelled: paid.cancelled,
            sales_paisa: paid.sales.paisa(),
            spend_paisa: spend.paisa(),
            spend_from,
            expenses_paisa: expenses,
            cost_per_order_paisa: cost_per_order(spend, paid.kept).map(Money::paisa),
            return_tenths: return_tenths(paid.sales, spend),
        },
        meta,
    }))
}

#[derive(Deserialize, Validate, utoipa::ToSchema)]
pub struct AdsRateChange {
    /// Paisa for one unit of the ad account's currency: ৳122.50 a dollar is 12250. 1 to 1000000; `null` takes it
    /// away.
    #[serde(default)]
    rate_paisa: Option<i64>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = AdsRate)]
struct Rate {
    rate_paisa: Option<i64>,
}

#[utoipa::path(
    post,
    operation_id = "ads_rate",
    path = "/admin/ads/rate",
    request_body = AdsRateChange,
    responses((status = 200, body = Rate), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// The exchange rate for an ad account that is not in taka. Saving the same rate again writes nothing.
pub async fn change_rate(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(change): Body<AdsRateChange>,
) -> Result<impl IntoResponse, ApiError> {
    if let Some(rate) = change.rate_paisa
        && !(1..=HIGHEST_RATE).contains(&rate)
    {
        return Err(ApiError::invalid(
            "Type the taka for one unit, more than 0 and at most ৳10,000",
        ));
    }
    db::ads::save_rate(&db, change.rate_paisa, by.staff.id).await?;
    Ok(Json(Rate {
        rate_paisa: db::ads::rate(&db).await?,
    }))
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = VisitStep)]
struct Step {
    /// `visited`, `product_view`, `add_to_cart`, `checkout_start`.
    step: &'static str,
    label: &'static str,
    /// Different visits that got this far today.
    sessions: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = VisitPage)]
struct Page {
    path: String,
    views: i64,
    visitors: i64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = VisitEvent)]
struct Seen {
    at: DateTime<Utc>,
    /// `page_view`, `product_view`, `add_to_cart`, `checkout_start`, `order_complete`.
    #[serde(rename = "type")]
    kind: String,
    path: Option<String>,
    /// Two letters, `bd`.
    country_code: Option<String>,
    /// The site the visitor came from, a host name.
    referrer: Option<String>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = Visits)]
struct Visits {
    /// Today, a Dhaka day.
    day: NaiveDate,
    /// Different visits today.
    visitors: i64,
    /// Different visits in the last five minutes.
    now: i64,
    page_views: i64,
    funnel: Vec<Step>,
    /// Orders placed today, from the orders themselves.
    orders: i64,
    /// Of those, the ones that count as sales.
    sales_paisa: i64,
    /// The ten pages viewed most today.
    pages: Vec<Page>,
    /// Today's newest 20 events, newest first.
    latest: Vec<Seen>,
}

#[utoipa::path(
    get,
    operation_id = "visits_today",
    path = "/admin/visits",
    responses((status = 200, body = Visits), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// Today on the website, as it reports itself. Events older than 90 days are deleted here.
pub async fn visits(State(db): State<PgPool>) -> Result<impl IntoResponse, ApiError> {
    db::ads::forget_old_events(&db).await?;
    let day = db::dashboard::today(&db).await?;
    let today = db::ads::today(&db).await?;
    let sales: Vec<&str> = Status::ALL
        .into_iter()
        .filter(|status| status.counts_as_sale())
        .map(Status::as_str)
        .collect();
    let (orders, sales_paisa) = db::ads::orders_today(&db, &sales).await?;
    let pages = db::ads::top_pages(&db, 10).await?;
    let latest = db::ads::latest(&db, 20).await?;
    Ok(Json(Visits {
        day,
        visitors: today.visitors,
        now: today.now,
        page_views: today.page_views,
        funnel: vec![
            Step {
                step: "visited",
                label: "Visited the shop",
                sessions: today.visitors,
            },
            Step {
                step: "product_view",
                label: "Looked at a product",
                sessions: today.product_view,
            },
            Step {
                step: "add_to_cart",
                label: "Added to cart",
                sessions: today.add_to_cart,
            },
            Step {
                step: "checkout_start",
                label: "Started checkout",
                sessions: today.checkout_start,
            },
        ],
        orders,
        sales_paisa,
        pages: pages
            .into_iter()
            .map(|(path, views, visitors)| Page {
                path,
                views,
                visitors,
            })
            .collect(),
        latest: latest
            .into_iter()
            .map(|e| Seen {
                at: e.created_at,
                kind: e.kind,
                path: e.path,
                country_code: e.country_code,
                referrer: e.referrer,
            })
            .collect(),
    }))
}
