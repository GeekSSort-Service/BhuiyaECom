//! Handlers, auth and errors.

mod admin;
mod api_doc;
mod auth;
mod client_ip;
mod docs;
mod error;
mod extract;
mod health;
mod hooks;
mod limit;
mod store;
pub mod wire;

use std::path::PathBuf;
use std::sync::Arc;

use axum::Router;
use axum::extract::{DefaultBodyLimit, FromRef};
use axum::http::{HeaderValue, Method, header};
use axum::middleware::{from_fn, from_fn_with_state};
use axum::routing::{delete, get, post};
use sqlx::PgPool;
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::couriers::{Couriers, Keys};
use crate::db::HealthCheck;
pub use admin::staff::NewStaff;
pub use api_doc::admin_openapi;

/// What the addresses need besides the database.
#[derive(Debug, Clone, Default)]
pub struct Settings {
    /// Without one the store addresses refuse everybody.
    pub publishable_key: Option<String>,
    pub upload_dir: PathBuf,
    /// This server's address as a browser sees it, without a slash at the end.
    pub public_url: String,
    pub admin_origins: Vec<String>,
    /// Whether `/docs` (the Swagger page) exists.
    pub api_docs: bool,
    /// The couriers' settings from the environment. Its printout names the settings, never their values.
    pub couriers: Keys,
    /// Meta's ad figures; without keys, the placeholder.
    pub meta: Arc<crate::meta::Meta>,
    /// The SMS, e-mail and Telegram senders: real ones, or placeholders when their keys are not set.
    pub messaging: crate::jobs::send::Messaging,
}

#[derive(Clone)]
struct AppState {
    settings: Arc<Settings>,
    db: PgPool,
    health: Arc<HealthCheck>,
    logins: Arc<admin::session::LoginLimits>,
    orders: Arc<store::orders::OrderLimit>,
    website_limits: Arc<store::reviews::Limits>,
    couriers: Arc<Couriers>,
    visit_reports: Arc<store::analytics::EventLimit>,
}

impl FromRef<AppState> for Arc<Couriers> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.couriers)
    }
}

impl FromRef<AppState> for Arc<Settings> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.settings)
    }
}

impl FromRef<AppState> for PgPool {
    fn from_ref(state: &AppState) -> Self {
        state.db.clone()
    }
}

impl FromRef<AppState> for Arc<HealthCheck> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.health)
    }
}

impl FromRef<AppState> for Arc<store::orders::OrderLimit> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.orders)
    }
}

impl FromRef<AppState> for Arc<store::reviews::Limits> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.website_limits)
    }
}

impl FromRef<AppState> for Arc<store::analytics::EventLimit> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.visit_reports)
    }
}

impl FromRef<AppState> for Arc<admin::session::LoginLimits> {
    fn from_ref(state: &AppState) -> Self {
        Arc::clone(&state.logins)
    }
}

/// Lets a browser page from one of `origins` call the `/admin` addresses, with its token. A refusal carries the same
/// permission, so the page can read it. No cookies are involved.
fn cross_origin(origins: &[String]) -> CorsLayer {
    let origins: Vec<HeaderValue> = origins
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect();
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(move |origin, request| {
            request.uri.path().starts_with("/admin/") && origins.contains(origin)
        }))
        .allow_methods([Method::GET, Method::POST, Method::DELETE])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        // a download's file name, for the page to save it under
        .expose_headers([header::CONTENT_DISPOSITION])
}

/// Every address the program answers. Anything not listed here is refused.
///
/// A new address goes into one of the three groups, which say who may call it.
pub fn router(pool: PgPool, settings: Settings) -> Router {
    let couriers = Arc::new(Couriers::new(settings.couriers.clone()));
    router_with(pool, settings, couriers)
}

/// The same, with couriers the caller also uses elsewhere (the background status check).
pub fn router_with(pool: PgPool, settings: Settings, couriers: Arc<Couriers>) -> Router {
    let state = AppState {
        couriers,
        settings: Arc::new(settings),
        health: Arc::new(HealthCheck::new(pool.connect_options(), health::LIMIT)),
        logins: Arc::default(),
        orders: Arc::default(),
        website_limits: Arc::default(),
        visit_reports: Arc::default(),
        db: pool,
    };

    // who may call: anyone, and only when the owner switched the page on
    let described = if state.settings.api_docs {
        Router::new()
            .route("/docs", get(docs::page))
            .route("/docs/page.js", get(docs::script))
            .route("/docs/admin.json", get(docs::admin))
            .route("/docs/store.yaml", get(docs::store))
    } else {
        Router::new()
    };

    // who may call: anyone
    let anyone = Router::new()
        // uptime and deploy checks
        .route("/health", get(health::alive))
        .route("/health/deep", get(health::deep))
        // the shop window's pictures
        .route("/static/{file}", get(admin::uploads::serve));

    // who may call: the courier only, proved by the secret set on the server (checked in each handler; none set:
    // refused). Small bodies only.
    let couriers_calling = Router::new()
        .route("/hooks/steadfast", post(hooks::steadfast))
        .route("/hooks/carrybee", post(hooks::carrybee))
        .layer(DefaultBodyLimit::max(hooks::BIGGEST));

    // who may call: anyone with the publishable key (checked for every `/store` path by the layer below)
    let shop = Router::new()
        .route("/store/regions", get(store::shop::regions))
        .route("/store/regions/{id}", get(store::shop::region))
        .route("/store/products", get(store::products::list))
        .route("/store/product-categories", get(store::categories::list))
        .route("/store/kc/delivery", get(admin::delivery::printed))
        .route("/store/kc/shop-details", get(admin::shop::for_website))
        // a signed-in customer's points: refused until the website has customer sign-in
        .route("/store/kc/loyalty", get(admin::loyalty::for_website))
        .route(
            "/store/kc/loyalty/redeem",
            post(admin::loyalty::redeem_for_website),
        )
        .route("/store/kc/tax", get(admin::tax::for_website))
        .route(
            "/store/kc/display",
            get(admin::website_words::display_for_website),
        )
        .route(
            "/store/kc/product-page",
            get(admin::website_words::product_page_for_website),
        )
        .route("/store/banners", get(admin::banners::for_website))
        .route("/store/popups", get(admin::popups::for_website))
        // the cart: whoever holds its id
        .route("/store/carts", post(store::cart::create))
        .route(
            "/store/carts/{id}",
            get(store::cart::read).post(store::cart::update),
        )
        .route("/store/carts/{id}/line-items", post(store::cart::add_line))
        .route(
            "/store/carts/{id}/line-items/{line_id}",
            post(store::cart::update_line).delete(store::cart::delete_line),
        )
        .route(
            "/store/carts/{id}/shipping-methods",
            post(store::cart::choose_delivery),
        )
        .route("/store/carts/{id}/complete", post(store::orders::complete))
        // only the holder of the cart the order came from
        .route("/store/orders/{id}", get(store::orders::read))
        // anyone who knows the order's number and phone; limited per address
        .route("/store/kc/track", post(store::orders::track))
        .route(
            "/store/shipping-options",
            get(store::checkout::shipping_options),
        )
        .route(
            "/store/payment-providers",
            get(store::checkout::payment_providers),
        )
        .route(
            "/store/payment-collections",
            post(store::checkout::payment_collection),
        )
        .route(
            "/store/payment-collections/{id}/payment-sessions",
            post(store::checkout::payment_session),
        )
        // reviews and the contact form: writes limited per address
        .route(
            "/store/reviews",
            get(store::reviews::list).post(store::reviews::write),
        )
        .route("/store/reviews/summary", get(store::reviews::summaries))
        // review photos: limited per address, 4 photos of 6 MB at most
        .route(
            "/store/reviews/uploads",
            post(store::reviews::upload)
                .layer(DefaultBodyLimit::max(store::reviews::UPLOAD_BIGGEST)),
        )
        .route("/store/reviews/{id}/helpful", post(store::reviews::helpful))
        .route("/store/support-tickets", post(store::support::send))
        .route("/store/kc/stock-alerts", post(store::stock_waits::ask))
        .route(
            "/store/kc/products/{id}/size-guide",
            get(store::size_guides::of_product),
        )
        // what visitors do, for the live view: limited per address, small reports only
        .route(
            "/store/analytics",
            post(store::analytics::record).layer(DefaultBodyLimit::max(store::analytics::BIGGEST)),
        )
        // bundles on offer, and one into the bag (limited per address)
        .route("/store/bundles", get(store::bundles::list))
        .route("/store/bundles/{id}/add", post(store::bundles::add))
        // the owner's collections; their products come from /store/products?collection_id[]=
        .route("/store/collections", get(store::collections::list))
        // fixed empty answers
        .route("/store/product-tags", get(store::shop::product_tags))
        .route("/store/kc/popular", get(store::shop::popular))
        .route(
            "/store/kc/products/{id}/together",
            get(store::shop::bought_together),
        )
        // published posts whose date has come
        .route("/store/blog-posts", get(store::blog::list))
        .route("/store/blog-posts/{slug}", get(store::blog::one));

    // who may call: anyone, limited per account and per address
    let sign_in = Router::new().route("/admin/login", post(admin::session::login));

    // who may call: any signed-in member of staff
    let staff = Router::new()
        .route("/admin/me", get(admin::session::me))
        .route("/admin/logout", post(admin::session::logout))
        .route(
            "/admin/logout-everywhere",
            post(admin::session::logout_everywhere),
        )
        .route("/admin/settings", get(admin::shop::read))
        // the language of the screens: the till follows the owner's choice
        .route("/admin/language", get(admin::language::read))
        .route("/admin/colour", get(admin::colour::read))
        .route_layer(from_fn_with_state(state.clone(), auth::require_staff));

    // who may call: the owner and a cashier (the till, spec/03); the till's corrections are the owner's, below
    let till = Router::new()
        .route("/admin/counter", get(admin::counter::day))
        .route("/admin/counter/items", get(admin::counter::items))
        .route("/admin/counter/barcode", post(admin::counter::barcode))
        .route("/admin/counter/customer", get(admin::counter::customer))
        .route("/admin/counter/sales", post(admin::counter::sell))
        .route("/admin/counter/sales/{id}", get(admin::counter::sale))
        .route(
            "/admin/counter/returns",
            get(admin::counter_books::find).post(admin::counter_books::take_back),
        )
        .route(
            "/admin/counter/dues",
            get(admin::counter_books::dues).post(admin::counter_books::collect),
        )
        .route(
            "/admin/counter/closing",
            get(admin::counter_books::drawer).post(admin::counter_books::close),
        )
        .route(
            "/admin/counter/held",
            get(admin::counter_books::held).post(admin::counter_books::hold),
        )
        .route(
            "/admin/counter/held/{id}",
            axum::routing::delete(admin::counter_books::unhold),
        )
        .route_layer(from_fn_with_state(state.clone(), auth::require_staff));

    // who may call: the owner
    let owner = Router::new()
        .route(
            "/admin/staff",
            get(admin::staff::list).post(admin::staff::add),
        )
        .route("/admin/staff/{id}", post(admin::staff::change))
        .route("/admin/staff/{id}/password", post(admin::staff::password))
        .route(
            "/admin/products",
            get(admin::products::list).post(admin::products::add),
        )
        .route(
            "/admin/products/{id}",
            get(admin::products::one)
                .post(admin::products::change)
                .delete(admin::products::remove),
        )
        .route(
            "/admin/products/{id}/variants",
            post(admin::products::add_variant),
        )
        .route(
            "/admin/variants/{id}",
            post(admin::products::change_variant).delete(admin::products::remove_variant),
        )
        .route("/admin/variants/{id}/stock", post(admin::products::count))
        .route(
            "/admin/categories",
            get(admin::categories::list).post(admin::categories::add),
        )
        .route(
            "/admin/categories/{id}",
            post(admin::categories::change).delete(admin::categories::delete),
        )
        .route(
            "/admin/categories/{id}/products",
            post(admin::categories::products),
        )
        .route(
            "/admin/categories/{id}/move",
            post(admin::categories::move_one),
        )
        .route("/admin/uploads", post(admin::uploads::upload))
        // videos are large: a form of up to 50 MB (a picture's 2 MB default would stop them)
        .route(
            "/admin/uploads/video",
            post(admin::uploads::upload_video).layer(DefaultBodyLimit::max(
                usize::try_from(admin::uploads::VIDEO_LARGEST)
                    .unwrap_or(usize::MAX)
                    .saturating_add(admin::uploads::VIDEO_FORM_EXTRA),
            )),
        )
        .route("/admin/dashboard", get(admin::dashboard::read))
        .route(
            "/admin/courier-money",
            get(admin::dashboard::owed).post(admin::dashboard::received),
        )
        .route("/admin/history", get(admin::history::list))
        .route("/admin/settings", post(admin::shop::change))
        .route("/admin/language", post(admin::language::change))
        .route("/admin/colour", post(admin::colour::change))
        .route("/admin/stock", get(admin::inventory::stock_list))
        .route("/admin/labels", post(admin::labels::print))
        .route("/admin/customers", get(admin::customers::list))
        .route(
            "/admin/expenses",
            get(admin::expenses::month).post(admin::expenses::add),
        )
        .route(
            "/admin/expenses/{id}",
            post(admin::expenses::change).delete(admin::expenses::remove),
        )
        .route(
            "/admin/products/{id}/expiry",
            post(admin::inventory::expiry),
        )
        .route(
            "/admin/writeoffs",
            get(admin::inventory::write_offs).post(admin::inventory::write_off),
        )
        .route(
            "/admin/writeoffs/{id}",
            axum::routing::delete(admin::inventory::undo),
        )
        .route(
            "/admin/orders",
            get(admin::orders::list).post(admin::orders::enter),
        )
        .route("/admin/orders/{id}", get(admin::orders::one))
        .route("/admin/orders/{id}/calls", post(admin::orders::call))
        .route("/admin/orders/{id}/advance", post(admin::orders::advance))
        .route(
            "/admin/orders/{id}/advance/return",
            post(admin::orders::advance_return),
        )
        .route(
            "/admin/orders/{id}/courier-history",
            get(admin::orders::courier_history),
        )
        .route("/admin/orders/{id}/confirm", post(admin::orders::confirm))
        .route("/admin/orders/{id}/cancel", post(admin::orders::cancel))
        .route("/admin/orders/{id}/book", post(admin::orders::book))
        .route(
            "/admin/orders/{id}/delivered",
            post(admin::orders::delivered),
        )
        .route("/admin/orders/{id}/returned", post(admin::orders::returned))
        .route("/admin/orders/{id}/restock", post(admin::orders::restock))
        .route("/admin/couriers", get(admin::couriers::read))
        .route("/admin/couriers/sync", post(admin::couriers::sync))
        .route("/admin/couriers/{courier}", post(admin::couriers::change))
        .route(
            "/admin/couriers/{courier}/check",
            post(admin::couriers::check),
        )
        .route(
            "/admin/delivery",
            get(admin::delivery::read).post(admin::delivery::change),
        )
        .route(
            "/admin/purchases",
            get(admin::purchases::month).post(admin::purchases::add),
        )
        .route("/admin/purchases/reorder", get(admin::purchases::reorder))
        .route("/admin/tax", get(admin::tax::read).post(admin::tax::change))
        .route(
            "/admin/tax/products",
            get(admin::tax::products).post(admin::tax::set_product),
        )
        .route("/admin/tax/category", post(admin::tax::set_category))
        .route(
            "/admin/banners",
            get(admin::banners::list).post(admin::banners::add),
        )
        .route(
            "/admin/banners/{id}",
            post(admin::banners::change).delete(admin::banners::remove),
        )
        .route(
            "/admin/popups",
            get(admin::popups::list).post(admin::popups::add),
        )
        .route(
            "/admin/popups/{id}",
            post(admin::popups::change).delete(admin::popups::remove),
        )
        .route(
            "/admin/blog-posts",
            get(admin::blog::list).post(admin::blog::add),
        )
        .route(
            "/admin/blog-posts/{id}",
            get(admin::blog::one)
                .post(admin::blog::change)
                .delete(admin::blog::remove),
        )
        .route(
            "/admin/discounts",
            get(admin::discounts::list).post(admin::discounts::add),
        )
        .route(
            "/admin/discounts/{id}",
            post(admin::discounts::change).delete(admin::discounts::remove),
        )
        .route(
            "/admin/purchases/pay-supplier",
            post(admin::purchases::pay_supplier),
        )
        .route(
            "/admin/purchases/{id}",
            post(admin::purchases::change).delete(admin::purchases::remove),
        )
        .route("/admin/ads", get(admin::ads::report))
        .route("/admin/ads/rate", post(admin::ads::change_rate))
        .route("/admin/visits", get(admin::ads::visits))
        .route("/admin/reviews", get(admin::reviews::list))
        .route("/admin/reviews/{id}", post(admin::reviews::change))
        .route("/admin/reports/month", get(admin::reports::month))
        .route("/admin/reports/month/file", get(admin::reports::month_file))
        .route("/admin/exports/{list}", get(admin::reports::export))
        .route(
            "/admin/stock-waits",
            get(admin::stock_waits::list).post(admin::stock_waits::add),
        )
        .route(
            "/admin/stock-waits/{id}",
            delete(admin::stock_waits::remove),
        )
        .route(
            "/admin/size-guides",
            get(admin::size_guides::list).post(admin::size_guides::add),
        )
        .route(
            "/admin/size-guides/{id}",
            post(admin::size_guides::change).delete(admin::size_guides::remove),
        )
        .route("/admin/support-tickets", get(admin::support::list))
        .route("/admin/support-tickets/{id}", post(admin::support::change))
        .route(
            "/admin/support-tickets/{id}/reply",
            post(admin::support::reply),
        )
        .route("/admin/messages", get(admin::messages::read))
        .route(
            "/admin/messages/preview",
            post(admin::messages::preview_one),
        )
        .route("/admin/messages/design", post(admin::messages::design))
        .route(
            "/admin/messages/templates/{key}",
            post(admin::messages::change).delete(admin::messages::standard),
        )
        .route(
            "/admin/messages/templates/{key}/test",
            post(admin::messages::test),
        )
        .route("/admin/messages/log", get(admin::messages::log))
        .route("/admin/messages/log/{id}", get(admin::messages::one))
        .route(
            "/admin/messages/log/{id}/retry",
            post(admin::messages::retry),
        )
        .route(
            "/admin/reminders",
            get(admin::reminders::read).post(admin::reminders::contact),
        )
        .route("/admin/reminders/customer", get(admin::reminders::customer))
        .route(
            "/admin/reminders/settings",
            post(admin::reminders::change_settings),
        )
        .route(
            "/admin/reminders/lasts",
            get(admin::reminders::lasts).post(admin::reminders::set_lasts),
        )
        .route(
            "/admin/sales",
            get(admin::sales::list).post(admin::sales::add),
        )
        .route(
            "/admin/sales/{id}",
            post(admin::sales::change).delete(admin::sales::remove),
        )
        .route(
            "/admin/collections",
            get(admin::collections::list).post(admin::collections::add),
        )
        .route(
            "/admin/collections/{id}",
            post(admin::collections::change).delete(admin::collections::remove),
        )
        .route(
            "/admin/bundles",
            get(admin::bundles::list).post(admin::bundles::add),
        )
        .route(
            "/admin/bundles/{id}",
            get(admin::bundles::one)
                .post(admin::bundles::change)
                .delete(admin::bundles::remove),
        )
        .route(
            "/admin/loyalty",
            get(admin::loyalty::read).post(admin::loyalty::change),
        )
        .route("/admin/loyalty/adjust", post(admin::loyalty::adjust))
        .route("/admin/loyalty/redeem", post(admin::loyalty::redeem))
        .route(
            "/admin/loyalty/customers/{phone}",
            get(admin::loyalty::customer),
        )
        .route(
            "/admin/products/{id}/page",
            get(admin::page_details::one).post(admin::page_details::change),
        )
        .route(
            "/admin/imports",
            get(admin::import::list).post(admin::import::check),
        )
        .route("/admin/imports/{id}", get(admin::import::one))
        .route("/admin/imports/{id}/start", post(admin::import::start))
        .route(
            "/admin/product-page",
            get(admin::website_words::product_page).post(admin::website_words::change_product_page),
        )
        .route(
            "/admin/display",
            get(admin::website_words::display).post(admin::website_words::change_display),
        )
        .route("/admin/counter-sales", get(admin::counter_past::list))
        .route(
            "/admin/counter/sales/{id}/payment",
            post(admin::counter::change_payment),
        )
        .route(
            "/admin/counter/closing/{id}",
            post(admin::counter_books::correct),
        )
        .route(
            "/admin/shop-rules",
            get(admin::counter_books::rules).post(admin::counter_books::change_rules),
        )
        .route_layer(from_fn(auth::require_owner))
        // added last, so it runs first
        .route_layer(from_fn_with_state(state.clone(), auth::require_staff));

    let app = anyone
        .merge(described)
        .merge(couriers_calling)
        .merge(shop)
        .merge(sign_in)
        .merge(staff)
        .merge(till)
        .merge(owner)
        .fallback(error::not_available)
        .method_not_allowed_fallback(error::method_not_allowed)
        // outermost, so that unknown `/store` addresses ask for the key too
        .layer(from_fn_with_state(state.clone(), store::require_key));

    // the admin screens are on their own address: only the addresses in the settings may call the admin API from a
    // browser. Outermost, so that the browser's question before a request is answered too.
    let origins = state.settings.admin_origins.clone();
    let app = if origins.is_empty() {
        app
    } else {
        app.layer(cross_origin(&origins))
    };

    app.with_state(state)
}
