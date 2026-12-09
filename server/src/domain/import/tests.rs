use std::collections::{HashMap, HashSet};

use super::{
    FileProblem, Price, Shop, ShopProduct, State, checks, html_to_text, items, plan, price,
    read_csv,
};

const HEADER: &str = "Handle,Title,Body (HTML),Product Category,Type,Tags,Option1 Name,Option1 Value,Variant SKU,Variant Price,Image Src,Image Position";

fn file(rows: &[&str]) -> String {
    let mut text = HEADER.to_owned();
    for row in rows {
        text.push('\n');
        text.push_str(row);
    }
    text
}

fn strings(list: &[&str]) -> Vec<String> {
    list.iter().map(|s| (*s).to_owned()).collect()
}

#[test]
fn quoted_cells_keep_commas_quotes_and_line_breaks() {
    let rows =
        read_csv("\u{feff}a,b,c\r\n\"one, two\",\"say \"\"hi\"\"\",\"line\r\nbreak\"\n\n,\nlast");
    assert_eq!(
        rows,
        vec![
            strings(&["a", "b", "c"]),
            strings(&["one, two", "say \"hi\"", "line\r\nbreak"]),
            // an empty line is dropped; two empty cells are a row
            strings(&["", ""]),
            strings(&["last"]),
        ]
    );
}

#[test]
fn prices_are_read_to_the_paisa_without_floats() {
    assert_eq!(price("450"), Price::Paisa(45_000));
    assert_eq!(price(" 450.5 "), Price::Paisa(45_050));
    assert_eq!(price("1,250.05"), Price::Paisa(125_005));
    assert_eq!(price("0.00"), Price::Paisa(0));
    assert_eq!(price(""), Price::Missing);
    for bad in ["abc", "12.345", "-5", ".5", "1.2.3", "9999999999999"] {
        assert_eq!(price(bad), Price::Unreadable, "{bad}");
    }
}

#[test]
fn html_descriptions_become_plain_lines() {
    let html = "<p>Gentle&nbsp;soap &amp; more</p><ul><li>Soft</li><li>Mild</li></ul><br><br><br><p>  Made   here </p>";
    assert_eq!(
        html_to_text(html),
        "Gentle soap & more\n\n- Soft\n\n- Mild\n\nMade here"
    );
    assert_eq!(html_to_text(""), "");
}

#[test]
fn picture_rows_join_their_product_in_picture_order() {
    let text = file(&[
        "soap,Soap,<p>Nice</p>,,,,Title,Default Title,S1,120.00,https://cdn.test/b.jpg?v=2,2",
        "soap,,,,,,,,,,https://cdn.test/a.jpg,1",
        "soap,,,,,,,,,,https://cdn.test/b.jpg,3",
        "other,,,,,,,,,,https://cdn.test/lost.jpg,1",
    ]);
    let found = items(&read_csv(&text)).unwrap();
    assert_eq!(found.len(), 1);
    let soap = &found[0];
    assert_eq!(
        soap.pictures,
        strings(&["https://cdn.test/a.jpg", "https://cdn.test/b.jpg"])
    );
    // Shopify's "Title / Default Title" is not a real option
    assert_eq!(soap.option, None);
    assert_eq!(soap.price, Price::Paisa(12_000));
}

#[test]
fn files_that_are_not_product_exports_are_refused() {
    assert_eq!(items(&read_csv("")), Err(FileProblem::Empty));
    assert_eq!(
        items(&read_csv("Name,Price\nSoap,1")),
        Err(FileProblem::NotShopify)
    );
    assert_eq!(items(&read_csv(HEADER)), Err(FileProblem::NoProducts));
}

fn shop_plan(
    rows: &[&str],
    products: &HashMap<String, ShopProduct>,
    skus: &[&str],
) -> Vec<super::Planned> {
    let found = items(&read_csv(&file(rows))).unwrap();
    let skus: HashSet<String> = skus.iter().map(|s| (*s).to_owned()).collect();
    let categories = strings(&["Skin Care", "Baby"]);
    plan(
        &found,
        &Shop {
            products,
            skus: &skus,
            categories: &categories,
        },
    )
}

#[test]
fn each_row_says_what_the_import_will_do() {
    let mut products = HashMap::new();
    let product = |title: &str, price: i64, removed: bool| ShopProduct {
        title: title.to_owned(),
        price_paisa: Some(price),
        removed,
    };
    products.insert("old-cream".to_owned(), product("Old Cream", 30_000, false));
    products.insert("gone".to_owned(), product("Gone Soap", 100, true));
    let rows = shop_plan(
        &[
            "Sample_Soap®,Sample Soap,,Health & Beauty > Skin Care,,,Size,100 g,S1,120,,",
            "old-cream,Old Cream,,,,,,,S2,350,,",
            "free-gift,Free Gift,,,Baby,,,,S1,,,",
            "broken,Broken,,,,,,,,abc,,",
            "Sample_Soap®,Sample Soap Again,,,,,,,,10,,",
            "taken,Taken SKU,,,,baby,,,USED,50,,",
            "gone,Gone Soap,,,,,,,,10,,",
        ],
        &products,
        &["USED"],
    );
    let states: Vec<State> = rows.iter().map(|r| r.state).collect();
    assert_eq!(
        states,
        [
            State::New,
            State::InShop,
            State::New,
            State::Problem,
            State::Problem,
            State::New,
            State::InShop
        ]
    );
    let soap = rows[0].clone();
    assert_eq!(soap.handle, "sample-soap");
    assert_eq!(soap.variant, "100 g");
    assert_eq!(soap.category.as_deref(), Some("Skin Care"));
    // S1 is on two products of the file: on neither
    assert_eq!(soap.sku, None);
    assert!(
        soap.notes
            .iter()
            .any(|n| n.starts_with("Web address changed"))
    );
    let old = rows[1].clone();
    assert_eq!(
        old.notes,
        ["In the shop already, not changed (price in the shop ৳300, in the file ৳350)"]
    );
    let gift = rows[2].clone();
    assert_eq!(gift.price_paisa, 0);
    assert_eq!(gift.category.as_deref(), Some("Baby"));
    let taken = rows[5].clone();
    assert_eq!(taken.sku, None);
    assert_eq!(taken.category.as_deref(), Some("Baby"));

    let keys: Vec<&str> = checks(&rows).iter().map(|c| c.key).collect();
    assert_eq!(keys, ["problem", "price", "have", "fix"]);
}

#[test]
fn a_removed_product_still_holding_the_address_is_said_plainly() {
    let mut products = HashMap::new();
    products.insert(
        "gone".to_owned(),
        ShopProduct {
            title: "Gone Soap".to_owned(),
            price_paisa: None,
            removed: true,
        },
    );
    let rows = shop_plan(&["gone,Gone Soap,,,,,,,,10,,"], &products, &[]);
    assert_eq!(rows[0].state, State::InShop);
    assert_eq!(
        rows[0].notes,
        ["A removed product (Gone Soap) still holds this web address: not imported"]
    );
}

#[test]
fn a_handle_already_in_the_shops_shape_is_kept_whole() {
    // 80 letters: longer than a made-up handle, within what a typed one may be
    let long = format!("{}-{}", "a".repeat(39), "b".repeat(40));
    let other = format!("{}-{}", "a".repeat(39), "c".repeat(40));
    let rows = shop_plan(
        &[
            &format!("{long},Long One,,,,,,,,10,,"),
            &format!("{other},Long Two,,,,,,,,10,,"),
        ],
        &HashMap::new(),
        &[],
    );
    assert_eq!(rows[0].handle, long);
    assert_eq!(rows[1].handle, other);
    assert!(
        rows.iter()
            .all(|r| r.state == State::New && r.notes.is_empty())
    );
}
