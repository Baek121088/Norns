use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::error::NornsError;
use crate::model::{
    BoardDocument, BoardManifest, SaveSummary, NORNS_FORMAT_TAG, NORNS_FORMAT_VERSION,
};
use crate::vault::MediaVault;

/// Saves a `BoardDocument` and all media assets currently referenced on the board
/// into a self-contained `.norns` archive using an atomic temp-file swap.
pub fn save_norns_file(
    raw_path: &Path,
    doc: &BoardDocument,
    vault: &MediaVault,
) -> Result<SaveSummary, NornsError> {
    let target_path = ensure_norns_extension(raw_path);
    if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)?;
        }
    }

    let tmp_path = target_path.with_extension("norns.tmp");

    // Collect only media assets still referenced by nodes (garbage collection).
    let mut referenced: HashSet<&str> = HashSet::new();
    for node in &doc.nodes {
        for id in node.data.asset_ids() {
            referenced.insert(id);
        }
    }

    let manifest = BoardManifest {
        format: NORNS_FORMAT_TAG.to_string(),
        version: NORNS_FORMAT_VERSION,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        title: doc.title.clone(),
        asset_count: referenced.len(),
        node_count: doc.nodes.len(),
    };

    {
        let tmp_file = File::create(&tmp_path)?;
        let mut zip = ZipWriter::new(tmp_file);

        let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        zip.start_file("manifest.json", deflated)?;
        let manifest_bytes = serde_json::to_vec_pretty(&manifest)?;
        zip.write_all(&manifest_bytes)?;

        zip.start_file("board.json", deflated)?;
        let board_bytes = serde_json::to_vec(&doc)?;
        zip.write_all(&board_bytes)?;

        for asset_id in &referenced {
            if let Some(entry) = vault.get(asset_id) {
                let archive_entry_name = format!("media/{}", entry.asset_id);
                zip.start_file(archive_entry_name, stored)?;
                let mut src = File::open(&entry.path)?;
                io::copy(&mut src, &mut zip)?;
            }
        }

        zip.finish()?;
    }

    // Atomic replacement (on Windows, remove destination first if it exists).
    if target_path.exists() {
        fs::remove_file(&target_path)?;
    }
    fs::rename(&tmp_path, &target_path)?;

    let byte_size = fs::metadata(&target_path)?.len();

    Ok(SaveSummary {
        path: target_path.to_string_lossy().to_string(),
        asset_count: referenced.len(),
        byte_size,
    })
}

/// Loads a `.norns` archive, verifies its manifest, extracts all embedded media into
/// the active `MediaVault`, and returns the deserialized `BoardDocument`.
pub fn load_norns_file(path: &Path, vault: &mut MediaVault) -> Result<(BoardDocument, usize), NornsError> {
    const MAX_MANIFEST_BYTES: u64 = 1 * 1024 * 1024; // 1 MiB zip-bomb guard
    const MAX_BOARD_BYTES: u64 = 32 * 1024 * 1024;   // 32 MiB zip-bomb guard

    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;

    // 1. Validate manifest first (bounded read to prevent zip-bomb OOM).
    {
        let manifest_entry = archive
            .by_name("manifest.json")
            .map_err(|_| NornsError::InvalidArchive("missing manifest.json".into()))?;
        let mut buf = Vec::new();
        manifest_entry.take(MAX_MANIFEST_BYTES + 1).read_to_end(&mut buf)?;
        if buf.len() as u64 > MAX_MANIFEST_BYTES {
            return Err(NornsError::InvalidArchive("manifest.json exceeds size limit".into()));
        }
        let manifest: BoardManifest = serde_json::from_slice(&buf)?;
        if manifest.format != NORNS_FORMAT_TAG {
            return Err(NornsError::InvalidArchive(format!(
                "unexpected format tag `{}`",
                manifest.format
            )));
        }
    }

    // 2. Parse board.json (bounded read to prevent zip-bomb OOM).
    let doc: BoardDocument = {
        let board_entry = archive
            .by_name("board.json")
            .map_err(|_| NornsError::InvalidArchive("missing board.json".into()))?;
        let mut buf = Vec::new();
        board_entry.take(MAX_BOARD_BYTES + 1).read_to_end(&mut buf)?;
        if buf.len() as u64 > MAX_BOARD_BYTES {
            return Err(NornsError::InvalidArchive("board.json exceeds size limit".into()));
        }
        serde_json::from_slice(&buf)?
    };

    // 3. Reset vault and stream all media/* files out to disk safely.
    vault.clear()?;
    let mut extracted_count = 0usize;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().to_string();
        if !name.starts_with("media/") || entry.is_dir() {
            continue;
        }
        let asset_id = &name["media/".len()..];
        if !is_safe_asset_id(asset_id) {
            return Err(NornsError::InvalidArchive(format!(
                "unsafe media entry name `{name}`"
            )));
        }
        let dest = vault.asset_path(asset_id);
        let mut out = File::create(&dest)?;
        io::copy(&mut entry, &mut out)?;
        vault.register_extracted(asset_id.to_string(), dest)?;
        extracted_count += 1;
    }

    Ok((doc, extracted_count))
}

fn ensure_norns_extension(path: &Path) -> PathBuf {
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) if ext.eq_ignore_ascii_case("norns") => path.to_path_buf(),
        _ => path.with_extension("norns"),
    }
}

fn is_safe_asset_id(id: &str) -> bool {
    if id.is_empty() || id.contains('/') || id.contains('\\') {
        return false;
    }
    let p = Path::new(id);
    let mut comps = p.components();
    matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{NodeData, NodeItem};

    #[test]
    fn round_trip_norns_archive_preserves_document_and_media() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let mut vault = MediaVault::with_dir(tmp.path().join("vault_save")).expect("vault");

        // 1x1 valid PNG bytes
        let png_bytes: &[u8] = &[
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78,
            0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
            0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];

        let imported = vault
            .ingest_bytes(png_bytes, "keyframe_01.png", Some("image/png"))
            .expect("ingest");
        assert_eq!(imported.natural_w, 1);
        assert_eq!(imported.natural_h, 1);

        let mut doc = BoardDocument {
            title: "Cut 14 Timing".to_string(),
            ..Default::default()
        };
        doc.nodes.push(NodeItem {
            id: "node-1".to_string(),
            x: 120.0,
            y: 80.0,
            w: 320.0,
            h: 240.0,
            z: 1,
            locked: false,
            visible: true,
            blend_mode: "normal".to_string(),
            layer_opacity: 1.0,
            title: "Pose A".to_string(),
            data: NodeData::Image {
                asset_id: imported.asset_id.clone(),
                original_name: "keyframe_01.png".to_string(),
                mime: "image/png".to_string(),
                natural_w: 1,
                natural_h: 1,
                opacity: 1.0,
                flip_x: false,
                flip_y: false,
                grayscale: false,
                show_caption: true,
            },
        });

        let project_path = tmp.path().join("scene_plan");
        let summary = save_norns_file(&project_path, &doc, &vault).expect("save");
        assert!(summary.path.ends_with(".norns"));
        assert_eq!(summary.asset_count, 1);

        let mut vault2 = MediaVault::with_dir(tmp.path().join("vault_load")).expect("vault2");
        let (loaded, count) = load_norns_file(Path::new(&summary.path), &mut vault2).expect("load");
        assert_eq!(count, 1);
        assert_eq!(loaded.title, "Cut 14 Timing");
        assert_eq!(loaded.nodes.len(), 1);
        assert!(vault2.get(&imported.asset_id).is_some());
    }
}
