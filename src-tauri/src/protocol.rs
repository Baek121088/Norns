use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::sync::Mutex;

use tauri::http::{header, Request, Response, StatusCode};

use crate::vault::MediaVault;

/// Maximum bytes served in a single open-ended HTTP Range chunk (2 MiB).
const MAX_RANGE_CHUNK: u64 = 2 * 1024 * 1024;

/// Serves media assets from the session `MediaVault` via `nornsmedia://`
/// with full HTTP Range (`206 Partial Content`) support for smooth `<video>`
/// scrubbing, looping, and low-memory streaming.
pub fn handle_media_request(
    vault_lock: &Mutex<MediaVault>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let raw_path = request.uri().path().trim_start_matches('/');
    let asset_id = raw_path.split('?').next().unwrap_or("");

    if asset_id.is_empty() || asset_id.contains("..") || asset_id.contains('/') || asset_id.contains('\\') {
        return text_response(StatusCode::BAD_REQUEST, "invalid asset id");
    }

    let (file_path, mime) = {
        let Ok(vault) = vault_lock.lock() else {
            return text_response(StatusCode::INTERNAL_SERVER_ERROR, "vault lock poisoned");
        };
        let Some(entry) = vault.get(asset_id) else {
            return text_response(StatusCode::NOT_FOUND, "asset not found");
        };
        (entry.path.clone(), entry.mime.clone())
    };

    let Ok(mut file) = File::open(&file_path) else {
        return text_response(StatusCode::NOT_FOUND, "file missing on disk");
    };
    let Ok(meta) = file.metadata() else {
        return text_response(StatusCode::INTERNAL_SERVER_ERROR, "metadata error");
    };
    let total_len = meta.len();

    if let Some(range_val) = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_byte_range(range_val, total_len) {
            let chunk_len = (end - start + 1) as usize;
            let mut buf = vec![0u8; chunk_len];
            if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
                return text_response(StatusCode::INTERNAL_SERVER_ERROR, "read range error");
            }
            let content_range = format!("bytes {start}-{end}/{total_len}");
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_RANGE, content_range)
                .header(header::CONTENT_LENGTH, chunk_len.to_string())
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header("X-Content-Type-Options", "nosniff")
                .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
                .body(buf)
                .unwrap_or_else(|_| text_response(StatusCode::INTERNAL_SERVER_ERROR, "build error"));
        }
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total_len}"))
            .body(Vec::new())
            .unwrap_or_else(|_| text_response(StatusCode::INTERNAL_SERVER_ERROR, "build error"));
    }

    let mut buf = Vec::with_capacity(total_len.min(16 * 1024 * 1024) as usize);
    if file.read_to_end(&mut buf).is_err() {
        return text_response(StatusCode::INTERNAL_SERVER_ERROR, "read error");
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, buf.len().to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'")
        .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
        .body(buf)
        .unwrap_or_else(|_| text_response(StatusCode::INTERNAL_SERVER_ERROR, "build error"))
}

fn parse_byte_range(header_val: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = header_val.strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;

    if start_s.is_empty() {
        // Suffix byte range: bytes=-500
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }

    let start: u64 = start_s.parse().ok()?;
    if start >= total_len {
        return None;
    }

    let end = if end_s.is_empty() {
        (start + MAX_RANGE_CHUNK - 1).min(total_len - 1)
    } else {
        let requested_end: u64 = end_s.parse().ok()?;
        requested_end.min(total_len - 1)
    };

    if end < start {
        return None;
    }
    Some((start, end))
}

fn text_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(msg.as_bytes().to_vec())
        .expect("valid plain text response")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_open_ended_and_bounded_ranges() {
        assert_eq!(parse_byte_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_byte_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_byte_range("bytes=-200", 1000), Some((800, 999)));
        assert_eq!(parse_byte_range("bytes=1000-", 1000), None);
    }

    #[test]
    fn caps_large_open_ended_range_chunks() {
        let total = 100 * 1024 * 1024;
        let (start, end) = parse_byte_range("bytes=0-", total).expect("valid range");
        assert_eq!(start, 0);
        assert_eq!(end, MAX_RANGE_CHUNK - 1);
    }
}
