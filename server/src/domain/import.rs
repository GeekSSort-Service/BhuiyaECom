//! Reading a Shopify products export (spec/04 4.11) and deciding, row by row, what importing it would do. Nothing
//! here touches the database: what the shop already has is handed in.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::domain::handle::{is_handle, slug};
use crate::domain::money::Money;

/// A file with more products than this is refused: split it.
pub const MOST_PRODUCTS: usize = 5_000;
/// The same bounds as a product typed on the product screen.
pub const LONGEST_TITLE: usize = 200;
pub const LONGEST_DESCRIPTION: usize = 20_000;
pub const LONGEST_VARIANT: usize = 100;
pub const LONGEST_SKU: usize = 100;
/// A thousand million taka, as on the product screen.
pub const MOST_PAISA: i64 = 100_000_000_000;
/// Picture addresses kept per product, to fetch later.
pub const MOST_PICTURES: usize = 20;
const LONGEST_PICTURE: usize = 1_000;

/// The cells of a CSV file, row by row (spec/04 4.11.1): a byte-order mark at the start is dropped; a quoted cell may
/// hold commas, doubled quotes and line breaks; a line may end in CR, LF or CRLF; a row that is one empty cell is
/// dropped.
pub fn read_csv(text: &str) -> Vec<Vec<String>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut rows = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    let mut end_row = |row: &mut Vec<String>, cell: &mut String| {
        row.push(std::mem::take(cell));
        let done = std::mem::take(row);
        if !(done.len() == 1 && done.first().is_some_and(String::is_empty)) {
            rows.push(done);
        }
    };
    while let Some(c) = chars.next() {
        if quoted {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    cell.push('"');
                    chars.next();
                } else {
                    quoted = false;
                }
            } else {
                cell.push(c);
            }
            continue;
        }
        match c {
            '"' => quoted = true,
            ',' => row.push(std::mem::take(&mut cell)),
            '\r' => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                end_row(&mut row, &mut cell);
            }
            '\n' => end_row(&mut row, &mut cell),
            other => cell.push(other),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        end_row(&mut row, &mut cell);
    }
    rows
}

/// A price as the file writes it: `450`, `450.5`, `1,250.00`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Price {
    Missing,
    Paisa(i64),
    Unreadable,
}

/// Taka with up to two decimals, read without floats.
pub fn price(text: &str) -> Price {
    let typed: String = text.trim().chars().filter(|c| *c != ',').collect();
    if typed.is_empty() {
        return Price::Missing;
    }
    let (whole, fraction) = typed.split_once('.').unwrap_or((typed.as_str(), ""));
    let digits = |part: &str| part.chars().all(|c| c.is_ascii_digit());
    if whole.is_empty()
        || whole.len() > 12
        || !digits(whole)
        || fraction.len() > 2
        || !digits(fraction)
    {
        return Price::Unreadable;
    }
    let number = |part: &str| part.parse::<i64>().ok();
    let paisa = match fraction.len() {
        0 => Some(0_i64),
        1 => number(fraction).and_then(|tenths| tenths.checked_mul(10)),
        _ => number(fraction),
    };
    number(whole)
        .and_then(|taka| taka.checked_mul(100))
        .zip(paisa)
        .and_then(|(taka, paisa)| taka.checked_add(paisa))
        .map_or(Price::Unreadable, Price::Paisa)
}

const BLOCK_TAGS: [&str; 22] = [
    "p",
    "div",
    "br",
    "li",
    "ul",
    "ol",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "tr",
    "table",
    "section",
    "article",
    "blockquote",
    "header",
    "footer",
    "hr",
    "dt",
    "dd",
];

/// The text of a product description written in HTML (spec/04 4.11.3): blocks become lines, list items start with
/// "- ", other tags are dropped, the common entities are written out, spaces are collapsed and at most one empty line
/// is kept between paragraphs.
pub fn html_to_text(html: &str) -> String {
    let mut text = String::new();
    let mut chars = html.chars();
    while let Some(c) = chars.next() {
        if c != '<' {
            text.push(c);
            continue;
        }
        let tag: String = chars.by_ref().take_while(|c| *c != '>').collect();
        let closing = tag.starts_with('/');
        let name: String = tag
            .trim_start_matches('/')
            .chars()
            .take_while(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase();
        if name == "li" && !closing {
            text.push_str("\n- ");
        } else if BLOCK_TAGS.contains(&name.as_str()) {
            text.push('\n');
        }
    }
    let decoded = text
        .replace("&nbsp;", " ")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&rsquo;", "\u{2019}")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&");
    let lines: Vec<String> = decoded
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();
    let mut kept: Vec<String> = Vec::new();
    for line in lines {
        // one empty line at most between two with words
        if line.is_empty() && kept.last().is_some_and(String::is_empty) {
            continue;
        }
        kept.push(line);
    }
    kept.join("\n").trim().to_owned()
}

/// One product as the file has it, before the shop is asked anything.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    /// The file's own handle.
    pub file_handle: String,
    pub title: String,
    pub body_html: String,
    pub sku: String,
    pub price: Price,
    /// The option value when the file names a real option (not Shopify's `Title`).
    pub option: Option<String>,
    pub category_path: String,
    pub product_type: String,
    pub tags: String,
    /// Outside addresses, in the file's picture order.
    pub pictures: Vec<String>,
    /// More variant rows for this product: not imported.
    pub more_variants: usize,
    /// Another product in the file already has this handle.
    pub same_handle: bool,
}

/// Why a file cannot be read at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileProblem {
    Empty,
    NotShopify,
    NoProducts,
    TooMany,
}

impl FileProblem {
    pub fn words(self) -> String {
        match self {
            FileProblem::Empty => "The file is empty".to_owned(),
            FileProblem::NotShopify => {
                "This is not a Shopify products file: it needs the columns Handle and Title"
                    .to_owned()
            }
            FileProblem::NoProducts => "No products were found in the file".to_owned(),
            FileProblem::TooMany => format!(
                "The file has more than {MOST_PRODUCTS} products. Split it into smaller files and import them one \
                 after the other."
            ),
        }
    }
}

struct Columns<'a> {
    header: &'a [String],
}

impl Columns<'_> {
    fn get<'r>(&self, row: &'r [String], name: &str) -> &'r str {
        self.header
            .iter()
            .position(|h| h == name)
            .and_then(|at| row.get(at))
            .map_or("", |cell| cell.as_str())
    }
}

/// The address of a picture without its query string; only `http(s)` addresses.
fn picture_address(text: &str) -> Option<String> {
    let address = text.trim().split('?').next().unwrap_or_default();
    let lower = address.to_ascii_lowercase();
    ((lower.starts_with("https://") || lower.starts_with("http://"))
        && address.chars().count() <= LONGEST_PICTURE)
        .then(|| address.to_owned())
}

/// The products in the file (spec/04 4.11.2): a row with a title is a product; a row without one adds its picture to
/// the product with the same handle.
pub fn items(rows: &[Vec<String>]) -> Result<Vec<Item>, FileProblem> {
    let (header, data) = rows.split_first().ok_or(FileProblem::Empty)?;
    let header: Vec<String> = header.iter().map(|h| h.trim().to_owned()).collect();
    if !header.iter().any(|h| h == "Handle") || !header.iter().any(|h| h == "Title") {
        return Err(FileProblem::NotShopify);
    }
    let columns = Columns { header: &header };
    let mut found: Vec<Item> = Vec::new();
    // (position, order in the file, address) per product
    let mut pictures: Vec<Vec<(u32, usize, String)>> = Vec::new();
    let mut by_handle: HashMap<String, usize> = HashMap::new();
    for (order, row) in data.iter().enumerate() {
        let cell = |name: &str| columns.get(row, name).trim().to_owned();
        let handle = cell("Handle");
        let title = cell("Title");
        let picture = picture_address(&cell("Image Src")).map(|address| {
            let position = cell("Image Position").parse::<u32>().unwrap_or(1);
            (position, order, address)
        });
        if title.is_empty() {
            let Some(at) = by_handle.get(&handle).copied() else {
                continue;
            };
            if let Some((picture, list)) = picture.zip(pictures.get_mut(at)) {
                list.push(picture);
            }
            let is_variant = !cell("Option1 Value").is_empty() || !cell("Variant Price").is_empty();
            if let Some(item) = found.get_mut(at).filter(|_| is_variant) {
                item.more_variants = item.more_variants.saturating_add(1);
            }
            continue;
        }
        let option_name = cell("Option1 Name");
        let option = Some(cell("Option1 Value"))
            .filter(|value| !value.is_empty() && !option_name.is_empty() && option_name != "Title");
        let same_handle = by_handle.contains_key(&handle);
        if !same_handle {
            by_handle.insert(handle.clone(), found.len());
        }
        found.push(Item {
            file_handle: handle,
            title,
            body_html: columns.get(row, "Body (HTML)").to_owned(),
            sku: cell("Variant SKU")
                .trim_start_matches('\'')
                .trim()
                .to_owned(),
            price: price(&cell("Variant Price")),
            option,
            category_path: cell("Product Category"),
            product_type: cell("Type"),
            tags: cell("Tags"),
            pictures: Vec::new(),
            more_variants: 0,
            same_handle,
        });
        pictures.push(picture.into_iter().collect());
    }
    if found.is_empty() {
        return Err(FileProblem::NoProducts);
    }
    if found.len() > MOST_PRODUCTS {
        return Err(FileProblem::TooMany);
    }
    for (item, mut list) in found.iter_mut().zip(pictures) {
        list.sort_by_key(|(position, order, _)| (*position, *order));
        let mut seen = HashSet::new();
        item.pictures = list
            .into_iter()
            .map(|(_, _, address)| address)
            .filter(|address| seen.insert(address.clone()))
            .take(MOST_PICTURES)
            .collect();
    }
    Ok(found)
}

/// The shop category a product goes in: the file's category path (most precise part first), then its type, then its
/// tags, matched by name against the shop's own categories. `None` when nothing matches.
pub fn category_for<'c>(item: &Item, categories: &'c [String]) -> Option<&'c String> {
    let path = item.category_path.split('>').rev();
    let tags = item.tags.split(',');
    path.chain(std::iter::once(item.product_type.as_str()))
        .chain(tags)
        .map(str::trim)
        .filter(|word| !word.is_empty())
        .find_map(|word| {
            let word = word.to_lowercase();
            categories
                .iter()
                .find(|name| name.trim().to_lowercase() == word)
        })
}

/// What importing a row will do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = ImportRowState)]
pub enum State {
    /// Added to the shop.
    New,
    /// A product with this handle is in the shop already: left as it is.
    InShop,
    /// Not imported; the notes say why.
    Problem,
}

/// One product of the file and what the import will do with it. Kept with the import, so that the import does
/// exactly what the preview showed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(as = ImportRow)]
pub struct Planned {
    pub handle: String,
    pub title: String,
    pub description: Option<String>,
    /// The one variant's name.
    pub variant: String,
    pub sku: Option<String>,
    pub price_paisa: i64,
    /// The shop category's name.
    pub category: Option<String>,
    /// Outside picture addresses: kept to fetch later, not shown.
    pub pictures: Vec<String>,
    pub state: State,
    /// Plain words about this row: what was fixed, what differs from the shop, why it is not imported.
    pub notes: Vec<String>,
}

/// A product of the shop, as far as an import cares.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShopProduct {
    pub title: String,
    /// The first variant's price.
    pub price_paisa: Option<i64>,
    /// Removed, but it still holds its web address.
    pub removed: bool,
}

/// What the shop has now, as far as an import cares.
pub struct Shop<'a> {
    /// Handle → product, every product ever made (a removed one keeps its handle).
    pub products: &'a HashMap<String, ShopProduct>,
    /// SKUs in use.
    pub skus: &'a HashSet<String>,
    /// Category names.
    pub categories: &'a [String],
}

fn cut(text: &str, longest: usize) -> (String, bool) {
    let cut: String = text.chars().take(longest).collect();
    let was_cut = cut.len() < text.len();
    (cut, was_cut)
}

/// Decides every row (spec/04 4.11.3 and 4.11.5).
pub fn plan(items: &[Item], shop: &Shop<'_>) -> Vec<Planned> {
    // a SKU written on two products of the file goes on neither
    let mut sku_count: HashMap<&str, usize> = HashMap::new();
    for item in items {
        if !item.sku.is_empty() {
            let count = sku_count.entry(item.sku.as_str()).or_insert(0);
            *count = count.saturating_add(1);
        }
    }
    let mut handles_seen: HashSet<String> = HashSet::new();
    items
        .iter()
        .map(|item| {
            let mut notes = Vec::new();
            // a handle already in this shop's shape is kept as it is
            let handle = if is_handle(&item.file_handle) {
                item.file_handle.clone()
            } else if item.file_handle.is_empty() {
                slug(&item.title)
            } else {
                slug(&item.file_handle)
            };
            // two handles of the file may become the same address here
            let same_handle = item.same_handle || !handles_seen.insert(handle.clone());
            if !item.file_handle.is_empty() && handle != item.file_handle {
                notes.push(format!(
                    "Web address changed: {} → {handle}",
                    item.file_handle
                ));
            }
            let (title, title_cut) = cut(&item.title, LONGEST_TITLE);
            if title_cut {
                notes.push(format!("Name cut to {LONGEST_TITLE} letters"));
            }
            let text = html_to_text(&item.body_html);
            let (description, description_cut) = cut(&text, LONGEST_DESCRIPTION);
            if description_cut {
                notes.push(format!("Description cut to {LONGEST_DESCRIPTION} letters"));
            }
            let (variant, _) = cut(item.option.as_deref().unwrap_or("Default"), LONGEST_VARIANT);
            let sku = Some(item.sku.clone()).filter(|sku| !sku.is_empty());
            let sku = match sku {
                Some(sku) if sku.chars().count() > LONGEST_SKU => {
                    notes.push("SKU left out: longer than 100 letters".to_owned());
                    None
                }
                Some(sku) if sku_count.get(sku.as_str()).is_some_and(|n| *n > 1) => {
                    notes.push(format!(
                        "SKU {sku} left out: another product in the file has it too"
                    ));
                    None
                }
                Some(sku) if shop.skus.contains(&sku) => {
                    notes.push(format!("SKU {sku} left out: a product in the shop has it"));
                    None
                }
                other => other,
            };
            let category = category_for(item, shop.categories).cloned();
            if item.more_variants > 0 {
                notes.push(format!(
                    "Only the first variant comes in; {} more in the file are left out",
                    item.more_variants
                ));
            }
            let mut state = State::New;
            let price_paisa = match item.price {
                Price::Paisa(paisa) if paisa > MOST_PAISA => {
                    state = State::Problem;
                    notes.push("The price is too large".to_owned());
                    0
                }
                Price::Paisa(paisa) if paisa > 0 => paisa,
                Price::Paisa(_) | Price::Missing => {
                    notes.push("No price: comes in hidden from the website".to_owned());
                    0
                }
                Price::Unreadable => {
                    state = State::Problem;
                    notes.push("The price cannot be read".to_owned());
                    0
                }
            };
            if same_handle {
                state = State::Problem;
                notes.push(
                    "Another product in the file has the same web address (Handle)".to_owned(),
                );
            } else if let Some(had) = shop.products.get(&handle).filter(|p| p.removed) {
                if state == State::New {
                    state = State::InShop;
                }
                notes.push(format!(
                    "A removed product ({}) still holds this web address: not imported",
                    had.title
                ));
            } else if let Some(ShopProduct {
                title: shop_title,
                price_paisa: shop_price,
                ..
            }) = shop.products.get(&handle)
            {
                if state == State::New {
                    state = State::InShop;
                }
                let mut differs = Vec::new();
                if *shop_title != title {
                    differs.push(format!("name in the shop: {shop_title}"));
                }
                if shop_price.is_some_and(|p| p != price_paisa) {
                    differs.push(format!(
                        "price in the shop {}, in the file {}",
                        Money::from_paisa(shop_price.unwrap_or_default()).shown(),
                        Money::from_paisa(price_paisa).shown()
                    ));
                }
                notes.push(if differs.is_empty() {
                    "In the shop already: left as it is".to_owned()
                } else {
                    format!("In the shop already, not changed ({})", differs.join("; "))
                });
            }
            Planned {
                handle,
                title,
                description: Some(description).filter(|d| !d.is_empty()),
                variant,
                sku,
                price_paisa,
                category,
                pictures: item.pictures.clone(),
                state,
                notes,
            }
        })
        .collect()
}

/// Something worth a look before importing, with the products it is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, utoipa::ToSchema)]
#[schema(as = ImportCheck)]
pub struct Check {
    pub key: &'static str,
    /// `warn` or `info`.
    pub level: &'static str,
    pub title: String,
    pub items: Vec<String>,
}

/// The checks shown above the table (spec/04 4.11.5), only those with something in them.
pub fn checks(rows: &[Planned]) -> Vec<Check> {
    let titles = |keep: &dyn Fn(&Planned) -> bool| -> Vec<String> {
        rows.iter()
            .filter(|r| keep(r))
            .map(|r| r.title.clone())
            .collect()
    };
    let mut by_title: HashMap<String, Vec<&Planned>> = HashMap::new();
    for row in rows {
        by_title
            .entry(row.title.to_lowercase())
            .or_default()
            .push(row);
    }
    let mut same: Vec<String> = by_title
        .values()
        .filter(|list| list.len() > 1)
        .filter_map(|list| {
            let first = list.first()?;
            let prices: Vec<String> = list
                .iter()
                .map(|r| Money::from_paisa(r.price_paisa).shown())
                .collect();
            Some(format!("{}: {}", first.title, prices.join(" and ")))
        })
        .collect();
    same.sort();
    let new = |r: &Planned| r.state == State::New;
    let fixed: Vec<String> = rows
        .iter()
        .flat_map(|r| {
            r.notes
                .iter()
                .filter(|n| n.starts_with("Web address changed") || n.starts_with("SKU"))
                .map(move |n| format!("{}: {n}", r.title))
        })
        .collect();
    let problems: Vec<String> = rows
        .iter()
        .filter(|r| r.state == State::Problem)
        .map(|r| format!("{}: {}", r.title, r.notes.last().map_or("", String::as_str)))
        .collect();
    [
        Check {
            key: "problem",
            level: "warn",
            title: "Not imported: something in the row is wrong".to_owned(),
            items: problems,
        },
        Check {
            key: "dup",
            level: "warn",
            title: "The same name twice in the file".to_owned(),
            items: same,
        },
        Check {
            key: "price",
            level: "warn",
            title: "No price: these come in hidden; add a price, then show them".to_owned(),
            items: titles(&|r| new(r) && r.price_paisa == 0),
        },
        Check {
            key: "cat",
            level: "warn",
            title: "No category matched: these come in without one".to_owned(),
            items: titles(&|r| new(r) && r.category.is_none()),
        },
        Check {
            key: "have",
            level: "info",
            title: "In the shop already: left as they are".to_owned(),
            items: titles(&|r| r.state == State::InShop),
        },
        Check {
            key: "pic",
            level: "info",
            title: "Pictures on another website: kept to fetch later, not shown yet. Add photos on the product page."
                .to_owned(),
            items: titles(&|r| new(r) && !r.pictures.is_empty()),
        },
        Check {
            key: "fix",
            level: "info",
            title: "Fixed for this shop".to_owned(),
            items: fixed,
        },
    ]
    .into_iter()
    .filter(|check| !check.items.is_empty())
    .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests;
