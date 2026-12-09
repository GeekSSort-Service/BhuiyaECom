//! Buyers' reviews (spec/06 2.5, 3.8, rule V; spec/08 §2.20): written on the website, waiting for the owner, then shown
//! with the product's stars. One review per phone and product; limits per address; votes counted once per address.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{App, PUBLISHABLE_KEY, answer, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

/// The id the website uses for a product the admin made.
fn store_id(product: &str) -> String {
    format!("prod_{}", product.replace('-', ""))
}

/// A website write from the shopper at `ip`.
async fn from(app: &App, ip: &str, path: &str, body: Value) -> common::Answer {
    answer(
        app.raw(Method::POST, path)
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .header("x-forwarded-for", ip)
            .json(&body),
    )
    .await
}

fn review(product: &str, phone: &str, rating: i64, body: &str) -> Value {
    json!({ "product_id": store_id(product), "name": "Sample Buyer", "phone": phone, "rating": rating,
            "title": "", "body": body })
}

/// Writes a review from its own address and gives back its id.
async fn write(app: &App, ip: &str, body: Value) -> String {
    let sent = from(app, ip, "/store/reviews", body).await;
    assert_eq!(sent.status, 200, "{}", sent.body);
    sent.body["review"]["id"].as_str().unwrap().to_owned()
}

async fn admin_list(app: &App, admin: &str, query: &str) -> Value {
    let list = app
        .get(&format!("/admin/reviews{query}"), Some(admin))
        .await;
    assert_eq!(list.status, 200, "{}", list.body);
    list.body
}

/// The admin's id of a website review id.
fn admin_id(public: &str) -> String {
    let hex = public.strip_prefix("rev_").unwrap();
    let id: uuid::Uuid = hex.parse().unwrap();
    id.to_string()
}

/// The website's answer for one product.
async fn read(app: &App, product: &str, query: &str) -> Value {
    let got = app
        .store(&format!(
            "/store/reviews?product_id={}{query}",
            store_id(product)
        ))
        .await;
    assert_eq!(got.status, 200, "{}", got.body);
    got.body
}

async fn set(app: &App, admin: &str, public: &str, body: Value) -> common::Answer {
    let id = admin_id(public);
    app.post(&format!("/admin/reviews/{id}"), Some(admin), body)
        .await
}

#[sqlx::test]
async fn a_review_waits_for_the_owner_then_shows_on_the_website(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let product = store_id(&soap.product);

    let sent = from(
        &app,
        "198.51.100.1",
        "/store/reviews",
        json!({ "product_id": product, "name": " Sample Buyer ", "phone": "+880 1712-345678", "rating": "4",
                "title": "Good soap", "body": "  Lathers well and smells mild.  " }),
    )
    .await;
    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body["published"], false);
    let shown = &sent.body["review"];
    assert!(shown["id"].as_str().unwrap().starts_with("rev_"));
    assert_eq!(shown["name"], "Sample Buyer");
    assert_eq!(shown["rating"], 4);
    assert_eq!(shown["body"], "Lathers well and smells mild.");
    assert_eq!(shown["verified"], false);
    assert_eq!(shown["helpful"], 0);
    assert!(shown.get("phone").is_none(), "the phone is never public");

    // nothing on the website until the owner publishes it
    let none = app
        .store(&format!("/store/reviews?product_id={product}"))
        .await;
    assert_eq!(none.status, 200, "{}", none.body);
    assert_eq!(none.body["count"], 0);
    assert_eq!(none.body["summary"]["count"], 0);

    let waiting = admin_list(&app, &soap.admin, "").await;
    assert_eq!(
        waiting["counts"],
        json!({ "pending": 1, "published": 0, "hidden": 0, "all": 1 })
    );
    let row = &waiting["reviews"][0];
    assert_eq!(row["phone"], "01712345678");
    assert_eq!(row["status"], "pending");
    assert_eq!(row["product"]["title"], "Soap");
    assert_eq!(row["product"]["id"], soap.product);

    let approved = set(
        &app,
        &soap.admin,
        shown["id"].as_str().unwrap(),
        json!({ "status": "published" }),
    )
    .await;
    assert_eq!(approved.status, 200, "{}", approved.body);
    assert_eq!(approved.body["review"]["status"], "published");

    let public = app
        .store(&format!("/store/reviews?product_id={product}"))
        .await;
    assert_eq!(public.body["count"], 1);
    assert_eq!(public.body["reviews"][0]["title"], "Good soap");
    assert!(public.body["reviews"][0].get("phone").is_none());
    assert_eq!(
        public.body["summary"],
        json!({ "average": 4, "count": 1, "histogram": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 0 }, "photos": 0 })
    );
    let summaries = app
        .store(&format!(
            "/store/reviews/summary?product_ids={product},prod_other"
        ))
        .await;
    assert_eq!(
        summaries.body,
        json!({ "summaries": { product.clone(): { "average": 4, "count": 1 } } })
    );

    // History says who published it
    let history: Vec<(String, String)> =
        sqlx::query_as("SELECT kind, title FROM activity WHERE area = 'customers'")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        history,
        [(
            "review.change".to_owned(),
            "Review of Soap by Sample Buyer".to_owned()
        )]
    );
}

#[sqlx::test]
async fn the_website_is_told_what_is_wrong(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let good = || {
        review(
            &soap.product,
            "01712345678",
            5,
            "Lathers well and smells mild.",
        )
    };

    let no_product = app.store("/store/reviews").await;
    assert_eq!(
        (no_product.status, no_product.message()),
        (400, "product_id is required")
    );

    let mut wrong_phone = good();
    wrong_phone["phone"] = json!("12345");
    let mut short = good();
    short["body"] = json!("Nice");
    let mut stars = good();
    stars["rating"] = json!(6);
    let mut unknown = good();
    unknown["product_id"] = json!("prod_0198f3a0000000000000000000000000");
    let mut too_many_photos = good();
    too_many_photos["images"] = json!(["a", "b", "c", "d", "e"]);
    for (body, status, message) in [
        (
            wrong_phone,
            400,
            "Please enter a valid Bangladeshi mobile number",
        ),
        (short, 400, "Please write at least a sentence"),
        (stars, 400, "Please choose 1 to 5 stars"),
        (unknown, 404, "Product not found"),
        (too_many_photos, 400, "Up to 4 photos"),
    ] {
        let refused = from(&app, "198.51.100.2", "/store/reviews", body).await;
        assert_eq!(
            (refused.status, refused.message()),
            (status, message),
            "{}",
            refused.body
        );
    }
    // a refused review is not counted against the address
    let fine = from(&app, "198.51.100.2", "/store/reviews", good()).await;
    assert_eq!(fine.status, 200, "{}", fine.body);

    // a draft product cannot be reviewed
    sqlx::query("UPDATE products SET status = 'draft'")
        .execute(&app.db)
        .await
        .unwrap();
    let mut other = good();
    other["phone"] = json!("01812345678");
    let hidden = from(&app, "198.51.100.3", "/store/reviews", other).await;
    assert_eq!(hidden.status, 404, "{}", hidden.body);
}

#[sqlx::test]
async fn one_review_per_phone_and_product_even_when_sent_at_once(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let first = write(
        &app,
        "198.51.100.1",
        review(
            &soap.product,
            "01712345678",
            5,
            "Lathers well and smells mild.",
        ),
    )
    .await;

    // the same review sent again (a second press, a dropped connection) is the same review
    let again = write(
        &app,
        "198.51.100.1",
        review(
            &soap.product,
            "01712345678",
            5,
            "Lathers well and smells mild.",
        ),
    )
    .await;
    assert_eq!(again, first);

    // a different one from the same phone, however it is written, is refused
    let second = from(
        &app,
        "198.51.100.2",
        "/store/reviews",
        review(
            &soap.product,
            "৮৮০১৭১২৩৪৫৬৭৮",
            1,
            "Changed my mind about it.",
        ),
    )
    .await;
    assert_eq!(
        (second.status, second.message()),
        (400, "You've already reviewed this product")
    );

    // another phone, sent several times at the same moment: one review
    let app = Arc::new(app);
    let tries: Vec<_> = (0..6)
        .map(|n| {
            let app = app.clone();
            let body = review(
                &soap.product,
                "01812345678",
                4,
                &format!("Fine soap, try number {n}."),
            );
            tokio::spawn(async move {
                from(
                    &app,
                    &format!("198.51.100.{}", 10 + n),
                    "/store/reviews",
                    body,
                )
                .await
                .status
            })
        })
        .collect();
    let mut statuses = Vec::new();
    for one in tries {
        statuses.push(one.await.unwrap());
    }
    statuses.sort_unstable();
    assert_eq!(statuses, [200, 400, 400, 400, 400, 400]);
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM reviews")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(rows, 2);
}

#[sqlx::test]
async fn only_pictures_uploaded_to_this_shop_are_kept(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let ours = "http://shop.test/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg";
    let mut body = review(
        &soap.product,
        "01712345678",
        5,
        "Lathers well and smells mild.",
    );
    body["images"] = json!([
        ours,
        "https://elsewhere.test/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg",
        "http://shop.test/static/page.html",
        "http://shop.test/../secret"
    ]);

    let sent = from(&app, "198.51.100.1", "/store/reviews", body).await;

    assert_eq!(sent.status, 200, "{}", sent.body);
    assert_eq!(sent.body["review"]["images"], json!([ours]));
    let stored: Vec<String> = sqlx::query_scalar("SELECT unnest(images) FROM reviews")
        .fetch_all(&app.db)
        .await
        .unwrap();
    assert_eq!(stored, ["/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg"]);
}

#[sqlx::test]
async fn one_address_can_write_five_reviews_in_ten_minutes(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    for n in 0..5 {
        write(
            &app,
            "198.51.100.1",
            review(
                &soap.product,
                &format!("0171234567{n}"),
                5,
                "Lathers well and smells mild.",
            ),
        )
        .await;
    }

    let sixth = from(
        &app,
        "198.51.100.1",
        "/store/reviews",
        review(
            &soap.product,
            "01712345679",
            5,
            "Lathers well and smells mild.",
        ),
    )
    .await;
    let elsewhere = from(
        &app,
        "198.51.100.2",
        "/store/reviews",
        review(
            &soap.product,
            "01712345679",
            5,
            "Lathers well and smells mild.",
        ),
    )
    .await;

    assert_eq!(sixth.status, 429, "{}", sixth.body);
    assert_eq!(elsewhere.status, 200, "{}", elsewhere.body);
}

#[sqlx::test]
async fn a_helpful_vote_counts_once_per_address_and_none_is_lost(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let id = write(
        &app,
        "198.51.100.1",
        review(
            &soap.product,
            "01712345678",
            5,
            "Lathers well and smells mild.",
        ),
    )
    .await;
    let path = format!("/store/reviews/{id}/helpful");

    // not published yet
    let waiting = from(&app, "198.51.100.1", &path, json!({})).await;
    assert_eq!((waiting.status, waiting.message()), (404, "Not found"));
    let unknown = from(
        &app,
        "198.51.100.1",
        "/store/reviews/rev_x/helpful",
        json!({}),
    )
    .await;
    assert_eq!(unknown.status, 404);

    set(&app, &soap.admin, &id, json!({ "status": "published" })).await;
    let one = from(&app, "198.51.100.1", &path, json!({})).await;
    assert_eq!(one.body, json!({ "helpful": 1 }));
    let same = from(&app, "198.51.100.1", &path, json!({})).await;
    assert_eq!(same.body, json!({ "helpful": 1 }));

    let app = Arc::new(app);
    let votes: Vec<_> = (0..20)
        .map(|n| {
            let (app, path) = (app.clone(), path.clone());
            tokio::spawn(async move {
                from(&app, &format!("203.0.113.{n}"), &path, json!({}))
                    .await
                    .status
            })
        })
        .collect();
    for vote in votes {
        assert_eq!(vote.await.unwrap(), 200);
    }
    let shown = app
        .store(&format!(
            "/store/reviews?product_id={}",
            store_id(&soap.product)
        ))
        .await;
    assert_eq!(shown.body["reviews"][0]["helpful"], 21);
}

#[sqlx::test]
async fn one_address_can_vote_thirty_times_in_ten_minutes(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let id = write(
        &app,
        "198.51.100.1",
        review(
            &soap.product,
            "01712345678",
            5,
            "Lathers well and smells mild.",
        ),
    )
    .await;
    set(&app, &soap.admin, &id, json!({ "status": "published" })).await;
    let path = format!("/store/reviews/{id}/helpful");

    for _ in 0..30 {
        let vote = from(&app, "198.51.100.7", &path, json!({})).await;
        assert_eq!(vote.status, 200, "{}", vote.body);
    }
    let refused = from(&app, "198.51.100.7", &path, json!({})).await;
    let elsewhere = from(&app, "198.51.100.8", &path, json!({})).await;

    assert_eq!(refused.status, 429, "{}", refused.body);
    assert_eq!(elsewhere.body, json!({ "helpful": 2 }));
}

#[sqlx::test]
async fn the_website_can_sort_filter_and_page(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let photo = "http://shop.test/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg";
    let mut ids = Vec::new();
    for (n, rating) in [5, 4, 4, 2].into_iter().enumerate() {
        let mut body = review(
            &soap.product,
            &format!("0171234567{n}"),
            rating,
            "Lathers well and smells mild.",
        );
        if rating == 2 {
            body["images"] = json!([photo]);
        }
        let id = write(&app, &format!("198.51.100.{n}"), body).await;
        set(&app, &soap.admin, &id, json!({ "status": "published" })).await;
        ids.push(id);
    }
    // a hidden one counts nowhere
    let hidden = write(
        &app,
        "198.51.100.9",
        review(
            &soap.product,
            "01912345678",
            1,
            "Lathers well and smells mild.",
        ),
    )
    .await;
    set(&app, &soap.admin, &hidden, json!({ "status": "hidden" })).await;
    let newest = ids.last().unwrap();

    let all = read(&app, &soap.product, "").await;
    assert_eq!(all["count"], 4);
    // 15 stars from 4 reviews: 3.75, shown as 3.8 (a plain JSON number)
    assert_eq!(all["summary"]["average"].to_string(), "3.8");
    assert_eq!(
        all["summary"]["histogram"],
        json!({ "1": 0, "2": 1, "3": 0, "4": 2, "5": 1 })
    );
    assert_eq!(
        (&all["summary"]["count"], &all["summary"]["photos"]),
        (&json!(4), &json!(1))
    );
    assert_eq!(
        all["photos"],
        json!([{ "url": photo, "review_id": newest, "rating": 2, "name": "Sample Buyer" }])
    );
    // newest first
    assert_eq!(&all["reviews"][0]["id"], newest);

    let low = read(&app, &soap.product, "&sort=low&limit=2").await;
    let ratings: Vec<&Value> = low["reviews"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| &r["rating"])
        .collect();
    assert_eq!(ratings, [&json!(2), &json!(4)]);
    assert_eq!(low["count"], 4);

    let high = read(&app, &soap.product, "&sort=high&offset=1&limit=1").await;
    assert_eq!(high["reviews"][0]["rating"], 4);

    let fours = read(&app, &soap.product, "&rating=4").await;
    assert_eq!(fours["count"], 2);
    // the summary is of the whole product, whatever the filter
    assert_eq!(fours["summary"]["count"], 4);

    let with_photos = read(&app, &soap.product, "&with_photos=true").await;
    assert_eq!(with_photos["count"], 1);
    assert_eq!(with_photos["reviews"][0]["images"], json!([photo]));

    let wrong = app
        .store(&format!(
            "/store/reviews?product_id={}&rating=9",
            store_id(&soap.product)
        ))
        .await;
    assert_eq!(wrong.status, 400);
}

#[sqlx::test]
async fn the_owner_publishes_hides_and_replies(db: PgPool) {
    let app = app(db).await;
    let soap = app.on_sale("Soap", 11_500, None).await;
    let id = write(
        &app,
        "198.51.100.1",
        review(
            &soap.product,
            "01712345678",
            3,
            "Lathers well, smell is too strong.",
        ),
    )
    .await;

    let replied = set(
        &app,
        &soap.admin,
        &id,
        json!({ "status": "published", "reply": "  Thank you, we will pass it on.  " }),
    )
    .await;
    assert_eq!(replied.status, 200, "{}", replied.body);
    assert_eq!(
        replied.body["review"]["reply"],
        "Thank you, we will pass it on."
    );
    let public = app
        .store(&format!(
            "/store/reviews?product_id={}",
            store_id(&soap.product)
        ))
        .await;
    assert_eq!(
        public.body["reviews"][0]["reply"],
        "Thank you, we will pass it on."
    );

    // an empty reply takes it away; the words of the review stay as written
    let cleared = set(
        &app,
        &soap.admin,
        &id,
        json!({ "reply": "", "body": "Changed" }),
    )
    .await;
    assert_eq!(cleared.status, 200, "{}", cleared.body);
    assert_eq!(cleared.body["review"]["reply"], Value::Null);
    assert_eq!(
        cleared.body["review"]["body"],
        "Lathers well, smell is too strong."
    );

    let hidden = set(&app, &soap.admin, &id, json!({ "status": "hidden" })).await;
    assert_eq!(hidden.body["review"]["status"], "hidden");
    let gone = app
        .store(&format!(
            "/store/reviews?product_id={}",
            store_id(&soap.product)
        ))
        .await;
    assert_eq!(gone.body["count"], 0);

    for wrong in [
        json!({ "status": "deleted" }),
        json!({ "reply": "r".repeat(1001) }),
    ] {
        let refused = set(&app, &soap.admin, &id, wrong.clone()).await;
        assert_eq!(refused.status, 400, "{wrong}: {}", refused.body);
    }
    let missing = app
        .post(
            "/admin/reviews/0198f3a0-0000-7000-8000-000000000000",
            Some(&soap.admin),
            json!({ "status": "hidden" }),
        )
        .await;
    assert_eq!(missing.status, 404);

    // the owner's filters
    assert_eq!(
        admin_list(&app, &soap.admin, "?status=hidden").await["count"],
        1
    );
    assert_eq!(
        admin_list(&app, &soap.admin, "?status=pending").await["count"],
        0
    );
    assert_eq!(
        admin_list(&app, &soap.admin, "?status=all&q=strong").await["count"],
        1
    );
    assert_eq!(
        admin_list(&app, &soap.admin, "?status=all&q=nothing+like").await["count"],
        0
    );
    assert_eq!(
        admin_list(&app, &soap.admin, "?status=all&rating=3").await["count"],
        1
    );
    assert_eq!(
        app.get("/admin/reviews?status=gone", Some(&soap.admin))
            .await
            .status,
        400
    );

    let lines: Vec<String> = sqlx::query_scalar(
        "SELECT detail FROM activity WHERE kind = 'review.change' ORDER BY created_at",
    )
    .fetch_all(&app.db)
    .await
    .unwrap();
    assert_eq!(
        lines,
        [
            "Published · Reply: Thank you, we will pass it on.",
            "Reply taken away",
            "Hidden"
        ]
    );
}

#[sqlx::test]
async fn only_the_owner_sees_and_changes_reviews(db: PgPool) {
    let app = app(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;

    for (method, path) in [
        (Method::GET, "/admin/reviews"),
        (
            Method::POST,
            "/admin/reviews/0198f3a0-0000-7000-8000-000000000000",
        ),
    ] {
        let body = (method == Method::POST).then(|| json!({ "status": "hidden" }));
        let nobody = app.send(method.clone(), path, None, body.clone()).await;
        let staff = app.send(method, path, Some(&cashier), body).await;
        assert_eq!(nobody.status, 401, "{path}");
        assert_eq!(staff.status, 403, "{path}");
    }
}

#[sqlx::test]
async fn the_website_addresses_need_the_publishable_key(db: PgPool) {
    let app = app(db).await;
    for (method, path) in [
        (Method::GET, "/store/reviews?product_id=prod_x"),
        (Method::GET, "/store/reviews/summary?product_ids=prod_x"),
        (Method::POST, "/store/reviews"),
        (Method::POST, "/store/reviews/rev_x/helpful"),
    ] {
        let refused = answer(app.raw(method, path).json(&json!({}))).await;
        assert_eq!(refused.status, 400, "{path}");
        assert_eq!(
            refused.message(),
            "Publishable API key required in the request header: x-publishable-api-key"
        );
    }
}
