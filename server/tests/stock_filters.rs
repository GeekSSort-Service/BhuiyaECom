//! The Inventory list's filters (category, expiry, page details) and a product's expiry batches: one dated
//! delivery is one batch, the oldest pieces are sold first, and the warning follows the soonest batch still there.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Item {
    variant: String,
    product: String,
}

async fn setup(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

async fn item(
    app: &App,
    admin: &str,
    title: &str,
    categories: &[&str],
    stock: Option<i32>,
) -> Item {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published", "category_ids": categories,
                    "variants": [{ "title": "Default", "price_paisa": 10_000, "cost_paisa": 6_000, "stock": stock }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    Item {
        variant: made.body["product"]["variants"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned(),
        product: made.body["product"]["id"].as_str().unwrap().to_owned(),
    }
}

async fn category(app: &App, admin: &str, name: &str, parent: Option<&str>) -> String {
    let made = app
        .post(
            "/admin/categories",
            Some(admin),
            json!({ "name": name, "parent_id": parent }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["category"]["id"].as_str().unwrap().to_owned()
}

async fn list(app: &App, admin: &str, query: &str) -> Value {
    let answer = app.get(&format!("/admin/stock?{query}"), Some(admin)).await;
    assert_eq!(answer.status, 200, "{}", answer.body);
    answer.body
}

fn titles(list: &Value) -> Vec<&str> {
    list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["title"].as_str().unwrap())
        .collect()
}

fn row<'a>(list: &'a Value, title: &str) -> &'a Value {
    list["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["title"] == title)
        .unwrap_or_else(|| panic!("{title} not in {list}"))
}

async fn buy(app: &App, admin: &str, variant: &str, quantity: i32, expiry: &str) {
    let answer = app
        .post(
            "/admin/purchases",
            Some(admin),
            json!({ "supplier": "Sample Supplier", "bought_on": "2026-11-01", "paid_paisa": 0, "key": Uuid::now_v7(),
                    "items": [{ "variant_id": variant, "quantity": quantity, "cost_paisa": 6_000, "expiry": expiry }] }),
        )
        .await;
    assert_eq!(answer.status, 200, "{}", answer.body);
}

/// The month `days` from now, as typed on a pack.
fn month_in(days: i64) -> String {
    (chrono::Utc::now() + chrono::Duration::days(days))
        .format("%Y-%m")
        .to_string()
}

#[sqlx::test]
async fn a_category_shows_its_own_products_and_those_of_its_subcategories(db: PgPool) {
    let (app, admin) = setup(db).await;
    let care = category(&app, &admin, "Sample Care", None).await;
    let hair = category(&app, &admin, "Sample Hair", Some(&care)).await;
    item(&app, &admin, "Comb", &[&care], Some(3)).await;
    item(&app, &admin, "Shampoo", &[&hair], Some(3)).await;
    item(&app, &admin, "Tea", &[], Some(3)).await;

    assert_eq!(
        titles(&list(&app, &admin, &format!("category={care}")).await),
        ["Comb", "Shampoo"]
    );
    assert_eq!(
        titles(&list(&app, &admin, &format!("category={hair}")).await),
        ["Shampoo"]
    );
    // the figures on top stay those of the whole shop
    assert_eq!(
        list(&app, &admin, &format!("category={hair}")).await["counts"]["all"],
        3
    );

    for wrong in ["category=nope", &format!("category={}", Uuid::now_v7())] {
        let answer = app
            .get(&format!("/admin/stock?{wrong}"), Some(&admin))
            .await;
        assert_eq!(answer.status, 400, "{wrong}: {}", answer.body);
    }
}

#[sqlx::test]
async fn expired_and_expiring_can_be_listed_on_their_own(db: PgPool) {
    let (app, admin) = setup(db).await;
    let old = item(&app, &admin, "Old syrup", &[], Some(2)).await;
    let soon = item(&app, &admin, "Soon syrup", &[], Some(2)).await;
    let fine = item(&app, &admin, "Fine syrup", &[], Some(2)).await;
    item(&app, &admin, "Undated", &[], Some(2)).await;
    for (one, month) in [
        (&old, "2020-01".to_owned()),
        (&soon, month_in(20)),
        (&fine, "2035-06".to_owned()),
    ] {
        let answer = app
            .post(
                &format!("/admin/products/{}/expiry", one.product),
                Some(&admin),
                json!({ "expiry": month }),
            )
            .await;
        assert_eq!(answer.status, 200, "{}", answer.body);
    }

    assert_eq!(
        titles(&list(&app, &admin, "expiry=expired").await),
        ["Old syrup"]
    );
    assert_eq!(
        titles(&list(&app, &admin, "expiry=soon").await),
        ["Soon syrup"]
    );
    let wrong = app.get("/admin/stock?expiry=later", Some(&admin)).await;
    assert_eq!(wrong.status, 400);
}

#[sqlx::test]
async fn page_details_missing_is_a_filter_and_each_row_says_how_far_its_page_is(db: PgPool) {
    let (app, admin) = setup(db).await;
    let done = item(&app, &admin, "Done page", &[], Some(1)).await;
    item(&app, &admin, "Empty page", &[], Some(1)).await;
    sqlx::query(
        "UPDATE products SET description = 'A sample product.',
                page_details = '{\"highlights\": \"Good\\nGentle\", \"how_to_use\": \"Use it\", \"ingredients\": \"Water\",
                                 \"who\": \"Everyone\", \"warnings\": \"None\", \"origin\": \"Sample land\",
                                 \"net_qty\": \"100 ml\", \"batch\": \"B1\"}'
         WHERE id = $1::uuid",
    )
    .bind(&done.product)
    .execute(&app.db)
    .await
    .unwrap();

    let all = list(&app, &admin, "").await;
    assert_eq!(row(&all, "Done page")["page_done"], 9);
    assert_eq!(row(&all, "Done page")["page_total"], 9);
    assert_eq!(row(&all, "Empty page")["page_done"], 0);
    assert_eq!(
        titles(&list(&app, &admin, "missing=page").await),
        ["Empty page"]
    );
}

#[sqlx::test]
async fn each_dated_delivery_is_a_batch_and_the_oldest_pieces_go_first(db: PgPool) {
    let (app, admin) = setup(db).await;
    let syrup = item(&app, &admin, "Syrup", &[], Some(0)).await;
    buy(&app, &admin, &syrup.variant, 12, "2035-03").await;
    buy(&app, &admin, &syrup.variant, 4, "2020-01").await;

    let shown = list(&app, &admin, "").await;
    let one = row(&shown, "Syrup");
    assert_eq!(
        one["batches"],
        json!([{ "expiry": "2020-01", "pieces": 4, "expiry_state": "expired" },
               { "expiry": "2035-03", "pieces": 12, "expiry_state": "ok" }])
    );
    // the warning follows the soonest batch still on the shelf
    assert_eq!(one["soonest"], "2020-01");
    assert_eq!(one["expiry_state"], "expired");
    assert_eq!(shown["counts"]["expired"], 1);
    assert_eq!(
        titles(&list(&app, &admin, "expiry=expired").await),
        ["Syrup"]
    );

    // ten sold or written off: they came from the first delivery, which is the oldest
    let off = app
        .post(
            "/admin/writeoffs",
            Some(&admin),
            json!({ "variant_id": syrup.variant, "quantity": 10, "reason": "damaged", "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(off.status, 200, "{}", off.body);
    let shown = list(&app, &admin, "").await;
    assert_eq!(
        row(&shown, "Syrup")["batches"],
        json!([{ "expiry": "2020-01", "pieces": 4, "expiry_state": "expired" },
               { "expiry": "2035-03", "pieces": 2, "expiry_state": "ok" }])
    );

    // a month typed by hand covers every piece on the shelf from then on
    let typed = app
        .post(
            &format!("/admin/products/{}/expiry", syrup.product),
            Some(&admin),
            json!({ "expiry": "2034-01" }),
        )
        .await;
    assert_eq!(typed.status, 200, "{}", typed.body);
    let shown = list(&app, &admin, "").await;
    let one = row(&shown, "Syrup");
    assert_eq!(
        one["batches"],
        json!([{ "expiry": "2034-01", "pieces": 6, "expiry_state": "ok" }])
    );
    assert_eq!(one["expiry_state"], "ok");
    assert_eq!(one["soonest"], "2034-01");
}

#[sqlx::test]
async fn a_product_with_no_dated_delivery_has_no_batches(db: PgPool) {
    let (app, admin) = setup(db).await;
    item(&app, &admin, "Plain", &[], Some(5)).await;
    let shown = list(&app, &admin, "").await;
    assert_eq!(row(&shown, "Plain")["batches"], json!([]));
    assert_eq!(row(&shown, "Plain")["soonest"], Value::Null);
}
