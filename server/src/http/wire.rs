//! How things look outside: public ids and money.

use serde::ser::Error;
use serde::{Serialize, Serializer};
use serde_json::value::RawValue;
use uuid::Uuid;

use crate::domain::money::Money;

pub const PRODUCT: &str = "prod";
/// An order from the website (`order_0198f3...`).
pub const ORDER: &str = "order";
pub const VARIANT: &str = "variant";
pub const CATEGORY: &str = "pcat";
pub const COLLECTION: &str = "pcol";
pub const IMAGE: &str = "img";
pub const VIDEO: &str = "vid";

/// `prod_0198f3...`: the shape the website expects.
pub fn id(kind: &str, id: Uuid) -> String {
    format!("{kind}_{}", id.simple())
}

/// The id behind a public one, or `None` for anything else.
pub fn parse_id(kind: &str, text: &str) -> Option<Uuid> {
    let hex = text.strip_prefix(kind)?.strip_prefix('_')?;
    if hex.len() == 32 {
        Uuid::try_parse(hex).ok()
    } else {
        None
    }
}

/// An amount as the website reads it: a JSON number in taka (`544.05`, `295`). It is written from the paisa as text,
/// so no float is involved.
#[derive(Debug, Clone, Copy)]
pub struct Taka(pub Money);

impl Taka {
    pub fn paisa(paisa: i64) -> Self {
        Taka(Money::from_paisa(paisa))
    }
}

impl Serialize for Taka {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        RawValue::from_string(self.0.taka_text())
            .map_err(S::Error::custom)?
            .serialize(serializer)
    }
}

#[cfg(test)]
mod tests {
    use super::{PRODUCT, Taka, id, parse_id};
    use uuid::Uuid;

    #[test]
    fn money_goes_out_as_a_number() {
        let written =
            serde_json::to_string(&[Taka::paisa(54_405), Taka::paisa(29_500), Taka::paisa(0)]);

        assert_eq!(written.unwrap(), "[544.05,295,0]");
    }

    #[test]
    fn public_ids_can_be_read_back_and_nothing_else_can() {
        let one = Uuid::now_v7();
        assert_eq!(parse_id(PRODUCT, &id(PRODUCT, one)), Some(one));
        for text in [
            "",
            "prod_",
            "variant_0198f3a0000000000000000000000000",
            "prod_12",
            "prod_x",
        ] {
            assert_eq!(parse_id(PRODUCT, text), None, "{text}");
        }
    }
}
