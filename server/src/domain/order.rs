//! Order status. It changes only through [`transition`] (CLAUDE.md rule 4, DATABASE.md "অর্ডারের অবস্থা").

#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Status {
    Pending,
    Confirmed,
    Booked,
    InTransit,
    Delivered,
    Returned,
    Cancelled,
}

/// Where an order the shop types in itself was taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    Messenger,
    Whatsapp,
    Phone,
    Other,
}

impl Channel {
    pub const ALL: [Channel; 4] = [
        Channel::Messenger,
        Channel::Whatsapp,
        Channel::Phone,
        Channel::Other,
    ];

    /// The word stored with the order.
    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Messenger => "messenger",
            Channel::Whatsapp => "whatsapp",
            Channel::Phone => "phone",
            Channel::Other => "other",
        }
    }

    /// `web` and `app` are the website's own and cannot be typed in.
    pub fn parse(word: &str) -> Option<Channel> {
        Channel::ALL.into_iter().find(|one| one.as_str() == word)
    }
}

/// What came of a call that did not settle a waiting order. Confirming and cancelling are status changes, not these.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallResult {
    NoAnswer,
    CallLater,
}

impl CallResult {
    pub const ALL: [CallResult; 2] = [CallResult::NoAnswer, CallResult::CallLater];

    pub fn as_str(self) -> &'static str {
        match self {
            CallResult::NoAnswer => "no_answer",
            CallResult::CallLater => "call_later",
        }
    }

    pub fn parse(word: &str) -> Option<CallResult> {
        CallResult::ALL.into_iter().find(|one| one.as_str() == word)
    }
}

/// How a delivery charge paid in advance reached the shop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdvanceMethod {
    Bkash,
    Nagad,
}

impl AdvanceMethod {
    pub const ALL: [AdvanceMethod; 2] = [AdvanceMethod::Bkash, AdvanceMethod::Nagad];

    pub fn as_str(self) -> &'static str {
        match self {
            AdvanceMethod::Bkash => "bkash",
            AdvanceMethod::Nagad => "nagad",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            AdvanceMethod::Bkash => "bKash",
            AdvanceMethod::Nagad => "Nagad",
        }
    }

    pub fn parse(word: &str) -> Option<AdvanceMethod> {
        AdvanceMethod::ALL
            .into_iter()
            .find(|one| one.as_str() == word)
    }
}

impl Status {
    /// An advance is money for a parcel that has not gone yet.
    pub fn takes_advance(self) -> bool {
        matches!(self, Status::Pending | Status::Confirmed)
    }

    /// While the parcel is out, the rider has already been told what to collect.
    pub fn gives_advance_back(self) -> bool {
        self.takes_advance() || matches!(self, Status::Returned | Status::Cancelled)
    }
}

/// Who asks for the change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Actor {
    Staff,
    Courier,
}

/// What the change means for the stock held by the order.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StockEffect {
    None,
    /// Cancelled: the pieces held for the order are free again.
    Release,
    /// The parcel leaves: the pieces come off the shelf and are no longer held.
    TakeOffShelf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// Already so. Write no history and send no message.
    Unchanged,
    Changed {
        stock: StockEffect,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refusal {
    #[error("Order is cancelled")]
    Cancelled,
    #[error("Order is already delivered")]
    Delivered,
    #[error("The parcel was returned")]
    Returned,
    #[error("Order is already with the courier")]
    WithCourier,
    #[error("Parcel already booked")]
    AlreadyBooked,
    #[error("The goods were put back on the shelf. Undo that first.")]
    Restocked,
    #[error("There is no parcel for this order")]
    NoParcel,
    #[error("The order cannot be changed this way")]
    NotAllowed,
}

impl Status {
    pub const ALL: [Status; 7] = [
        Status::Pending,
        Status::Confirmed,
        Status::Booked,
        Status::InTransit,
        Status::Delivered,
        Status::Returned,
        Status::Cancelled,
    ];

    /// The word stored in the database.
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Pending => "pending",
            Status::Confirmed => "confirmed",
            Status::Booked => "booked",
            Status::InTransit => "in_transit",
            Status::Delivered => "delivered",
            Status::Returned => "returned",
            Status::Cancelled => "cancelled",
        }
    }

    /// Does the order count in the shop's sales figures? Money not collected yet counts; a cancelled order or a
    /// returned parcel does not (spec/05 4.2 `countsAsSale`).
    pub fn counts_as_sale(self) -> bool {
        !matches!(self, Status::Cancelled | Status::Returned)
    }

    pub fn parse(text: &str) -> Option<Status> {
        Status::ALL
            .into_iter()
            .find(|status| status.as_str() == text)
    }
}

/// May an order go from `from` to `to` when `actor` asks? `restocked`: the goods are already counted on the shelf again
/// (a returned parcel put back).
///
/// Anything not listed here is refused.
pub fn transition(
    from: Status,
    to: Status,
    actor: Actor,
    restocked: bool,
) -> Result<Outcome, Refusal> {
    use Status::{Booked, Cancelled, Confirmed, Delivered, InTransit, Pending, Returned};

    // pressing a button twice, or a courier repeating itself, changes nothing
    if from == to {
        return Ok(Outcome::Unchanged);
    }
    // final
    match from {
        Cancelled => return Err(Refusal::Cancelled),
        Delivered => return Err(Refusal::Delivered),
        _ => {}
    }
    // goods counted on the shelf again cannot also be handed to the customer by hand (DATABASE.md)
    if restocked && actor == Actor::Staff && to == Delivered {
        return Err(Refusal::Restocked);
    }

    let stock = match (actor, from, to) {
        (Actor::Staff, Pending, Confirmed) => StockEffect::None,
        // booking a pending order counts as confirming it
        (Actor::Staff, Pending | Confirmed, Booked) => StockEffect::TakeOffShelf,
        (Actor::Staff, Pending | Confirmed, Cancelled) => StockEffect::Release,
        // the parcel came back and staff say so (the courier did not, or not yet): the goods are not on the shelf until
        // someone counts them in
        (Actor::Staff, Booked | InTransit, Returned) => StockEffect::None,
        (Actor::Staff, Booked | InTransit | Returned, Cancelled) => {
            return Err(Refusal::WithCourier);
        }
        (Actor::Staff, InTransit | Returned, Booked) => return Err(Refusal::AlreadyBooked),
        // by hand without a parcel: the goods leave the shelf now
        (Actor::Staff, Pending | Confirmed, Delivered) => StockEffect::TakeOffShelf,
        // after a parcel they left it at booking
        (Actor::Staff, Booked | InTransit, Delivered) => StockEffect::None,
        (Actor::Staff, Returned, Delivered) => StockEffect::None,

        // a courier's report about a returned parcel changes nothing any more
        (Actor::Courier, Returned, _) => return Err(Refusal::Returned),
        (Actor::Courier, Booked, InTransit | Delivered | Returned) => StockEffect::None,
        (Actor::Courier, InTransit, Delivered | Returned) => StockEffect::None,
        (Actor::Courier, Pending | Confirmed, InTransit | Delivered | Returned) => {
            return Err(Refusal::NoParcel);
        }

        _ => return Err(Refusal::NotAllowed),
    };

    Ok(Outcome::Changed { stock })
}
