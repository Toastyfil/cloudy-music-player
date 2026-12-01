// In-app updates: ask GitHub for the newest published release, download the
// right installer in the background, then hand it off silently. Library,
// playlists and settings live outside the install directory and survive.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

const REPO: &str = "Toastyfil/cloudy-music-player";

#[derive(Default)]
pub struct Updater {
    pub state: Option<Value>,
    pub installer: Option<PathBuf>,
    pub notified_key: String,
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn parse_version(value: &str) -> Vec<i64> {
    value
        .trim_start_matches(['v', 'V'])
        .split(['.', '-'])
        .map(|part| part.parse::<i64>().unwrap_or(0))
        .collect()
}

pub fn is_newer(candidate: &str, current: &str) -> bool {
    let a = parse_version(candidate);
    let b = parse_version(current);
    let longest = a.len().max(b.len());
    for index in 0..longest {
        let left = *a.get(index).unwrap_or(&0);
        let right = *b.get(index).unwrap_or(&0);
        if left != right {
            return left > right;
        }
    }
    false
}

fn summarise(body: &str) -> Option<String> {
    let text: Vec<String> = body
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter(|line| !line.chars().all(|c| c == '-' || c == '*' || c == '_' || c == ' '))
        .filter(|line| !line.starts_with('|'))
        .filter(|line| !line.starts_with("!["))
        .map(|line| {
            let mut cleaned = line.trim_start_matches('#').trim().to_string();
            cleaned = cleaned.replace("**", "").replace('`', "");
            if let (Some(open), Some(close)) = (cleaned.find('['), cleaned.find("](")) {
                if close > open {
                    let label = cleaned[open + 1..close].to_string();
                    let rest = cleaned[close..].find(')').map(|end| close + end + 1).unwrap_or(cleaned.len());
                    cleaned = format!("{}{}", &cleaned[..open], label) + &cleaned[rest..];
                }
            }
            cleaned
        })
        .filter(|line| !line.is_empty())
        .filter(|line| !line.chars().all(|c| c.is_ascii_digit() || c.is_whitespace() || c == '|' || c == ':' || c == '-'))
        .take(3)
        .collect();
    if text.is_empty() {
        None
    } else {
        Some(text.join(" ").chars().take(320).collect())
    }
}

fn asset_for(assets: &[Value]) -> Option<&Value> {
    let patterns: Vec<&str> = if cfg!(windows) {
        vec!["-setup.exe", "setup.exe", ".zip"]
    } else if cfg!(target_os = "macos") {
        vec![".dmg", ".zip"]
    } else {
        vec![".AppImage", ".deb"]
    };
    for pattern in patterns {
        if let Some(found) = assets.iter().find(|asset| {
            asset
                .get("name")
                .and_then(Value::as_str)
                .map(|name| name.to_lowercase().ends_with(pattern))
                .unwrap_or(false)
        }) {
            return Some(found);
        }
    }
    None
}

async fn sha256(path: &PathBuf) -> Option<String> {
    let bytes = tokio::fs::read(path).await.ok()?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Some(hex::encode(hasher.finalize()))
}

fn publish(app: &AppHandle, updater: &mut Updater, state: Value) {
    updater.state = Some(state.clone());
    let _ = app.emit("update:state", state);
}

pub async fn check(app: AppHandle, updater: std::sync::Arc<tokio::sync::Mutex<Updater>>, user_data: PathBuf, quiet: bool) -> Value {
    let current_version = app.package_info().version.to_string();
    {
        let mut guard = updater.lock().await;
        if !quiet {
            publish(&app, &mut guard, json!({ "phase": "checking" }));
        }
    }

    let client = match reqwest::Client::builder().user_agent("Cloudy-Updater").build() {
        Ok(client) => client,
        Err(error) => {
            let mut guard = updater.lock().await;
            let state = json!({ "phase": "error", "error": error.to_string(), "checkedAt": now_ms() });
            publish(&app, &mut guard, state.clone());
            return state;
        }
    };

    let response = client
        .get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await;

    let release = match response {
        Ok(response) if response.status().is_success() => response.json::<Value>().await.ok(),
        _ => None,
    };

    let Some(release) = release else {
        let mut guard = updater.lock().await;
        let state = json!({ "phase": "error", "error": "Could not reach the update service", "checkedAt": now_ms() });
        publish(&app, &mut guard, state.clone());
        return state;
    };

    let tag = release.get("tag_name").and_then(Value::as_str).unwrap_or("").to_string();
    if tag.is_empty() || !is_newer(&tag, &current_version) {
        let mut guard = updater.lock().await;
        let state = json!({ "phase": "current", "version": current_version, "checkedAt": now_ms() });
        publish(&app, &mut guard, state.clone());
        return state;
    }

    let version = tag.trim_start_matches(['v', 'V']).to_string();
    let notes = release.get("body").and_then(Value::as_str).and_then(summarise);
    let assets = release.get("assets").and_then(Value::as_array).cloned().unwrap_or_default();
    let Some(asset) = asset_for(&assets) else {
        let mut guard = updater.lock().await;
        let state = json!({ "phase": "error", "error": "No installer for this platform yet", "checkedAt": now_ms() });
        publish(&app, &mut guard, state.clone());
        return state;
    };

    let name = asset.get("name").and_then(Value::as_str).unwrap_or("update.bin").to_string();
    let url = asset.get("browser_download_url").and_then(Value::as_str).unwrap_or("").to_string();
    let size = asset.get("size").and_then(Value::as_i64).unwrap_or(0);

    {
        let mut guard = updater.lock().await;
        publish(&app, &mut guard, json!({ "phase": "downloading", "version": version, "progress": 0.0, "bytes": 0, "total": size, "notes": notes }));
    }

    let directory = user_data.join("updates");
    let _ = tokio::fs::create_dir_all(&directory).await;
    let target = directory.join(&name);

    if size > 0 {
        if let Ok(meta) = tokio::fs::metadata(&target).await {
            if meta.len() as i64 == size {
                let mut guard = updater.lock().await;
                guard.installer = Some(target.clone());
                let state = json!({ "phase": "ready", "version": version, "progress": 1.0, "bytes": size, "total": size, "notes": notes, "checkedAt": now_ms() });
                publish(&app, &mut guard, state.clone());
                return state;
            }
        }
    }
    let _ = tokio::fs::remove_file(&target).await;

    let download = client
        .get(&url)
        .header("Accept", "application/octet-stream")
        .send()
        .await;

    let Ok(response) = download else {
        let mut guard = updater.lock().await;
        let state = json!({ "phase": "error", "error": "Download failed", "checkedAt": now_ms() });
        publish(&app, &mut guard, state.clone());
        return state;
    };
    if !response.status().is_success() {
        let mut guard = updater.lock().await;
        let state = json!({ "phase": "error", "error": format!("Download failed ({})", response.status()), "checkedAt": now_ms() });
        publish(&app, &mut guard, state.clone());
        return state;
    }

    let total = response.content_length().unwrap_or(size as u64);
    let mut file = match tokio::fs::File::create(&target).await {
        Ok(file) => file,
        Err(error) => {
            let mut guard = updater.lock().await;
            let state = json!({ "phase": "error", "error": error.to_string(), "checkedAt": now_ms() });
            publish(&app, &mut guard, state.clone());
            return state;
        }
    };

    use futures_util::StreamExt;
    let mut received: u64 = 0;
    let mut stream = response.bytes_stream();
    let mut last_emit = 0u64;
    while let Some(chunk) = stream.next().await {
        let Ok(bytes) = chunk else { break };
        if file.write_all(&bytes).await.is_err() {
            break;
        }
        received += bytes.len() as u64;
        if received - last_emit > 1_500_000 || (total > 0 && received == total) {
            last_emit = received;
            let progress = if total > 0 { received as f64 / total as f64 } else { 0.0 };
            let mut guard = updater.lock().await;
            publish(
                &app,
                &mut guard,
                json!({ "phase": "downloading", "version": version, "progress": progress, "bytes": received, "total": total, "notes": notes }),
            );
        }
    }
    let _ = file.flush().await;
    drop(file);

    if total > 0 && received < total {
        let mut guard = updater.lock().await;
        let state = json!({ "phase": "error", "error": "The download did not finish", "checkedAt": now_ms() });
        publish(&app, &mut guard, state.clone());
        return state;
    }

    if let Some(digest) = asset.get("digest").and_then(Value::as_str) {
        if let Some(expected) = digest.strip_prefix("sha256:") {
            if let Some(actual) = sha256(&target).await {
                if !actual.eq_ignore_ascii_case(expected) {
                    let _ = tokio::fs::remove_file(&target).await;
                    let mut guard = updater.lock().await;
                    let state = json!({ "phase": "error", "error": "Update failed its integrity check", "checkedAt": now_ms() });
                    publish(&app, &mut guard, state.clone());
                    return state;
                }
            }
        }
    }

    let mut guard = updater.lock().await;
    guard.installer = Some(target.clone());
    let state = json!({
      "phase": "ready",
      "version": version,
      "progress": 1.0,
      "bytes": received,
      "total": total,
      "notes": notes,
      "checkedAt": now_ms(),
    });
    publish(&app, &mut guard, state.clone());
    state
}

/// Hand the downloaded installer to the OS in silent mode. On Windows the
/// NSIS installer replaces the app and relaunches it; on Linux the package is
/// opened for the user to finish.
pub fn install(app: &AppHandle, updater: &mut Updater) -> Value {
    let Some(path) = updater.installer.clone() else {
        return json!({ "ok": false, "error": "No update has been downloaded yet" });
    };
    if !path.exists() {
        return json!({ "ok": false, "error": "The downloaded update is gone" });
    }

    publish(app, updater, json!({ "phase": "installing", "version": updater.state.clone().and_then(|s| s.get("version").cloned()).unwrap_or(Value::Null) }));

    #[cfg(windows)]
    {
        // Tauri's NSIS installer only relaunches the app for `/R` (see
        // `.onInstSuccess`), so passing anything else leaves Cloudy quit after
        // a silent update. `/R` makes the new build start again by itself.
        let spawned = std::process::Command::new(&path).arg("/S").arg("/R").spawn();
        match spawned {
            Ok(_) => {
                app.exit(0);
                json!({ "ok": true })
            }
            Err(error) => json!({ "ok": false, "error": error.to_string() }),
        }
    }
    #[cfg(not(windows))]
    {
        let spawned = std::process::Command::new("xdg-open").arg(&path).spawn();
        match spawned {
            Ok(_) => json!({ "ok": true }),
            Err(error) => json!({ "ok": false, "error": error.to_string() }),
        }
    }
}

pub fn state(updater: &Updater) -> Value {
    updater.state.clone().unwrap_or_else(|| json!({ "phase": "idle" }))
}
