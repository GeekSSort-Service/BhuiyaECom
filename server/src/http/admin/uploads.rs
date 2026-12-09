//! Product pictures and videos: kept as files in `UPLOAD_DIR`, served at `/static/`.

use std::io::SeekFrom;
use std::sync::Arc;

use axum::Json;
use axum::body::{Body, to_bytes};
use axum::extract::multipart::{Field, Multipart, MultipartError, MultipartRejection};
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use uuid::Uuid;

use crate::domain::byte_range::{self, Asked};
use crate::http::Settings;
use crate::http::error::ApiError;

/// The biggest picture taken, from the admin or from a shopper.
pub const LARGEST: usize = 6 * 1024 * 1024;
/// The biggest video taken: 50 MB.
pub const VIDEO_LARGEST: u64 = 50 * 1024 * 1024;
/// The form around a video (its boxes and boundaries) may add this much to the body.
pub const VIDEO_FORM_EXTRA: usize = 1024 * 1024;
/// A player asking for "everything from here" is sent this much at a time; it asks again for the next piece.
const VIDEO_PIECE: u64 = 8 * 1024 * 1024;
const PREFIX: &str = "/static/";

/// The kind is decided by what the file starts with, never by what the sender says it is.
pub fn kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some("png")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP".as_slice()) {
        Some("webp")
    } else {
        None
    }
}

/// The kind of a video from its first 12 bytes: mp4 and QuickTime (`ftyp`, then the brand) or webm (EBML).
pub fn video_kind(head: &[u8]) -> Option<&'static str> {
    if head.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        Some("webm")
    } else if head.get(4..8) == Some(b"ftyp".as_slice()) {
        if head.get(8..10) == Some(b"qt".as_slice()) {
            Some("mov")
        } else {
            Some("mp4")
        }
    } else {
        None
    }
}

/// The content type of a file name this program could have made: 32 hex digits and a known ending. Nothing else is
/// ever opened.
fn content_type(file: &str) -> Option<&'static str> {
    let (name, ending) = file.split_once('.')?;
    if name.len() != 32 || !name.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    match ending {
        "jpg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "mp4" => Some("video/mp4"),
        "mov" => Some("video/quicktime"),
        "webm" => Some("video/webm"),
        _ => None,
    }
}

/// Is this the path of an uploaded picture?
pub fn is_uploaded_path(path: &str) -> bool {
    path.strip_prefix(PREFIX)
        .and_then(content_type)
        .is_some_and(|kind| kind.starts_with("image/"))
}

/// Is this the path of an uploaded video?
pub fn is_uploaded_video_path(path: &str) -> bool {
    path.strip_prefix(PREFIX)
        .and_then(content_type)
        .is_some_and(|kind| kind.starts_with("video/"))
}

#[derive(Serialize, utoipa::ToSchema)]
struct Uploaded {
    /// What a product keeps.
    path: String,
    /// Where a browser finds it.
    url: String,
}

#[utoipa::path(
    post,
    operation_id = "uploads_upload",
    path = "/admin/uploads",
    request_body(content = Vec<u8>, content_type = "application/octet-stream"),
    responses((status = 200, body = Uploaded), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
pub async fn upload(
    State(settings): State<Arc<Settings>>,
    body: Body,
) -> Result<impl IntoResponse, ApiError> {
    let bytes = to_bytes(body, LARGEST).await.map_err(|_| {
        ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "invalid_data",
            "A photo can be at most 6 MB",
        )
    })?;
    let ending = kind(&bytes).ok_or_else(|| ApiError::invalid("Only JPG, PNG or WEBP photos"))?;
    let (path, url) = save(&settings, &bytes, ending).await?;
    Ok(Json(Uploaded { url, path }))
}

/// Keeps a checked picture under a new name this program makes (never the sender's): (path, url).
pub async fn save(
    settings: &Settings,
    bytes: &[u8],
    ending: &'static str,
) -> Result<(String, String), ApiError> {
    let file = format!("{}.{ending}", Uuid::now_v7().simple());
    let write = async {
        tokio::fs::create_dir_all(&settings.upload_dir).await?;
        tokio::fs::write(settings.upload_dir.join(&file), bytes).await
    };
    write.await.map_err(|error| ApiError::internal(&error))?;
    let path = format!("{PREFIX}{file}");
    let url = format!("{}{path}", settings.public_url);
    Ok((path, url))
}

fn too_large_video() -> ApiError {
    ApiError::new(
        StatusCode::PAYLOAD_TOO_LARGE,
        "invalid_data",
        "A video can be at most 50 MB",
    )
}

fn unreadable(error: &MultipartError) -> ApiError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        too_large_video()
    } else {
        ApiError::invalid("No video received")
    }
}

/// A video being written to its file. Whatever stops it, the half-kept file is removed.
struct Keeping {
    path: std::path::PathBuf,
    file: tokio::fs::File,
    written: u64,
}

#[utoipa::path(
    post,
    operation_id = "uploads_upload_video",
    path = "/admin/uploads/video",
    request_body(content = Vec<u8>, content_type = "multipart/form-data"),
    responses((status = 200, body = Uploaded), (status = "4XX", body = ApiError), (status = "5XX", body = ApiError)),
    security(("bearer" = []))
)]
/// A video as a form with the file in the box `video`: mp4, mov or webm, at most 50 MB. The kind is decided by the
/// file's first bytes, never by its name or the type the browser claims; it is kept under a new name.
pub async fn upload_video(
    State(settings): State<Arc<Settings>>,
    form: Result<Multipart, MultipartRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let mut form = form.map_err(|_| ApiError::invalid("No video received"))?;
    while let Some(mut field) = form.next_field().await.map_err(|e| unreadable(&e))? {
        if field.name() == Some("video") {
            return keep_video(&settings, &mut field).await.map(Json);
        }
    }
    Err(ApiError::invalid("No video received"))
}

async fn keep_video(settings: &Settings, field: &mut Field<'_>) -> Result<Uploaded, ApiError> {
    let wrong = || ApiError::invalid("Only MP4, MOV or WEBM videos");
    let mut head: Vec<u8> = Vec::new();
    let mut keeping: Option<(Keeping, String)> = None;
    let outcome: Result<(), ApiError> = async {
        while let Some(chunk) = field.chunk().await.map_err(|e| unreadable(&e))? {
            if let Some((kept, _)) = keeping.as_mut() {
                kept.write(&chunk).await?;
                continue;
            }
            head.extend_from_slice(&chunk);
            // the kind is told by the first 12 bytes; nothing is kept before they are here and are right
            if head.len() >= 12 {
                let ending = video_kind(&head).ok_or_else(wrong)?;
                let mut kept = start_keeping(settings, ending).await?;
                let name = kept.name();
                let first = std::mem::take(&mut head);
                let wrote = kept.write(&first).await;
                keeping = Some((kept, name));
                wrote?;
            }
        }
        if keeping.is_none() {
            // a file shorter than 12 bytes is no video
            return Err(wrong());
        }
        Ok(())
    }
    .await;
    match (outcome, keeping) {
        (Ok(()), Some((mut kept, name))) => {
            let flushed = kept.file.flush().await;
            if let Err(error) = flushed {
                kept.remove().await;
                return Err(ApiError::internal(&error));
            }
            let path = format!("{PREFIX}{name}");
            let url = format!("{}{path}", settings.public_url);
            Ok(Uploaded { path, url })
        }
        (Err(error), kept) => {
            if let Some((kept, _)) = kept {
                kept.remove().await;
            }
            Err(error)
        }
        (Ok(()), None) => Err(wrong()),
    }
}

async fn start_keeping(settings: &Settings, ending: &str) -> Result<Keeping, ApiError> {
    let name = format!("{}.{ending}", Uuid::now_v7().simple());
    let path = settings.upload_dir.join(name);
    let opened = async {
        tokio::fs::create_dir_all(&settings.upload_dir).await?;
        tokio::fs::File::create(&path).await
    };
    let file = opened.await.map_err(|error| ApiError::internal(&error))?;
    Ok(Keeping {
        path,
        file,
        written: 0,
    })
}

impl Keeping {
    fn name(&self) -> String {
        self.path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default()
    }

    async fn write(&mut self, bytes: &[u8]) -> Result<(), ApiError> {
        let size = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        self.written = self.written.saturating_add(size);
        if self.written > VIDEO_LARGEST {
            return Err(too_large_video());
        }
        self.file
            .write_all(bytes)
            .await
            .map_err(|error| ApiError::internal(&error))
    }

    async fn remove(self) {
        drop(self.file);
        // nothing more can be done about a file that will not go
        let _gone = tokio::fs::remove_file(&self.path).await;
    }
}

/// Who may call: anyone. These are the shop window's pictures and videos. A video is sent in pieces when the player
/// asks (`Range`), so it starts at once and can be jumped about in.
pub async fn serve(
    State(settings): State<Arc<Settings>>,
    Path(file): Path<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let missing = || ApiError::not_found("No such picture");
    let content_type = content_type(&file).ok_or_else(missing)?;
    if content_type.starts_with("video/") {
        return serve_video(&settings, &file, content_type, &headers).await;
    }
    let bytes = tokio::fs::read(settings.upload_dir.join(&file))
        .await
        .map_err(|_| missing())?;
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            // a new picture always gets a new name
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
        ],
        bytes,
    )
        .into_response())
}

async fn serve_video(
    settings: &Settings,
    file: &str,
    content_type: &'static str,
    headers: &HeaderMap,
) -> Result<Response, ApiError> {
    let missing = || ApiError::not_found("No such video");
    let mut opened = tokio::fs::File::open(settings.upload_dir.join(file))
        .await
        .map_err(|_| missing())?;
    let total = opened.metadata().await.map_err(|_| missing())?.len();
    let asked = byte_range::read(
        headers
            .get(header::RANGE)
            .and_then(|value| value.to_str().ok()),
        total,
    );
    let (status, from, to) = match asked {
        Asked::Whole => (StatusCode::OK, 0, total.saturating_sub(1)),
        Asked::Piece { from, to } => (
            StatusCode::PARTIAL_CONTENT,
            from,
            to.min(from.saturating_add(VIDEO_PIECE).saturating_sub(1)),
        ),
        Asked::Unsatisfiable => {
            return Ok((
                StatusCode::RANGE_NOT_SATISFIABLE,
                [(header::CONTENT_RANGE, format!("bytes */{total}"))],
            )
                .into_response());
        }
    };
    let length = if total == 0 {
        0
    } else {
        to.saturating_sub(from).saturating_add(1)
    };
    let mut bytes = Vec::with_capacity(usize::try_from(length).map_err(|_| missing())?);
    opened
        .seek(SeekFrom::Start(from))
        .await
        .map_err(|error| ApiError::internal(&error))?;
    opened
        .take(length)
        .read_to_end(&mut bytes)
        .await
        .map_err(|error| ApiError::internal(&error))?;
    let mut answer = (
        status,
        [
            (header::CONTENT_TYPE, content_type.to_owned()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
            (header::ACCEPT_RANGES, "bytes".to_owned()),
            // a new video always gets a new name
            (
                header::CACHE_CONTROL,
                "public, max-age=31536000, immutable".to_owned(),
            ),
        ],
        bytes,
    )
        .into_response();
    if status == StatusCode::PARTIAL_CONTENT {
        let range = format!("bytes {from}-{to}/{total}");
        if let Ok(value) = range.parse() {
            answer.headers_mut().insert(header::CONTENT_RANGE, value);
        }
    }
    Ok(answer)
}
