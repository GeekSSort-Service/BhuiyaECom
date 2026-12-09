//! The migrations are built into the program: rebuild it when one changes (sqlx's `migrate!` documentation).

fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
