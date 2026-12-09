#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

use super::{Line, Purchase, event_body, hashed_phone, sha256_hex};
use crate::domain::money::Money;

// worked out apart from this code: `printf 8801712345678 | shasum -a 256`, `printf bd | shasum -a 256`
const PHONE_HASH: &str = "c327520f85b0c6058fed05dfc0a63d8755f325b6ea1b550824f4a8e380d75de1";
const BD_HASH: &str = "5e657ff6158d3e2a6d23e2a523917a2305acee9423365e268695c4b7b8919f4c";

#[test]
fn the_phone_is_hashed_with_the_country_code_the_way_meta_asks() {
    assert_eq!(hashed_phone("01712345678"), PHONE_HASH);
    assert_eq!(sha256_hex("bd"), BD_HASH);
}

#[test]
fn the_event_carries_the_order_id_the_total_and_no_float() {
    let purchase = Purchase {
        event_id: "order_0198f3a0aaaabbbbccccddddeeeeffff".to_owned(),
        number: 42,
        placed_at: 1_796_000_000,
        phone: "01712345678".to_owned(),
        total: Money::from_paisa(54_405),
        lines: vec![
            Line {
                product_id: "prod_1".to_owned(),
                quantity: 2,
                unit_price: Money::from_paisa(24_200),
            },
            Line {
                product_id: "prod_2".to_owned(),
                quantity: 1,
                unit_price: Money::from_paisa(5),
            },
        ],
        source_url: Some("https://shop.example".to_owned()),
    };
    let text = event_body(&purchase).unwrap();
    // the amounts are written as given, not through a float
    assert!(text.contains(r#""value":544.05"#), "{text}");
    assert!(text.contains(r#""item_price":242"#), "{text}");
    assert!(text.contains(r#""item_price":0.05"#), "{text}");
    assert!(
        !text.contains("01712345678"),
        "the phone itself never leaves: {text}"
    );

    let body: serde_json::Value = serde_json::from_str(&text).unwrap();
    let event = &body["data"][0];
    assert_eq!(body["data"].as_array().unwrap().len(), 1);
    assert_eq!(event["event_name"], "Purchase");
    assert_eq!(event["event_id"], "order_0198f3a0aaaabbbbccccddddeeeeffff");
    assert_eq!(event["event_time"], 1_796_000_000_i64);
    assert_eq!(event["action_source"], "website");
    assert_eq!(event["event_source_url"], "https://shop.example");
    assert_eq!(event["user_data"]["ph"][0], PHONE_HASH);
    assert_eq!(event["user_data"]["country"][0], BD_HASH);
    assert_eq!(event["custom_data"]["currency"], "BDT");
    assert_eq!(event["custom_data"]["order_id"], "42");
    assert_eq!(event["custom_data"]["contents"][0]["id"], "prod_1");
    assert_eq!(event["custom_data"]["contents"][0]["quantity"], 2_i32);

    // without the website's address the field is left out, not sent empty
    let bare = event_body(&Purchase {
        source_url: None,
        ..purchase
    })
    .unwrap();
    assert!(!bare.contains("event_source_url"), "{bare}");
}
