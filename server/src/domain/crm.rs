//! Reminders (spec/06 rule M): who is about to run out of a product, which list a customer is on, and what a
//! customer's status is. Days are Dhaka days.

use chrono::NaiveDate;

#[cfg(test)]
mod tests;

/// What was done about a customer (spec/06 2.2 `how`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum How {
    Sms,
    Whatsapp,
    Call,
    Note,
    Stop,
    Resume,
    Followup,
}

impl How {
    pub const ALL: [How; 7] = [
        How::Sms,
        How::Whatsapp,
        How::Call,
        How::Note,
        How::Stop,
        How::Resume,
        How::Followup,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            How::Sms => "sms",
            How::Whatsapp => "whatsapp",
            How::Call => "call",
            How::Note => "note",
            How::Stop => "stop",
            How::Resume => "resume",
            How::Followup => "followup",
        }
    }

    pub fn parse(word: &str) -> Option<How> {
        How::ALL.into_iter().find(|h| h.as_str() == word)
    }

    /// A reminder about one product the customer bought.
    pub fn reminds(self) -> bool {
        matches!(self, How::Sms | How::Whatsapp | How::Call)
    }

    /// The History title (spec/06 3.6).
    pub fn said(self, due_on: Option<NaiveDate>) -> String {
        match self {
            How::Sms => "Reminder SMS queued".to_owned(),
            How::Whatsapp => "Reminded on WhatsApp".to_owned(),
            How::Call => "Called about a refill".to_owned(),
            How::Note => "Customer note".to_owned(),
            How::Stop => "Reminders stopped".to_owned(),
            How::Resume => "Reminders resumed".to_owned(),
            How::Followup => match due_on {
                Some(day) => format!("Follow-up set for {}", day.format("%Y-%m-%d")),
                None => "Follow-up cleared".to_owned(),
            },
        }
    }
}

/// The owner's reminder settings (spec/07 2.5 `kc_crm`; default spec/06 M16).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Settings {
    /// Send the SMS by itself every morning.
    pub auto: bool,
    /// Remind this many days before it runs out, 0 to 30.
    pub days_before: i32,
    /// Also text customers who bought at the counter (no counter sales are recorded yet).
    pub counter_sms: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            auto: true,
            days_before: 5,
            counter_sms: false,
        }
    }
}

pub const MOST_DAYS_BEFORE: i32 = 30;
/// A line that ran out longer ago than this is dropped (spec/06 M3).
pub const FORGET_AFTER_DAYS: i64 = 45;
/// The automatic reminder does not text about something that ran out longer ago (spec/06 M15).
pub const AUTO_LATEST_DAYS: i64 = 10;

/// Days until a product bought on `bought_on` runs out: one piece lasts `days`, `quantity` pieces last that many
/// times longer. Negative: it ran out that many days ago. `None` when the numbers are too large.
pub fn days_left(bought_on: NaiveDate, days: i32, quantity: i32, today: NaiveDate) -> Option<i64> {
    let lasts = i64::from(days).checked_mul(i64::from(quantity.max(1_i32)))?;
    let gone = today.signed_duration_since(bought_on).num_days();
    lasts.checked_sub(gone)
}

/// The three lists of products bought (spec/06 M8).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tab {
    /// About to run out and not reminded yet.
    Now,
    /// Reminded, waiting for them to buy again.
    Reminded,
    /// Still have plenty.
    Later,
}

impl Tab {
    pub fn as_str(self) -> &'static str {
        match self {
            Tab::Now => "now",
            Tab::Reminded => "reminded",
            Tab::Later => "later",
        }
    }
}

/// Which list a line is on; `None` when reminders are stopped for the number.
pub fn tab(days_left: i64, contacted: bool, stopped: bool, days_before: i32) -> Option<Tab> {
    if stopped {
        None
    } else if contacted {
        Some(Tab::Reminded)
    } else if days_left <= i64::from(days_before) {
        Some(Tab::Now)
    } else {
        Some(Tab::Later)
    }
}

/// May the shop text this customer about a refill (spec/06 M6)?
pub fn can_sms(stopped: bool, sms_ok: bool, counter: bool, counter_sms: bool) -> bool {
    !stopped && (sms_ok || (counter && counter_sms))
}

/// The daily job texts lines on the Now list that ran out at most 10 days ago (spec/06 M15).
pub fn auto_reminds(days_left: i64, days_before: i32) -> bool {
    days_left <= i64::from(days_before) && days_left >= AUTO_LATEST_DAYS.saturating_neg()
}

/// One row of a customer's contact log, oldest first, for [`open_follow_up`] and [`stopped`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Said {
    pub how: How,
    pub due_on: Option<NaiveDate>,
}

/// The follow-up still open (spec/06 M10): a follow-up with a day sets it, one without clears it, any reminder after
/// it clears it.
pub fn open_follow_up(log: &[Said]) -> Option<NaiveDate> {
    let mut open = None;
    for said in log {
        match said.how {
            How::Followup => open = said.due_on,
            how if how.reminds() => open = None,
            _ => {}
        }
    }
    open
}

/// Reminders are stopped when the newest stop or resume is a stop (spec/06 M4).
pub fn stopped(log: &[Said]) -> bool {
    log.iter()
        .rev()
        .find(|s| matches!(s.how, How::Stop | How::Resume))
        .is_some_and(|s| s.how == How::Stop)
}

/// A customer's status on the All customers list (spec/06 M11).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Stopped,
    /// A follow-up is due today or earlier: call today.
    Due,
    /// A follow-up later.
    Planned,
    /// Never contacted, or not for 30 days.
    Quiet,
    Active,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Stopped => "stopped",
            Status::Due => "due",
            Status::Planned => "planned",
            Status::Quiet => "quiet",
            Status::Active => "active",
        }
    }
}

pub fn status(
    stopped: bool,
    follow_up: Option<NaiveDate>,
    last_contact: Option<NaiveDate>,
    today: NaiveDate,
) -> Status {
    if stopped {
        return Status::Stopped;
    }
    if let Some(due) = follow_up {
        return if due <= today {
            Status::Due
        } else {
            Status::Planned
        };
    }
    match last_contact {
        Some(day) if today.signed_duration_since(day).num_days() <= 30 => Status::Active,
        _ => Status::Quiet,
    }
}
