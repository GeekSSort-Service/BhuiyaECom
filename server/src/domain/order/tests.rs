use super::Status::{self, Booked, Cancelled, Confirmed, Delivered, InTransit, Pending, Returned};
use super::{Actor, Outcome, Refusal, StockEffect, transition};

// One cell of the tables below.
const SAME: Result<Outcome, Refusal> = Ok(Outcome::Unchanged);
const YES: Result<Outcome, Refusal> = Ok(Outcome::Changed {
    stock: StockEffect::None,
});
/// Yes, and the held stock is free again.
const FREE: Result<Outcome, Refusal> = Ok(Outcome::Changed {
    stock: StockEffect::Release,
});
/// Yes, and the pieces leave the shelf.
const SHIP: Result<Outcome, Refusal> = Ok(Outcome::Changed {
    stock: StockEffect::TakeOffShelf,
});
const CANC: Result<Outcome, Refusal> = Err(Refusal::Cancelled);
const DONE: Result<Outcome, Refusal> = Err(Refusal::Delivered);
const RETU: Result<Outcome, Refusal> = Err(Refusal::Returned);
const WITH: Result<Outcome, Refusal> = Err(Refusal::WithCourier);
const BOOK: Result<Outcome, Refusal> = Err(Refusal::AlreadyBooked);
const NOPA: Result<Outcome, Refusal> = Err(Refusal::NoParcel);
const NO: Result<Outcome, Refusal> = Err(Refusal::NotAllowed);

type Row = (Status, [Result<Outcome, Refusal>; 7]);

fn check(actor: Actor, restocked: bool, table: [Row; 7]) {
    for (from, row) in table {
        for (to, expected) in Status::ALL.into_iter().zip(row) {
            assert_eq!(
                transition(from, to, actor, restocked),
                expected,
                "{actor:?}: {from:?} -> {to:?}"
            );
        }
    }
}

/// Every change a member of staff can ask for.
#[test]
#[rustfmt::skip]
fn what_staff_may_do() {
    check(Actor::Staff, false, [
        // from        to: Pending Confirmed Booked InTransit Delivered Returned Cancelled
        (Pending,         [SAME,   YES,      SHIP,  NO,       SHIP,     NO,      FREE]),
        (Confirmed,       [NO,     SAME,     SHIP,  NO,       SHIP,     NO,      FREE]),
        (Booked,          [NO,     NO,       SAME,  NO,       YES,      YES,     WITH]),
        (InTransit,       [NO,     NO,       BOOK,  SAME,     YES,      YES,     WITH]),
        (Delivered,       [DONE,   DONE,     DONE,  DONE,     SAME,     DONE,    DONE]),
        (Returned,        [NO,     NO,       BOOK,  NO,       YES,      SAME,    WITH]),
        (Cancelled,       [CANC,   CANC,     CANC,  CANC,     CANC,     CANC,    SAME]),
    ]);
}

/// Every change a courier's report can ask for.
#[test]
#[rustfmt::skip]
fn what_a_courier_report_may_do() {
    check(Actor::Courier, false, [
        // from        to: Pending Confirmed Booked InTransit Delivered Returned Cancelled
        (Pending,         [SAME,   NO,       NO,    NOPA,     NOPA,     NOPA,    NO]),
        (Confirmed,       [NO,     SAME,     NO,    NOPA,     NOPA,     NOPA,    NO]),
        (Booked,          [NO,     NO,       SAME,  YES,      YES,      YES,     NO]),
        (InTransit,       [NO,     NO,       NO,    SAME,     YES,      YES,     NO]),
        (Delivered,       [DONE,   DONE,     DONE,  DONE,     SAME,     DONE,    DONE]),
        (Returned,        [RETU,   RETU,     RETU,  RETU,     RETU,     SAME,    RETU]),
        (Cancelled,       [CANC,   CANC,     CANC,  CANC,     CANC,     CANC,    SAME]),
    ]);
}

/// DATABASE.md: once the goods are back on the shelf, the order cannot be marked delivered by hand. From any status.
#[test]
#[rustfmt::skip]
fn what_staff_may_do_once_the_goods_are_back_on_the_shelf() {
    const BACK: Result<Outcome, Refusal> = Err(Refusal::Restocked);
    check(Actor::Staff, true, [
        // from        to: Pending Confirmed Booked InTransit Delivered Returned Cancelled
        (Pending,         [SAME,   YES,      SHIP,  NO,       BACK,     NO,      FREE]),
        (Confirmed,       [NO,     SAME,     SHIP,  NO,       BACK,     NO,      FREE]),
        (Booked,          [NO,     NO,       SAME,  NO,       BACK,     YES,     WITH]),
        (InTransit,       [NO,     NO,       BOOK,  SAME,     BACK,     YES,     WITH]),
        (Delivered,       [DONE,   DONE,     DONE,  DONE,     SAME,     DONE,    DONE]),
        (Returned,        [NO,     NO,       BOOK,  NO,       BACK,     SAME,    WITH]),
        (Cancelled,       [CANC,   CANC,     CANC,  CANC,     CANC,     CANC,    SAME]),
    ]);
}

/// The rule says "by hand": a courier's report is not changed by it.
#[test]
fn a_courier_report_is_judged_the_same_either_way() {
    for from in Status::ALL {
        for to in Status::ALL {
            assert_eq!(
                transition(from, to, Actor::Courier, true),
                transition(from, to, Actor::Courier, false),
                "{from:?} -> {to:?}"
            );
        }
    }
}

#[test]
fn along_any_path_the_stock_moves_at_most_once() {
    // every way an order can go, from the start, by either actor
    fn walk(from: Status, moves: usize, paths: &mut usize) {
        let mut ended = true;
        for to in Status::ALL {
            for actor in [Actor::Staff, Actor::Courier] {
                if let Ok(Outcome::Changed { stock }) = transition(from, to, actor, false) {
                    ended = false;
                    let moves = moves + usize::from(stock != StockEffect::None);
                    assert!(moves <= 1, "stock moved twice on the way to {to:?}");
                    walk(to, moves, paths);
                }
            }
        }
        if ended {
            *paths += 1;
            // an order that reached its end has either shipped its goods or let go of them
            assert_eq!(moves, 1, "stock still held at the end, in {from:?}");
        }
    }

    let mut paths = 0;
    walk(Pending, 0, &mut paths);
    assert!(paths > 0);
}

#[test]
fn the_words_stored_in_the_database() {
    let words: Vec<&str> = Status::ALL.into_iter().map(Status::as_str).collect();

    assert_eq!(
        words,
        [
            "pending",
            "confirmed",
            "booked",
            "in_transit",
            "delivered",
            "returned",
            "cancelled"
        ]
    );
    for status in Status::ALL {
        assert_eq!(Status::parse(status.as_str()), Some(status));
    }
    assert_eq!(Status::parse("canceled"), None);
}

#[test]
fn the_reasons_staff_read() {
    assert_eq!(
        Refusal::WithCourier.to_string(),
        "Order is already with the courier"
    );
    assert_eq!(
        Refusal::Restocked.to_string(),
        "The goods were put back on the shelf. Undo that first."
    );
}

#[test]
fn an_order_is_a_sale_unless_it_was_cancelled_or_came_back() {
    let sales: Vec<Status> = Status::ALL
        .into_iter()
        .filter(|status| status.counts_as_sale())
        .collect();
    assert_eq!(sales, [Pending, Confirmed, Booked, InTransit, Delivered]);
}

#[test]
fn a_typed_order_names_where_it_was_taken_and_never_the_website() {
    for channel in super::Channel::ALL {
        assert_eq!(super::Channel::parse(channel.as_str()), Some(channel));
    }
    assert_eq!(super::Channel::parse("web"), None);
    assert_eq!(super::Channel::parse("app"), None);
}

#[test]
fn a_call_ends_without_an_answer_or_with_a_later_time() {
    use super::CallResult;
    for one in CallResult::ALL {
        assert_eq!(CallResult::parse(one.as_str()), Some(one));
    }
    // confirming is a change of status, never a call result
    assert_eq!(CallResult::parse("confirmed"), None);
}

#[test]
fn an_advance_is_taken_before_the_parcel_and_can_go_back_unless_it_is_out() {
    use super::AdvanceMethod;
    use Status::{Booked, Cancelled, Confirmed, Delivered, InTransit, Pending, Returned};
    let open: Vec<Status> = [
        Pending, Confirmed, Booked, InTransit, Delivered, Returned, Cancelled,
    ]
    .into_iter()
    .filter(|status| status.takes_advance())
    .collect();
    assert_eq!(open, [Pending, Confirmed]);
    let back: Vec<Status> = [
        Pending, Confirmed, Booked, InTransit, Delivered, Returned, Cancelled,
    ]
    .into_iter()
    .filter(|status| status.gives_advance_back())
    .collect();
    assert_eq!(back, [Pending, Confirmed, Returned, Cancelled]);
    assert_eq!(AdvanceMethod::parse("nagad"), Some(AdvanceMethod::Nagad));
    assert_eq!(AdvanceMethod::parse("cash"), None);
}
