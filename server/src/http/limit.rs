//! "Not so many, so fast." Kept in memory: a restart forgets, and a second copy of the program would count on its own.

use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// Past this many keys, the ones with nothing recent are dropped.
const MANY_KEYS: usize = 5_000;

/// At most `max` attempts per key inside any stretch of `window`.
pub struct Limiter {
    max: usize,
    window: Duration,
    seen: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl Limiter {
    pub fn new(max: usize, window: Duration) -> Self {
        Limiter {
            max,
            window,
            seen: Mutex::default(),
        }
    }

    /// Counts an attempt and says whether it may go on. A refused one is not counted. Counting and deciding are one
    /// step, so attempts made at the same moment cannot all slip through.
    pub fn attempt(&self, key: &str, now: Instant) -> bool {
        let mut seen = self.seen();
        let recent = |at: &Instant| now.saturating_duration_since(*at) < self.window;
        if seen.len() >= MANY_KEYS {
            seen.retain(|_, times| times.back().is_some_and(recent));
        }
        let times = seen.entry(key.to_owned()).or_default();
        while times.front().is_some_and(|at| !recent(at)) {
            times.pop_front();
        }
        let allowed = times.len() < self.max;
        if allowed {
            times.push_back(now);
        }
        allowed
    }

    pub fn forget(&self, key: &str) {
        self.seen().remove(key);
    }

    /// How many keys are remembered.
    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.seen().len()
    }

    fn seen(&self) -> MutexGuard<'_, HashMap<String, VecDeque<Instant>>> {
        // a panic elsewhere must not switch the limit off or stop every login
        self.seen.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::Limiter;
    use std::time::{Duration, Instant};

    const MINUTE: Duration = Duration::from_secs(60);

    #[test]
    fn allows_the_number_asked_for_inside_the_window() {
        let limiter = Limiter::new(3, MINUTE);
        let start = Instant::now();

        let allowed: Vec<bool> = (0_u32..5_u32)
            .map(|_| limiter.attempt("a", start))
            .collect();

        assert_eq!(allowed, [true, true, true, false, false]);
        assert!(limiter.attempt("b", start), "each key counts on its own");
    }

    #[test]
    fn an_attempt_stops_counting_once_it_is_older_than_the_window() {
        let limiter = Limiter::new(2, MINUTE);
        let start = Instant::now();
        assert!(limiter.attempt("a", start));
        assert!(limiter.attempt("a", start + Duration::from_secs(30)));
        // refused ones are not counted, so waiting is enough
        assert!(!limiter.attempt("a", start + Duration::from_secs(59)));

        assert!(limiter.attempt("a", start + Duration::from_secs(61)));
        assert!(!limiter.attempt("a", start + Duration::from_secs(62)));
    }

    #[test]
    fn a_success_clears_the_count() {
        let limiter = Limiter::new(1, MINUTE);
        let now = Instant::now();
        assert!(limiter.attempt("a", now));

        limiter.forget("a");

        assert!(limiter.attempt("a", now));
    }

    #[test]
    fn old_keys_are_dropped_so_the_memory_does_not_grow_for_ever() {
        let limiter = Limiter::new(1, MINUTE);
        let start = Instant::now();
        for number in 0_u32..5_000_u32 {
            limiter.attempt(&number.to_string(), start);
        }

        limiter.attempt("later", start + MINUTE * 2);

        assert_eq!(limiter.len(), 1);
    }
}
