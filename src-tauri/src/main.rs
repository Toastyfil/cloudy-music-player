// Cloudy's desktop shell.
//
// This is the Electron main process rewritten as a native Rust program: the
// window and tray, the mini player, media keys, the cloudy:// protocol, the
// local library and audio cache, Discord presence and the updater all live here.
// The renderer is unchanged and still talks to the same `window.cloudy` surface,
// so the interface, the features and the saved data are exactly as they were.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod cache;
mod db;
mod presence;
mod thumbar;
mod updater;

use cache::Cache;
use presence::Presence;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use updater::Updater;

const API_FALLBACK: &str = "http://127.0.0.1:3456";
const MINI_WIDTH: f64 = 372.0;
const MINI_HEIGHT: f64 = 84.0;

pub struct AppState {
    user_data: PathBuf,
    resource_dir: PathBuf,
    db: Mutex<rusqlite::Connection>,
    cache: Cache,
    api_origin: Arc<Mutex<Option<String>>>,
    mini_state: Mutex<Option<Value>>,
    quitting: AtomicBool,
    transparent: AtomicBool,
    presence: Arc<tokio::sync::Mutex<Presence>>,
    updater: Arc<tokio::sync::Mutex<Updater>>,
    backend: Mutex<Option<std::process::Child>>,
}

/* ----------------------------------------------------------------- paths ---- */

fn user_data_dir() -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            if !appdata.is_empty() {
                return PathBuf::from(appdata).join("CloudyPlayer");
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join("Library/Application Support/CloudyPlayer");
        }
    }
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.is_empty() {
            return PathBuf::from(xdg).join("CloudyPlayer");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join(".config/CloudyPlayer");
    }
    PathBuf::from(".").join("CloudyPlayer")
}

fn platform_name() -> &'static str {
    if cfg!(windows) {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
}

fn media_url(file_name: &str) -> String {
    // Windows and Android reach custom schemes through an http host; the other
    // platforms keep the scheme itself.
    if cfg!(any(windows, target_os = "android")) {
        format!("http://cloudy-media.localhost/{file_name}")
    } else {
        format!("cloudy-media://localhost/{file_name}")
    }
}

fn hidden_command(program: &str) -> std::process::Command {
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}

fn open_external(url: &str) {
    #[cfg(windows)]
    {
        let _ = hidden_command("rundll32.exe").arg("url.dll,FileProtocolHandler").arg(url).spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = hidden_command("open").arg(url).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = hidden_command("xdg-open").arg(url).spawn();
    }
}

fn open_path(path: &Path) {
    #[cfg(windows)]
    {
        let _ = hidden_command("explorer.exe").arg(path).spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = hidden_command("open").arg(path).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = hidden_command("xdg-open").arg(path).spawn();
    }
}

/* ------------------------------------------------------------ deep links ---- */

const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

fn decode_id(slug: &str) -> String {
    let simple = slug.len() >= 4 && slug.len() <= 40 && slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if simple {
        return slug.to_string();
    }
    let mut value: u128 = 0;
    for byte in slug.bytes() {
        if let Some(index) = ALPHABET.iter().position(|c| *c == byte) {
            value = value.saturating_mul(62).saturating_add(index as u128);
        }
    }
    let mut bytes = Vec::new();
    let mut n = value;
    while n > 0 {
        bytes.insert(0, (n & 0xff) as u8);
        n >>= 8;
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

fn route_for_link(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    let segments: Vec<String> = parsed
        .path_segments()
        .map(|parts| parts.filter(|part| !part.is_empty()).map(str::to_string).collect())
        .unwrap_or_default();
    if segments.len() < 2 {
        return None;
    }
    let id = decode_id(&segments[1]);
    match segments[0].as_str() {
        "t" => Some(format!("/track/{id}")),
        "a" => Some(format!("/artist/{id}")),
        "al" => Some(format!("/album/{id}")),
        "pl" => Some(format!("/playlist/{id}")),
        _ => None,
    }
}

fn handle_deep_link(app: &AppHandle, url: &str) {
    let Some(route) = route_for_link(url) else { return };
    show_main(app);
    let _ = app.emit("deeplink", route);
}

/* ---------------------------------------------------------------- window ---- */

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    hide_mini(app);
}

fn send_media(app: &AppHandle, action: &str) {
    let _ = app.emit("media:action", action.to_string());
}

fn settings_bool(state: &AppState, key: &str, fallback: bool) -> bool {
    let conn = state.db.lock().unwrap();
    db::settings_get(&conn, key)
        .ok()
        .flatten()
        .and_then(|value| value.as_bool())
        .unwrap_or(fallback)
}

fn build_main(app: &AppHandle, size: Option<(f64, f64)>, position: Option<(i32, i32)>, transparent: bool) -> tauri::Result<WebviewWindow> {
    let (width, height) = size.unwrap_or((1280.0, 820.0));
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Cloudy — Head in the clouds.")
        .inner_size(width, height)
        .min_inner_size(980.0, 620.0)
        .decorations(false)
        .transparent(transparent)
        .shadow(!transparent)
        .visible(true)
        .center();

    if let Some((x, y)) = position {
        builder = builder.position(x as f64, y as f64);
    }

    let window = builder.build()?;
    let _ = window.set_resizable(true);
    Ok(window)
}

fn close_or_hide(app: &AppHandle) {
    let state = app.state::<AppState>();
    if settings_bool(&state, "quitOnClose", false) || state.quitting.load(Ordering::SeqCst) {
        state.quitting.store(true, Ordering::SeqCst);
        app.exit(0);
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

fn recreate_main(app: &AppHandle) {
    let state = app.state::<AppState>();
    let transparent = settings_bool(&state, "windowTransparent", false);
    state.transparent.store(transparent, Ordering::SeqCst);

    let Some(current) = app.get_webview_window("main") else {
        let _ = build_main(app, None, None, transparent);
        return;
    };
    let size = current
        .inner_size()
        .ok()
        .map(|s| (s.width as f64 / current.scale_factor().unwrap_or(1.0), s.height as f64 / current.scale_factor().unwrap_or(1.0)));
    let position = current.outer_position().ok().map(|p| (p.x, p.y));
    let maximized = current.is_maximized().unwrap_or(false);
    let _ = current.destroy();

    if let Ok(next) = build_main(app, size, position, transparent) {
        if maximized {
            let _ = next.maximize();
        }
        // A fresh window starts without taskbar buttons.
        thumbar::reattach(app);
    }
}

fn mini_enabled(state: &AppState) -> bool {
    settings_bool(state, "miniPlayerOnMinimize", true)
}

fn mini_url() -> WebviewUrl {
    WebviewUrl::App("index.html#/mini".into())
}

fn ensure_mini(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(window) = app.get_webview_window("mini") {
        return Some(window);
    }
    let mut builder = WebviewWindowBuilder::new(app, "mini", mini_url())
        .title("Cloudy mini player")
        .inner_size(MINI_WIDTH, MINI_HEIGHT)
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false);

    if let Some(monitor) = app.primary_monitor().ok().flatten() {
        let scale = monitor.scale_factor();
        let size = monitor.size();
        let pos = monitor.position();
        let x = pos.x + size.width as i32 - (MINI_WIDTH * scale) as i32 - (24.0 * scale) as i32;
        let y = pos.y + size.height as i32 - (MINI_HEIGHT * scale) as i32 - (24.0 * scale) as i32;
        builder = builder.position(x as f64 / scale, y as f64 / scale);
    }

    match builder.build() {
        Ok(window) => Some(window),
        Err(_) => None,
    }
}

fn show_mini(app: &AppHandle) {
    let state = app.state::<AppState>();
    if !mini_enabled(&state) || state.quitting.load(Ordering::SeqCst) {
        return;
    }
    if let Some(window) = ensure_mini(app) {
        let _ = window.set_always_on_top(true);
        let _ = window.show();
        if let Some(current) = state.mini_state.lock().unwrap().clone() {
            let _ = window.emit("mini:state", current);
        }
    }
}

fn hide_mini(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("mini") {
        let _ = window.hide();
    }
}

/* ------------------------------------------------------------------ tray ---- */

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show Cloudy", true, None::<&str>)?;
    let play = MenuItem::with_id(app, "playpause", "Play / Pause", true, None::<&str>)?;
    let next = MenuItem::with_id(app, "next", "Next", true, None::<&str>)?;
    let previous = MenuItem::with_id(app, "previous", "Previous", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let first_separator = PredefinedMenuItem::separator(app)?;
    let second_separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&show, &first_separator, &play, &next, &previous, &second_separator, &quit])?;

    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    TrayIconBuilder::with_id("cloudy")
        .icon(icon)
        .tooltip("Cloudy — Head in the clouds.")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "playpause" => send_media(app, "playpause"),
            "next" => send_media(app, "next"),
            "previous" => send_media(app, "previous"),
            "quit" => {
                app.state::<AppState>().quitting.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    if window.is_visible().unwrap_or(false) {
                        let _ = window.hide();
                    } else {
                        show_main(app);
                    }
                }
            }
        })
        .build(app)?;
    Ok(())
}

/* --------------------------------------------------------- protocol client ---- */

fn register_protocol_client() {
    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let Ok(exe) = std::env::current_exe() else { return };
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok((key, _)) = hkcu.create_subkey(r"Software\Classes\cloudy") {
            let _ = key.set_value("", &"URL:Cloudy Protocol".to_string());
            let _ = key.set_value("URL Protocol", &"".to_string());
            if let Ok((command, _)) = key.create_subkey(r"shell\open\command") {
                let _ = command.set_value("", &format!("\"{}\" \"%1\"", exe.display()));
            }
        }
    }
}

/* ---------------------------------------------------------------- commands ---- */

type CmdResult = Result<Value, String>;

fn db_err(error: rusqlite::Error) -> String {
    error.to_string()
}

#[tauri::command]
async fn window_minimize(app: AppHandle) -> CmdResult {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.minimize();
    }
    Ok(Value::Null)
}

#[tauri::command]
async fn window_toggle_maximize(app: AppHandle) -> Result<bool, String> {
    let Some(window) = app.get_webview_window("main") else { return Ok(false) };
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
    Ok(window.is_maximized().unwrap_or(false))
}

#[tauri::command]
async fn window_close(app: AppHandle) -> CmdResult {
    close_or_hide(&app);
    Ok(Value::Null)
}

#[tauri::command]
async fn window_quit(app: AppHandle) -> CmdResult {
    let state = app.state::<AppState>();
    state.quitting.store(true, Ordering::SeqCst);
    app.exit(0);
    Ok(Value::Null)
}

#[tauri::command]
async fn window_is_maximized(app: AppHandle) -> Result<bool, String> {
    Ok(app
        .get_webview_window("main")
        .and_then(|window| window.is_maximized().ok())
        .unwrap_or(false))
}

#[tauri::command]
async fn library_all(state: State<'_, AppState>, sort: Option<String>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_all(&conn, sort).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn library_search(state: State<'_, AppState>, query: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_search(&conn, &query).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn library_add(state: State<'_, AppState>, track: Value) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_add(&conn, &track).map_err(db_err)
}

#[tauri::command]
async fn library_remove(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_remove(&conn, &id).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn library_has(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    let conn = state.db.lock().unwrap();
    db::library_has(&conn, &id).map_err(db_err)
}

#[tauri::command]
async fn library_mark_played(state: State<'_, AppState>, id: String, seconds: Option<f64>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_mark_played(&conn, &id, seconds.unwrap_or(0.0)).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn library_recent(state: State<'_, AppState>, limit: Option<i64>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_recent(&conn, limit.unwrap_or(20)).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn library_most_played(state: State<'_, AppState>, limit: Option<i64>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::library_most_played(&conn, limit.unwrap_or(20)).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn favorites_ids(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_ids(&conn).map(|ids| json!(ids)).map_err(db_err)
}

#[tauri::command]
async fn favorites_all(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorites_all(&conn).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn favorites_has(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    let conn = state.db.lock().unwrap();
    db::favorite_has(&conn, &id).map_err(db_err)
}

#[tauri::command]
async fn favorites_add(state: State<'_, AppState>, track: Value) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_add(&conn, &track).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn favorites_remove(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_remove(&conn, &id).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn favorites_artists(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_artists(&conn).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn favorites_artist_ids(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_artist_ids(&conn).map(|ids| json!(ids)).map_err(db_err)
}

#[tauri::command]
async fn favorites_add_artist(state: State<'_, AppState>, artist: Value) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_add_artist(&conn, &artist).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn favorites_remove_artist(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_remove_artist(&conn, &id).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn favorites_albums(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_albums(&conn).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn favorites_album_ids(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_album_ids(&conn).map(|ids| json!(ids)).map_err(db_err)
}

#[tauri::command]
async fn favorites_add_album(state: State<'_, AppState>, album: Value) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_add_album(&conn, &album).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn favorites_remove_album(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::favorite_remove_album(&conn, &id).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn playlists_all(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlists_all(&conn).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn playlists_create(state: State<'_, AppState>, name: String, description: Option<String>, source: Option<String>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_create(&conn, &name, description.as_deref(), source.as_deref()).map_err(db_err)
}

#[tauri::command]
async fn playlists_rename(state: State<'_, AppState>, id: String, name: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_rename(&conn, &id, &name).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn playlists_remove(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_remove(&conn, &id).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn playlists_add_track(state: State<'_, AppState>, id: String, track: Value) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_add_track(&conn, &id, &track).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn playlists_remove_track(state: State<'_, AppState>, id: String, track_id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_remove_track(&conn, &id, &track_id).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn playlists_move_track(state: State<'_, AppState>, id: String, track_id: String, to_index: i64) -> CmdResult {
    let mut conn = state.db.lock().unwrap();
    db::playlist_move_track(&mut conn, &id, &track_id, to_index).map_err(db_err)?;
    Ok(Value::Null)
}

#[tauri::command]
async fn playlists_tracks(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_tracks(&conn, &id).map(Value::Array).map_err(db_err)
}

#[tauri::command]
async fn playlists_cover(state: State<'_, AppState>, id: String) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::playlist_cover(&conn, &id).map(|cover| json!(cover)).map_err(db_err)
}

#[tauri::command]
async fn settings_all(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::settings_all(&conn).map_err(db_err)
}

#[tauri::command]
async fn settings_set(app: AppHandle, state: State<'_, AppState>, key: String, value: Value) -> CmdResult {
    {
        let conn = state.db.lock().unwrap();
        db::settings_set(&conn, &key, &value).map_err(db_err)?;
    }
    if key == "windowTransparent" {
        let next = value.as_bool().unwrap_or(false);
        if next != state.transparent.load(Ordering::SeqCst) {
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(120));
                let handle_for_main = handle.clone();
                let _ = handle.run_on_main_thread(move || recreate_main(&handle_for_main));
            });
        }
    }
    Ok(json!(true))
}

#[tauri::command]
async fn queue_save(state: State<'_, AppState>, payload: Value) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::queue_save(&conn, &payload).map_err(db_err)?;
    Ok(json!(true))
}

#[tauri::command]
async fn queue_load(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::queue_load(&conn).map_err(db_err)
}

#[tauri::command]
async fn cache_track(app: AppHandle, state: State<'_, AppState>, video_id: String, stream_url: String) -> CmdResult {
    let origin = state.api_origin.lock().unwrap().clone().unwrap_or_else(|| API_FALLBACK.to_string());
    let Some(file) = state.cache.track(&video_id, &stream_url, &origin).await else { return Ok(Value::Null) };
    let name = file.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default();
    {
        let conn = state.db.lock().unwrap();
        let _ = db::library_set_cached(&conn, &video_id, Some(&file.to_string_lossy()));
    }
    let _ = app.emit("cache:stored", json!({ "videoId": video_id }));
    Ok(json!(media_url(&name)))
}

#[tauri::command]
async fn cache_path(state: State<'_, AppState>, video_id: String) -> CmdResult {
    match state.cache.existing(&video_id) {
        Some(file) => {
            let name = file.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default();
            Ok(json!(media_url(&name)))
        }
        None => Ok(Value::Null),
    }
}

#[tauri::command]
async fn cache_stats(state: State<'_, AppState>) -> CmdResult {
    Ok(state.cache.stats())
}

#[tauri::command]
async fn cache_clear(state: State<'_, AppState>) -> CmdResult {
    Ok(state.cache.clear())
}

#[tauri::command]
async fn cache_remove(state: State<'_, AppState>, video_id: String) -> Result<bool, String> {
    Ok(state.cache.remove(&video_id))
}

#[tauri::command]
async fn presence_update(state: State<'_, AppState>, payload: Value) -> CmdResult {
    let mut presence = state.presence.lock().await;
    Ok(presence.update(payload).await)
}

#[tauri::command]
async fn presence_clear(state: State<'_, AppState>) -> CmdResult {
    let mut presence = state.presence.lock().await;
    Ok(presence.clear().await)
}

#[tauri::command]
async fn presence_enabled(state: State<'_, AppState>, value: bool) -> CmdResult {
    let mut presence = state.presence.lock().await;
    Ok(presence.set_enabled(value))
}

#[tauri::command]
async fn presence_status(state: State<'_, AppState>) -> CmdResult {
    let presence = state.presence.lock().await;
    Ok(presence.status())
}

#[tauri::command]
async fn presence_config(state: State<'_, AppState>, client_id: String) -> CmdResult {
    let trimmed = client_id.trim().chars().take(64).collect::<String>();
    let file = state.user_data.join("discord.json");
    let _ = std::fs::write(&file, serde_json::to_string_pretty(&json!({ "clientId": trimmed })).unwrap_or_default());
    let mut presence = state.presence.lock().await;
    Ok(presence.set_client_id(&trimmed).await)
}

#[tauri::command]
async fn shell_open_external(url: String) -> CmdResult {
    open_external(&url);
    Ok(json!(true))
}

#[tauri::command]
async fn app_open_data_folder(state: State<'_, AppState>) -> CmdResult {
    open_path(&state.user_data);
    Ok(json!(true))
}

#[tauri::command]
async fn app_info(app: AppHandle, state: State<'_, AppState>) -> CmdResult {
    Ok(json!({
      "version": app.package_info().version.to_string(),
      "platform": platform_name(),
      "apiOrigin": state.api_origin.lock().unwrap().clone().unwrap_or_else(|| API_FALLBACK.to_string()),
      "userData": state.user_data.to_string_lossy(),
    }))
}

#[tauri::command]
async fn app_api_origin(state: State<'_, AppState>) -> CmdResult {
    // The service can take a moment to bind on a cold start; give it a short
    // window, then hand back the default so the client's own retries take over.
    for _ in 0..40 {
        if let Some(origin) = state.api_origin.lock().unwrap().clone() {
            return Ok(json!(origin));
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    Ok(json!(state.api_origin.lock().unwrap().clone().unwrap_or_else(|| API_FALLBACK.to_string())))
}

#[tauri::command]
async fn db_stats(state: State<'_, AppState>) -> CmdResult {
    let conn = state.db.lock().unwrap();
    db::stats(&conn).map_err(db_err)
}

#[tauri::command]
async fn media_thumbar(app: AppHandle, playing: bool) -> Result<bool, String> {
    // Taskbar buttons live on the window's thread, so the call is marshalled
    // there and the answer comes back over a channel.
    let (tx, rx) = std::sync::mpsc::channel();
    let handle = app.clone();
    let scheduled = app.run_on_main_thread(move || {
        let _ = tx.send(thumbar::apply(&handle, playing));
    });
    if scheduled.is_err() {
        return Ok(false);
    }
    Ok(rx.recv_timeout(Duration::from_millis(900)).unwrap_or(false))
}

#[tauri::command]
async fn mini_publish(app: AppHandle, state: State<'_, AppState>, value: Value) -> CmdResult {
    *state.mini_state.lock().unwrap() = Some(value.clone());
    if let Some(window) = app.get_webview_window("mini") {
        let _ = window.emit("mini:state", value);
    }
    Ok(json!(true))
}

#[tauri::command]
async fn mini_ready(state: State<'_, AppState>) -> CmdResult {
    Ok(state.mini_state.lock().unwrap().clone().unwrap_or(Value::Null))
}

#[tauri::command]
async fn mini_command(app: AppHandle, action: String) -> CmdResult {
    send_media(&app, &action);
    Ok(json!(true))
}

#[tauri::command]
async fn mini_restore(app: AppHandle) -> CmdResult {
    show_main(&app);
    Ok(json!(true))
}

#[tauri::command]
async fn update_state(state: State<'_, AppState>) -> CmdResult {
    let updater = state.updater.lock().await;
    Ok(updater::state(&updater))
}

#[tauri::command]
async fn update_check(app: AppHandle, state: State<'_, AppState>, quiet: Option<bool>) -> CmdResult {
    Ok(updater::check(app.clone(), state.updater.clone(), state.user_data.clone(), quiet.unwrap_or(false)).await)
}

#[tauri::command]
async fn update_install(app: AppHandle, state: State<'_, AppState>) -> CmdResult {
    let mut updater = state.updater.lock().await;
    Ok(updater::install(&app, &mut updater))
}

/* ------------------------------------------------------------------ setup ---- */

/// Stop the service and anything it started. Windows keeps grandchildren alive
/// when only the parent is killed, so the whole tree is ended by pid.
fn stop_backend(child: &mut std::process::Child) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/T", "/PID", &child.id().to_string()])
            .creation_flags(0x0800_0000)
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn start_backend(app: AppHandle) {
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let user_data = state.user_data.clone();
        // Ask Tauri where the bundle put its resources instead of guessing.
        let resource_dir = app
            .path()
            .resource_dir()
            .unwrap_or_else(|_| state.resource_dir.clone());
        if let Some((child, origin)) = backend::ensure(&user_data, &resource_dir) {
            *state.api_origin.lock().unwrap() = Some(origin);
            if let Some(child) = child {
                *state.backend.lock().unwrap() = Some(child);
            }
        }
    });
}

fn watch_windows(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_maximized = false;
        let mut last_minimized = false;
        loop {
            std::thread::sleep(Duration::from_millis(300));
            let state = app.state::<AppState>();
            if state.quitting.load(Ordering::SeqCst) {
                break;
            }
            let Some(window) = app.get_webview_window("main") else { continue };
            let visible = window.is_visible().unwrap_or(false);
            let minimized = window.is_minimized().unwrap_or(false);
            let maximized = window.is_maximized().unwrap_or(false);

            if maximized != last_maximized {
                last_maximized = maximized;
                let _ = window.emit("window:state", json!({ "maximized": maximized }));
            }
            if minimized != last_minimized {
                last_minimized = minimized;
                if minimized {
                    show_mini(&app);
                } else {
                    hide_mini(&app);
                }
            }
            if visible && !minimized {
                hide_mini(&app);
            }
        }
    });
}

fn initial_deep_link() -> Option<String> {
    std::env::args().find(|arg| arg.starts_with("cloudy://"))
}

fn main() {
    let user_data = user_data_dir();
    let _ = std::fs::create_dir_all(&user_data);
    let cache = Cache::new(user_data.join("audio-cache"));

    let connection = db::open(&user_data).unwrap_or_else(|_| {
        // A library that cannot be opened must not stop the app: this session
        // runs on an empty in-memory database instead of losing the window.
        rusqlite::Connection::open_in_memory().expect("in-memory database")
    });
    let transparent = {
        let stored = db::settings_get(&connection, "windowTransparent").ok().flatten();
        stored.and_then(|value| value.as_bool()).unwrap_or(false)
    };

    // Bundled with the release; read once so the shell does not depend on it.
    let resource_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.join("resources")))
        .unwrap_or_else(|| PathBuf::from("."));

    let state = AppState {
        user_data,
        resource_dir,
        db: Mutex::new(connection),
        cache,
        api_origin: Arc::new(Mutex::new(None)),
        mini_state: Mutex::new(None),
        quitting: AtomicBool::new(false),
        transparent: AtomicBool::new(transparent),
        presence: Arc::new(tokio::sync::Mutex::new(Presence::default())),
        updater: Arc::new(tokio::sync::Mutex::new(Updater::default())),
        backend: Mutex::new(None),
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            show_main(app);
            if let Some(link) = argv.iter().find(|arg| arg.starts_with("cloudy://")) {
                handle_deep_link(app, link);
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(state)
        .register_uri_scheme_protocol("cloudy-media", |context, request| {
            let path = request.uri().path().trim_start_matches('/').to_string();
            let state = context.app_handle().state::<AppState>();
            let file = state.cache.dir().join(&path);
            match std::fs::read(&file) {
                Ok(bytes) => tauri::http::Response::builder()
                    .status(200)
                    .header("content-type", "audio/mp4")
                    .header("access-control-allow-origin", "*")
                    .body(std::borrow::Cow::Owned(bytes))
                    .unwrap(),
                Err(_) => tauri::http::Response::builder()
                    .status(404)
                    .header("access-control-allow-origin", "*")
                    .body(std::borrow::Cow::Owned(Vec::new()))
                    .unwrap(),
            }
        })
        .invoke_handler(tauri::generate_handler![
            window_minimize,
            window_toggle_maximize,
            window_close,
            window_quit,
            window_is_maximized,
            library_all,
            library_search,
            library_add,
            library_remove,
            library_has,
            library_mark_played,
            library_recent,
            library_most_played,
            favorites_ids,
            favorites_all,
            favorites_has,
            favorites_add,
            favorites_remove,
            favorites_artists,
            favorites_artist_ids,
            favorites_add_artist,
            favorites_remove_artist,
            favorites_albums,
            favorites_album_ids,
            favorites_add_album,
            favorites_remove_album,
            playlists_all,
            playlists_create,
            playlists_rename,
            playlists_remove,
            playlists_add_track,
            playlists_remove_track,
            playlists_move_track,
            playlists_tracks,
            playlists_cover,
            settings_all,
            settings_set,
            queue_save,
            queue_load,
            cache_track,
            cache_path,
            cache_stats,
            cache_clear,
            cache_remove,
            presence_update,
            presence_clear,
            presence_enabled,
            presence_status,
            presence_config,
            shell_open_external,
            app_open_data_folder,
            app_info,
            app_api_origin,
            db_stats,
            media_thumbar,
            mini_publish,
            mini_ready,
            mini_command,
            mini_restore,
            update_state,
            update_check,
            update_install
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            register_protocol_client();

            let state = app.state::<AppState>();
            let transparent = state.transparent.load(Ordering::SeqCst);
            let window = build_main(&handle, None, None, transparent)?;

            let handle_for_close = handle.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    let state = handle_for_close.state::<AppState>();
                    if !state.quitting.load(Ordering::SeqCst) && !settings_bool(&state, "quitOnClose", false) {
                        api.prevent_close();
                        if let Some(window) = handle_for_close.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                }
            });

            let _ = build_tray(&handle);
            // The transport buttons exist from the first paint, not only after
            // the renderer reports a play state.
            thumbar::apply(&handle, false);
            start_backend(handle.clone());
            watch_windows(handle.clone());

            {
                use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
                let bindings = [
                    ("MediaPlayPause", "playpause"),
                    ("MediaTrackNext", "next"),
                    ("MediaTrackPrevious", "previous"),
                    ("MediaStop", "stop"),
                ];
                for (accelerator, action) in bindings {
                    let Ok(shortcut) = accelerator.parse::<Shortcut>() else { continue };
                    let handle_for_shortcut = handle.clone();
                    let action = action.to_string();
                    let _ = handle.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, event| {
                        if event.state() == ShortcutState::Pressed {
                            send_media(&handle_for_shortcut, &action);
                        }
                    });
                }
            }

            if let Some(link) = initial_deep_link() {
                let handle_for_link = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(1200));
                    handle_deep_link(&handle_for_link, &link);
                });
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Cloudy could not start");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            let state = app.state::<AppState>();
            state.quitting.store(true, Ordering::SeqCst);
            let backend = state.backend.lock().unwrap().take();
            if let Some(mut child) = backend {
                stop_backend(&mut child);
            }
        }
    });
}
