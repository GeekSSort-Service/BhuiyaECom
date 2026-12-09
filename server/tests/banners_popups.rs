//! Banners and popups (spec/07 §2.1, §2.2, §3.1, §3.2, rules 1-6; spec/08 §2.15, §2.16): the owner adds them, the
//! website reads only the live ones. No money or stock, but a double press of Save must still add one, so the repeat
//! and two presses at once are tried.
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

const PICTURE: &str = "/static/0192f0c6a1b27c3d8e4f5a6b7c8d9e0f.jpg";
const PHONE_PICTURE: &str = "/static/0192f0c6a1b27c3d8e4f5a6b7c8d9e1a.webp";

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

fn banner(title: &str, placement: &str) -> Value {
    json!({ "title": title, "image": PICTURE, "placement": placement, "key": Uuid::now_v7() })
}

fn with(mut body: Value, extra: Value) -> Value {
    for (name, value) in extra.as_object().unwrap() {
        body[name] = value.clone();
    }
    body
}

async fn add(app: &App, admin: &str, path: &str, body: Value) -> Value {
    let answer = app.post(path, Some(admin), body).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    assert_eq!(answer.body["created"], true);
    answer.body
}

async fn add_banner(app: &App, admin: &str, body: Value) -> String {
    add(app, admin, "/admin/banners", body).await["banner"]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn add_popup(app: &App, admin: &str, body: Value) -> String {
    add(app, admin, "/admin/popups", body).await["popup"]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn popup(headline: &str) -> Value {
    json!({ "headline": headline, "trigger": "delay", "key": Uuid::now_v7() })
}

/// `now` moved by `hours`, as the API takes it.
fn hours_from_now(hours: i64) -> String {
    (chrono::Utc::now() + chrono::Duration::hours(hours)).to_rfc3339()
}

fn titles(list: &Value, field: &str) -> Vec<String> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|item| item[field].as_str().unwrap().to_owned())
        .collect()
}

fn keys(item: &Value) -> Vec<String> {
    let mut names: Vec<String> = item.as_object().unwrap().keys().cloned().collect();
    names.sort();
    names
}

async fn admin_banners(app: &App, admin: &str) -> Value {
    let answer = app.get("/admin/banners", Some(admin)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body["banners"].clone()
}

async fn admin_popups(app: &App, admin: &str) -> Value {
    let answer = app.get("/admin/popups", Some(admin)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body["popups"].clone()
}

async fn website(app: &App, path: &str, name: &str) -> Value {
    let answer = app.store(path).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body[name].clone()
}

// ── banners ─────────────────────────────────────────────────────────

#[sqlx::test]
async fn a_banner_is_added_listed_and_shown_on_the_website(db: PgPool) {
    let (app, admin) = setup(db).await;
    let slide = add(
        &app,
        &admin,
        "/admin/banners",
        with(
            banner("Winter sale", "slide"),
            json!({ "link": " /categories/winter ", "button_label": " See the sale ", "rank": 2 }),
        ),
    )
    .await["banner"]
        .clone();
    assert_eq!(slide["title"], "Winter sale");
    assert_eq!(slide["link"], "/categories/winter");
    assert_eq!(slide["button_label"], "See the sale");
    assert_eq!(slide["placement"], "slide");
    // new banners start on, with no dates
    assert_eq!(slide["active"], true);
    assert_eq!(slide["starts_at"], Value::Null);
    assert_eq!(slide["state"], "live");
    assert_eq!(
        slide["image"],
        json!({ "path": PICTURE, "url": format!("http://shop.test{PICTURE}") })
    );

    // a pill is words only, and a poster can have a phone picture
    add_banner(
        &app,
        &admin,
        json!({ "title": "Eid", "placement": "pill", "link": "https://example.test/eid", "key": Uuid::now_v7() }),
    )
    .await;
    add_banner(
        &app,
        &admin,
        with(
            banner("Free delivery", "after_hero"),
            json!({ "image_mobile": PHONE_PICTURE, "rank": 1, "button_label": "Not for posters" }),
        ),
    )
    .await;

    // lower rank first
    let listed = admin_banners(&app, &admin).await;
    assert_eq!(
        titles(&listed, "title"),
        ["Eid", "Free delivery", "Winter sale"]
    );
    let poster = &listed[1];
    // only a slide has a button
    assert_eq!(poster["button_label"], Value::Null);
    assert_eq!(poster["image_mobile"]["path"], PHONE_PICTURE);

    let shown = website(&app, "/store/banners", "banners").await;
    assert_eq!(
        titles(&shown, "title"),
        ["Eid", "Free delivery", "Winter sale"]
    );
    // exactly what the storefront reads: nothing of the admin's
    for item in shown.as_array().unwrap() {
        assert_eq!(
            keys(item),
            [
                "button_label",
                "id",
                "image",
                "image_mobile",
                "link",
                "placement",
                "title"
            ]
        );
    }
    assert_eq!(shown[0]["image"], "");
    assert_eq!(shown[0]["image_mobile"], Value::Null);
    assert_eq!(shown[0]["link"], "https://example.test/eid");
    assert_eq!(
        shown[1]["image_mobile"],
        format!("http://shop.test{PHONE_PICTURE}")
    );
    assert_eq!(shown[2]["image"], format!("http://shop.test{PICTURE}"));
    assert_eq!(shown[2]["button_label"], "See the sale");
}

#[sqlx::test]
async fn only_live_banners_reach_the_website(db: PgPool) {
    let (app, admin) = setup(db).await;
    let cases = [
        ("Open both ends", json!({}), "live"),
        (
            "Inside its dates",
            json!({ "starts_at": hours_from_now(-1), "ends_at": hours_from_now(1) }),
            "live",
        ),
        (
            "Starts tomorrow",
            json!({ "starts_at": hours_from_now(24) }),
            "scheduled",
        ),
        (
            "Ended yesterday",
            json!({ "ends_at": hours_from_now(-24) }),
            "ended",
        ),
        ("Switched off", json!({ "active": false }), "off"),
    ];
    for (title, extra, _) in &cases {
        add_banner(
            &app,
            &admin,
            with(banner(title, "after_hero"), extra.clone()),
        )
        .await;
    }

    let listed = admin_banners(&app, &admin).await;
    for (title, _, state) in &cases {
        let found = listed
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["title"] == *title)
            .unwrap();
        assert_eq!(found["state"], *state, "{title}");
    }
    let mut shown = titles(&website(&app, "/store/banners", "banners").await, "title");
    shown.sort();
    assert_eq!(shown, ["Inside its dates", "Open both ends"]);
}

#[sqlx::test]
async fn what_is_not_a_banner_is_refused(db: PgPool) {
    let (app, admin) = setup(db).await;
    for body in [
        // a picture is needed everywhere but in the menu
        json!({ "title": "No picture", "placement": "after_hero", "key": Uuid::now_v7() }),
        with(banner("x", "after_hero"), json!({ "image": "" })),
        // only pictures sent to this shop
        with(
            banner("x", "after_hero"),
            json!({ "image": "https://elsewhere.test/a.jpg" }),
        ),
        with(
            banner("x", "after_hero"),
            json!({ "image_mobile": "/static/../secret" }),
        ),
        // a link is a page of the shop or an https address
        with(
            banner("x", "after_hero"),
            json!({ "link": "javascript:alert(1)" }),
        ),
        with(
            banner("x", "after_hero"),
            json!({ "link": "//elsewhere.test" }),
        ),
        with(
            banner("x", "after_hero"),
            json!({ "link": "http://elsewhere.test" }),
        ),
        banner("x", "sidebar"),
        // these places are no longer on the home page: a banner there would show nowhere
        banner("x", "after_reviews"),
        banner("x", "after_order_story"),
        banner("", "after_hero"),
        banner(&"x".repeat(201), "after_hero"),
        with(
            banner("x", "slide"),
            json!({ "button_label": "x".repeat(41) }),
        ),
        with(banner("x", "after_hero"), json!({ "rank": -1 })),
        with(
            banner("x", "after_hero"),
            json!({ "starts_at": "tomorrow" }),
        ),
        with(
            banner("x", "after_hero"),
            json!({ "starts_at": hours_from_now(2), "ends_at": hours_from_now(1) }),
        ),
        json!({ "title": "No key", "image": PICTURE, "placement": "after_hero" }),
    ] {
        let refused = app.post("/admin/banners", Some(&admin), body.clone()).await;
        assert_eq!(refused.status, 400, "{body}: {}", refused.body);
        assert!(!refused.message().is_empty());
    }
    assert_eq!(admin_banners(&app, &admin).await, json!([]));
}

#[sqlx::test]
async fn a_banner_change_touches_only_what_is_sent(db: PgPool) {
    let (app, admin) = setup(db).await;
    let id = add_banner(
        &app,
        &admin,
        with(
            banner("Poster", "after_hero"),
            json!({ "link": "/store", "image_mobile": PHONE_PICTURE, "rank": 3 }),
        ),
    )
    .await;
    let path = format!("/admin/banners/{id}");

    // the list's switch sends only this
    let off = app
        .post(&path, Some(&admin), json!({ "active": false }))
        .await;
    assert_eq!(off.status, 200, "{}", off.body);
    let off = &off.body["banner"];
    assert_eq!(off["active"], false);
    assert_eq!(off["state"], "off");
    assert_eq!(off["link"], "/store");
    assert_eq!(off["rank"], 3);
    assert_eq!(website(&app, "/store/banners", "banners").await, json!([]));

    // the picture of a poster cannot be taken away (spec/07 open question 2)
    for body in [
        json!({ "image": null }),
        json!({ "link": "javascript:x" }),
        json!({ "placement": "after_reviews" }),
        json!({ "ends_at": hours_from_now(-1), "starts_at": hours_from_now(1) }),
        json!({ "title": " " }),
    ] {
        let refused = app.post(&path, Some(&admin), body.clone()).await;
        assert_eq!(refused.status, 400, "{body}: {}", refused.body);
    }

    // `null` takes a link away; a place without a phone picture drops it
    let moved = app
        .post(
            &path,
            Some(&admin),
            json!({ "link": null, "placement": "deals", "active": true }),
        )
        .await;
    assert_eq!(moved.status, 200, "{}", moved.body);
    assert_eq!(moved.body["banner"]["link"], Value::Null);
    assert_eq!(moved.body["banner"]["image_mobile"], Value::Null);
    assert_eq!(moved.body["banner"]["image"]["path"], PICTURE);

    // a pill keeps no picture
    let pill = app
        .post(
            &path,
            Some(&admin),
            json!({ "placement": "pill", "title": "Sale" }),
        )
        .await;
    assert_eq!(pill.status, 200, "{}", pill.body);
    assert_eq!(pill.body["banner"]["image"], Value::Null);
    // and going back to a picture place needs one
    let back = app
        .post(&path, Some(&admin), json!({ "placement": "after_hero" }))
        .await;
    assert_eq!(back.status, 400, "{}", back.body);

    let missing = format!("/admin/banners/{}", Uuid::now_v7());
    for wrong in [missing.as_str(), "/admin/banners/not-an-id"] {
        let answer = app
            .post(wrong, Some(&admin), json!({ "active": true }))
            .await;
        assert_eq!(answer.status, 404, "{wrong}");
    }

    let gone = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(gone.status, 204, "{}", gone.body);
    assert_eq!(admin_banners(&app, &admin).await, json!([]));
    assert_eq!(website(&app, "/store/banners", "banners").await, json!([]));
    let again = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(again.status, 404);
    let after = app
        .post(&path, Some(&admin), json!({ "active": true }))
        .await;
    assert_eq!(after.status, 404);
}

#[sqlx::test]
async fn one_press_of_save_adds_one_banner_and_one_popup(db: PgPool) {
    let (app, admin) = setup(db).await;
    let body = banner("Once", "strip");
    let first = add(&app, &admin, "/admin/banners", body.clone()).await;
    let again = app.post("/admin/banners", Some(&admin), body).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["banner"]["id"], first["banner"]["id"]);

    // two presses at the same moment
    let app = Arc::new(app);
    for (path, body) in [
        ("/admin/banners", banner("Raced", "deals")),
        ("/admin/popups", popup("Raced")),
    ] {
        let answers = futures_both(&app, &admin, path, body).await;
        let mut created: Vec<bool> = answers
            .iter()
            .map(|a| {
                assert_eq!(a.status, 200, "{}", a.body);
                a.body["created"].as_bool().unwrap()
            })
            .collect();
        created.sort_unstable();
        assert_eq!(created, [false, true], "{path}");
    }
    assert_eq!(
        admin_banners(&app, &admin).await.as_array().unwrap().len(),
        2
    );
    assert_eq!(
        admin_popups(&app, &admin).await.as_array().unwrap().len(),
        1
    );
}

async fn futures_both(app: &Arc<App>, admin: &str, path: &str, body: Value) -> Vec<common::Answer> {
    let mut tasks = Vec::new();
    for _ in 0..2 {
        let app = Arc::clone(app);
        let (admin, path, body) = (admin.to_owned(), path.to_owned(), body.clone());
        tasks.push(tokio::spawn(async move {
            app.post(&path, Some(&admin), body).await
        }));
    }
    let mut answers = Vec::new();
    for task in tasks {
        answers.push(task.await.unwrap());
    }
    answers
}

// ── popups ──────────────────────────────────────────────────────────

/// A shop discount code that is on; gives back its id.
async fn discount_code(app: &App, admin: &str, code: &str) -> String {
    let made = app
        .post(
            "/admin/discounts",
            Some(admin),
            json!({ "code": code, "kind": "percent", "percent": 10, "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["discount"]["id"].as_str().unwrap().to_owned()
}

#[sqlx::test]
async fn a_popup_code_must_be_a_code_of_the_shop_that_is_on(db: PgPool) {
    let (app, admin) = setup(db).await;
    let typo = app
        .post(
            "/admin/popups",
            Some(&admin),
            json!({ "headline": "Sale", "code": "EID1O", "trigger": "delay", "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(typo.status, 400, "{}", typo.body);
    assert_eq!(
        typo.message(),
        "There is no discount code EID1O that is on: make it under Discount codes first"
    );
    assert_eq!(typo.body["fields"][0]["field"], "code");

    let id = discount_code(&app, &admin, "EID10").await;
    let made = app
        .post(
            "/admin/popups",
            Some(&admin),
            json!({ "headline": "Sale", "code": "eid10", "trigger": "delay", "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    let popup = made.body["popup"]["id"].as_str().unwrap().to_owned();

    // the code is switched off later: the popup can still be edited, but not given another code that is off
    let off = app
        .post(
            &format!("/admin/discounts/{id}"),
            Some(&admin),
            json!({ "active": false }),
        )
        .await;
    assert_eq!(off.status, 200, "{}", off.body);
    let edited = app
        .post(
            &format!("/admin/popups/{popup}"),
            Some(&admin),
            json!({ "headline": "Big sale" }),
        )
        .await;
    assert_eq!(edited.status, 200, "{}", edited.body);
    let other = app
        .post(
            &format!("/admin/popups/{popup}"),
            Some(&admin),
            json!({ "code": "NOPE" }),
        )
        .await;
    assert_eq!(other.status, 400, "{}", other.body);
    // taking the code away is always allowed
    let none = app
        .post(
            &format!("/admin/popups/{popup}"),
            Some(&admin),
            json!({ "code": null }),
        )
        .await;
    assert_eq!(none.status, 200, "{}", none.body);
    assert_eq!(none.body["popup"]["code"], Value::Null);
}

#[sqlx::test]
async fn a_popup_starts_hidden_and_shows_once_switched_on(db: PgPool) {
    let (app, admin) = setup(db).await;
    discount_code(&app, &admin, "EID10").await;
    let long = "A very long headline that goes on and on, well past sixty letters in all";
    let made = add(
        &app,
        &admin,
        "/admin/popups",
        json!({ "headline": long, "body": "  ", "code": " eid10 ", "trigger": "exit_intent", "key": Uuid::now_v7() }),
    )
    .await["popup"]
        .clone();
    assert_eq!(made["active"], false);
    assert_eq!(made["state"], "off");
    // the name is the start of the headline when none is given
    assert_eq!(made["name"], long.chars().take(60).collect::<String>());
    assert_eq!(made["body"], Value::Null);
    assert_eq!(made["code"], "EID10");
    assert_eq!(made["delay_seconds"], 6);
    assert_eq!(made["frequency_days"], 7);
    assert_eq!(made["pages"], json!(["all"]));
    assert_eq!(made["theme"], "green");
    assert_eq!(
        made["style"],
        json!({ "picture": "top", "align": "left", "button": "filled" })
    );
    assert_eq!(website(&app, "/store/popups", "popups").await, json!([]));

    let id = made["id"].as_str().unwrap();
    let on = app
        .post(
            &format!("/admin/popups/{id}"),
            Some(&admin),
            json!({ "active": true, "image": PICTURE, "cta_url": "/store", "cta_label": "Shop now",
                    "pages": ["product", "home", "product"], "theme": "ink",
                    "style": { "picture": "side", "align": "center", "button": "outline" } }),
        )
        .await;
    assert_eq!(on.status, 200, "{}", on.body);
    assert_eq!(on.body["popup"]["state"], "live");
    // unchanged when not sent
    assert_eq!(on.body["popup"]["code"], "EID10");
    assert_eq!(on.body["popup"]["pages"], json!(["home", "product"]));

    let shown = website(&app, "/store/popups", "popups").await;
    assert_eq!(shown.as_array().unwrap().len(), 1);
    let one = &shown[0];
    assert_eq!(
        keys(one),
        [
            "body",
            "code",
            "cta_label",
            "cta_url",
            "delay_seconds",
            "frequency_days",
            "headline",
            "id",
            "image",
            "pages",
            "style",
            "theme",
            "trigger"
        ]
    );
    assert_eq!(one["trigger"], "exit_intent");
    assert_eq!(one["image"], format!("http://shop.test{PICTURE}"));
    assert_eq!(one["pages"], json!(["home", "product"]));
    assert_eq!(one["theme"], "ink");
    assert_eq!(
        one["style"],
        json!({ "picture": "side", "align": "center", "button": "outline" })
    );

    // "all" with anything else is every page
    let all = app
        .post(
            &format!("/admin/popups/{id}"),
            Some(&admin),
            json!({ "pages": ["blog", "all"], "image": null }),
        )
        .await;
    assert_eq!(all.body["popup"]["pages"], json!(["all"]));
    assert_eq!(all.body["popup"]["image"], Value::Null);
}

#[sqlx::test]
async fn only_live_popups_reach_the_website_newest_first(db: PgPool) {
    let (app, admin) = setup(db).await;
    for (headline, extra) in [
        ("Older", json!({ "active": true })),
        ("Newer", json!({ "active": true })),
        (
            "Later",
            json!({ "active": true, "starts_at": hours_from_now(5) }),
        ),
        (
            "Over",
            json!({ "active": true, "ends_at": hours_from_now(-5) }),
        ),
        ("Off", json!({})),
    ] {
        add_popup(&app, &admin, with(popup(headline), extra)).await;
    }
    let shown = website(&app, "/store/popups", "popups").await;
    assert_eq!(titles(&shown, "headline"), ["Newer", "Older"]);
    let listed = admin_popups(&app, &admin).await;
    assert_eq!(
        titles(&listed, "state"),
        ["off", "ended", "scheduled", "live", "live"]
    );
}

#[sqlx::test]
async fn what_is_not_a_popup_is_refused(db: PgPool) {
    let (app, admin) = setup(db).await;
    let later = hours_from_now(3);
    for extra in [
        json!({ "headline": " " }),
        json!({ "trigger": "on_scroll" }),
        json!({ "delay_seconds": 601 }),
        json!({ "delay_seconds": -1 }),
        json!({ "frequency_days": 366 }),
        json!({ "pages": ["checkout"] }),
        // the old system had more colours; only four are offered
        json!({ "theme": "rose" }),
        json!({ "style": { "picture": "under" } }),
        json!({ "cta_url": "javascript:alert(1)" }),
        json!({ "image": "https://elsewhere.test/a.jpg" }),
        json!({ "code": "x".repeat(41) }),
        json!({ "ends_at": "not a date" }),
        // the same moment: it would never show
        json!({ "starts_at": later, "ends_at": later }),
        json!({ "key": null }),
    ] {
        let body = with(popup("Sale"), extra.clone());
        let refused = app.post("/admin/popups", Some(&admin), body).await;
        assert_eq!(refused.status, 400, "{extra}: {}", refused.body);
        assert!(!refused.message().is_empty());
    }
    assert_eq!(admin_popups(&app, &admin).await, json!([]));

    let id = add_popup(&app, &admin, popup("Sale")).await;
    let path = format!("/admin/popups/{id}");
    for body in [json!({ "headline": "" }), json!({ "theme": "sky" })] {
        let refused = app.post(&path, Some(&admin), body.clone()).await;
        assert_eq!(refused.status, 400, "{body}");
    }
    let gone = app.send(Method::DELETE, &path, Some(&admin), None).await;
    assert_eq!(gone.status, 204);
    assert_eq!(admin_popups(&app, &admin).await, json!([]));
    let again = app
        .post(&path, Some(&admin), json!({ "active": true }))
        .await;
    assert_eq!(again.status, 404);
}

// ── both ────────────────────────────────────────────────────────────

#[sqlx::test]
async fn every_change_is_in_history(db: PgPool) {
    let (app, admin) = setup(db).await;
    let banner_id = add_banner(&app, &admin, banner("Winter sale", "after_hero")).await;
    let path = format!("/admin/banners/{banner_id}");
    app.post(&path, Some(&admin), json!({ "active": false }))
        .await;
    app.send(Method::DELETE, &path, Some(&admin), None).await;
    let popup_id = add_popup(&app, &admin, popup("Ten percent off")).await;
    let path = format!("/admin/popups/{popup_id}");
    app.post(&path, Some(&admin), json!({ "active": true }))
        .await;
    app.send(Method::DELETE, &path, Some(&admin), None).await;

    let history = app
        .get("/admin/history?area=settings", Some(&admin))
        .await
        .body;
    let lines: Vec<(String, String)> = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|line| {
            (
                line["kind"].as_str().unwrap().to_owned(),
                line["title"].as_str().unwrap().to_owned(),
            )
        })
        .collect();
    let expected = [
        ("popup.remove", "Popup deleted: Ten percent off"),
        ("popup.change", "Popup changed: Ten percent off"),
        ("popup.add", "Popup added: Ten percent off"),
        ("banner.remove", "Banner deleted: Winter sale"),
        ("banner.change", "Banner changed: Winter sale"),
        ("banner.add", "Banner added: Winter sale"),
    ];
    assert_eq!(
        lines,
        expected.map(|(k, t)| (k.to_owned(), t.to_owned())),
        "{history}"
    );
    let switched = &history["items"][1]["detail"];
    assert!(switched.as_str().unwrap().contains("showing"), "{switched}");
}

#[sqlx::test]
async fn only_the_owner_may_change_them(db: PgPool) {
    let (app, admin) = setup(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    let banner_id = add_banner(&app, &admin, banner("Kept", "strip")).await;
    let popup_id = add_popup(&app, &admin, popup("Kept")).await;
    for (method, path) in [
        (Method::GET, "/admin/banners".to_owned()),
        (Method::POST, "/admin/banners".to_owned()),
        (Method::POST, format!("/admin/banners/{banner_id}")),
        (Method::DELETE, format!("/admin/banners/{banner_id}")),
        (Method::GET, "/admin/popups".to_owned()),
        (Method::POST, "/admin/popups".to_owned()),
        (Method::POST, format!("/admin/popups/{popup_id}")),
        (Method::DELETE, format!("/admin/popups/{popup_id}")),
    ] {
        let body = (method != Method::GET).then(|| json!({ "active": false }));
        let nobody = app.send(method.clone(), &path, None, body.clone()).await;
        let till = app.send(method.clone(), &path, Some(&cashier), body).await;
        assert_eq!(nobody.status, 401, "{method} {path}");
        assert_eq!(till.status, 403, "{method} {path}");
    }
    assert_eq!(admin_banners(&app, &admin).await[0]["active"], true);
    assert_eq!(
        admin_popups(&app, &admin).await.as_array().unwrap().len(),
        1
    );
    // the website needs its key
    for path in ["/store/banners", "/store/popups"] {
        assert_eq!(app.get(path, None).await.status, 400);
    }
}
