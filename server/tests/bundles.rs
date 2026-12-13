//! Bundles (spec/04 4.12, spec/08 §2.19, spec/01 S11 and X10): several products sold together at one price. The owner
//! makes, changes, switches off and deletes them; the website lists the live ones and adds one to the bag; the bag and
//! the order charge the bundle price, worked out on the server and shared over its lines; each part's stock is held
//! like any line's. A bundle's price wins over an automatic sale for its own lines; a discount code comes off what is
//! left; VAT is on what is paid. Amounts are paisa in the admin and taka on the website.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{Answer, App, Sold, app};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// The admin's id of a product's only variant.
fn admin_variant(sold: &Sold) -> Uuid {
    Uuid::parse_str(sold.variant.strip_prefix("variant_").unwrap()).unwrap()
}

async fn make(app: &App, admin: &str, body: Value) -> Answer {
    let mut body = body;
    if body.get("key").is_none() {
        body["key"] = json!(Uuid::now_v7());
    }
    app.post("/admin/bundles", Some(admin), body).await
}

/// A new bundle of these parts (each `(product, quantity)`); gives back its admin id.
async fn bundle(
    app: &App,
    admin: &str,
    title: &str,
    deal: Value,
    parts: &[(&Sold, i32)],
) -> String {
    let items: Vec<Value> = parts
        .iter()
        .map(|(sold, quantity)| json!({ "variant_id": admin_variant(sold), "quantity": quantity }))
        .collect();
    let mut body = json!({ "title": title, "items": items });
    for (name, value) in deal.as_object().unwrap() {
        body[name] = value.clone();
    }
    let made = make(app, admin, body).await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["bundle"]["id"].as_str().unwrap().to_owned()
}

fn public(id: &str) -> String {
    format!("bnd_{}", id.replace('-', ""))
}

async fn website_bundles(app: &App, query: &str) -> Vec<Value> {
    let got = app
        .store(&format!("/store/bundles?region_id=reg_png{query}"))
        .await;
    assert_eq!(got.status, 200, "{}", got.body);
    got.body["bundles"].as_array().unwrap().clone()
}

async fn add_bundle(app: &App, id: &str, cart: &str) -> Answer {
    app.store_post(
        &format!("/store/bundles/{}/add", public(id)),
        json!({ "cart_id": cart }),
    )
    .await
}

async fn change(app: &App, admin: &str, id: &str, body: Value) -> Answer {
    app.post(&format!("/admin/bundles/{id}"), Some(admin), body)
        .await
}

async fn reserved(app: &App, sold: &Sold) -> i32 {
    sqlx::query_scalar("SELECT reserved FROM variants WHERE id = $1")
        .bind(admin_variant(sold))
        .fetch_one(&app.db)
        .await
        .unwrap()
}

async fn history_titles(app: &App) -> Vec<String> {
    sqlx::query_scalar("SELECT title FROM activity ORDER BY created_at, id")
        .fetch_all(&app.db)
        .await
        .unwrap_or_default()
}

#[sqlx::test]
async fn the_owner_makes_changes_switches_off_and_deletes_a_bundle(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, Some(5)).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, Some(5)).await;

    // fewer than two products, a percent above 90, a price in paisa: refused, nothing saved
    let one = make(
        &app,
        &admin,
        json!({ "title": "Tea set", "deal": "percent", "percent": 10,
                "items": [{ "variant_id": admin_variant(&kettle), "quantity": 1 }] }),
    )
    .await;
    assert_eq!(one.status, 400, "{}", one.body);
    let items = json!([{ "variant_id": admin_variant(&kettle), "quantity": 1 },
                       { "variant_id": admin_variant(&mug), "quantity": 2 }]);
    let greedy = make(
        &app,
        &admin,
        json!({ "title": "Tea set", "deal": "percent", "percent": 95, "items": items }),
    )
    .await;
    assert_eq!(greedy.status, 400, "{}", greedy.body);
    let odd = make(
        &app,
        &admin,
        json!({ "title": "Tea set", "deal": "fixed_price", "price_paisa": 45_050, "items": items }),
    )
    .await;
    assert_eq!(odd.status, 400, "{}", odd.body);

    let key = Uuid::now_v7();
    let body = json!({ "title": " Tea set ", "description": "Everything for tea", "badge": "Best value",
                       "deal": "fixed_price", "price_paisa": 60_000, "items": items, "key": key });
    let made = make(&app, &admin, body.clone()).await;
    assert_eq!(made.status, 200, "{}", made.body);
    assert_eq!(made.body["created"], true);
    let shown = &made.body["bundle"];
    assert_eq!(shown["title"], "Tea set");
    assert_eq!(shown["handle"], "tea-set");
    assert_eq!(shown["status"], "live");
    assert_eq!(shown["priced"]["original_paisa"], 70_000);
    assert_eq!(shown["priced"]["total_paisa"], 60_000);
    assert_eq!(shown["priced"]["saving_percent"], 14);
    assert_eq!(shown["items"][1]["quantity"], 2);
    let id = shown["id"].as_str().unwrap().to_owned();

    // the same press again: nothing new
    let again = make(&app, &admin, body).await;
    assert_eq!(again.status, 200, "{}", again.body);
    assert_eq!(again.body["created"], false);
    assert_eq!(again.body["bundle"]["id"], id.as_str());
    let list = app.get("/admin/bundles", Some(&admin)).await;
    assert_eq!(list.status, 200, "{}", list.body);
    assert_eq!(list.body["bundles"].as_array().unwrap().len(), 1);

    // a second one with the same name gets its own address
    let twin = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "percent", "percent": 10 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let twin_read = app
        .get(&format!("/admin/bundles/{twin}"), Some(&admin))
        .await;
    assert_eq!(twin_read.status, 200, "{}", twin_read.body);
    assert_ne!(twin_read.body["bundle"]["handle"], "tea-set");

    let changed = change(
        &app,
        &admin,
        &id,
        json!({ "deal": "percent", "percent": 20, "rank": 3 }),
    )
    .await;
    assert_eq!(changed.status, 200, "{}", changed.body);
    assert_eq!(changed.body["bundle"]["percent"], 20);
    assert_eq!(changed.body["bundle"]["priced"]["total_paisa"], 56_000);

    let off = change(&app, &admin, &id, json!({ "active": false })).await;
    assert_eq!(off.status, 200, "{}", off.body);
    assert_eq!(off.body["bundle"]["status"], "off");
    let ids: Vec<Value> = website_bundles(&app, "")
        .await
        .iter()
        .map(|b| b["id"].clone())
        .collect();
    assert_eq!(
        ids,
        vec![json!(public(&twin))],
        "a bundle switched off is not on the website"
    );

    // a cashier may not
    let cashier = app.signed_in("till@example.test", "cashier").await;
    assert_eq!(app.get("/admin/bundles", Some(&cashier)).await.status, 403);

    let gone = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/bundles/{id}"),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(gone.status, 204, "{}", gone.body);
    assert_eq!(
        app.get(&format!("/admin/bundles/{id}"), Some(&admin))
            .await
            .status,
        404
    );
    let twice = app
        .send(
            reqwest::Method::DELETE,
            &format!("/admin/bundles/{id}"),
            Some(&admin),
            None,
        )
        .await;
    assert_eq!(twice.status, 404, "{}", twice.body);

    let titles = history_titles(&app).await;
    for wanted in [
        "Bundle Tea set made",
        "Bundle Tea set changed",
        "Bundle Tea set switched off",
        "Bundle Tea set deleted",
    ] {
        assert!(titles.iter().any(|t| t == wanted), "{wanted} in {titles:?}");
    }
}

#[sqlx::test]
async fn the_website_lists_a_bundle_and_the_order_charges_its_price(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, Some(5)).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, Some(5)).await;
    let id = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "fixed_price", "price_paisa": 40_000, "theme": "lime" }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;

    let listed = website_bundles(&app, "").await;
    assert_eq!(listed.len(), 1);
    let shown = &listed[0];
    assert_eq!(shown["id"], public(&id).as_str());
    assert_eq!(shown["handle"], "tea-set");
    assert_eq!(shown["theme"], "lime");
    assert_eq!(shown["original_total"], 500);
    assert_eq!(shown["bundle_total"], 400);
    assert_eq!(shown["saving"], 100);
    assert_eq!(shown["saving_percent"], 20);
    assert_eq!(shown["available"], true);
    assert_eq!(shown["lines"][0]["unit_price"], 300);
    assert_eq!(shown["lines"][0]["bundle_unit_price"], 240);
    assert_eq!(shown["lines"][1]["bundle_unit_price"], 160);
    assert_eq!(shown["lines"][1]["in_stock"], true);
    let mug_public = format!("prod_{}", mug.product.replace('-', ""));
    assert_eq!(
        website_bundles(&app, &format!("&product_id={mug_public}"))
            .await
            .len(),
        1
    );
    assert_eq!(website_bundles(&app, "&handle=tea-set").await.len(), 1);
    assert_eq!(website_bundles(&app, "&handle=other").await.len(), 0);
    let elsewhere = app.store("/store/bundles?region_id=reg_xx").await;
    assert_eq!(elsewhere.body, json!({ "bundles": [] }));

    let cart = app.new_cart().await;
    let added = add_bundle(&app, &id, &cart).await;
    assert_eq!(added.status, 200, "{}", added.body);
    assert_eq!(added.body["ok"], true);
    assert_eq!(added.body["bundle_total"], 400);
    let bag = app.cart(&cart).await;
    let items = bag["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["unit_price"], 240);
    assert_eq!(items[0]["compare_at_unit_price"], 300);
    assert_eq!(items[0]["metadata"]["kc_bundle_title"], "Tea set");
    assert_eq!(items[0]["metadata"]["kc_bundle_id"], public(&id).as_str());
    assert_eq!(items[0]["metadata"]["kc_bundle_group"], added.body["group"]);
    assert_eq!(bag["item_subtotal"], 400);

    // the same bundle again, and the kettle on its own: three groups of lines, each at its own price
    let second = add_bundle(&app, &id, &cart).await;
    assert_eq!(second.status, 200, "{}", second.body);
    assert_ne!(second.body["group"], added.body["group"]);
    assert_eq!(app.add_line(&cart, &kettle.variant, 1).await.status, 200);
    let bag = app.cart(&cart).await;
    assert_eq!(bag["items"].as_array().unwrap().len(), 5);
    assert_eq!(bag["item_subtotal"], 400 + 400 + 300);

    // a bundle line's quantity cannot change alone; zero or a delete takes its whole bundle out
    let line = |bag: &Value, place: usize| bag["items"][place]["id"].as_str().unwrap().to_owned();
    let locked = app
        .store_post(
            &format!("/store/carts/{cart}/line-items/{}", line(&bag, 0)),
            json!({ "quantity": 3 }),
        )
        .await;
    assert_eq!(locked.status, 400, "{}", locked.body);
    assert_eq!(locked.body["type"], "not_allowed");
    assert_eq!(
        locked.message(),
        "Bundle items can't be changed one by one. Remove the bundle and add it again."
    );
    let zero = app
        .store_post(
            &format!("/store/carts/{cart}/line-items/{}", line(&bag, 1)),
            json!({ "quantity": 0 }),
        )
        .await;
    assert_eq!(zero.status, 200, "{}", zero.body);
    assert_eq!(zero.body["cart"]["items"].as_array().unwrap().len(), 3);
    assert_eq!(zero.body["cart"]["item_subtotal"], 400 + 300);

    // the shopper cannot write the bundle marks themselves
    let sneaky = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "metadata": { "kc_bundle_group": "x", "kc_bundle_id": "y" } }),
        )
        .await;
    assert_eq!(sneaky.status, 200, "{}", sneaky.body);
    assert!(
        sneaky.body["cart"]["metadata"]
            .get("kc_bundle_group")
            .is_none()
    );

    app.fill(&cart).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let order = &placed.body["order"];
    assert_eq!(order["item_subtotal"], 700);
    assert_eq!(order["total"], 700 + 60);
    let bundled: Vec<&Value> = order["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["metadata"]["kc_bundle_title"] == "Tea set")
        .collect();
    assert_eq!(bundled.len(), 2);
    // the kettle: one in the bundle and one on its own
    assert_eq!(reserved(&app, &kettle).await, 2);
    assert_eq!(reserved(&app, &mug).await, 1);

    // placing again changes nothing
    let repeat = app.complete(&cart).await;
    assert_eq!(repeat.status, 200, "{}", repeat.body);
    assert_eq!(repeat.body["order"]["id"], order["id"]);
    assert_eq!(reserved(&app, &kettle).await, 2);

    // the order desk names the bundle, and cancelling gives back every line's pieces, the kettle's two lines too
    let id: Uuid = sqlx::query_scalar("SELECT id FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    let desk = app.get(&format!("/admin/orders/{id}"), Some(&admin)).await;
    assert_eq!(desk.status, 200, "{}", desk.body);
    let named = desk.body["order"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["bundle"] == "Tea set")
        .count();
    assert_eq!(named, 2);
    let cancelled = app
        .post(
            &format!("/admin/orders/{id}/cancel"),
            Some(&admin),
            json!({}),
        )
        .await;
    assert_eq!(cancelled.status, 200, "{}", cancelled.body);
    assert_eq!(reserved(&app, &kettle).await, 0);
    assert_eq!(reserved(&app, &mug).await, 0);
}

#[sqlx::test]
async fn a_bundle_price_wins_over_a_sale_a_code_comes_off_the_rest_and_vat_is_on_what_is_paid(
    db: PgPool,
) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, None).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, None).await;
    let soap = app.product_of(&admin, "Sample soap", 10_000, None).await;
    let id = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "percent", "percent": 20 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let sale = app
        .post(
            "/admin/sales",
            Some(&admin),
            json!({ "name": "Sample sale", "kind": "percent", "percent": 10, "scope": "all", "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(sale.status, 200, "{}", sale.body);
    let code = app
        .post(
            "/admin/discounts",
            Some(&admin),
            json!({ "code": "TENOFF", "kind": "percent", "percent": 10, "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(code.status, 200, "{}", code.body);
    let tax = app
        .post(
            "/admin/tax",
            Some(&admin),
            json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": false, "number": "" }),
        )
        .await;
    assert_eq!(tax.status, 200, "{}", tax.body);

    // the bundle: 20% off the regular ৳500 is ৳400, cheaper than ৳450 at the sale prices
    let listed = website_bundles(&app, "").await;
    assert_eq!(listed[0]["bundle_total"], 400);

    let cart = app.ready_cart(&soap.variant, 1).await;
    assert_eq!(add_bundle(&app, &id, &cart).await.status, 200);
    let applied = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "promo_codes": ["TENOFF"] }),
        )
        .await;
    assert_eq!(applied.status, 200, "{}", applied.body);
    let bag = &applied.body["cart"];
    // soap at the sale's ৳90, the bundle's lines at ৳240 and ৳160 with no sale on them
    let prices: Vec<Value> = bag["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["unit_price"].clone())
        .collect();
    assert_eq!(prices, vec![json!(90), json!(240), json!(160)]);
    assert_eq!(bag["item_subtotal"], 490);
    // 10% of ৳490
    assert_eq!(bag["discount_total"], 49);
    // 15% on each line after its share of the code: 8100 + 21600 + 14400 paisa
    assert_eq!(bag["tax_total"].to_string(), "66.15");
    assert_eq!(bag["total"].to_string(), "567.15");

    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let order = &placed.body["order"];
    assert_eq!(order["total"].to_string(), "567.15");
    assert_eq!(order["discount_total"], 49);
    assert_eq!(order["tax_total"].to_string(), "66.15");
    let sale_ids: Vec<Option<Uuid>> =
        sqlx::query_scalar("SELECT sale_id FROM order_items ORDER BY position")
            .fetch_all(&app.db)
            .await
            .unwrap();
    assert!(sale_ids[0].is_some(), "the soap had the sale");
    assert!(
        sale_ids[1].is_none() && sale_ids[2].is_none(),
        "the bundle's lines did not"
    );
}

#[sqlx::test]
async fn an_awkward_fixed_price_is_charged_exactly_everywhere(db: PgPool) {
    let app = app(db).await;
    let pen = app.on_sale("Sample pen", 1_000, None).await;
    let admin = pen.admin.clone();
    let pad = app.product_of(&admin, "Sample pad", 700, None).await;
    // ৳44 for 3 pens and 2 pads; ৳35 does not split evenly over them
    let id = bundle(
        &app,
        &admin,
        "Desk set",
        json!({ "deal": "fixed_price", "price_paisa": 3_500 }),
        &[(&pen, 3), (&pad, 2)],
    )
    .await;
    assert_eq!(website_bundles(&app, "").await[0]["bundle_total"], 35);

    let cart = app.new_cart().await;
    assert_eq!(add_bundle(&app, &id, &cart).await.status, 200);
    app.fill(&cart).await;
    assert_eq!(app.cart(&cart).await["item_subtotal"], 35);
    let options = app
        .store(&format!("/store/shipping-options?cart_id={cart}"))
        .await;
    assert_eq!(options.status, 200, "{}", options.body);
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["item_subtotal"], 35);
    let (lines, subtotal): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT sum(unit_price_paisa * quantity)::bigint FROM order_items), (SELECT subtotal_paisa FROM orders)",
    )
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!((lines, subtotal), (3_500, 3_500));
}

#[sqlx::test]
async fn a_bundle_with_a_restricted_medicine_is_never_sold_online(db: PgPool) {
    let app = app(db).await;
    let tablet = app.on_sale("Sample tablet", 5_000, None).await;
    let admin = tablet.admin.clone();
    let syrup = app.product_of(&admin, "Sample syrup", 8_000, None).await;
    let id = bundle(
        &app,
        &admin,
        "Cold kit",
        json!({ "deal": "percent", "percent": 10 }),
        &[(&tablet, 1), (&syrup, 1)],
    )
    .await;
    let cart = app.new_cart().await;
    assert_eq!(add_bundle(&app, &id, &cart).await.status, 200);

    sqlx::query("UPDATE products SET restricted = true WHERE id = $1::uuid")
        .bind(&tablet.product)
        .execute(&app.db)
        .await
        .unwrap();
    assert!(website_bundles(&app, "").await.is_empty());
    let refused = add_bundle(&app, &id, &app.new_cart().await).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert_eq!(refused.body["type"], "not_allowed");

    // the one already in a bag can no longer be ordered
    app.fill(&cart).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 400, "{}", placed.body);
    assert!(placed.message().contains("Cold kit"), "{}", placed.body);
}

#[sqlx::test]
async fn a_bundle_switched_off_between_the_bag_and_the_order_is_taken_out_once(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, Some(5)).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, Some(5)).await;
    let id = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "fixed_price", "price_paisa": 40_000 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let cart = app.ready_cart(&mug.variant, 1).await;
    assert_eq!(add_bundle(&app, &id, &cart).await.status, 200);

    assert_eq!(
        change(&app, &admin, &id, json!({ "active": false }))
            .await
            .status,
        200
    );
    // the bag shows the bundle's lines as not available
    let bag = app.cart(&cart).await;
    assert_eq!(bag["items"][1]["variant"]["inventory_quantity"], 0);
    // and adding it again is refused
    let late = add_bundle(&app, &id, &app.new_cart().await).await;
    assert_eq!(late.status, 404, "{}", late.body);
    assert_eq!(late.message(), "This bundle is no longer available");

    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 400, "{}", placed.body);
    assert_eq!(
        placed.message(),
        "The bundle Tea set is no longer available and was taken out of your bag; please check your bag"
    );
    let orders: i64 = sqlx::query_scalar("SELECT count(*) FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(orders, 0);
    assert_eq!(reserved(&app, &kettle).await, 0);
    assert_eq!(reserved(&app, &mug).await, 0);
    let bag = app.cart(&cart).await;
    assert_eq!(bag["items"].as_array().unwrap().len(), 1);
    assert_eq!(bag["item_subtotal"], 200);

    // the second try orders what is left
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    assert_eq!(placed.body["order"]["item_subtotal"], 200);
}

#[sqlx::test]
async fn a_bundle_changed_since_it_was_put_in_the_bag_is_not_charged_at_the_old_price(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, None).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, None).await;
    let spoon = app.product_of(&admin, "Sample spoon", 5_000, None).await;
    let id = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "fixed_price", "price_paisa": 40_000 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let cart = app.new_cart().await;
    assert_eq!(add_bundle(&app, &id, &cart).await.status, 200);
    let items = json!([{ "variant_id": admin_variant(&kettle), "quantity": 1 },
                       { "variant_id": admin_variant(&spoon), "quantity": 1 }]);
    assert_eq!(
        change(&app, &admin, &id, json!({ "items": items }))
            .await
            .status,
        200
    );

    app.fill(&cart).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 400, "{}", placed.body);
    assert!(
        app.cart(&cart).await["items"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[sqlx::test]
async fn a_bundle_dearer_than_its_parts_on_sale_is_not_offered(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, None).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, None).await;
    let id = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "percent", "percent": 10 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let sale = app
        .post(
            "/admin/sales",
            Some(&admin),
            json!({ "name": "Half price", "kind": "percent", "percent": 50, "scope": "all", "key": Uuid::now_v7() }),
        )
        .await;
    assert_eq!(sale.status, 200, "{}", sale.body);
    assert!(website_bundles(&app, "").await.is_empty());
    let refused = add_bundle(&app, &id, &app.new_cart().await).await;
    assert_eq!(refused.status, 404, "{}", refused.body);
    let shown = app.get(&format!("/admin/bundles/{id}"), Some(&admin)).await;
    assert_eq!(
        shown.body["bundle"]["problem"],
        "Cheaper bought separately now (a sale is on)"
    );
}

#[sqlx::test]
async fn two_bundle_orders_race_for_the_last_piece_of_a_part(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, Some(1)).await;
    let admin = kettle.admin.clone();
    let mug = app.product_of(&admin, "Sample mug", 20_000, Some(5)).await;
    let id = bundle(
        &app,
        &admin,
        "Tea set",
        json!({ "deal": "fixed_price", "price_paisa": 40_000 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let mut carts = Vec::new();
    for _ in 0..2 {
        let cart = app.new_cart().await;
        let added = add_bundle(&app, &id, &cart).await;
        assert_eq!(added.status, 200, "{}", added.body);
        app.fill(&cart).await;
        carts.push(cart);
    }
    let (first, second) = tokio::join!(
        app.complete_from(&carts[0], "198.51.100.7"),
        app.complete_from(&carts[1], "198.51.100.8")
    );
    let mut statuses = vec![first.status, second.status];
    statuses.sort_unstable();
    assert_eq!(statuses, vec![200, 400], "{} / {}", first.body, second.body);
    assert_eq!(reserved(&app, &kettle).await, 1);
    // the loser held nothing of the other part either
    assert_eq!(reserved(&app, &mug).await, 1);
    let orders: i64 = sqlx::query_scalar("SELECT count(*) FROM orders")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(orders, 1);

    // with the last piece held, the bundle shows out of stock and cannot be added
    let listed = website_bundles(&app, "").await;
    assert_eq!(listed[0]["available"], false);
    let refused = add_bundle(&app, &id, &app.new_cart().await).await;
    assert_eq!(refused.status, 400, "{}", refused.body);
    assert_eq!(
        refused.message(),
        "Sorry, an item in this bundle is out of stock"
    );
}

#[sqlx::test]
async fn adding_a_bundle_needs_a_cart(db: PgPool) {
    let app = app(db).await;
    let kettle = app.on_sale("Sample kettle", 30_000, None).await;
    let mug = app
        .product_of(&kettle.admin, "Sample mug", 20_000, None)
        .await;
    let id = bundle(
        &app,
        &kettle.admin,
        "Tea set",
        json!({ "deal": "percent", "percent": 10 }),
        &[(&kettle, 1), (&mug, 1)],
    )
    .await;
    let none = app
        .store_post(&format!("/store/bundles/{}/add", public(&id)), json!({}))
        .await;
    assert_eq!(none.status, 400, "{}", none.body);
    let unknown = add_bundle(&app, &id, "cart_nothing").await;
    assert_eq!(unknown.status, 404, "{}", unknown.body);
    assert_eq!(unknown.message(), "Cart not found");
    let no_bundle = app
        .store_post(
            "/store/bundles/bnd_x/add",
            json!({ "cart_id": app.new_cart().await }),
        )
        .await;
    assert_eq!(no_bundle.status, 404, "{}", no_bundle.body);
}
