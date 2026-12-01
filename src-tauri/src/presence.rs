// Discord Rich Presence over Discord's local IPC socket, ported from the
// Electron build: the same handshake, the same activity shape, the same
// reconnect behaviour. Failures are never fatal — without a Discord client the
// player simply has no presence.

use serde_json::{json, Value};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const DEFAULT_CLIENT_ID: &str = "345229890980937739";

trait Pipe: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send {}
impl<T: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send> Pipe for T {}

pub struct Presence {
    socket: Option<Box<dyn Pipe>>,
    incoming: Vec<u8>,
    ready: bool,
    enabled: bool,
    last_key: String,
    current: Option<Value>,
    last_error: String,
    rejected: bool,
    next_attempt_at: i64,
    configured_id: String,
}

impl Default for Presence {
    fn default() -> Self {
        Self {
            socket: None,
            incoming: Vec::new(),
            ready: false,
            enabled: true,
            last_key: String::new(),
            current: None,
            last_error: String::new(),
            rejected: false,
            next_attempt_at: 0,
            configured_id: String::new(),
        }
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn clip(value: Option<&str>, fallback: &str) -> String {
    let text = value.map(str::trim).filter(|text| !text.is_empty()).unwrap_or(fallback);
    text.chars().take(128).collect()
}

fn encode(op: u32, payload: &Value) -> Vec<u8> {
    let body = payload.to_string().into_bytes();
    let mut frame = Vec::with_capacity(8 + body.len());
    frame.extend_from_slice(&op.to_le_bytes());
    frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
    frame.extend_from_slice(&body);
    frame
}

fn client_id(configured: &str) -> String {
    let from_env = std::env::var("CLOUDY_DISCORD_CLIENT_ID").unwrap_or_default();
    let id = if !configured.is_empty() { configured } else { from_env.as_str() };
    if id.trim().is_empty() {
        DEFAULT_CLIENT_ID.to_string()
    } else {
        id.trim().to_string()
    }
}

fn pipe_paths() -> Vec<String> {
    if let Ok(explicit) = std::env::var("CLOUDY_DISCORD_IPC") {
        if !explicit.trim().is_empty() {
            return vec![explicit.trim().to_string()];
        }
    }
    #[cfg(windows)]
    {
        (0..10).map(|index| format!(r"\\.\pipe\discord-ipc-{index}")).collect()
    }
    #[cfg(not(windows))]
    {
        let mut dirs: Vec<String> = Vec::new();
        for key in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
            if let Ok(value) = std::env::var(key) {
                if !value.is_empty() {
                    dirs.push(value);
                }
            }
        }
        if let Ok(runtime) = std::env::var("XDG_RUNTIME_DIR") {
            if !runtime.is_empty() {
                dirs.push(format!("{runtime}/app/com.discordapp.Discord"));
                dirs.push(format!("{runtime}/snap.discord"));
            }
        }
        dirs.push("/tmp".into());
        let mut paths = Vec::new();
        for dir in dirs {
            for index in 0..10 {
                paths.push(format!("{dir}/discord-ipc-{index}"));
            }
        }
        paths
    }
}

async fn connect_pipe(path: &str) -> Option<Box<dyn Pipe>> {
    #[cfg(windows)]
    {
        use tokio::net::windows::named_pipe::ClientOptions;
        ClientOptions::new().open(path).ok().map(|pipe| Box::new(pipe) as Box<dyn Pipe>)
    }
    #[cfg(not(windows))]
    {
        tokio::net::UnixStream::connect(path)
            .await
            .ok()
            .map(|stream| Box::new(stream) as Box<dyn Pipe>)
    }
}

fn handle_message(presence: &mut Presence, message: &Value) {
    match message.get("evt").and_then(Value::as_str) {
        Some("READY") => {
            presence.ready = true;
            presence.rejected = false;
            presence.last_error.clear();
        }
        Some("ERROR") => {
            presence.ready = false;
            presence.rejected = true;
            let detail = message
                .get("data")
                .and_then(|data| data.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("discord error");
            presence.last_error = detail.to_string();
        }
        _ => {
            if let (Some(code), Some(text)) = (
                message.get("code").and_then(Value::as_i64),
                message.get("message").and_then(Value::as_str),
            ) {
                presence.ready = false;
                presence.rejected = true;
                presence.last_error = format!("{text} ({code})");
            }
        }
    }
}

impl Presence {
    fn disconnect(&mut self) {
        self.ready = false;
        self.socket = None;
        self.incoming.clear();
        if self.last_error.is_empty() {
            self.last_error = "discord-disconnected".into();
        }
    }

    fn drain(&mut self, chunk: &[u8]) {
        self.incoming.extend_from_slice(chunk);
        loop {
            if self.incoming.len() < 8 {
                return;
            }
            let length = u32::from_le_bytes([self.incoming[4], self.incoming[5], self.incoming[6], self.incoming[7]]) as usize;
            if self.incoming.len() < 8 + length {
                return;
            }
            let body: Vec<u8> = self.incoming[8..8 + length].to_vec();
            self.incoming.drain(..8 + length);
            if let Ok(message) = serde_json::from_slice::<Value>(&body) {
                handle_message(self, &message);
            }
        }
    }

    async fn read_for(&mut self, millis: u64) {
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_millis(millis);
        loop {
            if self.ready || self.rejected || tokio::time::Instant::now() >= deadline {
                return;
            }
            let Some(socket) = self.socket.as_mut() else { return };
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            let mut buf = [0u8; 4096];
            match tokio::time::timeout(remaining.min(std::time::Duration::from_millis(250)), socket.read(&mut buf)).await {
                Ok(Ok(0)) => {
                    self.disconnect();
                    return;
                }
                Ok(Ok(read)) => {
                    let chunk = buf[..read].to_vec();
                    self.drain(&chunk);
                }
                Ok(Err(_)) => {
                    self.disconnect();
                    return;
                }
                Err(_) => {
                    // Nothing arrived in this slice; keep waiting until the deadline.
                }
            }
        }
    }

    async fn connect(&mut self) -> bool {
        if self.ready && self.socket.is_some() {
            return true;
        }
        let id = client_id(&self.configured_id);
        if id.is_empty() {
            self.last_error = "not-configured".into();
            return false;
        }
        if now_ms() < self.next_attempt_at {
            return false;
        }
        self.rejected = false;
        for path in pipe_paths() {
            if let Some(mut socket) = connect_pipe(&path).await {
                let frame = encode(OP_HANDSHAKE, &json!({ "v": 1, "client_id": id }));
                if socket.write_all(&frame).await.is_err() {
                    continue;
                }
                let _ = socket.flush().await;
                self.socket = Some(socket);
                self.incoming.clear();
                self.read_for(2000).await;
                if self.ready {
                    self.last_error.clear();
                    self.next_attempt_at = 0;
                    return true;
                }
                self.disconnect();
                if self.rejected {
                    break;
                }
            }
        }
        if !self.rejected {
            self.last_error = "discord-not-running".into();
        }
        self.next_attempt_at = now_ms() + 30_000;
        false
    }

    fn activity(payload: &Value) -> Value {
        let now = now_ms();
        let duration = payload.get("duration").and_then(Value::as_f64).unwrap_or(0.0).max(0.0).round() as i64;
        let position = payload.get("position").and_then(Value::as_f64).unwrap_or(0.0).max(0.0);
        let position = position.min(duration.max(0) as f64).round() as i64;
        let playing = payload.get("playing").and_then(Value::as_bool).unwrap_or(false);

        let thumbnail = payload.get("thumbnail").and_then(Value::as_str).unwrap_or("");
        let art = if thumbnail.starts_with("https://") { thumbnail } else { "cloudy" };

        let mut activity = json!({
          "type": 2,
          "name": "Cloudy",
          "details": clip(payload.get("title").and_then(Value::as_str), "Unknown track"),
          "state": clip(payload.get("artist").and_then(Value::as_str), "Cloudy"),
          "assets": {
            "large_image": art,
            "large_text": clip(payload.get("album").and_then(Value::as_str), "Cloudy"),
          },
          "instance": false,
        });
        if playing && duration > 0 {
            activity["timestamps"] = json!({
              "start": now - position * 1000,
              "end": now + (duration - position).max(0) * 1000,
            });
        }
        activity
    }

    async fn send(&mut self, command: &str, args: Value) -> bool {
        let Some(socket) = self.socket.as_mut() else { return false };
        let frame = encode(OP_FRAME, &json!({ "cmd": command, "nonce": uuid_like(), "args": args }));
        socket.write_all(&frame).await.is_ok()
    }

    pub async fn update(&mut self, payload: Value) -> Value {
        if !self.enabled {
            return json!({ "ok": false, "reason": "disabled" });
        }
        self.current = Some(payload.clone());
        let position = payload.get("position").and_then(Value::as_f64).unwrap_or(0.0);
        let key = format!(
            "{}|{}|{}|{}",
            payload.get("title").and_then(Value::as_str).unwrap_or(""),
            payload.get("artist").and_then(Value::as_str).unwrap_or(""),
            payload.get("playing").and_then(Value::as_bool).unwrap_or(false) as i32,
            (position / 15.0).floor() as i64
        );
        if key == self.last_key {
            return json!({ "ok": true, "throttled": true });
        }
        if !self.connect().await {
            let reason = if self.last_error.is_empty() { "no-client".to_string() } else { self.last_error.clone() };
            return json!({ "ok": false, "reason": reason });
        }
        if !self.ready {
            return json!({ "ok": false, "reason": "handshake-failed" });
        }
        if self.last_key == key {
            return json!({ "ok": true, "throttled": true });
        }
        let pid = std::process::id();
        let activity = Self::activity(&payload);
        if !self.send("SET_ACTIVITY", json!({ "pid": pid, "activity": activity })).await {
            return json!({ "ok": false, "reason": "disconnected" });
        }
        self.last_key = key;
        json!({ "ok": true })
    }

    pub async fn clear(&mut self) -> Value {
        self.current = None;
        self.last_key.clear();
        if self.ready {
            let pid = std::process::id();
            let _ = self.send("SET_ACTIVITY", json!({ "pid": pid, "activity": Value::Null })).await;
        }
        json!({ "ok": true })
    }

    pub fn set_enabled(&mut self, enabled: bool) -> Value {
        self.enabled = enabled;
        json!({ "ok": true, "enabled": enabled })
    }

    pub fn status(&self) -> Value {
        let id = client_id(&self.configured_id);
        json!({
          "configured": !id.is_empty(),
          "connected": self.ready,
          "enabled": self.enabled,
          "reason": if self.ready { "ok".to_string() } else if !self.last_error.is_empty() { self.last_error.clone() } else if !id.is_empty() { "idle".to_string() } else { "not-configured".to_string() },
          "clientId": id,
        })
    }

    pub async fn set_client_id(&mut self, value: &str) -> Value {
        self.configured_id = value.trim().chars().take(64).collect();
        self.socket = None;
        self.ready = false;
        self.rejected = false;
        self.last_error.clear();
        self.last_key.clear();
        self.next_attempt_at = 0;
        if let Some(current) = self.current.clone() {
            if self.enabled {
                self.last_key.clear();
                let _ = self.update(current).await;
            }
        }
        self.status()
    }
}

fn uuid_like() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
    format!("{:08x}{:08x}{:08x}", now_ms() as u32, std::process::id(), nanos)
}
