//! CSV files for a spreadsheet (RFC 4180): cells joined by commas, lines ended by CR LF, and a cell quoted when it holds
//! a comma, a quote or a line break, with its quotes doubled. The file starts with the UTF-8 byte order mark, so that
//! Excel reads Bangla as Bangla.
//!
//! A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return would be run as a formula when the file
//! is opened ("CSV injection"); such a cell gets a leading apostrophe. Numbers the program wrote itself (a negative
//! amount) are not text and are left alone.

#[cfg(test)]
mod tests;

/// The UTF-8 byte order mark.
pub const BOM: &str = "\u{feff}";

/// One cell, ready to be joined.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Cell {
    /// Words someone typed: guarded and quoted.
    Text(String),
    /// A number or a date the program wrote: quoted only if it had to be (it never has to).
    Plain(String),
}

const FORMULA_STARTS: [char; 6] = ['=', '+', '-', '@', '\t', '\r'];

fn quoted(text: &str) -> String {
    if text.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text.to_owned()
    }
}

impl Cell {
    pub fn written(&self) -> String {
        match self {
            Cell::Text(text) => {
                if text.starts_with(FORMULA_STARTS) {
                    quoted(&format!("'{text}"))
                } else {
                    quoted(text)
                }
            }
            Cell::Plain(text) => quoted(text),
        }
    }
}

/// The whole file: the byte order mark, then every row ended by CR LF. An empty row is an empty line.
pub fn file(rows: &[Vec<Cell>]) -> String {
    let mut out = String::from(BOM);
    for row in rows {
        let cells: Vec<String> = row.iter().map(Cell::written).collect();
        out.push_str(&cells.join(","));
        out.push_str("\r\n");
    }
    out
}
