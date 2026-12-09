//! What a size guide's table must be to read well on a phone.

/// The most columns: more do not fit a phone.
pub const MOST_COLUMNS: usize = 8;
pub const MOST_ROWS: usize = 40;
const CELL_LETTERS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Problem {
    #[error("Give the size guide a name")]
    NoName,
    #[error("A size guide has 2 to 8 columns")]
    Columns,
    #[error("Name every column")]
    ColumnName,
    #[error("A size guide has 1 to 40 rows")]
    Rows,
    #[error("Every row needs one value for each column")]
    RowShape,
    #[error("A value in the table is too long (30 letters at most)")]
    TooLong,
}

pub fn problem(title: &str, columns: &[String], rows: &[Vec<String>]) -> Option<Problem> {
    let long = |cell: &String| cell.chars().count() > CELL_LETTERS;
    if title.trim().is_empty() {
        Some(Problem::NoName)
    } else if !(2..=MOST_COLUMNS).contains(&columns.len()) {
        Some(Problem::Columns)
    } else if columns.iter().any(|name| name.trim().is_empty()) {
        Some(Problem::ColumnName)
    } else if !(1..=MOST_ROWS).contains(&rows.len()) {
        Some(Problem::Rows)
    } else if rows.iter().any(|row| row.len() != columns.len()) {
        Some(Problem::RowShape)
    } else if columns.iter().any(long) || rows.iter().flatten().any(long) {
        Some(Problem::TooLong)
    } else {
        None
    }
}

#[cfg(test)]
mod tests;
