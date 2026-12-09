//! Reading request bodies, so that a bad one is refused with JSON like everything else.

use axum::Json;
use axum::extract::{FromRequest, Request};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer};
use std::borrow::Cow;

use serde_json::Value;
use validator::{Validate, ValidationError, ValidationErrors, ValidationErrorsKind};

use super::error::{ApiError, FieldProblem};

/// A JSON body that has passed its checks.
pub struct Body<T>(pub T);

impl<S, T> FromRequest<S> for Body<T>
where
    S: Send + Sync,
    T: DeserializeOwned + Validate,
{
    type Rejection = ApiError;

    async fn from_request(request: Request, state: &S) -> Result<Self, Self::Rejection> {
        let Json(body) = Json::<T>::from_request(request, state)
            .await
            .map_err(|refusal| {
                ApiError::invalid(format!("Invalid request: {}", refusal.body_text()))
            })?;
        body.validate().map_err(|errors| {
            ApiError::invalid(format!("Invalid request: {errors}")).with_fields(boxes(&errors))
        })?;
        Ok(Body(body))
    }
}

/// Each wrong box, by the name the request used (`variants[0].price_paisa` for a row), in name order.
pub fn boxes(errors: &ValidationErrors) -> Vec<FieldProblem> {
    let mut found = Vec::new();
    walk(errors, "", &mut found);
    found.sort_by(|a, b| a.field.cmp(&b.field));
    found
}

fn walk(errors: &ValidationErrors, prefix: &str, found: &mut Vec<FieldProblem>) {
    for (name, kind) in errors.errors() {
        let path = if prefix.is_empty() {
            name.to_string()
        } else {
            format!("{prefix}.{name}")
        };
        match kind {
            ValidationErrorsKind::Field(problems) => {
                if let Some(first) = problems.first() {
                    let message = words(&path, first);
                    found.push(FieldProblem {
                        field: path.into(),
                        message,
                    });
                }
            }
            ValidationErrorsKind::Struct(inner) => walk(inner, &path, found),
            ValidationErrorsKind::List(rows) => {
                for (row, inner) in rows {
                    walk(inner, &format!("{path}[{row}]"), found);
                }
            }
        }
    }
}

/// What to fix, in words short enough for under a box.
fn words(path: &str, problem: &ValidationError) -> Cow<'static, str> {
    if let Some(message) = &problem.message {
        return message.clone();
    }
    let number = |key: &str| problem.params.get(key).and_then(Value::as_i64);
    let value = problem.params.get("value");
    match problem.code.as_ref() {
        "length" => {
            let (min, max) = (number("min"), number("max").or_else(|| number("equal")));
            if let Some(Value::Array(items)) = value {
                return match (min, max) {
                    (Some(min), _) if i64::try_from(items.len()).unwrap_or(i64::MAX) < min => {
                        if min == 1 {
                            "Add at least one".into()
                        } else {
                            format!("Add at least {min}").into()
                        }
                    }
                    (_, Some(max)) => format!("At most {max}").into(),
                    _ => "Check this".into(),
                };
            }
            let empty = value
                .and_then(Value::as_str)
                .is_some_and(|text| text.trim().is_empty());
            match (min, max) {
                (Some(_), _) if empty => "Fill this in".into(),
                (Some(min), Some(max)) if min > 1 => format!("{min} to {max} letters").into(),
                (_, Some(max)) => format!("Up to {max} letters").into(),
                (Some(min), None) => format!("At least {min} letters").into(),
                (None, None) => "Check this".into(),
            }
        }
        "range" => {
            let typed = value.and_then(Value::as_i64);
            let (min, max) = (number("min"), number("max"));
            let shown = |n: i64| {
                if path.ends_with("_paisa") {
                    format!("৳{}", n.checked_div(100).unwrap_or_default())
                } else {
                    n.to_string()
                }
            };
            match (typed, min, max) {
                (Some(typed), Some(min), _) if typed < min => {
                    format!("At least {}", shown(min)).into()
                }
                (Some(typed), _, Some(max)) if typed > max => {
                    format!("At most {}", shown(max)).into()
                }
                (_, Some(min), Some(max)) => {
                    format!("From {} to {}", shown(min), shown(max)).into()
                }
                _ => "Check this".into(),
            }
        }
        "email" => "Enter a valid e-mail address".into(),
        "url" => "Enter a full web address (https://...)".into(),
        "only_uploaded_pictures" => "Upload the pictures here first".into(),
        _ => "Check this".into(),
    }
}

/// Text without the spaces around it.
pub fn trimmed<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(String::deserialize(deserializer)?.trim().to_owned())
}

/// An e-mail address as it is stored: no spaces around it, lower case.
pub fn email<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(trimmed(deserializer)?.to_lowercase())
}

/// Tells "not sent" (`None`, keep what there is) from "sent as null" (`Some(None)`, clear it). Use with
/// `#[serde(default)]`.
pub fn present<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

/// [`trimmed`] for a field that may be left out.
pub fn trimmed_if_sent<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    Ok(Option::<String>::deserialize(deserializer)?.map(|text| text.trim().to_owned()))
}

/// [`present`] for text, without the spaces around it.
pub fn present_trimmed<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error> {
    Ok(Some(trimmed_if_sent(deserializer)?))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[derive(serde::Serialize, Validate)]
    struct Row {
        #[validate(range(min = 0_i64, max = 100_000_i64))]
        price_paisa: i64,
    }

    #[derive(serde::Serialize, Validate)]
    struct Form {
        #[validate(length(min = 1_u64, max = 10_u64))]
        name: String,
        #[validate(range(min = 1_u32, max = 5_u32))]
        count: u32,
        #[validate(length(min = 1_u64), nested)]
        rows: Vec<Row>,
        #[validate(email)]
        email: String,
    }

    fn problems(form: &Form) -> Vec<(String, String)> {
        boxes(&form.validate().unwrap_err())
            .into_iter()
            .map(|p| (p.field.into_owned(), p.message.into_owned()))
            .collect()
    }

    #[test]
    fn every_wrong_box_is_named_in_order_with_short_words() {
        let form = Form {
            name: String::new(),
            count: 9,
            rows: vec![
                Row { price_paisa: 100 },
                Row {
                    price_paisa: 200_000,
                },
            ],
            email: "nobody".to_owned(),
        };
        let pairs = |list: &[(&str, &str)]| -> Vec<(String, String)> {
            list.iter()
                .map(|(a, b)| ((*a).to_owned(), (*b).to_owned()))
                .collect()
        };
        assert_eq!(
            problems(&form),
            pairs(&[
                ("count", "At most 5"),
                ("email", "Enter a valid e-mail address"),
                ("name", "Fill this in"),
                ("rows[1].price_paisa", "At most ৳1000"),
            ])
        );
    }

    #[test]
    fn too_long_and_an_empty_list_are_said_plainly() {
        let form = Form {
            name: "x".repeat(11),
            count: 1,
            rows: Vec::new(),
            email: "someone@example.com".to_owned(),
        };
        assert_eq!(
            problems(&form),
            vec![
                ("name".to_owned(), "Up to 10 letters".to_owned()),
                ("rows".to_owned(), "Add at least one".to_owned()),
            ]
        );
    }
}
