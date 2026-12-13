use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::NornsError;
use crate::model::ImportedMedia;

/// Stored entry inside the session's media vault.
#[derive(Debug, Clone)]
pub struct VaultEntry {
    pub asset_id: String,
    pub path: PathBuf,
    pub mime: String,
    pub byte_size: u64,
}

/// Content-addressed temporary media vault that keeps unlimited images, GIFs,
/// and videos on disk (instead of JS heap memory) and deduplicates identical files.
pub struct MediaVault {
    root_dir: PathBuf,
    entries: HashMap<String, VaultEntry>,
}

impl MediaVault {
    /// Creates a new isolated session vault directory under the OS temp folder.
    pub fn new() -> Result<Self, NornsError> {
        let root_dir = std::env::temp_dir().join(format!("norns-vault-{}", Uuid::new_v4()));
        fs::create_dir_all(&root_dir)?;
        Ok(Self {
            root_dir,
            entries: HashMap::new(),
        })
    }

    /// Creates a vault inside a specific directory (used in tests).
    #[cfg(test)]
    pub fn with_dir(root_dir: PathBuf) -> Result<Self, NornsError> {
        fs::create_dir_all(&root_dir)?;
        Ok(Self {
            root_dir,
            entries: HashMap::new(),
        })
    }

    /// Resets the vault for a fresh board session.
    pub fn clear(&mut self) -> Result<(), NornsError> {
        for entry in self.entries.values() {
            let _ = fs::remove_file(&entry.path);
        }
        self.entries.clear();
        Ok(())
    }

    /// Looks up a vault asset by its ID.
    pub fn get(&self, asset_id: &str) -> Option<&VaultEntry> {
        self.entries.get(asset_id)
    }

    /// Returns the total number of unique assets currently held in the vault.
    pub fn asset_count(&self) -> usize {
        self.entries.len()
    }

    /// Returns total disk bytes used by cached session assets.
    pub fn total_bytes(&self) -> u64 {
        self.entries.values().map(|e| e.byte_size).sum()
    }

    /// Registers an already-extracted file inside the vault (used when loading `.norns` files).
    pub fn register_extracted(
        &mut self,
        asset_id: String,
        path: PathBuf,
    ) -> Result<(), NornsError> {
        let meta = fs::metadata(&path)?;
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let (_, mime) = classify_extension(&ext).unwrap_or(("image", "application/octet-stream"));
        self.entries.insert(
            asset_id.clone(),
            VaultEntry {
                asset_id,
                path,
                mime: mime.to_string(),
                byte_size: meta.len(),
            },
        );
        Ok(())
    }

    /// Returns the filesystem path where an asset should be written.
    pub fn asset_path(&self, asset_id: &str) -> PathBuf {
        self.root_dir.join(asset_id)
    }

    /// Imports a local file path into the vault with SHA-256 deduplication and metadata probing.
    pub fn ingest_file(&mut self, src_path: &Path) -> Result<ImportedMedia, NornsError> {
        let original_name = src_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("media")
            .to_string();

        let ext = src_path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let (kind, mime) = classify_extension(&ext)
            .ok_or_else(|| NornsError::UnsupportedMedia(original_name.clone()))?;

        // For MKV / AVI / MOV containers that WebView2 might not natively decode cleanly,
        // try remuxing or fast H.264 transcoding via system ffmpeg if available.
        let (effective_src, effective_ext, effective_mime, temp_transcoded) =
            if matches!(ext.as_str(), "mkv" | "avi") {
                if let Some(mp4_path) = try_transcode_to_mp4(src_path, &self.root_dir) {
                    (mp4_path.clone(), "mp4".to_string(), "video/mp4", Some(mp4_path))
                } else {
                    (src_path.to_path_buf(), ext.clone(), mime, None)
                }
            } else {
                (src_path.to_path_buf(), ext.clone(), mime, None)
            };

        let (hash_hex, byte_size) = hash_file_streaming(&effective_src)?;
        let asset_id = format!("{}.{}", &hash_hex[..20], effective_ext);
        let dest_path = self.root_dir.join(&asset_id);

        if !self.entries.contains_key(&asset_id) {
            if let Some(ref transcoded) = temp_transcoded {
                if transcoded != &dest_path {
                    fs::rename(transcoded, &dest_path)?;
                }
            } else if !dest_path.exists() {
                fs::copy(&effective_src, &dest_path)?;
            }
            self.entries.insert(
                asset_id.clone(),
                VaultEntry {
                    asset_id: asset_id.clone(),
                    path: dest_path.clone(),
                    mime: effective_mime.to_string(),
                    byte_size,
                },
            );
        } else if let Some(transcoded) = temp_transcoded {
            let _ = fs::remove_file(transcoded);
        }

        let (natural_w, natural_h, duration_sec, fps) =
            probe_media(&dest_path, kind, &effective_ext);

        Ok(ImportedMedia {
            asset_id,
            kind: kind.to_string(),
            original_name,
            mime: effective_mime.to_string(),
            natural_w,
            natural_h,
            duration_sec,
            fps,
            byte_size,
        })
    }

    /// Imports raw bytes (e.g., pasted from clipboard) into the vault.
    pub fn ingest_bytes(
        &mut self,
        bytes: &[u8],
        filename: &str,
        mime_hint: Option<&str>,
    ) -> Result<ImportedMedia, NornsError> {
        let mut ext = Path::new(filename)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        if ext.is_empty() {
            if let Some(m) = mime_hint {
                ext = ext_from_mime(m).to_string();
            }
        }
        if ext.is_empty() {
            ext = "png".to_string();
        }

        let (kind, mime) = classify_extension(&ext)
            .ok_or_else(|| NornsError::UnsupportedMedia(filename.to_string()))?;

        let mut hasher = Sha256::new();
        hasher.update(bytes);
        let hash_hex = format!("{:x}", hasher.finalize());
        let asset_id = format!("{}.{}", &hash_hex[..20], ext);
        let dest_path = self.root_dir.join(&asset_id);

        if !self.entries.contains_key(&asset_id) {
            if !dest_path.exists() {
                let mut f = File::create(&dest_path)?;
                f.write_all(bytes)?;
            }
            self.entries.insert(
                asset_id.clone(),
                VaultEntry {
                    asset_id: asset_id.clone(),
                    path: dest_path.clone(),
                    mime: mime.to_string(),
                    byte_size: bytes.len() as u64,
                },
            );
        }

        let (natural_w, natural_h, duration_sec, fps) = probe_media(&dest_path, kind, &ext);

        Ok(ImportedMedia {
            asset_id,
            kind: kind.to_string(),
            original_name: filename.to_string(),
            mime: mime.to_string(),
            natural_w,
            natural_h,
            duration_sec,
            fps,
            byte_size: bytes.len() as u64,
        })
    }
}

impl Drop for MediaVault {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root_dir);
    }
}

/// Maps supported file extensions to `(node_kind, mime_type)`.
pub fn classify_extension(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext {
        "png" => Some(("image", "image/png")),
        "jpg" | "jpeg" => Some(("image", "image/jpeg")),
        "webp" => Some(("image", "image/webp")),
        "bmp" => Some(("image", "image/bmp")),
        "svg" => Some(("image", "image/svg+xml")),
        "avif" => Some(("image", "image/avif")),
        "ico" => Some(("image", "image/x-icon")),
        "tif" | "tiff" => Some(("image", "image/tiff")),
        "gif" => Some(("gif", "image/gif")),
        "apng" => Some(("gif", "image/apng")),
        "mp4" | "m4v" => Some(("video", "video/mp4")),
        "webm" => Some(("video", "video/webm")),
        "mov" => Some(("video", "video/quicktime")),
        "ogv" => Some(("video", "video/ogg")),
        "mkv" => Some(("video", "video/x-matroska")),
        "avi" => Some(("video", "video/x-msvideo")),
        _ => None,
    }
}

fn ext_from_mime(mime: &str) -> &'static str {
    let lower = mime.to_ascii_lowercase();
    if lower.contains("gif") {
        "gif"
    } else if lower.contains("jpeg") || lower.contains("jpg") {
        "jpg"
    } else if lower.contains("webp") {
        "webp"
    } else if lower.contains("svg") {
        "svg"
    } else if lower.contains("mp4") {
        "mp4"
    } else if lower.contains("webm") {
        "webm"
    } else if lower.contains("quicktime") {
        "mov"
    } else {
        "png"
    }
}

/// Computes SHA-256 and byte length by streaming 64 KiB chunks so multi-GB video files
/// never spike RAM usage.
fn hash_file_streaming(path: &Path) -> Result<(String, u64), NornsError> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65_536];
    let mut total: u64 = 0;

    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }

    Ok((format!("{:x}", hasher.finalize()), total))
}

/// Probes natural width/height, video duration, and FPS without decoding full pixel buffers.
fn probe_media(path: &Path, kind: &str, ext: &str) -> (u32, u32, f64, f64) {
    if kind == "video" {
        if let Some((w, h, dur, fps)) = probe_video_ffprobe(path) {
            return (w, h, dur, fps);
        }
        return (640, 360, 0.0, 24.0);
    }

    if ext == "svg" {
        return probe_svg_dimensions(path).unwrap_or((400, 300, 0.0, 24.0));
    }

    match image::image_dimensions(path) {
        Ok((w, h)) if w > 0 && h > 0 => (w, h, 0.0, 24.0),
        _ => (480, 360, 0.0, 24.0),
    }
}

fn probe_svg_dimensions(path: &Path) -> Option<(u32, u32, f64, f64)> {
    let file = File::open(path).ok()?;
    let mut head = String::new();
    let mut handle = file.take(4096);
    handle.read_to_string(&mut head).ok()?;

    if let Some(vb_idx) = head.find("viewBox") {
        let rest = &head[vb_idx..];
        let quote_start = rest.find(['"', '\''])?;
        let after = &rest[quote_start + 1..];
        let quote_end = after.find(['"', '\''])?;
        let parts: Vec<f64> = after[..quote_end]
            .split(|c: char| c.is_whitespace() || c == ',')
            .filter(|s| !s.is_empty())
            .filter_map(|s| s.parse::<f64>().ok())
            .collect();
        if parts.len() == 4 && parts[2] > 0.0 && parts[3] > 0.0 {
            return Some((parts[2].round() as u32, parts[3].round() as u32, 0.0, 24.0));
        }
    }
    None
}

fn probe_video_ffprobe(path: &Path) -> Option<(u32, u32, f64, f64)> {
    let mut cmd = Command::new("ffprobe");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let output = cmd
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,r_frame_rate,duration:format=duration",
            "-of",
            "json",
        ])
        .arg(path)
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let val: serde_json::Value = serde_json::from_slice(&output.stdout).ok()?;
    let stream = val.get("streams")?.as_array()?.first()?;
    let w = stream.get("width")?.as_u64()? as u32;
    let h = stream.get("height")?.as_u64()? as u32;

    let dur = stream
        .get("duration")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .or_else(|| {
            val.get("format")?
                .get("duration")?
                .as_str()?
                .parse::<f64>()
                .ok()
        })
        .unwrap_or(0.0);

    let fps = stream
        .get("r_frame_rate")
        .and_then(|v| v.as_str())
        .and_then(parse_fraction)
        .filter(|&f| f > 1.0 && f <= 240.0)
        .unwrap_or(24.0);

    Some((w.max(1), h.max(1), dur, fps))
}

fn parse_fraction(s: &str) -> Option<f64> {
    if let Some((a, b)) = s.split_once('/') {
        let num: f64 = a.parse().ok()?;
        let den: f64 = b.parse().ok()?;
        if den > 0.0 {
            return Some(num / den);
        }
    }
    s.parse::<f64>().ok()
}

fn try_transcode_to_mp4(src: &Path, work_dir: &Path) -> Option<PathBuf> {
    let out = work_dir.join(format!("transcode-{}.mp4", Uuid::new_v4()));
    let mut cmd = Command::new("ffmpeg");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let status = cmd
        .args(["-y", "-i"])
        .arg(src)
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
        ])
        .arg(&out)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .ok()?;

    if status.success() && out.exists() {
        Some(out)
    } else {
        let _ = fs::remove_file(&out);
        None
    }
}
