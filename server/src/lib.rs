//! A single shop's e-commerce backend: one program (monolith), HTTP API only.

/// Logins and their passwords.
pub mod accounts;
/// What may be done to a cart.
pub mod carts;
pub mod config;
/// Talking to the couriers: real clients and a placeholder.
pub mod couriers;
/// Database queries.
pub mod db;
/// Pure rules with no input or output: money, order status, totals, phone (step 3).
pub mod domain;
/// Handlers, auth and errors.
pub mod http;
/// Work done in the background: the outbox worker (SMS, e-mail, Telegram, daily reminders) and the courier status check.
pub mod jobs;
/// Meta's ad figures: the real client and the placeholder used without keys.
pub mod meta;
/// Placing orders.
pub mod orders;
/// Password hashes and tokens.
pub mod secrets;
/// The listening socket.
pub mod server;
/// Downloaded files: CSV and Excel.
pub mod sheet;
/// Booking couriers, delivered by hand, returns.
pub mod shipping;
