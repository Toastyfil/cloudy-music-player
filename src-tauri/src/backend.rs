// The bundled catalog service. It is a Node program, so the shell starts it the
// way the Electron build did: on the usual port when it is free, otherwise on
// one the OS picks, and then tells the renderer where it ended up.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

fn http_ok(origin: &str) -> bool {
    let Some(rest) = origin.strip_prefix("http://") else { return false };
    let Some((host, port)) = rest.rsplit_once(':') else { return false };
    let Ok(port) = port.parse::<u16>() else { return false };
    let Ok(mut addrs) = (host, port).to_socket_addrs() else { return false };
    let Some(addr) = addrs.next() else { return false };
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(900)));
    let request = format!("GET /health HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut body = String::new();
    let _ = stream.take(4096).read_to_string(&mut body);
    body.contains("\"ok\":true")
}

fn resource_server(resource_dir: &Path) -> Option<PathBuf> {
    // The bundler places resources beside the executable on Windows and under
    // `Resources/` inside the macOS bundle, so both layouts are checked.
    let mut candidates = vec![resource_dir.join("server").join("index.js")];
    candidates.push(resource_dir.join("resources").join("server").join("index.js"));
    candidates.push(resource_dir.join("..").join("server").join("index.js"));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("server").join("index.js"));
        }
    }
    candidates.into_iter().find(|path| path.exists())
}

fn dev_server() -> Option<PathBuf> {
    // Only meaningful while developing; a release build must find the bundled
    // copy, never the one on the machine that compiled it.
    if !cfg!(debug_assertions) {
        return None;
    }
    let here = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let candidate = here.parent()?.join("server").join("index.js");
    if candidate.exists() {
        Some(candidate)
    } else {
        None
    }
}

fn node_binary(resource_dir: &Path) -> PathBuf {
    if let Ok(explicit) = std::env::var("CLOUDY_NODE") {
        if !explicit.trim().is_empty() {
            return PathBuf::from(explicit);
        }
    }
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    for candidate in [
        resource_dir.join("node").join(name),
        resource_dir.join("bin").join(name),
        resource_dir.join("resources").join("bin").join(name),
        resource_dir.join(name),
    ] {
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(name)
}

fn spawn(entry: &Path, port: u16, user_data: &Path, resource_dir: &Path) -> Option<(Child, String)> {
    let log_path = user_data.join("backend.log");
    let mut log = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .ok();
    let note = format!(
        "[cloudy] spawning backend: {} (port {})\n",
        entry.display(),
        if port == 0 { "auto".to_string() } else { port.to_string() }
    );
    if let Some(file) = log.as_mut() {
        let _ = file.write_all(note.as_bytes());
    }

    let mut command = Command::new(node_binary(resource_dir));
    command
        // YouTube answers the catalog with headers larger than undici's 16 KB
        // default, and the Node that ships with the app rejects them as
        // `UND_ERR_HEADERS_OVERFLOW` — which reads as "catalog unreachable" and
        // makes every search look empty on a fresh install.
        .arg("--max-http-header-size=131072")
        .arg(entry)
        .current_dir(entry.parent().unwrap_or(Path::new(".")))
        .env("PORT", port.to_string())
        .env("CLOUDY_API_PORT", port.to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags_hidden();

    let mut child = command.spawn().ok()?;
    let (tx, rx) = std::sync::mpsc::channel::<String>();

    for stream in [child.stdout.take().map(|s| Box::new(s) as Box<dyn Read + Send>), child.stderr.take().map(|s| Box::new(s) as Box<dyn Read + Send>)]
        .into_iter()
        .flatten()
    {
        let tx = tx.clone();
        let mut log = log_path.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stream);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(&mut log) {
                    let _ = writeln!(file, "{line}");
                }
                let _ = tx.send(line);
            }
        });
    }

    let origin = rx
        .recv_timeout(Duration::from_millis(12_000))
        .ok()
        .and_then(|line| parse_origin(&line));
    match origin {
        Some(origin) => Some((child, origin)),
        None => {
            let _ = child.kill();
            None
        }
    }
}

fn parse_origin(line: &str) -> Option<String> {
    let index = line.find("listening on http://")?;
    let tail = &line[index + "listening on ".len()..];
    let url = tail.split_whitespace().next()?;
    let port = url.rsplit_once(':')?.1.trim_end_matches('/');
    port.parse::<u16>().ok().map(|port| format!("http://127.0.0.1:{port}"))
}

/// Returns the origin the service answers on, starting it when nothing is there.
pub fn ensure(user_data: &Path, resource_dir: &Path) -> Option<(Option<Child>, String)> {
    let default = "http://127.0.0.1:3456";
    if http_ok(default) {
        return Some((None, default.to_string()));
    }
    let entry = resource_server(resource_dir).or_else(dev_server)?;

    if let Some((child, origin)) = spawn(&entry, 3456, user_data, resource_dir) {
        return Some((Some(child), origin));
    }
    spawn(&entry, 0, user_data, resource_dir).map(|(child, origin)| (Some(child), origin))
}

trait Hidden {
    fn creation_flags_hidden(&mut self) -> &mut Self;
}

impl Hidden for Command {
    fn creation_flags_hidden(&mut self) -> &mut Self {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            self.creation_flags(0x0800_0000);
        }
        self
    }
}
