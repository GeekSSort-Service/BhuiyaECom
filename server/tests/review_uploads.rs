//! Review photos from the website (spec/01 X6, spec/06 3.8): a form with up to 4 files, pictures only (decided by the
//! file's first bytes), at most 6 MB each, limited per address, kept like the admin's pictures and usable in a review.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::path::{Path, PathBuf};

use common::{Answer, App, PUBLISHABLE_KEY, answer, app_with};
use reqwest::Method;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

const BOUNDARY: &str = "----sample-boundary-7MA4YWxkTrZu0gW";

/// A JPG's first bytes and some filler.
fn jpg() -> Vec<u8> {
    let mut bytes = vec![0xff, 0xd8, 0xff, 0xe0];
    bytes.extend(std::iter::repeat_n(7_u8, 200));
    bytes
}

fn png() -> Vec<u8> {
    let mut bytes = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    bytes.extend(std::iter::repeat_n(9_u8, 200));
    bytes
}

/// A form as a browser sends it: (field name, file name, the type the browser claims, bytes).
fn form(parts: &[(&str, &str, &str, Vec<u8>)]) -> Vec<u8> {
    let mut body = Vec::new();
    for (name, file, kind, bytes) in parts {
        body.extend_from_slice(
            format!(
                "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{file}\"\r\nContent-Type: {kind}\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(bytes);
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{BOUNDARY}--\r\n").as_bytes());
    body
}

async fn upload_from(app: &App, ip: &str, body: Vec<u8>) -> Answer {
    answer(
        app.raw(Method::POST, "/store/reviews/uploads")
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .header("x-forwarded-for", ip)
            .header(
                "content-type",
                format!("multipart/form-data; boundary={BOUNDARY}"),
            )
            .body(body),
    )
    .await
}

/// A shop whose pictures are kept in a folder the test can look into.
async fn shop(db: PgPool) -> (App, PathBuf) {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(Uuid::now_v7().to_string());
    let kept = folder.clone();
    let app = app_with(db, move |settings| settings.upload_dir = kept).await;
    (app, folder)
}

fn files_in(folder: &Path) -> usize {
    std::fs::read_dir(folder).map_or(0, Iterator::count)
}

#[sqlx::test]
async fn photos_are_kept_under_new_names_by_what_they_are_and_go_into_a_review(db: PgPool) {
    let (app, folder) = shop(db).await;
    let soap = app.on_sale("Sample soap", 25_000, None).await;

    // the names and types the browser gives are not believed
    let sent = upload_from(
        &app,
        "198.51.100.7",
        form(&[
            ("files", "../../evil.html", "text/html", jpg()),
            ("files", "photo.png", "image/png", png()),
            ("note", "x.txt", "text/plain", b"ignored".to_vec()),
        ]),
    )
    .await;
    assert_eq!(sent.status, 200, "{}", sent.body);
    let files = sent.body["files"].as_array().unwrap().clone();
    assert_eq!(files.len(), 2, "{}", sent.body);
    let urls: Vec<String> = files
        .iter()
        .map(|f| f["url"].as_str().unwrap().to_owned())
        .collect();
    assert!(urls[0].starts_with("http://shop.test/static/") && urls[0].ends_with(".jpg"));
    assert!(urls[1].ends_with(".png"), "{}", urls[1]);
    assert!(!urls[0].contains("evil"));
    assert_eq!(
        files[0]["id"],
        urls[0].trim_start_matches("http://shop.test/static/")
    );
    assert_eq!(files_in(&folder), 2);

    // served like the admin's pictures
    let path = urls[0].trim_start_matches("http://shop.test");
    let served = app.raw(Method::GET, path).send().await.unwrap();
    assert_eq!(served.status(), 200);
    assert_eq!(served.headers()["content-type"], "image/jpeg");
    assert_eq!(served.bytes().await.unwrap().to_vec(), jpg());

    // and a review keeps them
    let review = app
        .store_post(
            "/store/reviews",
            json!({ "product_id": format!("prod_{}", soap.product.replace('-', "")), "name": "Sample Buyer", "phone": "+67571234567", "rating": 5,
                    "body": "Lovely soap, smells nice.", "images": urls }),
        )
        .await;
    assert_eq!(review.status, 200, "{}", review.body);
    let kept: Vec<String> = sqlx::query_scalar("SELECT unnest(images) FROM reviews ORDER BY 1")
        .fetch_all(&app.db)
        .await
        .unwrap();
    assert_eq!(kept.len(), 2, "{kept:?}");
    assert!(kept.iter().all(|p| p.starts_with("/static/")));
}

#[sqlx::test]
async fn anything_but_a_photo_is_refused_and_nothing_is_kept(db: PgPool) {
    let (app, folder) = shop(db).await;
    let mut ip = 0_u8;
    let mut send = async |body: Vec<u8>| {
        ip += 1;
        upload_from(&app, &format!("198.51.100.{ip}"), body).await
    };

    // a page called .jpg; with a real photo before it, neither is kept
    let html = send(form(&[
        ("files", "a.jpg", "image/jpeg", jpg()),
        (
            "files",
            "b.jpg",
            "image/jpeg",
            b"<html><script>alert(1)</script>".to_vec(),
        ),
    ]))
    .await;
    assert_eq!(html.status, 400, "{}", html.body);
    assert_eq!(html.message(), "Only JPG, PNG or WEBP photos");

    let five = send(form(&vec![("files", "a.jpg", "image/jpeg", jpg()); 5])).await;
    assert_eq!(five.status, 400);
    assert_eq!(five.message(), "At most 4 photos at a time");

    let none = send(form(&[])).await;
    assert_eq!(none.status, 400);
    assert_eq!(none.message(), "No photo received");
    let other_field = send(form(&[("photo", "a.jpg", "image/jpeg", jpg())])).await;
    assert_eq!(other_field.message(), "No photo received");

    let mut big = jpg();
    big.resize(6 * 1024 * 1024 + 1, 0);
    let too_big = send(form(&[("files", "big.jpg", "image/jpeg", big)])).await;
    assert_eq!(too_big.status, 413, "{}", too_big.body);
    assert_eq!(too_big.message(), "A photo can be at most 6 MB");

    // not a form at all
    let json_body = answer(
        app.raw(Method::POST, "/store/reviews/uploads")
            .header("x-publishable-api-key", PUBLISHABLE_KEY)
            .header("x-forwarded-for", "198.51.100.200")
            .json(&json!({ "files": [] })),
    )
    .await;
    assert_eq!(json_body.status, 400);
    assert_eq!(json_body.message(), "No photo received");

    // without the website's key
    let no_key = answer(
        app.raw(Method::POST, "/store/reviews/uploads")
            .header(
                "content-type",
                format!("multipart/form-data; boundary={BOUNDARY}"),
            )
            .body(form(&[("files", "a.jpg", "image/jpeg", jpg())])),
    )
    .await;
    assert_eq!(no_key.status, 400, "{}", no_key.body);

    assert_eq!(files_in(&folder), 0);
}

#[sqlx::test]
async fn one_address_may_upload_ten_times_in_ten_minutes(db: PgPool) {
    let (app, _) = shop(db).await;
    let photo = || form(&[("files", "a.jpg", "image/jpeg", jpg())]);
    for _ in 0..10 {
        let ok = upload_from(&app, "198.51.100.9", photo()).await;
        assert_eq!(ok.status, 200, "{}", ok.body);
    }
    let refused = upload_from(&app, "198.51.100.9", photo()).await;
    assert_eq!(refused.status, 429);
    assert_eq!(
        refused.message(),
        "Too many attempts. Please wait a few minutes."
    );
    // another address is not held up
    let other = upload_from(&app, "198.51.100.10", photo()).await;
    assert_eq!(other.status, 200);
}
