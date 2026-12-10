//! Shared by the HTTP tests: a server on a free port in front of a test's own database, and a small client.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used,
    dead_code
)]

use std::net::SocketAddr;
use std::path::Path;
use std::time::Duration;

use argon2::{Argon2, PasswordHasher};
use geekcommerce::http::Settings;
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use tokio::net::TcpListener;
use uuid::Uuid;

/// Made up; no real account has it.
pub const PASSWORD: &str = "not-a-real-password";
/// The key the website sends. Not a secret.
pub const PUBLISHABLE_KEY: &str = "pk_test_key";

pub struct App {
    pub address: String,
    pub db: PgPool,
    client: reqwest::Client,
}

pub struct Answer {
    pub status: u16,
    pub body: Value,
    pub headers: reqwest::header::HeaderMap,
}

impl Answer {
    pub fn message(&self) -> &str {
        self.body["message"].as_str().unwrap_or_default()
    }
}

pub async fn app(db: PgPool) -> App {
    app_with(db, |_| {}).await
}

/// A server with its settings changed.
pub async fn app_with(db: PgPool, change: impl FnOnce(&mut Settings)) -> App {
    let mut settings = Settings {
        publishable_key: Some(PUBLISHABLE_KEY.to_owned()),
        upload_dir: Path::new(env!("CARGO_TARGET_TMPDIR")).join(Uuid::now_v7().to_string()),
        public_url: "http://shop.test".to_owned(),
        admin_origins: Vec::new(),
        couriers: geekcommerce::couriers::Keys::default(),
        messaging: geekcommerce::jobs::send::Messaging::default(),
        ..Settings::default()
    };
    change(&mut settings);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let router = geekcommerce::http::router(db.clone(), settings)
        .into_make_service_with_connect_info::<SocketAddr>();
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .unwrap();
    App {
        address,
        db,
        client,
    }
}

impl App {
    /// A client for a server that is already running somewhere.
    pub fn external(address: String, db: PgPool) -> App {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .build()
            .unwrap();
        App {
            address,
            db,
            client,
        }
    }

    /// A read the way the website does it.
    pub async fn store(&self, path: &str) -> Answer {
        answer(
            self.raw(Method::GET, path)
                .header("x-publishable-api-key", PUBLISHABLE_KEY),
        )
        .await
    }

    pub async fn send(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        body: Option<Value>,
    ) -> Answer {
        let mut request = self
            .client
            .request(method, format!("{}{path}", self.address));
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        answer(request).await
    }

    /// For headers and bodies the usual helper does not send.
    pub fn raw(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        self.client
            .request(method, format!("{}{path}", self.address))
    }

    pub async fn get(&self, path: &str, token: Option<&str>) -> Answer {
        self.send(Method::GET, path, token, None).await
    }

    pub async fn post(&self, path: &str, token: Option<&str>, body: Value) -> Answer {
        self.send(Method::POST, path, token, Some(body)).await
    }

    /// An account put straight into the database; its password is [`PASSWORD`].
    pub async fn staff(&self, email: &str, role: &str) -> Uuid {
        let id = Uuid::now_v7();
        let hash = Argon2::default()
            .hash_password(PASSWORD.as_bytes())
            .unwrap()
            .to_string();
        sqlx::query(
            "INSERT INTO staff_users (id, email, name, password_hash, role) VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(id)
        .bind(email)
        .bind("Test person")
        .bind(hash)
        .bind(role)
        .execute(&self.db)
        .await
        .unwrap();
        id
    }

    pub async fn login(&self, email: &str, password: &str) -> Answer {
        self.post(
            "/admin/login",
            None,
            json!({ "email": email, "password": password }),
        )
        .await
    }

    /// A new account's session token.
    pub async fn signed_in(&self, email: &str, role: &str) -> String {
        self.staff(email, role).await;
        let answer = self.login(email, PASSWORD).await;
        assert_eq!(answer.status, 200, "{}", answer.body);
        answer.body["token"].as_str().unwrap().to_owned()
    }
}

pub async fn answer(request: reqwest::RequestBuilder) -> Answer {
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let text = response.text().await.unwrap();
    let body = serde_json::from_str(&text).unwrap_or(Value::String(text));
    Answer {
        status,
        body,
        headers,
    }
}

/// A made-up shop to buy from. Amounts are paisa.
pub struct Sold {
    pub admin: String,
    /// The public variant id the website uses.
    pub variant: String,
    pub product: String,
}

impl App {
    /// A published product with one variant: `price` paisa, `stock` pieces (`None` = not counted), made by a new
    /// owner.
    pub async fn on_sale(&self, title: &str, price: i64, stock: Option<i32>) -> Sold {
        let email = format!("{}@example.test", Uuid::now_v7().simple());
        let admin = self.signed_in(&email, "owner").await;
        self.product_of(&admin, title, price, stock).await
    }

    /// The same by an owner who is already signed in (signing in is limited).
    pub async fn product_of(
        &self,
        admin: &str,
        title: &str,
        price: i64,
        stock: Option<i32>,
    ) -> Sold {
        let made = self
            .post(
                "/admin/products",
                Some(admin),
                json!({ "title": title, "status": "published",
                        "variants": [{ "title": "Default", "price_paisa": price, "stock": stock }] }),
            )
            .await;
        assert_eq!(made.status, 200, "{}", made.body);
        let hex = |value: &Value| value.as_str().unwrap().replace('-', "");
        Sold {
            variant: format!(
                "variant_{}",
                hex(&made.body["product"]["variants"][0]["id"])
            ),
            product: made.body["product"]["id"].as_str().unwrap().to_owned(),
            admin: admin.to_owned(),
        }
    }

    /// A write the way the website does it, from a shopper's address.
    pub async fn store_post(&self, path: &str, body: Value) -> Answer {
        answer(
            self.raw(Method::POST, path)
                .header("x-publishable-api-key", PUBLISHABLE_KEY)
                .json(&body),
        )
        .await
    }

    pub async fn store_delete(&self, path: &str) -> Answer {
        answer(
            self.raw(Method::DELETE, path)
                .header("x-publishable-api-key", PUBLISHABLE_KEY),
        )
        .await
    }

    pub async fn new_cart(&self) -> String {
        let made = self
            .store_post("/store/carts", json!({ "region_id": "reg_png" }))
            .await;
        assert_eq!(made.status, 200, "{}", made.body);
        made.body["cart"]["id"].as_str().unwrap().to_owned()
    }

    pub async fn add_line(&self, cart: &str, variant: &str, quantity: i64) -> Answer {
        self.store_post(
            &format!("/store/carts/{cart}/line-items"),
            json!({ "variant_id": variant, "quantity": quantity }),
        )
        .await
    }

    /// A cart ready to be ordered: one line, an address in National Capital District and the matching delivery choice.
    pub async fn ready_cart(&self, variant: &str, quantity: i64) -> String {
        let cart = self.new_cart().await;
        let added = self.add_line(&cart, variant, quantity).await;
        assert_eq!(added.status, 200, "{}", added.body);
        self.fill(&cart).await;
        cart
    }

    pub async fn fill(&self, cart: &str) {
        let saved = self
            .store_post(
                &format!("/store/carts/{cart}"),
                json!({ "email": "+67571234567@phone.invalid", "shipping_address": address(),
                        "metadata": { "kc_note": "Call first", "kc_source": "web" } }),
            )
            .await;
        assert_eq!(saved.status, 200, "{}", saved.body);
        let chosen = self
            .store_post(
                &format!("/store/carts/{cart}/shipping-methods"),
                json!({ "option_id": "so_inside_dhaka" }),
            )
            .await;
        assert_eq!(chosen.status, 200, "{}", chosen.body);
    }

    /// Places the order, from the shopper at `ip`.
    pub async fn complete_from(&self, cart: &str, ip: &str) -> Answer {
        answer(
            self.raw(Method::POST, &format!("/store/carts/{cart}/complete"))
                .header("x-publishable-api-key", PUBLISHABLE_KEY)
                .header("x-forwarded-for", ip),
        )
        .await
    }

    pub async fn complete(&self, cart: &str) -> Answer {
        self.complete_from(cart, "198.51.100.1").await
    }

    pub async fn order(&self, order: &str, cart: &str) -> Answer {
        answer(
            self.raw(Method::GET, &format!("/store/orders/{order}"))
                .header("x-publishable-api-key", PUBLISHABLE_KEY)
                .header("x-kc-order-cart", cart),
        )
        .await
    }

    pub async fn cart(&self, cart: &str) -> Value {
        let got = self.store(&format!("/store/carts/{cart}")).await;
        assert_eq!(got.status, 200, "{}", got.body);
        got.body["cart"].clone()
    }
}

/// A made-up delivery address inside Dhaka.
pub fn address() -> Value {
    json!({ "first_name": "Sample", "last_name": "Buyer", "phone": "+675 7123-4567",
        "address_1": "House 1, Road 2", "address_2": "Sample area", "city": "National Capital District",
        "province": "Dhaka", "postal_code": "", "country_code": "bd" })
}
