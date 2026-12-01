// Offline audio cache: pulled from the Cloudy service into the app's data
// folder so a track that has been played once keeps working offline.

use futures_util::StreamExt;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::io::AsyncWriteExt;

#[derive(Clone)]
pub struct Cache {
    dir: Arc<PathBuf>,
    inflight: Arc<Mutex<HashMap<String, ()>>>,
}

impl Cache {
    pub fn new(dir: PathBuf) -> Self {
        let _ = std::fs::create_dir_all(&dir);
        Self { dir: Arc::new(dir), inflight: Arc::new(Mutex::new(HashMap::new())) }
    }

    pub fn dir(&self) -> &Path {
        self.dir.as_path()
    }

    fn file_for(&self, video_id: &str) -> PathBuf {
        self.dir.join(format!("{video_id}.m4a"))
    }

    pub fn existing(&self, video_id: &str) -> Option<PathBuf> {
        let file = self.file_for(video_id);
        if file.exists() {
            Some(file)
        } else {
            None
        }
    }

    /// Download one track into the cache. Returns the finished file, or None
    /// when the service refused or the transfer failed.
    pub async fn track(&self, video_id: &str, stream_url: &str, api_origin: &str) -> Option<PathBuf> {
        if let Some(file) = self.existing(video_id) {
            return Some(file);
        }
        {
            let mut inflight = self.inflight.lock().unwrap();
            if inflight.contains_key(video_id) {
                return None;
            }
            inflight.insert(video_id.to_string(), ());
        }

        let target = self.file_for(video_id);
        let partial = target.with_extension("m4a.part");
        let url = if stream_url.starts_with("http") {
            stream_url.to_string()
        } else {
            format!("{api_origin}{stream_url}")
        };

        let result = async {
            let response = reqwest::Client::new().get(&url).send().await.ok()?;
            if !response.status().is_success() {
                return None;
            }
            let mut file = tokio::fs::File::create(&partial).await.ok()?;
            let mut stream = response.bytes_stream();
            while let Some(chunk) = stream.next().await {
                let bytes = chunk.ok()?;
                file.write_all(&bytes).await.ok()?;
            }
            file.flush().await.ok()?;
            drop(file);
            tokio::fs::rename(&partial, &target).await.ok()?;
            Some(target.clone())
        }
        .await;

        self.inflight.lock().unwrap().remove(video_id);
        if result.is_none() {
            let _ = tokio::fs::remove_file(&partial).await;
        }
        result
    }

    pub fn stats(&self) -> Value {
        let mut files = 0i64;
        let mut bytes = 0i64;
        if let Ok(entries) = std::fs::read_dir(self.dir()) {
            for entry in entries.flatten() {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        bytes += meta.len() as i64;
                        if entry.path().extension().map(|ext| ext == "m4a").unwrap_or(false) {
                            files += 1;
                        }
                    }
                }
            }
        }
        json!({ "files": files, "bytes": bytes, "directory": self.dir().to_string_lossy() })
    }

    pub fn clear(&self) -> Value {
        let _ = std::fs::remove_dir_all(self.dir());
        let _ = std::fs::create_dir_all(self.dir());
        self.stats()
    }

    pub fn remove(&self, video_id: &str) -> bool {
        let _ = std::fs::remove_file(self.file_for(video_id));
        true
    }
}
