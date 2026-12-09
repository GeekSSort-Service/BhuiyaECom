use super::{Problem, problem};

fn words(list: &[&str]) -> Vec<String> {
    list.iter().map(|word| (*word).to_owned()).collect()
}

#[test]
fn a_table_with_a_name_columns_and_full_rows_is_fine() {
    let rows = vec![words(&["M", "40"]), words(&["L", ""])];
    assert_eq!(
        problem("Shirts", &words(&["Size", "Chest"]), &rows),
        None,
        "an empty value is allowed"
    );
}

#[test]
fn what_is_wrong_is_named() {
    let two = words(&["Size", "Chest"]);
    let row = vec![words(&["M", "40"])];
    assert_eq!(problem(" ", &two, &row), Some(Problem::NoName));
    assert_eq!(
        problem("Shirts", &words(&["Size"]), &row),
        Some(Problem::Columns)
    );
    assert_eq!(
        problem("Shirts", &vec!["x".to_owned(); 9], &row),
        Some(Problem::Columns)
    );
    assert_eq!(
        problem("Shirts", &words(&["Size", " "]), &row),
        Some(Problem::ColumnName)
    );
    assert_eq!(problem("Shirts", &two, &[]), Some(Problem::Rows));
    assert_eq!(
        problem("Shirts", &two, &vec![words(&["M", "40"]); 41]),
        Some(Problem::Rows)
    );
    assert_eq!(
        problem("Shirts", &two, &[words(&["M"])]),
        Some(Problem::RowShape)
    );
    assert_eq!(
        problem("Shirts", &two, &[vec!["M".to_owned(), "4".repeat(31)]]),
        Some(Problem::TooLong)
    );
}
