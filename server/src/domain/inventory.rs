//! Where stock stands, and when a printed month runs out (spec/04 4.2 and 4.15).

use chrono::NaiveDate;

#[cfg(test)]
mod tests;

/// Five or fewer left is "running low".
const LOW: i32 = 5;
/// An expiry this close is "soon".
const SOON_DAYS: i64 = 90;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StockStatus {
    In,
    Low,
    Out,
    /// Not counted, so it can always be ordered.
    Uncounted,
}

impl StockStatus {
    pub fn of(counted: bool, on_hand: i32, reserved: i32) -> StockStatus {
        if !counted {
            return StockStatus::Uncounted;
        }
        match on_hand.saturating_sub(reserved) {
            available if available <= 0 => StockStatus::Out,
            available if available <= LOW => StockStatus::Low,
            _ => StockStatus::In,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            StockStatus::In => "in",
            StockStatus::Low => "low",
            StockStatus::Out => "out",
            StockStatus::Uncounted => "uncounted",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Expiry {
    Expired,
    Soon,
    Ok,
}

impl Expiry {
    pub fn as_str(self) -> &'static str {
        match self {
            Expiry::Expired => "expired",
            Expiry::Soon => "soon",
            Expiry::Ok => "ok",
        }
    }
}

/// `2027-01`: four digits, a dash, a month from 01 to 12.
pub fn is_month(text: &str) -> bool {
    month(text).is_some()
}

fn month(text: &str) -> Option<(i32, u32)> {
    let (year, month) = text.split_once('-')?;
    let digits = |part: &str, length: usize| {
        part.len() == length && part.bytes().all(|b| b.is_ascii_digit())
    };
    if !digits(year, 4) || !digits(month, 2) {
        return None;
    }
    let month: u32 = month.parse().ok()?;
    (1_u32..=12)
        .contains(&month)
        .then_some((year.parse().ok()?, month))
}

/// Days from `today` to the last day of the month (negative once past), and what that means. `today` is the Dhaka day.
pub fn expiry_of(text: &str, today: NaiveDate) -> Option<(i64, Expiry)> {
    let (year, month) = month(text)?;
    let first = NaiveDate::from_ymd_opt(year, month, 1)?;
    let last = first
        .checked_add_months(chrono::Months::new(1))?
        .pred_opt()?;
    let days = last.signed_duration_since(today).num_days();
    let state = if days < 0 {
        Expiry::Expired
    } else if days <= SOON_DAYS {
        Expiry::Soon
    } else {
        Expiry::Ok
    };
    Some((days, state))
}

/// One expiry month on the shelf, and how many pieces carry it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Batch {
    pub expiry: String,
    pub pieces: i32,
}

/// What is on a shelf of `on_hand` pieces, by expiry month, soonest first.
///
/// `deliveries` are the dated deliveries since the month was last typed by hand, newest first, as (month, pieces).
/// The oldest pieces are sold first, so the shelf holds the newest deliveries. Pieces beyond them carry `typed`, the
/// product's own month, or no month at all (and are then left out).
pub fn batches(on_hand: i32, deliveries: &[(String, i32)], typed: Option<&str>) -> Vec<Batch> {
    let mut left = on_hand.max(0_i32);
    let mut months = std::collections::BTreeMap::<&str, i32>::new();
    for (month, pieces) in deliveries {
        if left <= 0_i32 {
            break;
        }
        let taken = (*pieces).max(0_i32).min(left);
        left = left.saturating_sub(taken);
        let had = months.entry(month.as_str()).or_insert(0_i32);
        *had = had.saturating_add(taken);
    }
    if let Some(month) = typed.filter(|_| left > 0_i32) {
        let had = months.entry(month).or_insert(0_i32);
        *had = had.saturating_add(left);
    }
    // `2027-03` sorts as it reads
    months
        .into_iter()
        .filter(|(_, pieces)| *pieces > 0_i32)
        .map(|(expiry, pieces)| Batch {
            expiry: expiry.to_owned(),
            pieces,
        })
        .collect()
}
