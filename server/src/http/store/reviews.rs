//! Reviews on the website (spec/01 S12, S13, X7, X8; spec/06 3.8): reading a product's published reviews and stars,
//! writing one, and saying one was helpful. Anyone with the publishable key; writes are limited per address.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::multipart::{Multipart, MultipartError, MultipartRejection};
use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use chrono::{DateTime, Utc};
use serde::de::Error as _;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::value::RawValue;
use sqlx::PgPool;
use uuid::Uuid;

use super::Params;
use crate::db;
use crate::db::reviews::{Review, Sort};
use crate::domain::phone::Phone;
use crate::domain::review::{self, Draft};
use crate::http::Settings;
use crate::http::admin::uploads::{self, is_uploaded_path};
use crate::http::client_ip::ClientIp;
use crate::http::error::ApiError;
use crate::http::limit::Limiter;
use crate::http::wire;

pub const REVIEW: &str = "rev";

/// The website's writes that strangers can repeat: reviews 5 per 10 minutes, helpful votes 30 per 10 minutes and
/// contact-form messages 5 per 30 minutes, per address (spec/06 B).
pub struct Limits {
    pub reviews: Limiter,
    pub votes: Limiter,
    pub tickets: Limiter,
    /// "Tell me when it is back", 10 per 10 minutes per address.
    pub stock_waits: Limiter,
    /// "Add bundle to bag", 30 a minute (spec/06 B, row 19).
    pub bundle_adds: Limiter,
    /// Review photos: 10 uploads per 10 minutes and 20 a day per address (spec/06 B4).
    pub uploads: Limiter,
    pub uploads_daily: Limiter,
    /// Guest order tracking: 20 tries per 10 minutes per address (spec/02 E14), so numbers and phones cannot be
    /// guessed in bulk.
    pub tracking: Limiter,
}

impl Default for Limits {
    fn default() -> Self {
        const MINUTE: Duration = Duration::from_secs(60);
        Limits {
            reviews: Limiter::new(5, MINUTE.saturating_mul(10)),
            votes: Limiter::new(30, MINUTE.saturating_mul(10)),
            tickets: Limiter::new(5, MINUTE.saturating_mul(30)),
            stock_waits: Limiter::new(10, MINUTE.saturating_mul(10)),
            bundle_adds: Limiter::new(30, MINUTE),
            uploads: Limiter::new(10, MINUTE.saturating_mul(10)),
            uploads_daily: Limiter::new(20, MINUTE.saturating_mul(60 * 24)),
            tracking: Limiter::new(20, MINUTE.saturating_mul(10)),
        }
    }
}

/// Stars as a plain JSON number with at most one decimal (`4.3`), made from whole tenths: no float.
#[derive(Debug, Clone, Copy)]
struct Average(i64);

impl Serialize for Average {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        RawValue::from_string(review::tenths_text(self.0))
            .map_err(serde::ser::Error::custom)?
            .serialize(serializer)
    }
}

fn average(sum: i64, count: i64) -> Average {
    Average(review::average_tenths(sum, count).unwrap_or(0))
}

/// A review as anyone may see it: never the phone, the order or the address it came from.
#[derive(Serialize)]
pub struct Public {
    id: String,
    name: String,
    rating: i32,
    title: Option<String>,
    body: String,
    images: Vec<String>,
    helpful: i32,
    verified: bool,
    reply: Option<String>,
    created_at: DateTime<Utc>,
}

fn public(review: Review, public_url: &str) -> Public {
    Public {
        id: wire::id(REVIEW, review.id),
        images: review
            .images
            .iter()
            .map(|path| format!("{public_url}{path}"))
            .collect(),
        name: review.name,
        rating: review.rating,
        title: review.title,
        body: review.body,
        helpful: review.helpful,
        verified: review.verified,
        reply: review.reply,
        created_at: review.created_at,
    }
}

#[derive(Serialize)]
struct Histogram {
    #[serde(rename = "1")]
    one: i64,
    #[serde(rename = "2")]
    two: i64,
    #[serde(rename = "3")]
    three: i64,
    #[serde(rename = "4")]
    four: i64,
    #[serde(rename = "5")]
    five: i64,
}

#[derive(Serialize)]
struct Summary {
    average: Average,
    count: i64,
    histogram: Histogram,
    photos: i64,
}

#[derive(Serialize)]
struct Photo {
    url: String,
    review_id: String,
    rating: i32,
    name: String,
}

#[derive(Serialize)]
struct Page {
    reviews: Vec<Public>,
    count: i64,
    summary: Summary,
    photos: Vec<Photo>,
}

fn invalid(text: &'static str) -> ApiError {
    ApiError::invalid(text)
}

/// `GET /store/reviews?product_id=&rating=&with_photos=true&sort=recent|helpful|high|low&limit=&offset=`: a product's
/// published reviews, its stars and its customers' pictures.
pub async fn list(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let product = params
        .one("product_id")
        .ok_or_else(|| invalid("product_id is required"))?;
    let rating = match params.one("rating") {
        Some(text) => Some(
            text.parse::<i32>()
                .ok()
                .filter(|stars| (1_i32..=5_i32).contains(stars))
                .ok_or_else(|| invalid("Invalid request: rating must be 1 to 5"))?,
        ),
        None => None,
    };
    let sort = match params.one("sort") {
        Some("helpful") => Sort::Helpful,
        Some("high") => Sort::High,
        Some("low") => Sort::Low,
        _ => Sort::Recent,
    };
    let (limit, offset) = params.page(10, 50)?;
    let public_url = &settings.public_url;

    // an id that cannot be ours has no reviews
    let Some(product) = wire::parse_id(wire::PRODUCT, product) else {
        return Ok(Json(Page {
            reviews: Vec::new(),
            count: 0,
            summary: Summary {
                average: Average(0),
                count: 0,
                histogram: Histogram {
                    one: 0,
                    two: 0,
                    three: 0,
                    four: 0,
                    five: 0,
                },
                photos: 0,
            },
            photos: Vec::new(),
        }));
    };
    let (found, count) = db::reviews::published(
        &db,
        &db::reviews::Shown {
            product,
            rating,
            with_photos: params.one("with_photos") == Some("true"),
            sort,
            limit: i64::from(limit),
            offset: i64::from(offset),
        },
    )
    .await?;
    let stars = db::reviews::stars(&db, product).await?;
    let photos = db::reviews::photos(&db, product).await?;
    Ok(Json(Page {
        reviews: found.into_iter().map(|r| public(r, public_url)).collect(),
        count,
        summary: Summary {
            average: average(stars.sum, stars.count),
            count: stars.count,
            histogram: Histogram {
                one: stars.ones,
                two: stars.twos,
                three: stars.threes,
                four: stars.fours,
                five: stars.fives,
            },
            photos: stars.with_photos,
        },
        photos: photos
            .into_iter()
            .map(|photo| Photo {
                url: format!("{public_url}{}", photo.path),
                review_id: wire::id(REVIEW, photo.review_id),
                rating: photo.rating,
                name: photo.name,
            })
            .collect(),
    }))
}

#[derive(Serialize)]
struct Stars {
    average: Average,
    count: i64,
}

/// `GET /store/reviews/summary?product_ids=a,b`: the stars of up to 100 products. Only products with published
/// reviews appear.
pub async fn summaries(
    State(db): State<PgPool>,
    query: Query<Vec<(String, String)>>,
) -> Result<impl IntoResponse, ApiError> {
    let params = Params::new(query);
    let asked: Vec<&str> = params
        .all("product_ids")
        .unwrap_or_default()
        .into_iter()
        .flat_map(|list| list.split(','))
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .collect();
    if asked.len() > 100 {
        return Err(invalid("Invalid request: at most 100 product_ids"));
    }
    let ids: Vec<Uuid> = asked
        .iter()
        .filter_map(|id| wire::parse_id(wire::PRODUCT, id))
        .collect();
    let totals = db::reviews::totals(&db, &ids).await?;
    let summaries: BTreeMap<String, Stars> = totals
        .into_iter()
        .map(|(product, count, sum)| {
            (
                wire::id(wire::PRODUCT, product),
                Stars {
                    average: average(sum, count),
                    count,
                },
            )
        })
        .collect();

    #[derive(Serialize)]
    struct All {
        summaries: BTreeMap<String, Stars>,
    }
    Ok((
        [(header::CACHE_CONTROL, "public, max-age=300")],
        Json(All { summaries }),
    ))
}

/// The website sends the stars as a number or as text.
fn stars<'de, D: Deserializer<'de>>(deserializer: D) -> Result<i64, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Sent {
        Number(i64),
        Text(String),
    }
    match Sent::deserialize(deserializer)? {
        Sent::Number(number) => Ok(number),
        Sent::Text(text) => text
            .trim()
            .parse()
            .map_err(|_| D::Error::custom("rating must be a whole number")),
    }
}

#[derive(Deserialize)]
pub struct Written {
    product_id: String,
    name: String,
    phone: String,
    #[serde(deserialize_with = "stars")]
    rating: i64,
    #[serde(default)]
    title: Option<String>,
    body: String,
    #[serde(default)]
    images: Vec<String>,
}

/// The pictures that were uploaded to this shop, as paths; anything else is dropped (spec/06 §8.18).
fn our_pictures(sent: &[String], public_url: &str) -> Vec<String> {
    let mut kept: Vec<String> = Vec::new();
    for url in sent {
        if let Some(path) = url
            .trim()
            .strip_prefix(public_url)
            .filter(|path| is_uploaded_path(path))
            && !kept.iter().any(|seen| seen == path)
        {
            kept.push(path.to_owned());
        }
    }
    kept
}

#[derive(Serialize)]
struct Sent {
    review: Public,
    published: bool,
}

/// `POST /store/reviews`: a shopper's review. It waits for the owner. One per phone and product: the same review sent
/// again answers as the first time; a different one is refused.
pub async fn write(
    State(db): State<PgPool>,
    State(settings): State<Arc<Settings>>,
    State(limits): State<Arc<Limits>>,
    ClientIp(address): ClientIp,
    body: Result<Json<Written>, axum::extract::rejection::JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let Json(written) = body.map_err(|refusal| {
        ApiError::invalid(format!("Invalid request: {}", refusal.body_text()))
    })?;
    let name = written.name.trim();
    let body = written.body.trim();
    let title = written
        .title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty());
    if let Some(problem) = review::problem(&Draft {
        name,
        rating: written.rating,
        title,
        body,
        photos: written.images.len(),
    }) {
        return Err(invalid(problem));
    }
    let phone = Phone::parse(written.phone.trim())
        .map_err(|_| invalid("Please enter a valid Papua New Guinea mobile number"))?;
    let rating =
        i32::try_from(written.rating).map_err(|_| invalid("Please choose 1 to 5 stars"))?;

    // only now, so that a typing mistake does not use up the address's turns
    if !limits.reviews.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let missing = || ApiError::not_found("Product not found");
    let product = wire::parse_id(wire::PRODUCT, &written.product_id).ok_or_else(missing)?;
    if !db::reviews::product_on_sale(&db, product).await? {
        return Err(missing());
    }
    let images = our_pictures(&written.images, &settings.public_url);
    let made = db::reviews::insert(
        &db,
        &db::reviews::New {
            product,
            phone: phone.as_str(),
            name,
            rating,
            title,
            body,
            images: &images,
        },
    )
    .await?;
    let review = match made {
        Some(review) => review,
        None => {
            let earlier = db::reviews::of_phone(&db, product, phone.as_str())
                .await?
                .ok_or_else(|| {
                    ApiError::internal(&"a review clashed with one that is not there")
                })?;
            // a second press of Send
            if earlier.body != body || earlier.rating != rating {
                return Err(invalid("You've already reviewed this product"));
            }
            earlier
        }
    };
    Ok(Json(Sent {
        published: review.status == review::Status::Published.as_str(),
        review: public(review, &settings.public_url),
    }))
}

/// At most this many photos in one upload (spec/01 X6).
const MOST_PHOTOS: usize = 4;
/// Four photos of 6 MB and the form around them.
pub const UPLOAD_BIGGEST: usize = MOST_PHOTOS * uploads::LARGEST + 64 * 1024;

fn too_large() -> ApiError {
    ApiError::new(
        StatusCode::PAYLOAD_TOO_LARGE,
        "invalid_data",
        "A photo can be at most 6 MB",
    )
}

fn unreadable(error: &MultipartError) -> ApiError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        too_large()
    } else {
        invalid("No photo received")
    }
}

#[derive(Serialize)]
struct UploadedPhoto {
    id: String,
    url: String,
}

/// `POST /store/reviews/uploads`: up to 4 photos for a review, as a form with the field `files`. Anyone with the
/// publishable key; 10 uploads per 10 minutes and 20 a day per address, counted before anything is read. The kind is
/// decided by the file's first bytes (JPG, PNG or WEBP), never by its name or the type the browser claims; each is
/// kept under a new name. Either all photos are kept or none.
pub async fn upload(
    State(settings): State<Arc<Settings>>,
    State(limits): State<Arc<Limits>>,
    ClientIp(address): ClientIp,
    form: Result<Multipart, MultipartRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let now = Instant::now();
    if !limits.uploads.attempt(&address, now) {
        return Err(ApiError::too_many());
    }
    if !limits.uploads_daily.attempt(&address, now) {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "not_allowed",
            "Too many uploads from this address today. Try again tomorrow.",
        ));
    }
    let mut form = form.map_err(|_| invalid("No photo received"))?;
    let mut photos: Vec<(Vec<u8>, &'static str)> = Vec::new();
    while let Some(mut field) = form.next_field().await.map_err(|e| unreadable(&e))? {
        if field.name() != Some("files") {
            continue;
        }
        let mut bytes: Vec<u8> = Vec::new();
        while let Some(chunk) = field.chunk().await.map_err(|e| unreadable(&e))? {
            if bytes.len().saturating_add(chunk.len()) > uploads::LARGEST {
                return Err(too_large());
            }
            bytes.extend_from_slice(&chunk);
        }
        // a file input left empty
        if bytes.is_empty() {
            continue;
        }
        if photos.len() >= MOST_PHOTOS {
            return Err(invalid("At most 4 photos at a time"));
        }
        let ending =
            uploads::kind(&bytes).ok_or_else(|| invalid("Only JPG, PNG or WEBP photos"))?;
        photos.push((bytes, ending));
    }
    if photos.is_empty() {
        return Err(invalid("No photo received"));
    }
    let mut files = Vec::new();
    for (bytes, ending) in &photos {
        let (path, url) = uploads::save(&settings, bytes, ending).await?;
        files.push(UploadedPhoto {
            id: path.trim_start_matches("/static/").to_owned(),
            url,
        });
    }

    #[derive(Serialize)]
    struct Uploaded {
        files: Vec<UploadedPhoto>,
    }
    Ok(Json(Uploaded { files }))
}

/// `POST /store/reviews/{id}/helpful`: one vote per address; only for a review on the website.
pub async fn helpful(
    State(db): State<PgPool>,
    State(limits): State<Arc<Limits>>,
    ClientIp(address): ClientIp,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    if !limits.votes.attempt(&address, Instant::now()) {
        return Err(ApiError::too_many());
    }
    let missing = || ApiError::not_found("Not found");
    let id = wire::parse_id(REVIEW, &id).ok_or_else(missing)?;
    let helpful = db::reviews::vote(&db, id, &address)
        .await?
        .ok_or_else(missing)?;

    #[derive(Serialize)]
    struct Count {
        helpful: i32,
    }
    Ok(Json(Count { helpful }))
}

#[cfg(test)]
mod tests {
    use super::our_pictures;

    #[test]
    fn only_pictures_of_this_shop_are_kept_once() {
        let ours = "http://shop.test/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg".to_owned();
        let sent = [
            ours.clone(),
            ours,
            "http://shop.test.evil/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg".to_owned(),
            "http://shop.test/static/x.html".to_owned(),
            "/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg".to_owned(),
        ];
        assert_eq!(
            our_pictures(&sent, "http://shop.test"),
            ["/static/0198f3a0aaaabbbbccccddddeeeeffff.jpg"]
        );
    }
}
