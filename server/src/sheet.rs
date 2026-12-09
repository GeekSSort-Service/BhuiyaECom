//! Downloaded files: tables written as CSV or as an Excel workbook (.xlsx).
//!
//! Money is whole paisa everywhere. In a CSV an amount is written as taka with two decimals (`1234.50`), which a
//! spreadsheet reads as a number. The Excel writer (`rust_xlsxwriter`) takes numbers only as floating point, and this
//! program uses none (CLAUDE.md rule 1), so in a workbook each amount is two columns: `<name> (taka)` holding the taka
//! as text (`1234.50`, exact, right-aligned) and `<name> (paisa)` holding the whole paisa as a number, which adds up
//! exactly in a sum. Counts and paisa are whole numbers, which Excel keeps exactly up to 9 thousand million million.

use chrono::{Datelike, NaiveDate};
use rust_xlsxwriter::{ExcelDateTime, Format, FormatAlign, Workbook, Worksheet, XlsxError};

use crate::domain::csv::{self, Cell};
use crate::domain::money::Money;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Text,
    Count,
    Money,
    Day,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Value {
    Text(String),
    Count(i64),
    /// paisa
    Money(i64),
    Day(NaiveDate),
    Nothing,
}

impl Value {
    pub fn text(text: impl Into<String>) -> Value {
        Value::Text(text.into())
    }

    pub fn maybe(text: Option<String>) -> Value {
        text.map_or(Value::Nothing, Value::Text)
    }

    pub fn money(amount: Money) -> Value {
        Value::Money(amount.paisa())
    }
}

pub struct Table {
    /// The tab's name in Excel: 31 characters at most.
    pub sheet: &'static str,
    /// The line above the table when several are in one CSV.
    pub title: String,
    pub columns: Vec<(&'static str, Kind)>,
    pub rows: Vec<Vec<Value>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileType {
    Xlsx,
    Csv,
}

/// What a file is: its type and its ending.
impl FileType {
    pub fn parse(text: Option<&str>) -> Option<FileType> {
        match text {
            None | Some("xlsx") => Some(FileType::Xlsx),
            Some("csv") => Some(FileType::Csv),
            Some(_) => None,
        }
    }

    pub fn content_type(self) -> &'static str {
        match self {
            FileType::Xlsx => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            FileType::Csv => "text/csv; charset=utf-8",
        }
    }

    pub fn ending(self) -> &'static str {
        match self {
            FileType::Xlsx => "xlsx",
            FileType::Csv => "csv",
        }
    }
}

fn csv_cell(value: &Value) -> Cell {
    match value {
        Value::Text(text) => Cell::Text(text.clone()),
        Value::Count(count) => Cell::Plain(count.to_string()),
        Value::Money(paisa) => Cell::Plain(Money::from_paisa(*paisa).taka_fixed()),
        Value::Day(day) => Cell::Plain(day.format("%Y-%m-%d").to_string()),
        Value::Nothing => Cell::Plain(String::new()),
    }
}

fn header(name: &str, kind: Kind) -> String {
    if kind == Kind::Money {
        format!("{name} (taka)")
    } else {
        name.to_owned()
    }
}

/// One table: its header line, then its rows. With `titled`, every table gets its title line first and an empty
/// line after it (the month report); without, the file is the bare table (a download of one list).
pub fn csv(tables: &[Table], titled: bool) -> Vec<u8> {
    let mut rows: Vec<Vec<Cell>> = Vec::new();
    for table in tables {
        if titled {
            rows.push(vec![Cell::Text(table.title.clone())]);
        }
        rows.push(
            table
                .columns
                .iter()
                .map(|(name, kind)| Cell::Text(header(name, *kind)))
                .collect(),
        );
        rows.extend(
            table
                .rows
                .iter()
                .map(|row| row.iter().map(csv_cell).collect()),
        );
        if titled {
            rows.push(Vec::new());
        }
    }
    csv::file(&rows).into_bytes()
}

fn too_big() -> XlsxError {
    XlsxError::ParameterError("the table is too big for a worksheet".to_owned())
}

/// A text that cannot be longer than Excel allows in a cell.
fn cell_text(text: &str) -> String {
    text.chars().take(32_000).collect()
}

struct Formats {
    bold: Format,
    taka: Format,
    whole: Format,
    day: Format,
}

fn width_of(value: &Value) -> usize {
    match value {
        Value::Text(text) => text.chars().count(),
        Value::Count(count) => count.to_string().len(),
        Value::Money(paisa) => Money::from_paisa(*paisa).taka_fixed().len(),
        Value::Day(_) => 10,
        Value::Nothing => 0,
    }
}

fn write_table(sheet: &mut Worksheet, table: &Table, formats: &Formats) -> Result<(), XlsxError> {
    sheet.set_name(table.sheet)?;
    // the columns as written: an amount takes two
    let mut col = 0_u16;
    let mut places: Vec<u16> = Vec::with_capacity(table.columns.len());
    for (name, kind) in &table.columns {
        places.push(col);
        if *kind == Kind::Money {
            sheet.write_string_with_format(0, col, format!("{name} (taka)"), &formats.bold)?;
            col = col.checked_add(1).ok_or_else(too_big)?;
            sheet.write_string_with_format(0, col, format!("{name} (paisa)"), &formats.bold)?;
        } else {
            sheet.write_string_with_format(0, col, *name, &formats.bold)?;
        }
        col = col.checked_add(1).ok_or_else(too_big)?;
    }
    let last_col = col.saturating_sub(1);

    for (index, row) in table.rows.iter().enumerate() {
        let at = u32::try_from(index)
            .ok()
            .and_then(|index| index.checked_add(1))
            .ok_or_else(too_big)?;
        for (value, place) in row.iter().zip(&places) {
            let place = *place;
            match value {
                Value::Text(text) if !text.is_empty() => {
                    sheet.write_string(at, place, cell_text(text))?;
                }
                Value::Text(_) | Value::Nothing => {}
                Value::Count(count) => {
                    sheet.write_with_format(at, place, *count, &formats.whole)?;
                }
                Value::Money(paisa) => {
                    sheet.write_string_with_format(
                        at,
                        place,
                        Money::from_paisa(*paisa).taka_fixed(),
                        &formats.taka,
                    )?;
                    let next = place.checked_add(1).ok_or_else(too_big)?;
                    sheet.write_with_format(at, next, *paisa, &formats.whole)?;
                }
                Value::Day(day) => {
                    let date = ExcelDateTime::from_ymd(
                        u16::try_from(day.year()).map_err(|_| too_big())?,
                        u8::try_from(day.month()).map_err(|_| too_big())?,
                        u8::try_from(day.day()).map_err(|_| too_big())?,
                    )?;
                    sheet.write_datetime_with_format(at, place, date, &formats.day)?;
                }
            }
        }
    }

    // wide enough for what is in them, within reason
    for (column, ((name, kind), place)) in table.columns.iter().zip(&places).enumerate() {
        let widest = table
            .rows
            .iter()
            .filter_map(|row| row.get(column))
            .map(width_of)
            .chain([header(name, *kind).chars().count()])
            .max()
            .unwrap_or_default();
        let width = u16::try_from(widest.clamp(8, 60))
            .unwrap_or(60)
            .saturating_add(2);
        sheet.set_column_width(*place, width)?;
        if *kind == Kind::Money {
            let next = place.checked_add(1).ok_or_else(too_big)?;
            sheet.set_column_width(
                next,
                u16::try_from(name.chars().count())
                    .unwrap_or(20)
                    .saturating_add(10),
            )?;
        }
    }

    sheet.set_freeze_panes(1, 0)?;
    let last_row = u32::try_from(table.rows.len()).map_err(|_| too_big())?;
    sheet.autofilter(0, 0, last_row, last_col)?;
    Ok(())
}

/// One worksheet per table, in order.
pub fn xlsx(tables: &[Table]) -> Result<Vec<u8>, XlsxError> {
    let formats = Formats {
        bold: Format::new().set_bold(),
        taka: Format::new().set_align(FormatAlign::Right),
        whole: Format::new().set_num_format("0"),
        day: Format::new().set_num_format("yyyy-mm-dd"),
    };
    let mut book = Workbook::new();
    for table in tables {
        write_table(book.add_worksheet(), table, &formats)?;
    }
    book.save_to_buffer()
}

/// A file name of plain letters: the shop's name made safe, then the rest.
pub fn file_name(shop: Option<&str>, rest: &str, format: FileType) -> String {
    let mut name = String::new();
    for c in shop.unwrap_or_default().chars() {
        if c.is_ascii_alphanumeric() {
            name.push(c.to_ascii_lowercase());
        } else if !name.ends_with('-') && !name.is_empty() {
            name.push('-');
        }
    }
    let name = name.trim_end_matches('-');
    let name = if name.is_empty() { "shop" } else { name };
    format!("{name}-{rest}.{}", format.ending())
}
