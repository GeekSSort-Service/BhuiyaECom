//! The cart, delivery charges and the payment steps before an order (PHASE-1 step 7).
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use common::{App, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;

fn message(answer: &common::Answer) -> (u16, &str) {
    (answer.status, answer.message())
}

async fn choose(app: &App, cart: &str, option: &str) -> Value {
    let chosen = app
        .store_post(
            &format!("/store/carts/{cart}/shipping-methods"),
            json!({ "option_id": option }),
        )
        .await;
    assert_eq!(chosen.status, 200, "{}", chosen.body);
    chosen.body["cart"].clone()
}

#[sqlx::test]
async fn a_new_cart_is_empty_and_its_id_is_a_secret(db: PgPool) {
    let app = app(db).await;

    let id = app.new_cart().await;
    let cart = app.cart(&id).await;

    assert!(id.starts_with("cart_") && id.len() == 69, "{id}");
    assert_eq!(cart["id"], id.as_str());
    assert_eq!(cart["region_id"], "reg_png");
    assert_eq!(cart["region"]["countries"][0]["iso_2"], "pg");
    assert_eq!(cart["currency_code"], "pgk");
    for field in ["items", "promotions", "shipping_methods"] {
        assert_eq!(cart[field], json!([]), "{field}");
    }
    for field in [
        "item_subtotal",
        "subtotal",
        "discount_total",
        "shipping_total",
        "tax_total",
        "total",
    ] {
        assert_eq!(cart[field], 0, "{field}");
    }
    for field in [
        "email",
        "customer_id",
        "completed_at",
        "shipping_address",
        "payment_collection",
    ] {
        assert_eq!(cart[field], Value::Null, "{field}");
    }
    // the database keeps only a hash of it
    let kept: Vec<u8> = sqlx::query_scalar("SELECT token_hash FROM carts")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(kept.len(), 32);
}

#[sqlx::test]
async fn a_cart_that_does_not_exist_or_is_old_is_404(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let old = app.new_cart().await;
    sqlx::query("UPDATE carts SET expires_at = now() - interval '1 second'")
        .execute(&app.db)
        .await
        .unwrap();

    for id in [
        old.as_str(),
        "cart_00",
        "nonsense",
        &format!("cart_{}", "0".repeat(64)),
    ] {
        let read = app.store(&format!("/store/carts/{id}")).await;
        assert_eq!(message(&read), (404, "Cart not found"), "{id}");
        assert_eq!(
            message(&app.add_line(id, &sold.variant, 1).await),
            (404, "Cart not found"),
            "{id}"
        );
    }
}

#[sqlx::test]
async fn adding_the_same_thing_again_raises_its_quantity(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 19_950, None).await;
    let cart = app.new_cart().await;

    app.add_line(&cart, &sold.variant, 1).await;
    let added = app
        .store_post(
            &format!("/store/carts/{cart}/line-items"),
            // whatever the browser says about money is not read
            json!({ "variant_id": sold.variant, "quantity": 2, "unit_price": 1, "total": 1 }),
        )
        .await;

    assert_eq!(added.status, 200, "{}", added.body);
    let items = added.body["cart"]["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    let line = &items[0];
    assert_eq!(line["quantity"], 3);
    assert_eq!(line["unit_price"].to_string(), "199.5");
    assert_eq!(line["total"].to_string(), "598.5");
    assert_eq!(line["title"], "Soap");
    assert_eq!(line["product_title"], "Soap");
    assert_eq!(line["variant_title"], "Default");
    assert_eq!(line["variant_id"], sold.variant.as_str());
    assert!(line["id"].as_str().unwrap().starts_with("cali_"));
    assert_eq!(line["variant"]["manage_inventory"], false);
    assert_eq!(line["compare_at_unit_price"], Value::Null);
    assert_eq!(added.body["cart"]["item_subtotal"].to_string(), "598.5");
    assert_eq!(added.body["cart"]["total"].to_string(), "598.5");
}

#[sqlx::test]
async fn a_cart_can_be_made_with_items_all_or_none(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, Some(1)).await;

    let made = app
        .store_post("/store/carts", json!({ "region_id": "reg_png", "items": [{ "variant_id": sold.variant, "quantity": 1 }] }))
        .await;
    assert_eq!(
        made.body["cart"]["items"].as_array().unwrap().len(),
        1,
        "{}",
        made.body
    );

    let too_many = app
        .store_post("/store/carts", json!({ "region_id": "reg_png", "items": [{ "variant_id": sold.variant, "quantity": 2 }] }))
        .await;
    assert_eq!(too_many.status, 400);
    let carts: i64 = sqlx::query_scalar("SELECT count(*) FROM carts")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(carts, 1, "nothing half made");
}

#[sqlx::test]
async fn no_more_than_is_in_stock_and_adding_holds_nothing(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, Some(3)).await;
    let cart = app.new_cart().await;

    assert_eq!(app.add_line(&cart, &sold.variant, 2).await.status, 200);
    let refused = app.add_line(&cart, &sold.variant, 2).await;

    assert_eq!(
        message(&refused),
        (400, "Some variant does not have the required inventory")
    );
    assert_eq!(app.cart(&cart).await["items"][0]["quantity"], 2);
    // another shopper can still put all three in their own cart
    let other = app.new_cart().await;
    assert_eq!(app.add_line(&other, &sold.variant, 3).await.status, 200);
    let held: i32 = sqlx::query_scalar("SELECT reserved FROM variants")
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(held, 0);
}

#[sqlx::test]
async fn two_additions_at_the_same_moment_both_count_but_never_past_the_stock(db: PgPool) {
    let app = std::sync::Arc::new(app(db).await);
    let sold = app.on_sale("Soap", 100, Some(5)).await;
    let cart = app.new_cart().await;

    let adds: Vec<_> = (0..12)
        .map(|_| {
            let (app, cart, variant) = (app.clone(), cart.clone(), sold.variant.clone());
            tokio::spawn(async move { app.add_line(&cart, &variant, 1).await.status })
        })
        .collect();
    let mut accepted = 0;
    for add in adds {
        if add.await.unwrap() == 200 {
            accepted += 1;
        }
    }

    assert_eq!(accepted, 5);
    let read = app.cart(&cart).await;
    assert_eq!(read["items"].as_array().unwrap().len(), 1);
    assert_eq!(read["items"][0]["quantity"], 5);
}

#[sqlx::test]
async fn quantities_have_limits(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let cart = app.new_cart().await;

    for quantity in [0, -1, 101] {
        assert_eq!(
            app.add_line(&cart, &sold.variant, quantity).await.status,
            400,
            "{quantity}"
        );
    }
    assert_eq!(app.add_line(&cart, &sold.variant, 100).await.status, 200);
    assert_eq!(
        message(&app.add_line(&cart, &sold.variant, 1).await),
        (400, "You can order at most 100 of one item")
    );

    let others = app.new_cart().await;
    for n in 0..50 {
        let more = app
            .product_of(&sold.admin, &format!("Item {n}"), 1, None)
            .await;
        assert_eq!(
            app.add_line(&others, &more.variant, 1).await.status,
            200,
            "{n}"
        );
    }
    assert_eq!(
        message(&app.add_line(&others, &sold.variant, 1).await),
        (400, "A bag can hold at most 50 different items")
    );
}

#[sqlx::test]
async fn a_line_can_be_changed_and_removed(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, Some(5)).await;
    let cart = app.new_cart().await;
    let line = app.add_line(&cart, &sold.variant, 1).await.body["cart"]["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let path = format!("/store/carts/{cart}/line-items/{line}");

    let changed = app.store_post(&path, json!({ "quantity": 4 })).await;
    assert_eq!(
        changed.body["cart"]["items"][0]["quantity"], 4,
        "{}",
        changed.body
    );
    let too_many = app.store_post(&path, json!({ "quantity": 6 })).await;
    assert_eq!(
        message(&too_many),
        (400, "Some variant does not have the required inventory")
    );

    let gone = app.store_delete(&path).await;
    assert_eq!(gone.status, 200, "{}", gone.body);
    assert_eq!(gone.body["id"], line.as_str());
    assert_eq!(gone.body["object"], "line-item");
    assert_eq!(gone.body["deleted"], true);
    assert_eq!(gone.body["parent"]["items"], json!([]));
    // pressed twice
    assert_eq!(app.store_delete(&path).await.status, 200);
    let missing = app.store_post(&path, json!({ "quantity": 1 })).await;
    assert_eq!(message(&missing), (404, "Line item not found"));

    app.add_line(&cart, &sold.variant, 1).await;
    let line = app.cart(&cart).await["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let zero = app
        .store_post(
            &format!("/store/carts/{cart}/line-items/{line}"),
            json!({ "quantity": 0 }),
        )
        .await;
    assert_eq!(zero.body["cart"]["items"], json!([]));
}

#[sqlx::test]
async fn someone_elses_line_cannot_be_touched(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, None).await;
    let mine = app.new_cart().await;
    let theirs = app.new_cart().await;
    let line = app.add_line(&theirs, &sold.variant, 1).await.body["cart"]["items"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let path = format!("/store/carts/{mine}/line-items/{line}");

    assert_eq!(
        app.store_post(&path, json!({ "quantity": 5 })).await.status,
        404
    );
    app.store_delete(&path).await;

    assert_eq!(app.cart(&theirs).await["items"][0]["quantity"], 1);
}

#[sqlx::test]
async fn drafts_removed_and_unknown_products_cannot_be_added(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 100, Some(9)).await;
    let cart = app.new_cart().await;
    app.add_line(&cart, &sold.variant, 1).await;
    app.post(
        &format!("/admin/products/{}", sold.product),
        Some(&sold.admin),
        json!({ "status": "draft" }),
    )
    .await;

    let unknown = "variant_00000000000000000000000000000000";
    for variant in [sold.variant.as_str(), unknown, "nonsense"] {
        assert_eq!(
            message(&app.add_line(&cart, variant, 1).await),
            (400, "This product is not available"),
            "{variant}"
        );
    }
    // the line already there stays visible, shown as sold out, so that it can be taken out
    let read = app.cart(&cart).await;
    assert_eq!(read["items"][0]["variant"]["manage_inventory"], true);
    assert_eq!(read["items"][0]["variant"]["inventory_quantity"], 0);
}

#[sqlx::test]
async fn delivery_details_are_saved_and_only_the_shoppers_keys_are_kept(db: PgPool) {
    let app = app(db).await;
    let cart = app.new_cart().await;

    let saved = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({
                "email": "+67571234567@phone.invalid",
                "shipping_address": { "first_name": "Sample", "last_name": "Buyer", "phone": "+675 7123-4567",
                    "address_1": "House 1, Road 2", "address_2": "Sample area", "city": "National Capital District",
                    "province": "Dhaka", "postal_code": "", "country_code": "bd" },
                "billing_address": { "first_name": "Other" },
                "metadata": { "kc_note": "Call first", "kc_sms_ok": true, "kc_source": "web", "kc_phone": "+67571234567",
                    "kc_attr": { "utm_source": "ad" }, "kc_confirmation": "confirmed", "kc_channel": "counter" }
            }),
        )
        .await;

    assert_eq!(saved.status, 200, "{}", saved.body);
    let cart_now = app.cart(&cart).await;
    assert_eq!(cart_now["email"], "+67571234567@phone.invalid");
    assert_eq!(
        cart_now["shipping_address"],
        json!({ "first_name": "Sample", "last_name": "Buyer", "phone": "+675 7123-4567",
            "address_1": "House 1, Road 2", "address_2": "Sample area", "city": "National Capital District",
            "province": "Dhaka", "postal_code": "", "country_code": "bd" })
    );
    assert_eq!(
        cart_now["metadata"],
        json!({ "kc_note": "Call first", "kc_sms_ok": true, "kc_source": "web", "kc_phone": "+67571234567",
                "kc_attr": { "utm_source": "ad" } })
    );

    // metadata is merged; an unknown source is dropped, not refused
    let more = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "metadata": { "kc_note": "New", "kc_source": "counter" } }),
        )
        .await;
    assert_eq!(more.body["cart"]["metadata"]["kc_note"], "New");
    assert_eq!(more.body["cart"]["metadata"]["kc_source"], "web");
    assert_eq!(more.body["cart"]["metadata"]["kc_sms_ok"], true);
    assert_eq!(
        more.body["cart"]["shipping_address"]["first_name"],
        "Sample"
    );

    let long = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "shipping_address": { "address_1": "x".repeat(251) } }),
        )
        .await;
    assert_eq!(long.status, 400);
}

#[sqlx::test]
async fn an_unknown_promo_code_is_refused_and_changes_nothing(db: PgPool) {
    let app = app(db).await;
    let cart = app.new_cart().await;

    let refused = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "email": "x@example.test", "promo_codes": ["SAMPLE"] }),
        )
        .await;
    let none = app
        .store_post(
            &format!("/store/carts/{cart}"),
            json!({ "promo_codes": [] }),
        )
        .await;

    assert_eq!(
        message(&refused),
        (400, "The promotion code SAMPLE is invalid")
    );
    assert_eq!(none.status, 200);
    assert_eq!(
        app.cart(&cart).await["email"],
        Value::Null,
        "a refused change changes nothing"
    );
}

#[sqlx::test]
async fn the_printed_delivery_charge_is_the_charged_one(db: PgPool) {
    let app = app(db).await;
    let sold = app.on_sale("Soap", 45_000, None).await;
    let cart = app.new_cart().await;
    app.add_line(&cart, &sold.variant, 2).await;
    let amounts = |options: &Value| -> Vec<(String, i64)> {
        options["shipping_options"]
            .as_array()
            .unwrap()
            .iter()
            .map(|o| {
                (
                    o["name"].as_str().unwrap().to_owned(),
                    o["amount"].as_i64().unwrap(),
                )
            })
            .collect()
    };

    for (change, inside, outside, free_over) in [
        (None, 60, 120, 0),
        (
            Some(
                json!({ "inside_fee_paisa": 7_000, "outside_fee_paisa": 13_000, "free_over_paisa": 100_000 }),
            ),
            70,
            130,
            1000,
        ),
        // 900 taka of goods: free from 900
        (Some(json!({ "free_over_paisa": 90_000 })), 70, 130, 900),
    ] {
        if let Some(change) = change {
            let saved = app.post("/admin/delivery", Some(&sold.admin), change).await;
            assert_eq!(saved.status, 200, "{}", saved.body);
        }
        let printed = app.store("/store/kc/delivery").await.body;
        assert_eq!(
            printed,
            json!({ "delivery": { "inside_fee": inside, "outside_fee": outside, "free_over": free_over } })
        );

        let free = free_over > 0 && 900 >= free_over;
        let (inside, outside) = if free { (0, 0) } else { (inside, outside) };
        let options = app
            .store(&format!("/store/shipping-options?cart_id={cart}"))
            .await;
        assert_eq!(
            amounts(&options.body),
            [
                ("Port Moresby".to_owned(), inside),
                ("Rest of PNG".to_owned(), outside)
            ],
            "{}",
            options.body
        );
        for (option, amount) in [("so_inside_dhaka", inside), ("so_outside_dhaka", outside)] {
            let chosen = choose(&app, &cart, option).await;
            assert_eq!(chosen["shipping_total"], amount);
            assert_eq!(chosen["total"], 900 + amount);
            assert_eq!(chosen["item_subtotal"], 900);
            assert_eq!(chosen["shipping_methods"][0]["shipping_option_id"], option);
            assert_eq!(chosen["shipping_methods"][0]["amount"], amount);
        }
    }

    let bad = app
        .store_post(
            &format!("/store/carts/{cart}/shipping-methods"),
            json!({ "option_id": "so_moon" }),
        )
        .await;
    assert_eq!(bad.status, 400);
    assert_eq!(app.store("/store/shipping-options").await.status, 400);
    assert_eq!(
        app.store("/store/shipping-options?cart_id=cart_x")
            .await
            .status,
        404
    );
}

#[sqlx::test]
async fn delivery_charges_are_the_owners_and_whole_taka(db: PgPool) {
    let app = app(db).await;
    let owner = app.signed_in("owner@example.test", "owner").await;
    let till = app.signed_in("till@example.test", "cashier").await;

    for method in [Method::GET, Method::POST] {
        let nobody = app
            .send(method.clone(), "/admin/delivery", None, Some(json!({})))
            .await;
        let cashier = app
            .send(method, "/admin/delivery", Some(&till), Some(json!({})))
            .await;
        assert_eq!((nobody.status, cashier.status), (401, 403));
    }
    for body in [
        json!({ "inside_fee_paisa": 6_050 }),
        json!({ "inside_fee_paisa": -100 }),
        json!({ "outside_fee_paisa": 1_000_100 }),
        json!({ "free_over_paisa": 100_000_100 }),
        json!({ "inside_fee_paisa": 60.5 }),
    ] {
        let refused = app
            .post("/admin/delivery", Some(&owner), body.clone())
            .await;
        assert_eq!(refused.status, 400, "{body}");
    }
    let now = app.get("/admin/delivery", Some(&owner)).await.body;
    assert_eq!(
        now,
        json!({ "inside_fee_paisa": 6_000, "outside_fee_paisa": 12_000, "free_over_paisa": 0 })
    );
}

#[sqlx::test]
async fn the_payment_steps_before_an_order(db: PgPool) {
    let app = app(db).await;
    let cart = app.new_cart().await;

    let providers = app
        .store("/store/payment-providers?region_id=reg_png")
        .await;
    assert_eq!(
        providers.body["payment_providers"],
        json!([{ "id": "pp_system_default" }])
    );

    let collection = app
        .store_post("/store/payment-collections", json!({ "cart_id": cart }))
        .await;
    let id = collection.body["payment_collection"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(id.starts_with("pay_col_"), "{id}");
    assert!(
        !id.contains(cart.strip_prefix("cart_").unwrap()),
        "the collection id must not give away the cart id"
    );
    let again = app
        .store_post("/store/payment-collections", json!({ "cart_id": cart }))
        .await;
    assert_eq!(again.body["payment_collection"]["id"], id.as_str());

    let path = format!("/store/payment-collections/{id}/payment-sessions");
    let session = app
        .store_post(&path, json!({ "provider_id": "pp_system_default" }))
        .await;
    assert_eq!(session.status, 200, "{}", session.body);
    assert_eq!(
        app.store_post(&path, json!({ "provider_id": "pp_bkash_bkash" }))
            .await
            .status,
        400
    );
    let nowhere =
        "/store/payment-collections/pay_col_00000000000000000000000000000000/payment-sessions";
    assert_eq!(
        app.store_post(nowhere, json!({ "provider_id": "pp_system_default" }))
            .await
            .status,
        404
    );
    let no_cart = app
        .store_post("/store/payment-collections", json!({ "cart_id": "cart_x" }))
        .await;
    assert_eq!(no_cart.status, 404);
}

#[tokio::test]
async fn a_cart_read_while_the_database_is_down_is_not_a_404() {
    // a 404 would make the website throw the shopper's bag away
    let db = geekcommerce::db::pool("postgres://shop@127.0.0.1:1/shop").unwrap();
    let app = app(db).await;

    let failed = app
        .store(&format!("/store/carts/cart_{}", "0".repeat(64)))
        .await;

    assert_eq!(failed.status, 500);
}
