//! The blog (spec/07 2.3, 3.3, rules 7, 8, 10, 11): the owner writes posts, the website reads the published ones. A
//! post's text is HTML from the editor and is cleaned by the server before it is saved.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::sync::Arc;

use common::{App, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

/// Saves a new post and gives back the answer's `post`.
async fn write(app: &App, admin: &str, mut body: Value) -> Value {
    body["key"] = json!(Uuid::now_v7());
    let made = app.post("/admin/blog-posts", Some(admin), body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["created"], true);
    made.body["post"].clone()
}

async fn change(app: &App, admin: &str, id: &Value, body: Value) -> Value {
    let changed = app
        .post(
            &format!("/admin/blog-posts/{}", id.as_str().unwrap()),
            Some(admin),
            body,
        )
        .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    changed.body["post"].clone()
}

fn slugs(list: &Value) -> Vec<&str> {
    list["posts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["slug"].as_str().unwrap())
        .collect()
}

#[sqlx::test]
async fn a_post_is_saved_once_for_one_key_and_its_html_is_cleaned(db: PgPool) {
    let (app, admin) = setup(db).await;
    let key = Uuid::now_v7();
    let body = json!({
        "key": key,
        "title": "  Caring for Dry Skin in Winter ",
        "excerpt": "Five small habits.",
        "content": "<h2>Why</h2><p onclick=\"steal()\">Cold air <script>alert(1)</script>dries the skin. \
                    <a href=\"javascript:alert(1)\">x</a> <a href=\"/products/sample-cream\">Sample cream</a></p>\
                    <img src=\"https://cdn.example.test/a.jpg\" onerror=\"steal()\">",
        "tags": ["skin", " winter ", "", "skin"],
        "author": "Sample Shop",
        "lang": "en",
        "seo_title": "Dry skin in winter",
        "seo_description": "Five habits",
    });
    let first = app
        .post("/admin/blog-posts", Some(&admin), body.clone())
        .await;
    let again = app.post("/admin/blog-posts", Some(&admin), body).await;
    assert_eq!(first.status, 200, "{}", first.body);
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(first.body["created"], true);
    assert_eq!(again.body["created"], false);
    let post = &first.body["post"];
    assert_eq!(again.body["post"]["id"], post["id"]);

    assert_eq!(post["title"], "Caring for Dry Skin in Winter");
    assert_eq!(post["slug"], "caring-for-dry-skin-in-winter");
    assert_eq!(post["status"], "draft");
    assert_eq!(post["published_at"], Value::Null);
    assert_eq!(post["tags"], json!(["skin", "winter"]));
    assert_eq!(
        post["content"],
        "<h2>Why</h2><p>Cold air dries the skin. <a rel=\"noopener noreferrer\">x</a> \
         <a href=\"/products/sample-cream\" rel=\"noopener noreferrer\">Sample cream</a></p>\
         <img src=\"https://cdn.example.test/a.jpg\">"
    );
    assert_eq!(post["reading_minutes"], 1);

    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM blog_posts")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(count, 1);

    // a change is cleaned too, and the website gets the cleaned text
    let id = post["id"].clone();
    let changed = change(
        &app,
        &admin,
        &id,
        json!({ "content": "<p style=\"x\">Now <iframe src=\"https://example.test\"></iframe>live</p>", "status": "published" }),
    )
    .await;
    assert_eq!(changed["content"], "<p>Now live</p>");
    let read = app
        .store("/store/blog-posts/caring-for-dry-skin-in-winter")
        .await;
    assert_eq!(read.status, 200, "{}", read.body);
    assert_eq!(read.body["post"]["content"], "<p>Now live</p>");
}

#[sqlx::test]
async fn drafts_and_posts_dated_later_stay_off_the_website(db: PgPool) {
    let (app, admin) = setup(db).await;
    let draft = write(&app, &admin, json!({ "title": "Draft one" })).await;
    let later = write(
        &app,
        &admin,
        json!({ "title": "Later one", "status": "published", "published_at": "2099-01-01T04:00:00Z" }),
    )
    .await;
    let earlier = write(
        &app,
        &admin,
        json!({ "title": "Earlier one", "status": "published", "published_at": "2026-01-02T04:00:00+06:00" }),
    )
    .await;
    assert_eq!(earlier["published_at"], "2026-01-01T22:00:00Z");
    // published with no date: today
    let now = write(
        &app,
        &admin,
        json!({ "title": "Now one", "status": "published", "published_at": null }),
    )
    .await;
    assert!(now["published_at"].is_string());

    let list = app.store("/store/blog-posts").await;
    assert_eq!(list.status, 200, "{}", list.body);
    assert_eq!(slugs(&list.body), ["now-one", "earlier-one"]);
    assert_eq!(list.body["count"], 2);
    assert_eq!(list.body["limit"], 12);
    assert_eq!(list.body["offset"], 0);
    assert!(list.body["posts"][0].get("content").is_none());
    assert_eq!(list.body["posts"][0]["reading_minutes"], 1);
    assert!(
        list.body["posts"][0]["id"]
            .as_str()
            .unwrap()
            .starts_with("post_")
    );
    for hidden in ["draft-one", "later-one"] {
        let one = app.store(&format!("/store/blog-posts/{hidden}")).await;
        assert_eq!((one.status, one.message()), (404, "Post not found"));
    }

    // publishing again keeps the first date; taking it off hides it; the draft goes out today
    let again = change(
        &app,
        &admin,
        &earlier["id"],
        json!({ "status": "published" }),
    )
    .await;
    assert_eq!(again["published_at"], "2026-01-01T22:00:00Z");
    change(&app, &admin, &earlier["id"], json!({ "status": "draft" })).await;
    let out = change(&app, &admin, &draft["id"], json!({ "status": "published" })).await;
    assert!(out["published_at"].is_string());
    // the date moved to the past: on the website now
    change(
        &app,
        &admin,
        &later["id"],
        json!({ "published_at": "2025-06-01T00:00:00Z" }),
    )
    .await;
    let list = app.store("/store/blog-posts").await;
    let mut shown = slugs(&list.body);
    shown.sort_unstable();
    assert_eq!(shown, ["draft-one", "later-one", "now-one"]);
    let one = app.store("/store/blog-posts/later-one").await;
    assert_eq!(one.status, 200);
    assert_eq!(one.body["post"]["status"], "published");
    assert_eq!(one.body["post"]["title"], "Later one");
}

#[sqlx::test]
async fn a_taken_web_address_gets_a_number(db: PgPool) {
    let (app, admin) = setup(db).await;
    let first = write(&app, &admin, json!({ "title": "Rice tips" })).await;
    let second = write(&app, &admin, json!({ "title": "Rice   Tips!" })).await;
    let typed = write(
        &app,
        &admin,
        json!({ "title": "Other", "slug": "Rice tips" }),
    )
    .await;
    assert_eq!(first["slug"], "rice-tips");
    assert_eq!(second["slug"], "rice-tips-2");
    assert_eq!(typed["slug"], "rice-tips-3");

    // keeping its own address is not a clash; asking for another's gives the next free one
    let same = change(
        &app,
        &admin,
        &first["id"],
        json!({ "slug": "rice-tips", "title": "New title" }),
    )
    .await;
    assert_eq!(same["slug"], "rice-tips");
    // as spec/07 2.3.1: the address asked for gets the number, not the title
    let moved = change(&app, &admin, &typed["id"], json!({ "slug": "rice-tips-2" })).await;
    assert_eq!(moved["slug"], "rice-tips-2-2");
    let emptied = change(&app, &admin, &typed["id"], json!({ "slug": "" })).await;
    assert_eq!(emptied["slug"], "other");

    // a Bangla address, as the website asks for it
    let bangla = write(
        &app,
        &admin,
        json!({ "title": "শীতের ত্বকের যত্ন", "lang": "bn", "status": "published" }),
    )
    .await;
    assert_eq!(bangla["slug"], "শীতের-ত্বকের-যত্ন");
    let encoded: String = "শীতের-ত্বকের-যত্ন"
        .bytes()
        .map(|b| format!("%{b:02X}"))
        .collect();
    let read = app.store(&format!("/store/blog-posts/{encoded}")).await;
    assert_eq!(read.status, 200, "{}", read.body);
    assert_eq!(read.body["post"]["lang"], "bn");

    // a deleted post frees its address
    let gone = app
        .send(
            Method::DELETE,
            &format!("/admin/blog-posts/{}", second["id"].as_str().unwrap()),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(gone.status, 200, "{}", gone.body);
    assert_eq!(gone.body, json!({ "id": second["id"], "deleted": true }));
    let reused = write(&app, &admin, json!({ "title": "Rice tips" })).await;
    assert_eq!(reused["slug"], "rice-tips-2");
}

#[sqlx::test]
async fn two_posts_with_one_title_at_the_same_moment_get_different_addresses(db: PgPool) {
    let (app, admin) = setup(db).await;
    let app = Arc::new(app);
    let tries: Vec<_> = (0..6)
        .map(|_| {
            let (app, admin) = (app.clone(), admin.clone());
            tokio::spawn(async move {
                app.post(
                    "/admin/blog-posts",
                    Some(&admin),
                    json!({ "key": Uuid::now_v7(), "title": "Same title" }),
                )
                .await
            })
        })
        .collect();
    let mut made = Vec::new();
    for one in tries {
        let answer = one.await.unwrap();
        assert_eq!(answer.status, 200, "{}", answer.body);
        made.push(answer.body["post"]["slug"].as_str().unwrap().to_owned());
    }
    made.sort_unstable();
    assert_eq!(
        made,
        [
            "same-title",
            "same-title-2",
            "same-title-3",
            "same-title-4",
            "same-title-5",
            "same-title-6"
        ]
    );

    // the same key sent many times at once is still one post
    let key = Uuid::now_v7();
    let tries: Vec<_> = (0..5)
        .map(|_| {
            let (app, admin) = (app.clone(), admin.clone());
            tokio::spawn(async move {
                app.post(
                    "/admin/blog-posts",
                    Some(&admin),
                    json!({ "key": key, "title": "Once" }),
                )
                .await
            })
        })
        .collect();
    let mut ids = Vec::new();
    for one in tries {
        let answer = one.await.unwrap();
        assert_eq!(answer.status, 200, "{}", answer.body);
        ids.push(answer.body["post"]["id"].clone());
    }
    ids.dedup();
    assert_eq!(ids.len(), 1);
}

#[sqlx::test]
async fn the_website_list_filters_by_topic_and_language_and_pages(db: PgPool) {
    let (app, admin) = setup(db).await;
    for (n, (tags, lang)) in [
        (json!(["Skin", "winter"]), "en"),
        (json!(["skin"]), "bn"),
        (json!(["hair"]), "en"),
    ]
    .into_iter()
    .enumerate()
    {
        write(
            &app,
            &admin,
            json!({ "title": format!("Post {n}"), "tags": tags, "lang": lang, "status": "published",
                    "published_at": format!("2026-0{}-01T00:00:00Z", n + 1) }),
        )
        .await;
    }
    let skin = app.store("/store/blog-posts?tag=skin").await.body;
    assert_eq!(slugs(&skin), ["post-1"]);
    assert_eq!(skin["count"], 1);
    let english = app.store("/store/blog-posts?lang=en").await.body;
    assert_eq!(slugs(&english), ["post-2", "post-0"]);
    // an unknown language is not a filter
    let any = app.store("/store/blog-posts?lang=fr").await.body;
    assert_eq!(any["count"], 3);
    let page = app.store("/store/blog-posts?limit=1&offset=1").await.body;
    assert_eq!(slugs(&page), ["post-1"]);
    assert_eq!(page["count"], 3);
    assert_eq!(page["limit"], 1);

    // at most 50 at a time
    for n in 0..50 {
        write(
            &app,
            &admin,
            json!({ "title": format!("More {n}"), "status": "published" }),
        )
        .await;
    }
    let big = app.store("/store/blog-posts?limit=200").await.body;
    assert_eq!(big["posts"].as_array().unwrap().len(), 50);
    assert_eq!(big["limit"], 50);
    assert_eq!(big["count"], 53);
}

#[sqlx::test]
async fn the_admin_list_searches_counts_and_names_the_topics(db: PgPool) {
    let (app, admin) = setup(db).await;
    write(
        &app,
        &admin,
        json!({ "title": "Winter skin", "tags": ["skin"] }),
    )
    .await;
    write(
        &app,
        &admin,
        json!({ "title": "Hair oil", "tags": ["hair", "oil"], "status": "published" }),
    )
    .await;
    let all = app.get("/admin/blog-posts", Some(&admin)).await;
    assert_eq!(all.status, 200, "{}", all.body);
    assert_eq!(slugs(&all.body), ["hair-oil", "winter-skin"]);
    assert_eq!(all.body["count"], 2);
    assert_eq!(
        all.body["counts"],
        json!({ "all": 2, "published": 1, "drafts": 1 })
    );
    assert_eq!(all.body["tags"], json!(["hair", "oil", "skin"]));
    assert!(all.body["posts"][0].get("content").is_none());

    let found = app.get("/admin/blog-posts?q=WINT", Some(&admin)).await.body;
    assert_eq!(slugs(&found), ["winter-skin"]);
    let drafts = app
        .get("/admin/blog-posts?status=draft", Some(&admin))
        .await
        .body;
    assert_eq!(slugs(&drafts), ["winter-skin"]);
    assert_eq!(drafts["count"], 1);
    let id = drafts["posts"][0]["id"].as_str().unwrap();
    let one = app
        .get(&format!("/admin/blog-posts/{id}"), Some(&admin))
        .await;
    assert_eq!(one.status, 200);
    assert_eq!(one.body["post"]["content"], "");
    let missing = app
        .get(
            &format!("/admin/blog-posts/{}", Uuid::now_v7()),
            Some(&admin),
        )
        .await;
    assert_eq!(missing.status, 404);
}

#[sqlx::test]
async fn wrong_values_are_refused_with_a_reason(db: PgPool) {
    let (app, admin) = setup(db).await;
    for (body, words) in [
        (json!({ "title": "  " }), "Give the post a title"),
        (json!({ "title": "A", "lang": "fr" }), "language"),
        (
            json!({ "title": "A", "status": "live" }),
            "draft or published",
        ),
        (json!({ "title": "A", "published_at": "tomorrow" }), "date"),
        (
            json!({ "title": "A", "cover_image": "javascript:alert(1)" }),
            "cover picture",
        ),
        (json!({ "title": "A", "tags": vec!["t"; 21] }), "topics"),
    ] {
        let mut body = body;
        body["key"] = json!(Uuid::now_v7());
        let refused = app.post("/admin/blog-posts", Some(&admin), body).await;
        assert_eq!(refused.status, 400, "{}", refused.body);
        assert!(refused.message().contains(words), "{}", refused.message());
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM blog_posts")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[sqlx::test]
async fn history_says_what_happened_to_a_post(db: PgPool) {
    let (app, admin) = setup(db).await;
    let post = write(&app, &admin, json!({ "title": "Sample news" })).await;
    // a draft's text saves are not each written down
    change(
        &app,
        &admin,
        &post["id"],
        json!({ "content": "<p>Some text</p>" }),
    )
    .await;
    change(&app, &admin, &post["id"], json!({ "status": "published" })).await;
    change(&app, &admin, &post["id"], json!({ "excerpt": "Short" })).await;
    change(&app, &admin, &post["id"], json!({ "status": "draft" })).await;
    let gone = app
        .send(
            Method::DELETE,
            &format!("/admin/blog-posts/{}", post["id"].as_str().unwrap()),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(gone.status, 200);
    let again = app
        .send(
            Method::DELETE,
            &format!("/admin/blog-posts/{}", post["id"].as_str().unwrap()),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(again.status, 404);

    let rows: Vec<(String, String, String)> =
        sqlx::query_as("SELECT kind, area, title FROM activity ORDER BY created_at, id")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert_eq!(
        rows,
        [
            ("blog.add", "settings", "Blog post Sample news: added"),
            (
                "blog.publish",
                "settings",
                "Blog post Sample news: published"
            ),
            ("blog.change", "settings", "Blog post Sample news: changed"),
            (
                "blog.publish",
                "settings",
                "Blog post Sample news: taken off the blog"
            ),
            ("blog.delete", "settings", "Blog post Sample news: deleted"),
        ]
        .map(|(a, b, c)| (a.to_owned(), b.to_owned(), c.to_owned()))
    );
}

#[sqlx::test]
async fn only_the_owner_writes_the_blog(db: PgPool) {
    let (app, admin) = setup(db).await;
    let post = write(&app, &admin, json!({ "title": "Owner only" })).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let one = format!("/admin/blog-posts/{}", post["id"].as_str().unwrap());
    for token in [Some(cashier.as_str()), None] {
        let expected = if token.is_some() { 403 } else { 401 };
        assert_eq!(app.get("/admin/blog-posts", token).await.status, expected);
        assert_eq!(app.get(&one, token).await.status, expected);
        assert_eq!(
            app.post(
                "/admin/blog-posts",
                token,
                json!({ "key": Uuid::now_v7(), "title": "No" })
            )
            .await
            .status,
            expected
        );
        assert_eq!(
            app.post(&one, token, json!({ "title": "No" })).await.status,
            expected
        );
        assert_eq!(
            app.send(Method::DELETE, &one, token, None).await.status,
            expected
        );
    }
    // the website needs its key
    assert_eq!(app.get("/store/blog-posts", None).await.status, 400);
}
