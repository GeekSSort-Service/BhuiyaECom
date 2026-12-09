//! How much to worry before ringing a cash-on-delivery buyer, from what the same mobile number did with its earlier
//! orders (spec/02 R50, without the courier's record: asking Pathao is a network call and the shop may not use it).
//! The screen shows only the plain counts; the level decides the colour.

/// What a number did before this order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Earlier {
    /// Every earlier order from the number, open ones too.
    pub orders: i64,
    pub delivered: i64,
    /// Cancelled or returned by the courier (the old rule counted only cancelled ones).
    pub refused: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    /// The number's first order.
    New,
    Low,
    Medium,
    High,
}

impl Level {
    pub fn as_str(self) -> &'static str {
        match self {
            Level::New => "new",
            Level::Low => "low",
            Level::Medium => "medium",
            Level::High => "high",
        }
    }
}

/// Starts at 60; each delivery adds 10 (30 at most), each refusal takes 15 (40 at most); kept within 0..=100.
pub fn score(earlier: Earlier) -> i64 {
    let up = earlier.delivered.max(0).saturating_mul(10).min(30);
    let down = earlier.refused.max(0).saturating_mul(15).min(40);
    60_i64.saturating_add(up).saturating_sub(down).clamp(0, 100)
}

/// `new` for a first order, else `low` from 70, `medium` from 45, below that `high`.
pub fn level(earlier: Earlier) -> Level {
    if earlier.orders <= 0 {
        return Level::New;
    }
    match score(earlier) {
        70.. => Level::Low,
        45.. => Level::Medium,
        _ => Level::High,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(orders: i64, delivered: i64, refused: i64) -> Earlier {
        Earlier {
            orders,
            delivered,
            refused,
        }
    }

    #[test]
    fn a_first_order_is_new_whatever_else() {
        assert_eq!(level(of(0, 0, 0)), Level::New);
        assert_eq!(score(of(0, 0, 0)), 60);
    }

    #[test]
    fn each_delivery_adds_ten_up_to_thirty() {
        assert_eq!(score(of(1, 1, 0)), 70);
        assert_eq!(score(of(3, 3, 0)), 90);
        assert_eq!(score(of(9, 9, 0)), 90);
        assert_eq!(level(of(1, 1, 0)), Level::Low);
    }

    #[test]
    fn each_refusal_takes_fifteen_up_to_forty() {
        assert_eq!(score(of(1, 0, 1)), 45);
        assert_eq!(score(of(2, 0, 2)), 30);
        assert_eq!(score(of(5, 0, 5)), 20);
        assert_eq!(level(of(1, 0, 1)), Level::Medium);
        assert_eq!(level(of(2, 0, 2)), Level::High);
    }

    #[test]
    fn open_earlier_orders_only_make_it_not_new() {
        assert_eq!(level(of(2, 0, 0)), Level::Medium);
    }

    #[test]
    fn deliveries_and_refusals_meet_in_the_middle() {
        assert_eq!(level(of(3, 1, 2)), Level::High);
        assert_eq!(level(of(4, 3, 1)), Level::Low);
        assert_eq!(score(of(2, 1, 1)), 55);
    }

    #[test]
    fn nonsense_counts_stay_in_range() {
        assert_eq!(score(of(i64::MAX, i64::MAX, 0)), 90);
        assert_eq!(score(of(1, 0, i64::MAX)), 20);
        assert_eq!(score(of(1, -5, -5)), 60);
    }
}
