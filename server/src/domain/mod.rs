//! Pure rules with no input or output: money, phone numbers, order status, totals.

// CLAUDE.md rule 8: money arithmetic uses checked operations. This makes plain `+`, `-` and `*` on numbers an error here.
#![deny(clippy::arithmetic_side_effects)]

pub mod activity;
pub mod ads;
pub mod barcode;
pub mod blog;
pub mod bundle;
pub mod byte_range;
pub mod content;
pub mod conversions;
pub mod counter;
pub mod courier;
pub mod crm;
pub mod csv;
pub mod discount;
pub mod email;
pub mod handle;
pub mod import;
pub mod inventory;
pub mod language;
pub mod locale;
pub mod loyalty;
pub mod messages;
pub mod money;
pub mod order;
pub mod page_details;
pub mod password;
pub mod phone;
pub mod profit;
pub mod purchase;
pub mod report;
pub mod review;
pub mod risk;
pub mod sale;
pub mod shop_details;
pub mod size_guide;
pub mod support;
pub mod tax;
pub mod totals;
pub mod website_words;
