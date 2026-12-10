//! The admin screens' addresses.

pub mod ads;
pub mod banners;
pub mod blog;
pub mod bundles;
pub mod categories;
pub mod collections;
pub mod colour;
pub mod counter;
pub mod counter_books;
pub mod counter_past;
pub mod couriers;
pub mod customers;
pub mod dashboard;
pub mod delivery;
pub mod discounts;
pub mod expenses;
pub mod history;
pub mod import;
pub mod inventory;
pub mod labels;
pub mod language;
pub mod loyalty;
pub mod messages;
pub mod orders;
pub mod page_details;
pub mod popups;
pub mod products;
pub mod purchases;
pub mod reminders;
pub mod reports;
pub mod reviews;
pub mod sales;
pub mod session;
pub mod shop;
pub mod size_guides;
pub mod staff;
pub mod stock_waits;
pub mod support;
pub mod tax;
pub mod uploads;
pub mod website_words;

use uuid::Uuid;

use crate::domain::handle::is_handle;
use crate::http::error::ApiError;

/// Turns a rule the database refused into words for the person at the screen.
fn database_refusal(error: sqlx::Error) -> ApiError {
    let rule = error.as_database_error().and_then(|e| e.constraint());
    let taken = |message: &'static str| ApiError::duplicate(message);
    match rule {
        Some("products_handle_unique" | "categories_handle_unique") => {
            taken("That address (handle) is already used").at("handle")
        }
        Some("variants_sku_unique") => taken("That SKU is already used"),
        Some("variants_title_unique_in_product") => {
            taken("Two variants of a product cannot have the same name")
        }
        Some("categories_one_level") => {
            ApiError::invalid("Categories go one level deep").at("parent_id")
        }
        Some("categories_parent_id_fkey" | "product_categories_category_id_fkey") => {
            ApiError::invalid("No such category")
        }
        _ => error.into(),
    }
}

fn valid_handle(handle: String) -> Result<String, ApiError> {
    if is_handle(&handle) {
        Ok(handle)
    } else {
        Err(
            ApiError::invalid("A handle is lower case English letters and digits joined by dashes")
                .at("handle"),
        )
    }
}

/// Six random characters, to tell apart two things with the same title.
fn random_suffix() -> String {
    let hex = Uuid::now_v7().simple().to_string();
    // the end of a UUIDv7 is random, the start is the time
    hex.chars().rev().take(6).collect()
}
