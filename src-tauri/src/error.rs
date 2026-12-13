use serde::Serialize;
use thiserror::Error;

/// Unified error type for Norns backend operations.
#[derive(Debug, Error)]
pub enum NornsError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Archive error: {0}")]
    Zip(#[from] zip::result::ZipError),

    #[error("Unsupported media file: {0}")]
    UnsupportedMedia(String),

    #[error("Invalid .norns project file: {0}")]
    InvalidArchive(String),

    #[error("Internal state lock poisoned")]
    StateLock,
}

impl Serialize for NornsError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}
