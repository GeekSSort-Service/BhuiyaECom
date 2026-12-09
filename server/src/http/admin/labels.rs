//! Barcode labels to stick on products, for the owner: the name, price and barcode of each product asked for. A
//! product with no barcode is given a shop barcode first (`domain::barcode`), saved on it, with History.

use axum::Json;
use axum::extract::{Extension, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::db;
use crate::db::labels;
use crate::domain::activity::Kind;
use crate::domain::barcode::shop_code;
use crate::http::auth::SignedIn;
use crate::http::error::ApiError;
use crate::http::extract::Body;

/// The most products on one sheet of labels.
const MOST: usize = 200;
/// Numbers tried before giving up, when codes are already taken by hand-typed barcodes.
const TRIES: usize = 50;

#[derive(Deserialize, validator::Validate, utoipa::ToSchema)]
pub struct LabelsAsked {
    /// 1 to 200 product variants, in the order the labels are printed. One asked twice is printed once here; the
    /// screen repeats each label as many times as wanted.
    variant_ids: Vec<Uuid>,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LabelItem)]
struct Label {
    variant_id: Uuid,
    title: String,
    variant_title: Option<String>,
    price_paisa: i64,
    barcode: String,
    /// True when the shop barcode was made just now.
    made: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(as = LabelList)]
struct Labels {
    items: Vec<Label>,
}

#[utoipa::path(
    post,
    operation_id = "labels_print",
    path = "/admin/labels",
    request_body = LabelsAsked,
    responses((status = 200, body = Labels), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// What to print on barcode labels. Owner only. Asking again is safe: a product keeps the barcode it was given.
pub async fn print(
    State(db): State<PgPool>,
    Extension(by): Extension<SignedIn>,
    Body(asked): Body<LabelsAsked>,
) -> Result<impl IntoResponse, ApiError> {
    let mut wanted: Vec<Uuid> = Vec::new();
    for id in asked.variant_ids {
        if !wanted.contains(&id) {
            wanted.push(id);
        }
    }
    if wanted.is_empty() || wanted.len() > MOST {
        return Err(ApiError::invalid("Choose 1 to 200 products"));
    }
    // always held in the same order, so two sheets printed at once never wait on each other
    let mut in_order = wanted.clone();
    in_order.sort_unstable();

    let mut transaction = db.begin().await?;
    let mut ready = Vec::with_capacity(in_order.len());
    for variant in in_order {
        let shelf = labels::hold(&mut transaction, variant)
            .await?
            .ok_or_else(|| {
                ApiError::not_found("Some of these products are no longer in the shop")
            })?;
        let (barcode, made) = match shelf.barcode.clone() {
            Some(code) => (code, false),
            None => {
                let code = fresh_code(&mut transaction).await?;
                labels::give(&mut transaction, variant, &code, by.staff.id).await?;
                let name = match &shelf.variant_title {
                    Some(variant) => format!("{} ({variant})", shelf.title),
                    None => shelf.title.clone(),
                };
                db::activity::record(
                    &mut *transaction,
                    Some(by.staff.id),
                    Kind::BarcodeMade,
                    &format!("Shop barcode: {name}"),
                    Some(&code),
                )
                .await?;
                (code, true)
            }
        };
        ready.push(Label {
            variant_id: variant,
            title: shelf.title,
            variant_title: shelf.variant_title,
            price_paisa: shelf.price_paisa,
            barcode,
            made,
        });
    }
    transaction.commit().await?;

    // in the order asked for
    let mut items = Vec::with_capacity(ready.len());
    for id in wanted {
        if let Some(at) = ready.iter().position(|label| label.variant_id == id) {
            items.push(ready.swap_remove(at));
        }
    }
    Ok(Json(Labels { items }))
}

async fn fresh_code(transaction: &mut sqlx::PgConnection) -> Result<String, ApiError> {
    for _ in 0..TRIES {
        let number = labels::next_number(transaction).await?;
        let code = shop_code(number)
            .ok_or_else(|| ApiError::internal(&"the shop barcodes have run out"))?;
        if !labels::taken(transaction, &code).await? {
            return Ok(code);
        }
    }
    Err(ApiError::internal(
        &"every shop barcode tried is already used by another product",
    ))
}
