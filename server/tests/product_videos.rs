//! Product videos: staff upload a video (mp4, mov or webm, at most 50 MB; the kind is decided by the file's first bytes),
//! it is kept under a new name and played in pieces (so a phone can start and jump about), it is attached to a product,
//! and the website sees it on the product and can ask for only the products that have one.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::path::{Path, PathBuf};

use common::{Answer, App, answer, app_with};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const BOUNDARY: &str = "----sample-boundary-vid1";
/// The largest video, as the shop owner is told: 50 MB.
const LARGEST: usize = 50 * 1024 * 1024;

/// The first bytes of an mp4 and some filler.
fn mp4() -> Vec<u8> {
    let mut bytes = vec![
        0, 0, 0, 0x18, b'f', b't', b'y', b'p', b'i', b's', b'o', b'm',
    ];
    bytes.extend((0_u8..=200).cycle().take(1000));
    bytes
}

/// An iPhone's QuickTime file.
fn mov() -> Vec<u8> {
    let mut bytes = vec![
        0, 0, 0, 0x14, b'f', b't', b'y', b'p', b'q', b't', b' ', b' ',
    ];
    bytes.extend(std::iter::repeat_n(3_u8, 300));
    bytes
}

fn webm() -> Vec<u8> {
    let mut bytes = vec![0x1a, 0x45, 0xdf, 0xa3];
    bytes.extend(std::iter::repeat_n(5_u8, 300));
    bytes
}

/// A form as a browser sends it, with one file in the box called `video`.
fn form(file: &str, claimed: &str, bytes: &[u8]) -> Vec<u8> {
    let mut body = format!(
        "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"video\"; filename=\"{file}\"\r\nContent-Type: {claimed}\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{BOUNDARY}--\r\n").as_bytes());
    body
}

async fn upload(app: &App, token: Option<&str>, bytes: &[u8]) -> Answer {
    let mut request = app
        .raw(Method::POST, "/admin/uploads/video")
        .header(
            "content-type",
            format!("multipart/form-data; boundary={BOUNDARY}"),
        )
        // what the sender claims it is, is not believed
        .body(form("holiday.exe", "text/html", bytes));
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    answer(request).await
}

async fn shop(db: PgPool) -> (App, String, PathBuf) {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join(Uuid::now_v7().to_string());
    let kept = folder.clone();
    let app = app_with(db, move |settings| settings.upload_dir = kept).await;
    let token = app.signed_in("owner@example.test", "owner").await;
    (app, token, folder)
}

fn files_in(folder: &Path) -> usize {
    std::fs::read_dir(folder).map_or(0, Iterator::count)
}

async fn product(app: &App, token: &str, title: &str, extra: Value) -> Answer {
    let mut body = json!({ "title": title, "status": "published",
        "variants": [{ "title": "Default", "price_paisa": 25_000, "stock": 4 }] });
    for (key, value) in extra.as_object().unwrap() {
        body[key] = value.clone();
    }
    let made = app.post("/admin/products", Some(token), body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made
}

#[sqlx::test]
async fn a_video_is_kept_under_a_new_name_by_what_it_is(db: PgPool) {
    let (app, token, folder) = shop(db).await;
    for (bytes, ending) in [(mp4(), ".mp4"), (mov(), ".mov"), (webm(), ".webm")] {
        let sent = upload(&app, Some(&token), &bytes).await;
        assert_eq!(sent.status, 200, "{}", sent.body);
        let path = sent.body["path"].as_str().unwrap();
        assert!(
            path.starts_with("/static/") && path.ends_with(ending) && !path.contains("holiday"),
            "{path}"
        );
        assert_eq!(sent.body["url"], format!("http://shop.test{path}"));
        let kept = std::fs::read(folder.join(path.trim_start_matches("/static/"))).unwrap();
        assert_eq!(kept, bytes, "the file is kept as it came");
    }
}

#[sqlx::test]
async fn what_is_not_a_video_is_refused_and_leaves_nothing_behind(db: PgPool) {
    let (app, token, folder) = shop(db).await;
    for bytes in [
        b"<html><script>alert(1)</script>".to_vec(),
        // a picture is not a video
        vec![0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
        b"GIF89a....".to_vec(),
        b"abc".to_vec(),
        Vec::new(),
    ] {
        let refused = upload(&app, Some(&token), &bytes).await;
        assert_eq!(refused.status, 400, "{}", refused.body);
    }
    assert_eq!(files_in(&folder), 0);
}

#[sqlx::test]
async fn a_video_over_50_mb_is_refused_and_leaves_nothing_behind(db: PgPool) {
    let (app, token, folder) = shop(db).await;
    let mut big = mp4();
    big.resize(LARGEST + 1, 1);
    let refused = upload(&app, Some(&token), &big).await;
    assert_eq!(refused.status, 413, "{}", refused.body);
    assert_eq!(files_in(&folder), 0, "a half-kept file must not stay");

    // exactly the limit goes in
    big.truncate(LARGEST);
    let kept = upload(&app, Some(&token), &big).await;
    assert_eq!(kept.status, 200, "{}", kept.body);
}

#[sqlx::test]
async fn only_signed_in_owners_and_managers_upload_videos(db: PgPool) {
    let (app, _, folder) = shop(db).await;
    let till = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(upload(&app, None, &mp4()).await.status, 401);
    assert_eq!(upload(&app, Some(&till), &mp4()).await.status, 403);
    assert_eq!(files_in(&folder), 0);
}

async fn get_range(app: &App, path: &str, range: Option<&str>) -> reqwest::Response {
    let mut request = app.raw(Method::GET, path);
    if let Some(range) = range {
        request = request.header("range", range);
    }
    request.send().await.unwrap()
}

#[sqlx::test]
async fn a_video_is_played_in_pieces(db: PgPool) {
    let (app, token, _) = shop(db).await;
    let bytes = mp4();
    let total = bytes.len();
    let sent = upload(&app, Some(&token), &bytes).await;
    let path = sent.body["path"].as_str().unwrap().to_owned();

    // the whole file when no piece is asked for
    let whole = get_range(&app, &path, None).await;
    assert_eq!(whole.status().as_u16(), 200);
    assert_eq!(whole.headers()["content-type"], "video/mp4");
    assert_eq!(whole.headers()["accept-ranges"], "bytes");
    assert_eq!(whole.headers()["x-content-type-options"], "nosniff");
    assert_eq!(whole.bytes().await.unwrap().as_ref(), bytes);

    // a piece from the middle, the end of the file, and "from here on"
    for (range, from, to) in [
        ("bytes=4-7", 4, 7),
        ("bytes=-5", total - 5, total - 1),
        ("bytes=990-", 990, total - 1),
        // an end past the file is the end of the file
        ("bytes=1000-99999", 1000, total - 1),
    ] {
        let piece = get_range(&app, &path, Some(range)).await;
        assert_eq!(piece.status().as_u16(), 206, "{range}");
        assert_eq!(
            piece.headers()["content-range"],
            format!("bytes {from}-{to}/{total}"),
            "{range}"
        );
        assert_eq!(piece.bytes().await.unwrap().as_ref(), &bytes[from..=to]);
    }

    // past the end: refused, telling how long the file is
    let past = get_range(&app, &path, Some(&format!("bytes={total}-"))).await;
    assert_eq!(past.status().as_u16(), 416);
    assert_eq!(past.headers()["content-range"], format!("bytes */{total}"));

    // an unreadable ask is answered with the whole file, as a plain server does
    let odd = get_range(&app, &path, Some("bytes=abc")).await;
    assert_eq!(odd.status().as_u16(), 200);

    // a video of another kind, and a name this program never made
    let webm_path = upload(&app, Some(&token), &webm()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();
    let served = get_range(&app, &webm_path, None).await;
    assert_eq!(served.headers()["content-type"], "video/webm");
    assert_eq!(
        get_range(&app, "/static/..%2Fsecret.mp4", None)
            .await
            .status()
            .as_u16(),
        404
    );
    assert_eq!(
        get_range(&app, "/static/0123456789abcdef0123456789abcdef.mp4", None)
            .await
            .status()
            .as_u16(),
        404
    );
}

#[sqlx::test]
async fn a_video_goes_on_a_product_and_the_website_sees_it(db: PgPool) {
    let (app, token, _) = shop(db).await;
    let first = upload(&app, Some(&token), &mp4()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();
    let second = upload(&app, Some(&token), &webm()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();

    let made = product(
        &app,
        &token,
        "With video",
        json!({ "videos": [second, first] }),
    )
    .await;
    let videos = &made.body["product"]["videos"];
    assert_eq!(videos[0]["path"], second, "in the order given");
    assert_eq!(videos[1]["url"], format!("http://shop.test{first}"));
    assert!(videos[0]["id"].is_string());

    let shown = app.store("/store/products").await.body["products"][0].clone();
    assert_eq!(shown["videos"].as_array().unwrap().len(), 2);
    assert_eq!(
        shown["videos"][0]["url"],
        format!("http://shop.test{second}")
    );
    assert!(
        shown["videos"][0]["id"]
            .as_str()
            .unwrap()
            .starts_with("vid_")
    );

    // a product without one shows an empty list, not a missing field
    product(&app, &token, "Plain", json!({})).await;
    let list = app.store("/store/products").await.body;
    let plain = list["products"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["title"] == "Plain")
        .unwrap();
    assert_eq!(plain["videos"], json!([]));
}

#[sqlx::test]
async fn videos_can_be_replaced_and_taken_off(db: PgPool) {
    let (app, token, _) = shop(db).await;
    let first = upload(&app, Some(&token), &mp4()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();
    let second = upload(&app, Some(&token), &webm()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();
    let made = product(&app, &token, "Changing", json!({ "videos": [first] })).await;
    let id = made.body["product"]["id"].as_str().unwrap().to_owned();

    let changed = app
        .post(
            &format!("/admin/products/{id}"),
            Some(&token),
            json!({ "videos": [second] }),
        )
        .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["product"]["videos"][0]["path"], second);
    assert_eq!(
        changed.body["product"]["videos"].as_array().unwrap().len(),
        1
    );

    // leaving videos out of a change keeps them
    let renamed = app
        .post(
            &format!("/admin/products/{id}"),
            Some(&token),
            json!({ "title": "Renamed" }),
        )
        .await;
    assert_eq!(renamed.body["product"]["videos"][0]["path"], second);

    let cleared = app
        .post(
            &format!("/admin/products/{id}"),
            Some(&token),
            json!({ "videos": [] }),
        )
        .await;
    assert_eq!(cleared.body["product"]["videos"], json!([]));
}

#[sqlx::test]
async fn only_videos_this_shop_kept_can_be_attached(db: PgPool) {
    let (app, token, _) = shop(db).await;
    let one = json!([{ "title": "a", "price_paisa": 1, "stock": 1 }]);
    let picture = app
        .raw(Method::POST, "/admin/uploads")
        .header("authorization", format!("Bearer {token}"))
        .body(vec![0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    let picture = answer(picture).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();
    let video = upload(&app, Some(&token), &mp4()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();

    for (field, value) in [
        ("videos", json!(["https://elsewhere.test/a.mp4"])),
        ("videos", json!([picture])),
        ("images", json!([video])),
        ("videos", json!(vec![video.clone(); 11])),
    ] {
        let refused = app
            .post(
                "/admin/products",
                Some(&token),
                json!({ "title": "x", field: value, "variants": one }),
            )
            .await;
        assert_eq!(refused.status, 400, "{field}: {}", refused.body);
    }
    assert_eq!(app.store("/store/products").await.body["count"], 0);
}

#[sqlx::test]
async fn the_website_can_ask_for_only_the_products_that_have_a_video(db: PgPool) {
    let (app, token, _) = shop(db).await;
    let video = upload(&app, Some(&token), &mp4()).await.body["path"]
        .as_str()
        .unwrap()
        .to_owned();
    product(&app, &token, "Plain", json!({})).await;
    product(&app, &token, "Filmed", json!({ "videos": [video.clone()] })).await;
    product(
        &app,
        &token,
        "Hidden",
        json!({ "videos": [video], "status": "draft" }),
    )
    .await;

    let all = app.store("/store/products").await.body;
    assert_eq!(all["count"], 2);

    let filmed = app.store("/store/products?has_video=true").await.body;
    assert_eq!(filmed["count"], 1, "{filmed}");
    assert_eq!(filmed["products"][0]["title"], "Filmed");
    // the price comes with it, from the same place as everywhere else
    assert!(filmed["products"][0]["variants"][0]["calculated_price"].is_object());

    let admin_list = app
        .get("/admin/products?has_video=true", Some(&token))
        .await
        .body;
    assert_eq!(admin_list["count"], 2, "the admin list also finds drafts");
}
