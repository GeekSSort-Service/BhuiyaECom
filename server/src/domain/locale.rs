//! Everything that belongs to the country the shop sells in, in one place (docs/png-conversion-plan.md, A1).
//! The shop is in Papua New Guinea: kina (100 toea to the kina), the Port Moresby clock (UTC+10, no daylight saving).
//! Amounts keep the name `_paisa` in code and columns: it means "minor unit" (toea here), see RULES.md 1b.

/// The one selling region the shop answers for.
pub const REGION_ID: &str = "reg_png";
pub const REGION_NAME: &str = "Papua New Guinea";
/// ISO 4217 code, upper case (shown to people, sent to ad platforms) and lower case (the store API's `currency_code`).
pub const CURRENCY: &str = "PGK";
pub const CURRENCY_LOWER: &str = "pgk";
/// ISO 3166-1 alpha-2, lower case, as the store API spells it.
pub const COUNTRY_ISO2: &str = "pg";
/// The shop's clock: a business day starts at midnight here, not in UTC.
pub const TIME_ZONE: &str = "Pacific/Port_Moresby";
/// Minutes the shop's clock is ahead of UTC (no daylight saving, so it never changes).
pub const UTC_OFFSET_MINUTES: i32 = 10 * 60;
/// The symbol written before an amount: K12.50.
pub const SYMBOL: &str = "K";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shop_sells_in_kina_in_papua_new_guinea() {
        assert_eq!(REGION_ID, "reg_png");
        assert_eq!(CURRENCY, "PGK");
        assert_eq!(CURRENCY_LOWER, CURRENCY.to_lowercase());
        assert_eq!(COUNTRY_ISO2, "pg");
        assert_eq!(SYMBOL, "K");
    }

    #[test]
    fn the_clock_is_port_moresby_ten_hours_ahead_of_utc() {
        assert_eq!(TIME_ZONE, "Pacific/Port_Moresby");
        assert_eq!(UTC_OFFSET_MINUTES, 600_i32);
    }
}
