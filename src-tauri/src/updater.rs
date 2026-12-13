use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::error::NornsError;

const ALLOWED_DOWNLOAD_HOSTS: &[&str] = &[
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub has_update: bool,
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub release_notes: String,
    pub html_url: String,
    pub published_at: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub downloaded: u64,
    pub total: u64,
    pub percent: f64,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Checks GitHub Releases API (`owner/repo`) for a newer SemVer release.
#[tauri::command]
pub fn check_github_update(repo: String) -> Result<UpdateCheckResult, NornsError> {
    let clean_repo = repo.trim().trim_matches('/');
    if !is_valid_repo_slug(clean_repo) {
        return Err(NornsError::UnsupportedMedia(
            "Invalid GitHub repository format. Use owner/repo.".into(),
        ));
    }

    let url = format!("https://api.github.com/repos/{clean_repo}/releases/latest");
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(15))
        .build();

    let resp = agent
        .get(&url)
        .set("User-Agent", &format!("Norns/{}", env!("CARGO_PKG_VERSION")))
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| NornsError::InvalidArchive(format!("GitHub API error: {e}")))?;

    let release: GithubRelease = resp
        .into_json()
        .map_err(|e| NornsError::InvalidArchive(format!("Invalid release payload: {e}")))?;

    let current = env!("CARGO_PKG_VERSION").to_string();
    let latest = release.tag_name.trim_start_matches(['v', 'V']).to_string();
    let has_update = is_newer_version(&current, &latest);

    let chosen = pick_windows_asset(&release.assets);

    Ok(UpdateCheckResult {
        has_update,
        current_version: current,
        latest_version: latest,
        release_name: release.name.unwrap_or_else(|| release.tag_name.clone()),
        release_notes: release.body.unwrap_or_default(),
        html_url: release.html_url.unwrap_or_default(),
        published_at: release.published_at.unwrap_or_default(),
        download_url: chosen.as_ref().map(|a| a.browser_download_url.clone()),
        asset_name: chosen.as_ref().map(|a| a.name.clone()),
    })
}

/// Streams an unsigned Windows installer (`.exe` / `.msi`) or portable `Norns.exe`
/// from GitHub Releases, validates host & binary header, launches it, and exits the app.
#[tauri::command]
pub fn download_and_install_update(
    app: AppHandle,
    download_url: String,
    asset_name: String,
) -> Result<(), NornsError> {
    if !is_allowed_https_url(&download_url, ALLOWED_DOWNLOAD_HOSTS) {
        return Err(NornsError::InvalidArchive(
            "Blocked update download from untrusted host.".into(),
        ));
    }

    let safe_name: String = asset_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe_name.is_empty()
        || !(safe_name.to_ascii_lowercase().ends_with(".exe")
            || safe_name.to_ascii_lowercase().ends_with(".msi"))
    {
        return Err(NornsError::InvalidArchive("Unsupported update binary.".into()));
    }

    let update_dir = std::env::temp_dir().join("NornsUpdate");
    fs::create_dir_all(&update_dir)?;
    let dest_path = update_dir.join(&safe_name);

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(120))
        .redirects(5)
        .build();

    let resp = agent
        .get(&download_url)
        .set("User-Agent", &format!("Norns/{}", env!("CARGO_PKG_VERSION")))
        .call()
        .map_err(|e| NornsError::InvalidArchive(format!("Download failed: {e}")))?;

    // Verify final redirected URL is still on an allowed GitHub host
    if !is_allowed_https_url(resp.get_url(), ALLOWED_DOWNLOAD_HOSTS) {
        return Err(NornsError::InvalidArchive(
            "Blocked redirect to untrusted host.".into(),
        ));
    }

    let total: u64 = resp
        .header("Content-Length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);

    let mut reader = resp.into_reader();
    let mut out = File::create(&dest_path)?;
    let mut buf = [0u8; 65_536];
    let mut downloaded: u64 = 0;
    let mut header_bytes = Vec::with_capacity(8);
    let mut last_pct: i32 = -1;

    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        if header_bytes.len() < 8 {
            let need = (8 - header_bytes.len()).min(n);
            header_bytes.extend_from_slice(&buf[..need]);
        }
        out.write_all(&buf[..n])?;
        downloaded += n as u64;

        let pct = if total > 0 {
            ((downloaded as f64 / total as f64) * 100.0).min(100.0)
        } else {
            0.0
        };
        let rounded = pct as i32;
        if rounded != last_pct {
            last_pct = rounded;
            let _ = app.emit(
                "update-download-progress",
                UpdateProgressEvent {
                    downloaded,
                    total,
                    percent: pct,
                },
            );
        }
    }
    out.flush()?;
    drop(out);

    // Basic binary header validation (PE "MZ" for .exe, OLE compound header for .msi)
    let lower = safe_name.to_ascii_lowercase();
    let valid_magic = if lower.ends_with(".exe") {
        header_bytes.len() >= 2 && header_bytes[0] == b'M' && header_bytes[1] == b'Z'
    } else {
        header_bytes.len() >= 4
            && header_bytes[0] == 0xD0
            && header_bytes[1] == 0xCF
            && header_bytes[2] == 0x11
            && header_bytes[3] == 0xE0
    };
    if downloaded < 100_000 || !valid_magic {
        let _ = fs::remove_file(&dest_path);
        return Err(NornsError::InvalidArchive(
            "Downloaded file is not a valid Windows executable or MSI installer.".into(),
        ));
    }

    launch_windows_update(&dest_path, &lower)?;
    app.exit(0);
    Ok(())
}

/// Safely opens a `https://github.com/...` release page in the user's default browser.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), NornsError> {
    if !is_allowed_https_url(&url, &["github.com"]) {
        return Err(NornsError::InvalidArchive(
            "Only https://github.com links can be opened.".into(),
        ));
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(0x0800_0000)
            .spawn()?;
    }
    Ok(())
}

fn launch_windows_update(downloaded_file: &PathBuf, lower_name: &str) -> Result<(), NornsError> {
    #[cfg(target_os = "windows")]
    {
        if lower_name.ends_with(".msi") {
            Command::new("msiexec")
                .args(["/i"])
                .arg(downloaded_file)
                .spawn()?;
            return Ok(());
        }

        // NSIS / installer setup binary -> launch directly
        if lower_name.contains("setup") || lower_name.contains("installer") {
            Command::new(downloaded_file).spawn()?;
            return Ok(());
        }

        // Standalone portable executable -> wait for exit, swap in place, relaunch
        let current_exe = std::env::current_exe()?;
        let pid = std::process::id();
        let script = format!(
            "Wait-Process -Id {pid} -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 350; Copy-Item -LiteralPath '{}' -Destination '{}' -Force; Start-Process -FilePath '{}'",
            ps_escape(&downloaded_file.to_string_lossy()),
            ps_escape(&current_exe.to_string_lossy()),
            ps_escape(&current_exe.to_string_lossy()),
        );
        use std::os::windows::process::CommandExt;
        Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(0x0800_0000)
            .spawn()?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (downloaded_file, lower_name);
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn ps_escape(s: &str) -> String {
    s.replace('\'', "''")
}

fn pick_windows_asset(assets: &[GithubAsset]) -> Option<GithubAsset> {
    // 1) Prefer NSIS setup installer
    if let Some(a) = assets.iter().find(|a| {
        let l = a.name.to_ascii_lowercase();
        l.ends_with(".exe") && (l.contains("setup") || l.contains("installer"))
    }) {
        return Some(GithubAsset {
            name: a.name.clone(),
            browser_download_url: a.browser_download_url.clone(),
        });
    }
    // 2) Next prefer MSI installer
    if let Some(a) = assets
        .iter()
        .find(|a| a.name.to_ascii_lowercase().ends_with(".msi"))
    {
        return Some(GithubAsset {
            name: a.name.clone(),
            browser_download_url: a.browser_download_url.clone(),
        });
    }
    // 3) Fallback to standalone portable exe
    assets
        .iter()
        .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
        .map(|a| GithubAsset {
            name: a.name.clone(),
            browser_download_url: a.browser_download_url.clone(),
        })
}

fn is_valid_repo_slug(slug: &str) -> bool {
    let Some((owner, repo)) = slug.split_once('/') else {
        return false;
    };
    if owner.is_empty() || repo.is_empty() || repo.contains('/') {
        return false;
    }
    let ok = |s: &str| {
        s.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
            && !s.contains("..")
    };
    ok(owner) && ok(repo)
}

fn is_allowed_https_url(url: &str, allowed_hosts: &[&str]) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host_port = rest.split('/').next().unwrap_or("");
    if host_port.contains('@') || host_port.contains('\\') {
        return false;
    }
    let host = host_port.split(':').next().unwrap_or("").to_ascii_lowercase();
    allowed_hosts.iter().any(|&allowed| host == allowed)
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let core = v
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()
        .unwrap_or("0.0.0");
    let mut parts = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

fn is_newer_version(current: &str, latest: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_accurately() {
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.0", "v1.2.0"));
        assert!(is_newer_version("1.9.9", "2.0.0"));
        assert!(!is_newer_version("1.0.0", "1.0.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
    }

    #[test]
    fn enforces_repo_and_host_allowlist() {
        assert!(is_valid_repo_slug("octocat/norns"));
        assert!(!is_valid_repo_slug("octocat/norns/extra"));
        assert!(!is_valid_repo_slug("../evil/repo"));
        assert!(is_allowed_https_url(
            "https://github.com/octocat/norns/releases/download/v1.0.1/Norns.exe",
            ALLOWED_DOWNLOAD_HOSTS
        ));
        assert!(!is_allowed_https_url(
            "http://github.com/octocat/norns.exe",
            ALLOWED_DOWNLOAD_HOSTS
        ));
        assert!(!is_allowed_https_url(
            "https://evil.com/github.com/norns.exe",
            ALLOWED_DOWNLOAD_HOSTS
        ));
    }
}
