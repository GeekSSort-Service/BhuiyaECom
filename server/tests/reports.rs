//! Reports and downloads (spec/05 E2, 4.8, 4.9): the month's books from known orders, expenses, purchases and goods
//! thrown away; the CSV and Excel files; and who may have them. Only reads, so there is no repeat or race to try.
//! Amounts are paisa.
#![allow(
    clippy::default_numeric_fallback,
    clippy::expect_used,
    clippy::panic,
    clippy::unwrap_used
)]

mod common;

use std::io::{Cursor, Read};

use common::{App, app};
use reqwest::Method;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const XLSX: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async fn product(app: &App, admin: &str, title: &str, price: i64, cost: Option<i64>) -> String {
    let made = app
        .post(
            "/admin/products",
            Some(admin),
            json!({ "title": title, "status": "published",
                    "variants": [{ "title": "Default", "price_paisa": price, "cost_paisa": cost, "stock": 50 }] }),
        )
        .await;
    assert_eq!(made.status, 200, "{}", made.body);
    made.body["product"]["variants"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// Orders `quantity` pieces from the website and moves the order to `at` (a time with its offset).
async fn order_at(app: &App, variant: &str, quantity: i64, at: &str) -> String {
    let public = format!("variant_{}", variant.replace('-', ""));
    let cart = app.ready_cart(&public, quantity).await;
    let placed = app.complete(&cart).await;
    assert_eq!(placed.status, 200, "{}", placed.body);
    let number = placed.body["order"]["display_id"].as_i64().unwrap();
    let id: Uuid = sqlx::query_scalar(
        "UPDATE orders SET created_at = $1::timestamptz WHERE number = $2 RETURNING id",
    )
    .bind(at)
    .bind(number)
    .fetch_one(&app.db)
    .await
    .unwrap();
    id.to_string()
}

async fn ok(app: &App, admin: &str, path: &str, body: Value) -> Value {
    let answer = app.post(path, Some(admin), body).await;
    assert_eq!(answer.status, 200, "{path}: {}", answer.body);
    answer.body
}

/// A made-up October 2026, and one order just after it.
async fn october(app: &App, admin: &str) {
    // ৳300 costing ৳180, and ৳100 with no cost price
    let lamp = product(app, admin, "Lamp", 30_000, Some(18_000)).await;
    let soap = product(app, admin, "Soap", 10_000, None).await;

    // 2 lamps + ৳60 delivery on 5 October
    order_at(app, &lamp, 2, "2026-10-05 10:00+06").await;
    // ten past midnight in Dhaka is still 30 September in UTC: it is 1 October's
    order_at(app, &soap, 1, "2026-10-01 00:10+06").await;
    // sent back by the courier
    let back = order_at(app, &lamp, 1, "2026-10-05 12:00+06").await;
    sqlx::query("UPDATE orders SET status = 'returned' WHERE id = $1::uuid")
        .bind(&back)
        .execute(&app.db)
        .await
        .unwrap();
    // cancelled by the shop
    let cancelled = order_at(app, &lamp, 1, "2026-10-06 09:00+06").await;
    ok(
        app,
        admin,
        &format!("/admin/orders/{cancelled}/cancel"),
        json!({}),
    )
    .await;
    // half past midnight on 1 November in Dhaka is still 31 October in UTC: it is November's
    order_at(app, &lamp, 1, "2026-11-01 00:30+06").await;

    for (day, category, taka) in [("2026-10-05", "rent", 5_000), ("2026-10-20", "ads", 1_000)] {
        ok(
            app,
            admin,
            "/admin/expenses",
            json!({ "spent_on": day, "category": category, "amount_paisa": taka * 100,
                    "note": "Sample, \"October\"", "key": Uuid::now_v7() }),
        )
        .await;
    }
    ok(
        app,
        admin,
        "/admin/purchases",
        json!({ "supplier": "Sample Supplier", "bought_on": "2026-10-10", "invoice_no": "INV-1",
                "items": [{ "variant_id": lamp, "quantity": 10, "cost_paisa": 18_000 }],
                "paid_paisa": 100_000, "tax_paisa": 4_000, "key": Uuid::now_v7() }),
    )
    .await;
    ok(
        app,
        admin,
        "/admin/writeoffs",
        json!({ "variant_id": lamp, "quantity": 1, "reason": "damaged", "key": Uuid::now_v7() }),
    )
    .await;
    sqlx::query("UPDATE write_offs SET day = '2026-10-15'")
        .execute(&app.db)
        .await
        .unwrap();
}

async fn owner(db: PgPool) -> (App, String) {
    let app = app(db).await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    (app, admin)
}

struct File {
    status: u16,
    content_type: String,
    disposition: String,
    cache: String,
    bytes: Vec<u8>,
}

async fn download(app: &App, token: &str, path: &str) -> File {
    let response = app
        .raw(Method::GET, path)
        .header("authorization", format!("Bearer {token}"))
        .send()
        .await
        .unwrap();
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .map(|v| v.to_str().unwrap().to_owned())
            .unwrap_or_default()
    };
    let (content_type, disposition, cache) = (
        header("content-type"),
        header("content-disposition"),
        header("cache-control"),
    );
    File {
        status: response.status().as_u16(),
        content_type,
        disposition,
        cache,
        bytes: response.bytes().await.unwrap().to_vec(),
    }
}

/// The text of one part of an .xlsx file (a zip).
fn part(bytes: &[u8], name: &str) -> String {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).expect("an xlsx is a zip");
    let mut text = String::new();
    zip.by_name(name)
        .unwrap_or_else(|_| panic!("{name} is in the workbook"))
        .read_to_string(&mut text)
        .unwrap();
    text
}

#[sqlx::test]
async fn the_month_report_adds_up_known_orders_expenses_purchases_and_goods_thrown_away(
    db: PgPool,
) {
    let (app, admin) = owner(db).await;
    october(&app, &admin).await;

    let read = app
        .get("/admin/reports/month?month=2026-10", Some(&admin))
        .await;
    assert_eq!(read.status, 200, "{}", read.body);
    let report = read.body;
    assert_eq!(report["month"], "2026-10");
    assert_eq!(report["first"], "2026-10-01");
    assert_eq!(report["last"], "2026-10-31");
    assert_eq!(
        report["total"],
        json!({
            // 2 lamps + delivery, 1 soap + delivery
            "orders": 2, "sales_paisa": 66_000 + 16_000, "delivery_paisa": 12_000,
            "counter_sales": 0, "counter_paisa": 0,
            "returned_orders": 1, "returned_paisa": 36_000, "cancelled_orders": 1,
            // the lamps alone have a cost: ৳600 sold, ৳360 cost; the soap is left out
            "costed_sales_paisa": 60_000, "cost_paisa": 36_000, "gross_profit_paisa": 24_000,
            "unknown_sales_paisa": 10_000,
            "expenses_paisa": 600_000, "written_off_paisa": 18_000,
            "net_profit_paisa": 24_000 - 600_000 - 18_000,
            "vat_collected_paisa": 0, "vat_paid_paisa": 4_000, "vat_to_pay_paisa": 0, "vat_credit_paisa": 4_000,
            "purchases_paisa": 180_000, "purchases_paid_paisa": 100_000, "purchases_owed_paisa": 80_000
        })
    );
    assert_eq!(report["supplier_due_today_paisa"], 80_000);
    assert_eq!(
        report["expenses_by_kind"],
        json!([{ "category": "rent", "amount_paisa": 500_000 }, { "category": "ads", "amount_paisa": 100_000 }])
    );
    let days: Vec<&str> = report["days"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["date"].as_str().unwrap())
        .collect();
    assert_eq!(
        days,
        [
            "2026-10-01",
            "2026-10-05",
            "2026-10-06",
            "2026-10-10",
            "2026-10-15",
            "2026-10-20"
        ]
    );
    let fifth = &report["days"][1]["figures"];
    assert_eq!(fifth["orders"], 1);
    assert_eq!(fifth["returned_orders"], 1);
    assert_eq!(fifth["gross_profit_paisa"], 24_000);
    assert_eq!(fifth["net_profit_paisa"], 24_000 - 500_000);
    // the days add up to the month
    let net: i64 = report["days"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["figures"]["net_profit_paisa"].as_i64().unwrap())
        .sum();
    assert_eq!(net, report["total"]["net_profit_paisa"].as_i64().unwrap());

    // November has only the order placed half past midnight on the 1st
    let november = app
        .get("/admin/reports/month?month=2026-11", Some(&admin))
        .await
        .body;
    assert_eq!(november["total"]["orders"], 1);
    assert_eq!(november["total"]["sales_paisa"], 36_000);
    assert_eq!(november["days"][0]["date"], "2026-11-01");

    // a month with nothing is all zeros, not an error
    let empty = app
        .get("/admin/reports/month?month=2025-01", Some(&admin))
        .await;
    assert_eq!(empty.status, 200);
    assert_eq!(empty.body["days"], json!([]));
    assert_eq!(empty.body["total"]["net_profit_paisa"], 0);

    // a wrong month is refused, not quietly turned into this month (spec/05 E2 did that)
    for wrong in ["2026-13", "2026-1", "october", "2026-10-01"] {
        let refused = app
            .get(&format!("/admin/reports/month?month={wrong}"), Some(&admin))
            .await;
        assert_eq!(refused.status, 400, "{wrong}");
    }
    // left out: this Dhaka month
    let now = app.get("/admin/reports/month", Some(&admin)).await;
    assert_eq!(now.status, 200);
    assert!(now.body["month"].as_str().unwrap().len() == 7);
}

#[sqlx::test]
async fn the_month_downloads_as_csv_with_its_byte_order_mark_and_as_an_excel_workbook(db: PgPool) {
    let (app, admin) = owner(db).await;
    ok(
        &app,
        &admin,
        "/admin/settings",
        json!({ "shop_name": "Sample Shop" }),
    )
    .await;
    october(&app, &admin).await;

    let csv = download(
        &app,
        &admin,
        "/admin/reports/month/file?month=2026-10&format=csv",
    )
    .await;
    assert_eq!(csv.status, 200);
    assert_eq!(csv.content_type, "text/csv; charset=utf-8");
    assert_eq!(
        csv.disposition,
        "attachment; filename=\"sample-shop-report-2026-10.csv\""
    );
    assert_eq!(csv.cache, "no-store");
    assert_eq!(csv.bytes.get(..3), Some(&[0xEF_u8, 0xBB, 0xBF][..]));
    let text = String::from_utf8(csv.bytes).unwrap();
    let lines: Vec<&str> = text.trim_start_matches('\u{feff}').split("\r\n").collect();
    assert_eq!(lines[0], "Month report 2026-10");
    assert_eq!(lines[1], "Figure,Amount (taka),Count,What it means");
    assert!(lines.contains(&"Profit after all costs,-5940.00,,\"Profit on the products, minus running costs, minus goods thrown away.\""), "{text}");
    assert!(lines.contains(&"Sales,820.00,2,\"Website orders not cancelled or returned (delivery included), and counter sales.\""), "{text}");
    // the day table, with its total row
    assert!(
        lines.contains(
            &"2026-10-05,1,0,660.00,1,360.00,240.00,5000.00,0.00,-4760.00,0.00,0.00,0.00,0.00"
        ),
        "{text}"
    );
    assert!(
        lines.contains(
            &"Total,2,0,820.00,1,360.00,240.00,6000.00,180.00,-5940.00,0.00,40.00,1800.00,1000.00"
        ),
        "{text}"
    );
    // a note with a comma and quotes is quoted, its quotes doubled
    assert!(
        lines.contains(&"2026-10-05,Rent,5000.00,\"Sample, \"\"October\"\"\",Test person"),
        "{text}"
    );
    assert!(
        lines.contains(&"2026-10-15,Lamp,1,Damaged,180.00,180.00,"),
        "{text}"
    );

    let book = download(&app, &admin, "/admin/reports/month/file?month=2026-10").await;
    assert_eq!(book.status, 200);
    assert_eq!(book.content_type, XLSX);
    assert_eq!(
        book.disposition,
        "attachment; filename=\"sample-shop-report-2026-10.xlsx\""
    );
    let workbook = part(&book.bytes, "xl/workbook.xml");
    for sheet in [
        "Summary",
        "Each day",
        "Running costs by kind",
        "Running costs",
        "Stock bought",
        "Thrown away",
    ] {
        assert!(
            workbook.contains(&format!("name=\"{sheet}\"")),
            "{sheet}: {workbook}"
        );
    }
    let strings = part(&book.bytes, "xl/sharedStrings.xml");
    for expected in [
        "Profit after all costs",
        "-5940.00",
        "Amount (taka)",
        "Amount (paisa)",
        "Sample Supplier",
    ] {
        assert!(strings.contains(expected), "{expected}");
    }
    // the paisa column is a plain number cell
    let summary = part(&book.bytes, "xl/worksheets/sheet1.xml");
    assert!(summary.contains("<v>-594000</v>"), "{summary}");
}

#[sqlx::test]
async fn every_list_downloads_in_both_kinds_of_file(db: PgPool) {
    let (app, admin) = owner(db).await;
    october(&app, &admin).await;
    let range = "from=2026-10-01&to=2026-10-31";

    // History is written now, so its download asks for this month so far (the days left out)
    for (list, sheet, expected) in [
        ("orders", "Orders", "Cash on delivery"),
        ("stock", "Products and stock", "Lamp"),
        ("customers", "Customers", "+67571234567"),
        ("purchases", "Stock bought", "Lamp × 10"),
        ("expenses", "Running costs", "Rent"),
        ("history", "History", "Test person"),
    ] {
        let range = if list == "history" { "" } else { range };
        let csv = download(
            &app,
            &admin,
            &format!("/admin/exports/{list}?format=csv&{range}"),
        )
        .await;
        assert_eq!(csv.status, 200, "{list}");
        assert!(
            csv.disposition.starts_with("attachment; filename=\"shop-"),
            "{list}: {}",
            csv.disposition
        );
        assert!(csv.disposition.ends_with(".csv\""), "{list}");
        let text = String::from_utf8(csv.bytes).unwrap();
        assert!(text.starts_with('\u{feff}'), "{list}");
        assert!(text.contains(expected), "{list}: {text}");

        let book = download(
            &app,
            &admin,
            &format!("/admin/exports/{list}?format=xlsx&{range}"),
        )
        .await;
        assert_eq!(book.status, 200, "{list}");
        assert_eq!(book.content_type, XLSX);
        assert!(
            part(&book.bytes, "xl/workbook.xml").contains(&format!("name=\"{sheet}\"")),
            "{list}"
        );
        assert!(
            part(&book.bytes, "xl/sharedStrings.xml").contains(expected),
            "{list}"
        );
    }

    // the orders of October: four placed in it, whatever became of them; the one of 1 November is not there
    let orders = download(
        &app,
        &admin,
        &format!("/admin/exports/orders?format=csv&{range}"),
    )
    .await;
    let text = String::from_utf8(orders.bytes).unwrap();
    assert_eq!(text.trim_end().split("\r\n").count(), 1 + 4, "{text}");
    assert!(
        text.contains("Returned") && text.contains("Cancelled"),
        "{text}"
    );
    assert!(text.contains("2026-10-01 00:10"), "{text}");
    assert!(text.contains(",660.00,"), "{text}");
    assert!(!text.contains("2026-11-01"), "{text}");
}

#[sqlx::test]
async fn text_that_a_spreadsheet_would_run_is_guarded_and_bangla_survives(db: PgPool) {
    let (app, admin) = owner(db).await;
    product(
        &app,
        &admin,
        "=HYPERLINK(\"http://x.test\",\"click\")",
        1_000,
        None,
    )
    .await;
    product(&app, &admin, "Soap, large", 1_000, Some(500)).await;
    product(&app, &admin, "সাবান", 1_000, None).await;

    let csv = download(&app, &admin, "/admin/exports/stock?format=csv").await;
    let text = String::from_utf8(csv.bytes).unwrap();
    assert!(
        text.contains("\"'=HYPERLINK(\"\"http://x.test\"\",\"\"click\"\")\""),
        "{text}"
    );
    assert!(text.contains("\"Soap, large\",,Yes,"), "{text}");
    assert!(text.contains("সাবান"), "{text}");
    assert!(!text.contains("\n=") && !text.contains(",="), "{text}");
    let header = text.trim_start_matches('\u{feff}').lines().next().unwrap();
    assert!(
        header.starts_with("Product,Variant,Shown on the website"),
        "{header}"
    );

    // in Excel a text cell is never a formula, so it is kept exactly
    let book = download(&app, &admin, "/admin/exports/stock").await;
    let strings = part(&book.bytes, "xl/sharedStrings.xml");
    assert!(
        strings.contains("<t>=HYPERLINK(\"http://x.test\",\"click\")</t>"),
        "{strings}"
    );
    assert!(strings.contains("সাবান"));
}

#[sqlx::test]
async fn wrong_requests_and_big_ranges_are_refused(db: PgPool) {
    let (app, admin) = owner(db).await;
    let refused = |path: &'static str| {
        let app = &app;
        let admin = &admin;
        async move { app.get(path, Some(admin)).await }
    };
    assert_eq!(refused("/admin/exports/passwords").await.status, 404);
    assert_eq!(
        refused("/admin/exports/orders?format=pdf").await.status,
        400
    );
    assert_eq!(
        refused("/admin/reports/month/file?format=pdf").await.status,
        400
    );
    let backwards = refused("/admin/exports/orders?from=2026-10-31&to=2026-10-01").await;
    assert_eq!(backwards.status, 400);
    assert_eq!(
        backwards.message(),
        "The first day must not be after the last day"
    );
    let long = refused("/admin/exports/history?from=2025-01-01&to=2026-01-02").await;
    assert_eq!(long.status, 400);
    assert_eq!(long.message(), "Choose at most a year (366 days) at a time");
    assert_eq!(
        refused("/admin/exports/expenses?from=2026-10-40")
            .await
            .status,
        400
    );
    // a whole leap year is allowed
    assert_eq!(
        refused("/admin/exports/orders?from=2028-01-01&to=2028-12-31")
            .await
            .status,
        200
    );
}

#[sqlx::test]
async fn only_the_owner_may_see_the_books_or_download(db: PgPool) {
    let (app, admin) = owner(db).await;
    let cashier = app.signed_in("cashier@example.test", "cashier").await;
    for path in [
        "/admin/reports/month",
        "/admin/reports/month/file?format=csv",
        "/admin/exports/customers?format=csv",
        "/admin/exports/orders",
    ] {
        assert_eq!(app.get(path, None).await.status, 401, "{path}");
        assert_eq!(app.get(path, Some(&cashier)).await.status, 403, "{path}");
        assert_eq!(download(&app, &admin, path).await.status, 200, "{path}");
    }
}

#[sqlx::test]
async fn the_admin_screens_may_read_the_file_name(db: PgPool) {
    let app = common::app_with(db, |s| {
        s.admin_origins = vec!["http://admin.test".to_owned()]
    })
    .await;
    let admin = app.signed_in("owner@example.test", "owner").await;
    let response = app
        .raw(Method::GET, "/admin/exports/stock?format=csv")
        .header("authorization", format!("Bearer {admin}"))
        .header("origin", "http://admin.test")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 200);
    let exposed = response.headers()["access-control-expose-headers"]
        .to_str()
        .unwrap()
        .to_lowercase();
    assert!(exposed.contains("content-disposition"), "{exposed}");
}

#[sqlx::test]
async fn vat_inside_the_prices_is_collected_and_left_out_of_the_profit(db: PgPool) {
    let (app, admin) = owner(db).await;
    ok(
        &app,
        &admin,
        "/admin/tax",
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "" }),
    )
    .await;
    let lamp = product(&app, &admin, "Lamp", 30_000, Some(18_000)).await;
    order_at(&app, &lamp, 1, "2026-09-10 10:00+06").await;
    ok(
        &app,
        &admin,
        "/admin/purchases",
        json!({ "supplier": "Sample Supplier", "bought_on": "2026-09-12",
                "items": [{ "variant_id": lamp, "quantity": 1, "cost_paisa": 18_000 }],
                "paid_paisa": 18_000, "tax_paisa": 2_000, "key": Uuid::now_v7() }),
    )
    .await;

    let t = app
        .get("/admin/reports/month?month=2026-09", Some(&admin))
        .await
        .body["total"]
        .clone();
    // ৳300 with 15% inside: ৳39.13 of it is VAT
    assert_eq!(t["vat_collected_paisa"], 3_913);
    assert_eq!(t["sales_paisa"], 30_000 + 6_000);
    assert_eq!(t["costed_sales_paisa"], 30_000 - 3_913);
    assert_eq!(t["gross_profit_paisa"], 30_000 - 3_913 - 18_000);
    assert_eq!(t["vat_paid_paisa"], 2_000);
    assert_eq!(t["vat_to_pay_paisa"], 1_913);
    assert_eq!(t["vat_credit_paisa"], 0);
    assert_eq!(t["purchases_owed_paisa"], 0);
}

#[sqlx::test]
async fn profit_by_product_shows_the_best_first_and_the_losing_ones_last(db: PgPool) {
    let (app, admin) = owner(db).await;
    october(&app, &admin).await;
    // sold below what it cost: ৳80 bought for ৳100
    let cheap = product(&app, &admin, "Sample cup", 8_000, Some(10_000)).await;
    order_at(&app, &cheap, 3, "2026-10-12 15:00+06").await;

    let report = app
        .get("/admin/reports/month?month=2026-10", Some(&admin))
        .await
        .body;
    let rows: Vec<(&str, i64, i64, Value, Value, i64)> = report["products"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            (
                p["title"].as_str().unwrap(),
                p["pieces"].as_i64().unwrap(),
                p["sales_paisa"].as_i64().unwrap(),
                p["cost_paisa"].clone(),
                p["profit_paisa"].clone(),
                p["unknown_pieces"].as_i64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        rows,
        [
            ("Lamp", 2, 60_000, json!(36_000), json!(24_000), 0),
            ("Sample cup", 3, 24_000, json!(30_000), json!(-6_000), 0),
            // no cost price: its profit is not known
            ("Soap", 1, 10_000, Value::Null, Value::Null, 1),
        ]
    );
    // the products' profits make the month's profit on products
    assert_eq!(report["total"]["gross_profit_paisa"], 24_000 - 6_000);

    let csv = download(
        &app,
        &admin,
        "/admin/reports/month/file?month=2026-10&format=csv",
    )
    .await;
    let text = String::from_utf8(csv.bytes).unwrap();
    assert!(text.contains("\r\nProfit by product\r\n"), "{text}");
    assert!(
        text.contains(
            "Product,Pieces,Sales (taka),Cost (taka),Profit (taka),Pieces with no cost price"
        ),
        "{text}"
    );
    assert!(
        text.contains("\r\nSample cup,3,240.00,300.00,-60.00,0\r\n"),
        "{text}"
    );
    assert!(text.contains("\r\nSoap,1,100.00,,,1\r\n"), "{text}");
    let book = download(&app, &admin, "/admin/reports/month/file?month=2026-10").await;
    assert!(part(&book.bytes, "xl/workbook.xml").contains("name=\"Profit by product\""));
}

/// Sells at the counter, moves the sale to `at`, and returns what the till answered about it.
async fn sold_at_counter(app: &App, admin: &str, variant: &str, quantity: i64, at: &str) -> Value {
    let sale = ok(
        app,
        admin,
        "/admin/counter/sales",
        json!({ "key": Uuid::now_v7(), "payment": "cash",
                "items": [{ "variant_id": variant, "quantity": quantity }] }),
    )
    .await["sale"]
        .clone();
    sqlx::query("UPDATE counter_sales SET created_at = $1::timestamptz WHERE id = $2::uuid")
        .bind(at)
        .bind(sale["id"].as_str().unwrap())
        .execute(&app.db)
        .await
        .unwrap();
    sale
}

async fn brought_back(app: &App, admin: &str, sale: &Value, quantity: i64) {
    ok(
        app,
        admin,
        "/admin/counter/returns",
        json!({ "key": Uuid::now_v7(), "sale_id": sale["id"], "refund_by": "cash",
                "items": [{ "item_id": sale["items"][0]["id"], "quantity": quantity }] }),
    )
    .await;
}

async fn month_of(app: &App, admin: &str, month: &str) -> Value {
    let read = app
        .get(&format!("/admin/reports/month?month={month}"), Some(admin))
        .await;
    assert_eq!(read.status, 200, "{}", read.body);
    read.body
}

#[sqlx::test]
async fn counter_sales_count_in_the_month_less_what_was_brought_back(db: PgPool) {
    let (app, admin) = owner(db).await;
    october(&app, &admin).await;
    let fan = product(&app, &admin, "Fan", 30_000, Some(18_000)).await;
    let brush = product(&app, &admin, "Brush", 10_000, None).await;
    // three fans, one brought back
    let fans = sold_at_counter(&app, &admin, &fan, 3, "2026-10-07 11:00+06").await;
    brought_back(&app, &admin, &fans, 1).await;
    // twenty past midnight in Dhaka on the 1st is still September in UTC
    sold_at_counter(&app, &admin, &brush, 1, "2026-10-01 00:20+06").await;
    // all of it brought back: the sale was made, nothing is left of it
    let returned = sold_at_counter(&app, &admin, &brush, 1, "2026-10-08 12:00+06").await;
    brought_back(&app, &admin, &returned, 1).await;
    // November's
    sold_at_counter(&app, &admin, &fan, 1, "2026-11-01 00:30+06").await;

    let report = month_of(&app, &admin, "2026-10").await;

    let t = &report["total"];
    // the website's two orders as before, and three counter sales of ৳700 kept
    assert_eq!(t["orders"], 2);
    assert_eq!(t["counter_sales"], 3);
    assert_eq!(t["counter_paisa"], 70_000);
    assert_eq!(t["sales_paisa"], 82_000 + 70_000);
    // two fans kept at ৳300, costing ৳180, beside the website's two lamps
    assert_eq!(t["costed_sales_paisa"], 60_000 + 60_000);
    assert_eq!(t["cost_paisa"], 36_000 + 36_000);
    assert_eq!(t["gross_profit_paisa"], 48_000);
    assert_eq!(t["unknown_sales_paisa"], 10_000 + 10_000);
    assert_eq!(t["net_profit_paisa"], 48_000 - 600_000 - 18_000);

    let by_product: Vec<(&str, i64, i64, Value)> = report["products"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            (
                p["title"].as_str().unwrap(),
                p["pieces"].as_i64().unwrap(),
                p["sales_paisa"].as_i64().unwrap(),
                p["profit_paisa"].clone(),
            )
        })
        .collect();
    assert!(
        by_product.contains(&("Fan", 2, 60_000, json!(24_000))),
        "{by_product:?}"
    );
    // one brush kept: the returned one is not counted
    assert!(
        by_product.contains(&("Brush", 1, 10_000, Value::Null)),
        "{by_product:?}"
    );

    // a day with only counter sales is in the month, and the days still add up
    let days = report["days"].as_array().unwrap();
    let seventh = days.iter().find(|d| d["date"] == "2026-10-07").unwrap();
    assert_eq!(seventh["figures"]["counter_sales"], 1);
    assert_eq!(seventh["figures"]["sales_paisa"], 60_000);
    assert_eq!(seventh["figures"]["gross_profit_paisa"], 24_000);
    let sales: i64 = days
        .iter()
        .map(|d| d["figures"]["sales_paisa"].as_i64().unwrap())
        .sum();
    assert_eq!(json!(sales), t["sales_paisa"]);

    // the file says the same
    let csv = download(
        &app,
        &admin,
        "/admin/reports/month/file?month=2026-10&format=csv",
    )
    .await;
    let text = String::from_utf8(csv.bytes).unwrap();
    assert!(
        text.contains("\r\n  of which sold at the counter,700.00,3,"),
        "{text}"
    );

    let november = month_of(&app, &admin, "2026-11").await;
    assert_eq!(november["total"]["counter_sales"], 1);
    assert_eq!(november["total"]["counter_paisa"], 30_000);
}

#[sqlx::test]
async fn vat_in_counter_sales_is_collected_and_a_return_takes_its_share_back(db: PgPool) {
    let (app, admin) = owner(db).await;
    ok(
        &app,
        &admin,
        "/admin/tax",
        json!({ "on": true, "country": "bd", "name": "VAT", "rate_bp": 1_500, "included": true, "number": "" }),
    )
    .await;
    let lamp = product(&app, &admin, "Lamp", 30_000, Some(18_000)).await;
    // sold today, so that the VAT page (this month and last) can be asked too
    let sale = ok(
        &app,
        &admin,
        "/admin/counter/sales",
        json!({ "key": Uuid::now_v7(), "payment": "cash", "items": [{ "variant_id": lamp, "quantity": 2 }] }),
    )
    .await["sale"]
        .clone();
    brought_back(&app, &admin, &sale, 1).await;

    let t = app.get("/admin/reports/month", Some(&admin)).await.body["total"].clone();
    // one lamp kept: ৳300 with 15% inside, ৳39.13 of it VAT
    assert_eq!(t["sales_paisa"], 30_000);
    assert_eq!(t["vat_collected_paisa"], 3_913);
    assert_eq!(t["costed_sales_paisa"], 30_000 - 3_913);
    assert_eq!(t["gross_profit_paisa"], 30_000 - 3_913 - 18_000);
    let tax_page = app.get("/admin/tax", Some(&admin)).await.body;
    assert_eq!(tax_page["this_month"]["collected_paisa"], 3_913);
}
