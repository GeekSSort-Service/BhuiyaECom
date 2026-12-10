use super::{
    Attribution, Channel, Tally, account_id, campaign_key, channel_of, cost_per_order, hundredths,
    in_paisa, percent, return_tenths, short_host,
};
use crate::domain::money::Money;

fn attr(pairs: &[(&str, &str)]) -> Attribution {
    let mut a = Attribution::default();
    for (name, value) in pairs {
        let value = Some((*value).to_owned());
        match *name {
            "utm_source" => a.utm_source = value,
            "utm_medium" => a.utm_medium = value,
            "utm_campaign" => a.utm_campaign = value,
            "fbclid" => a.fbclid = value,
            "gclid" => a.gclid = value,
            "ref" => a.referrer = value,
            other => panic!("{other}"),
        }
    }
    a
}

#[test]
fn the_channel_of_an_order_follows_the_spec_table() {
    let cases: &[(&[(&str, &str)], Channel)] = &[
        (&[], Channel::Direct),
        (&[("gclid", "x")], Channel::GoogleAds),
        (&[("gclid", "x"), ("fbclid", "y")], Channel::GoogleAds),
        (&[("fbclid", "y")], Channel::Facebook),
        (
            &[("utm_source", "Facebook"), ("utm_medium", "paid")],
            Channel::Facebook,
        ),
        (&[("utm_source", "ig")], Channel::Facebook),
        (&[("utm_source", "meta_ads")], Channel::Facebook),
        (
            &[("utm_source", "fb"), ("utm_medium", "social")],
            Channel::FacebookFree,
        ),
        (
            &[("utm_source", "fb"), ("utm_medium", "paid_social")],
            Channel::Facebook,
        ),
        (
            &[("utm_source", "instagram"), ("utm_medium", "bio")],
            Channel::FacebookFree,
        ),
        (&[("ref", "m.facebook.com")], Channel::Facebook),
        (
            &[("ref", "l.instagram.com"), ("utm_medium", "post")],
            Channel::FacebookFree,
        ),
        (
            &[("utm_source", "google"), ("utm_medium", "cpc")],
            Channel::GoogleAds,
        ),
        (
            &[("utm_source", "google"), ("utm_campaign", "Winter")],
            Channel::GoogleAds,
        ),
        (&[("utm_source", "google")], Channel::Search),
        (&[("ref", "www.google.com")], Channel::Search),
        (&[("ref", "duckduckgo.com")], Channel::Search),
        (&[("ref", "bing.com")], Channel::Search),
        // a name inside another word is not a search engine
        (&[("ref", "notgoogle.com")], Channel::Other),
        (&[("ref", "google")], Channel::Other),
        (&[("utm_source", "newsletter")], Channel::Other),
        (&[("utm_medium", "email")], Channel::Direct),
    ];
    for (pairs, want) in cases {
        assert_eq!(channel_of(Some(&attr(pairs))), *want, "{pairs:?}");
    }
    assert_eq!(channel_of(None), Channel::Direct);
}

#[test]
fn paid_channels_and_labels() {
    let paid: Vec<Channel> = Channel::ALL.into_iter().filter(|c| c.paid()).collect();
    assert_eq!(paid, [Channel::Facebook, Channel::GoogleAds]);
    assert_eq!(Channel::FacebookFree.label(), "Facebook (free)");
    assert_eq!(Channel::Facebook.as_str(), "facebook");
}

#[test]
fn campaigns_are_grouped_whatever_their_case_and_spaces() {
    assert_eq!(campaign_key(" Eid Sale "), Some("eid sale".to_owned()));
    assert_eq!(campaign_key("EID SALE"), campaign_key("eid sale"));
    assert_eq!(campaign_key("   "), None);
}

#[test]
fn a_tally_counts_kept_and_cancelled_orders() {
    let mut t = Tally::default();
    t.add(Money::from_paisa(10000), true).unwrap();
    t.add(Money::from_paisa(30000), true).unwrap();
    t.add(Money::from_paisa(99900), false).unwrap();
    assert_eq!((t.orders, t.kept, t.cancelled), (3, 2, 1));
    assert_eq!(t.sales, Money::from_paisa(40000));
    assert_eq!(t.cancel_percent(), 33);
    assert_eq!(t.average(), Some(Money::from_paisa(20000)));
    assert_eq!(Tally::default().cancel_percent(), 0);
    assert_eq!(Tally::default().average(), None);
}

#[test]
fn cost_per_order_and_return_on_spend() {
    let spend = Money::from_paisa(120000);
    assert_eq!(cost_per_order(spend, 3), Some(Money::from_paisa(40000)));
    assert_eq!(cost_per_order(spend, 0), None);
    assert_eq!(cost_per_order(Money::ZERO, 2), Some(Money::ZERO));
    // ৳13,200 of sales for ৳1,200 of ads: 11 times, written in tenths
    assert_eq!(return_tenths(Money::from_paisa(1320000), spend), Some(110));
    assert_eq!(
        return_tenths(Money::from_paisa(10000), Money::from_paisa(30000)),
        Some(3)
    );
    assert_eq!(return_tenths(Money::from_paisa(10000), Money::ZERO), None);
    assert_eq!(percent(1, 3), 33);
    assert_eq!(percent(2, 3), 67);
    assert_eq!(percent(5, 0), 0);
}

#[test]
fn metas_spend_is_read_as_hundredths_without_floats() {
    assert_eq!(hundredths("123.45"), Some(12345));
    assert_eq!(hundredths("123"), Some(12300));
    assert_eq!(hundredths("0.5"), Some(50));
    assert_eq!(hundredths("1.005"), Some(101));
    assert_eq!(hundredths("1.004"), Some(100));
    assert_eq!(hundredths(" 7.10 "), Some(710));
    for bad in ["", "-1", "1e3", "abc", "1.2.3", ".", "99999999999999999999"] {
        assert_eq!(hundredths(bad), None, "{bad}");
    }
}

#[test]
fn spend_in_another_currency_needs_the_owners_rate() {
    // BDT: hundredths of a taka are paisa
    assert_eq!(in_paisa(50000, "PGK", None), Some(Money::from_paisa(50000)));
    assert_eq!(
        in_paisa(50000, "pgk", Some(1)),
        Some(Money::from_paisa(50000))
    );
    // $10.00 at ৳122.50 a dollar
    assert_eq!(
        in_paisa(1000, "USD", Some(12250)),
        Some(Money::from_paisa(122500))
    );
    // 1 cent at ৳122.50: 122.5 paisa, rounded in the one place money is rounded
    assert_eq!(
        in_paisa(1, "USD", Some(12250)),
        Some(Money::from_paisa(123))
    );
    assert_eq!(in_paisa(1000, "USD", None), None);
    assert_eq!(in_paisa(1000, "USD", Some(0)), None);
}

#[test]
fn an_ad_account_id_is_its_digits() {
    assert_eq!(account_id("act_1234567890"), "1234567890");
    assert_eq!(account_id(" 123-456 "), "123456");
}

#[test]
fn a_referrer_is_kept_as_its_host_name_only() {
    assert_eq!(
        short_host("https://m.facebook.com/some/path?x=1"),
        Some("m.facebook.com".to_owned())
    );
    assert_eq!(
        short_host("www.Google.com"),
        Some("www.google.com".to_owned())
    );
    assert_eq!(
        short_host("http://user:pw@example.test:8080/a"),
        Some("example.test".to_owned())
    );
    assert_eq!(short_host(""), None);
    assert_eq!(short_host("not a host"), None);
}
