// Local library store, ported line for line from the Electron main process.
// The schema and the file name are unchanged, so an existing Cloudy install
// opens the library it already had.

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde_json::{json, Map, Value};
use std::path::Path;

const SCHEMA: &str = r#"
    CREATE TABLE IF NOT EXISTS tracks (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      artists TEXT NOT NULL DEFAULT '[]',
      album_id TEXT,
      album_name TEXT,
      duration INTEGER NOT NULL DEFAULT 0,
      thumbnail TEXT,
      year INTEGER,
      explicit INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'youtube-music',
      added_at INTEGER NOT NULL,
      play_count INTEGER NOT NULL DEFAULT 0,
      last_played_at INTEGER,
      cached_path TEXT
    );

    CREATE TABLE IF NOT EXISTS favorites (
      track_id TEXT PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE,
      added_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorite_artists (
      artist_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      thumbnail TEXT,
      added_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorite_albums (
      album_id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      artist TEXT NOT NULL DEFAULT '',
      thumbnail TEXT,
      year INTEGER,
      added_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      cover TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      source TEXT
    );

    CREATE TABLE IF NOT EXISTS playlist_tracks (
      playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
      track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (playlist_id, track_id)
    );

    CREATE TABLE IF NOT EXISTS plays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      track_id TEXT NOT NULL,
      played_at INTEGER NOT NULL,
      seconds INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS queue_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tracks_added ON tracks(added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_favorites_added ON favorites(added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_fav_artists_added ON favorite_artists(added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_fav_albums_added ON favorite_albums(added_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tracks_played ON tracks(last_played_at DESC);
    CREATE INDEX IF NOT EXISTS idx_plays_at ON plays(played_at DESC);
    CREATE INDEX IF NOT EXISTS idx_playlist_pos ON playlist_tracks(playlist_id, position);
"#;

pub fn open(dir: &Path) -> rusqlite::Result<Connection> {
    let file = dir.join("cloudy-library.db");
    let conn = Connection::open(file)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.execute_batch(SCHEMA)?;
    // Libraries created before multi-source search have no `source` column.
    let _ = conn.execute_batch("ALTER TABLE tracks ADD COLUMN source TEXT NOT NULL DEFAULT 'youtube-music'");
    Ok(conn)
}

/* ------------------------------------------------------------- helpers ---- */

fn text(row: &Row, name: &str) -> rusqlite::Result<String> {
    row.get::<_, String>(name)
}

fn opt_text(row: &Row, name: &str) -> rusqlite::Result<Option<String>> {
    row.get::<_, Option<String>>(name)
}

fn num(row: &Row, name: &str) -> rusqlite::Result<i64> {
    Ok(row.get::<_, Option<i64>>(name)?.unwrap_or(0))
}

fn opt_num(row: &Row, name: &str) -> rusqlite::Result<Option<i64>> {
    row.get::<_, Option<i64>>(name)
}

fn safe_parse(raw: &str) -> Value {
    serde_json::from_str(raw).unwrap_or(Value::Null)
}

fn duration_text(seconds: i64) -> String {
    format!("{}:{:02}", seconds / 60, seconds % 60)
}

fn to_library_track(row: &Row) -> rusqlite::Result<Value> {
    let artists = safe_parse(&opt_text(row, "artists")?.unwrap_or_else(|| "[]".into()));
    let album_name = opt_text(row, "album_name")?;
    let album = match album_name {
        Some(name) => json!({ "id": opt_text(row, "album_id")?, "name": name }),
        None => Value::Null,
    };
    let duration = num(row, "duration")?;
    Ok(json!({
      "id": text(row, "id")?,
      "videoId": text(row, "video_id")?,
      "title": text(row, "title")?,
      "artist": text(row, "artist")?,
      "artists": if artists.is_null() { json!([]) } else { artists },
      "album": album,
      "duration": duration,
      "durationText": duration_text(duration),
      "thumbnail": opt_text(row, "thumbnail")?,
      "year": opt_num(row, "year")?,
      "explicit": num(row, "explicit")? != 0,
      "source": opt_text(row, "source")?.unwrap_or_else(|| "youtube-music".into()),
      "addedAt": num(row, "added_at")?,
      "playCount": num(row, "play_count")?,
      "lastPlayedAt": opt_num(row, "last_played_at")?,
      "cachedPath": opt_text(row, "cached_path")?,
    }))
}

fn string_list(conn: &Connection, sql: &str, column: &str, arg: Option<&str>) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(sql)?;
    let map = |row: &Row| row.get::<_, String>(column);
    let rows = match arg {
        Some(value) => stmt.query_map(params![value], map)?.collect::<Result<Vec<_>, _>>()?,
        None => stmt.query_map([], map)?.collect::<Result<Vec<_>, _>>()?,
    };
    Ok(rows)
}

fn tracks_from(conn: &Connection, sql: &str, arg: Option<String>) -> rusqlite::Result<Vec<Value>> {
    let mut stmt = conn.prepare(sql)?;
    let map = |row: &Row| to_library_track(row);
    let rows = match arg {
        Some(value) => stmt.query_map(params![value], map)?.collect::<Result<Vec<_>, _>>()?,
        None => stmt.query_map([], map)?.collect::<Result<Vec<_>, _>>()?,
    };
    Ok(rows)
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn str_field(value: &Value, key: &str) -> String {
    value.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn opt_str_field(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_string)
}

/* ------------------------------------------------------------- library ---- */

pub fn library_all(conn: &Connection, sort: Option<String>) -> rusqlite::Result<Vec<Value>> {
    let order = match sort.as_deref() {
        Some("title") => "title COLLATE NOCASE ASC",
        Some("artist") => "artist COLLATE NOCASE ASC, title COLLATE NOCASE ASC",
        Some("length") => "duration DESC",
        _ => "added_at DESC",
    };
    tracks_from(conn, &format!("SELECT * FROM tracks ORDER BY {order}"), None)
}

pub fn library_search(conn: &Connection, query: &str) -> rusqlite::Result<Vec<Value>> {
    let needle = format!("%{}%", query.trim().to_lowercase());
    tracks_from(
        conn,
        "SELECT * FROM tracks
         WHERE lower(title) LIKE ?1 OR lower(artist) LIKE ?1 OR lower(COALESCE(album_name,'')) LIKE ?1
         ORDER BY added_at DESC LIMIT 100",
        Some(needle),
    )
}

pub fn library_add(conn: &Connection, track: &Value) -> rusqlite::Result<Value> {
    let id = str_field(track, "id");
    let video_id = track
        .get("videoId")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| id.clone());
    let artists = track.get("artists").cloned().unwrap_or_else(|| json!([]));
    let album_id = track.get("album").and_then(|a| a.get("id")).and_then(Value::as_str).map(str::to_string);
    let album_name = track.get("album").and_then(|a| a.get("name")).and_then(Value::as_str).map(str::to_string);
    let duration = track.get("duration").and_then(Value::as_f64).unwrap_or(0.0).round() as i64;
    let explicit = track.get("explicit").and_then(Value::as_bool).unwrap_or(false) as i64;
    let year = track.get("year").and_then(Value::as_i64);
    let source = track.get("source").and_then(Value::as_str).unwrap_or("youtube-music");

    conn.execute(
        "INSERT INTO tracks (id, video_id, title, artist, artists, album_id, album_name, duration, thumbnail, year, explicit, source, added_at, play_count, last_played_at, cached_path)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0, NULL, NULL)
         ON CONFLICT(id) DO UPDATE SET
           title = excluded.title,
           artist = excluded.artist,
           artists = excluded.artists,
           album_id = excluded.album_id,
           album_name = excluded.album_name,
           duration = excluded.duration,
           source = excluded.source,
           thumbnail = COALESCE(excluded.thumbnail, tracks.thumbnail)",
        params![
            id,
            video_id,
            str_field(track, "title"),
            str_field(track, "artist"),
            artists.to_string(),
            album_id,
            album_name,
            duration,
            opt_str_field(track, "thumbnail"),
            year,
            explicit,
            source,
            now_ms(),
        ],
    )?;
    conn.query_row("SELECT * FROM tracks WHERE id = ?1", params![id], |row| to_library_track(row))
}

pub fn library_remove(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM tracks WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn library_has(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    let found: Option<i64> = conn
        .query_row("SELECT 1 FROM tracks WHERE id = ?1", params![id], |row| row.get(0))
        .optional()?;
    Ok(found.is_some())
}

pub fn library_mark_played(conn: &Connection, id: &str, seconds: f64) -> rusqlite::Result<()> {
    let now = now_ms();
    conn.execute(
        "UPDATE tracks SET play_count = play_count + 1, last_played_at = ?1 WHERE id = ?2",
        params![now, id],
    )?;
    conn.execute(
        "INSERT INTO plays (track_id, played_at, seconds) VALUES (?1, ?2, ?3)",
        params![id, now, seconds.round() as i64],
    )?;
    Ok(())
}

pub fn library_set_cached(conn: &Connection, id: &str, path: Option<&str>) -> rusqlite::Result<()> {
    conn.execute("UPDATE tracks SET cached_path = ?1 WHERE id = ?2", params![path, id])?;
    Ok(())
}

pub fn library_recent(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<Value>> {
    tracks_from(
        conn,
        "SELECT * FROM tracks WHERE last_played_at IS NOT NULL ORDER BY last_played_at DESC LIMIT ?1",
        Some(limit.to_string()),
    )
}

pub fn library_most_played(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<Value>> {
    tracks_from(
        conn,
        "SELECT * FROM tracks WHERE play_count > 0 ORDER BY play_count DESC, last_played_at DESC LIMIT ?1",
        Some(limit.to_string()),
    )
}

/* ----------------------------------------------------------- favorites ---- */

pub fn favorite_ids(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    string_list(conn, "SELECT track_id FROM favorites ORDER BY added_at DESC", "track_id", None)
}

pub fn favorites_all(conn: &Connection) -> rusqlite::Result<Vec<Value>> {
    tracks_from(
        conn,
        "SELECT t.* FROM favorites f JOIN tracks t ON t.id = f.track_id ORDER BY f.added_at DESC",
        None,
    )
}

pub fn favorite_has(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    let found: Option<i64> = conn
        .query_row("SELECT 1 FROM favorites WHERE track_id = ?1", params![id], |row| row.get(0))
        .optional()?;
    Ok(found.is_some())
}

pub fn favorite_add(conn: &Connection, track: &Value) -> rusqlite::Result<()> {
    library_add(conn, track)?;
    conn.execute(
        "INSERT INTO favorites (track_id, added_at) VALUES (?1, ?2) ON CONFLICT(track_id) DO NOTHING",
        params![str_field(track, "id"), now_ms()],
    )?;
    Ok(())
}

pub fn favorite_remove(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM favorites WHERE track_id = ?1", params![id])?;
    Ok(())
}

pub fn favorite_artists(conn: &Connection) -> rusqlite::Result<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM favorite_artists ORDER BY added_at DESC")?;
    let rows = stmt
        .query_map([], |row| {
            Ok(json!({
              "id": text(row, "artist_id")?,
              "name": text(row, "name")?,
              "thumbnail": opt_text(row, "thumbnail")?,
              "kind": "artist",
              "addedAt": num(row, "added_at")?,
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn favorite_artist_ids(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    string_list(conn, "SELECT artist_id FROM favorite_artists", "artist_id", None)
}

pub fn favorite_add_artist(conn: &Connection, artist: &Value) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO favorite_artists (artist_id, name, thumbnail, added_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(artist_id) DO UPDATE SET
           name = excluded.name,
           thumbnail = COALESCE(excluded.thumbnail, favorite_artists.thumbnail)",
        params![
            str_field(artist, "id"),
            str_field(artist, "name"),
            opt_str_field(artist, "thumbnail"),
            now_ms()
        ],
    )?;
    Ok(())
}

pub fn favorite_remove_artist(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM favorite_artists WHERE artist_id = ?1", params![id])?;
    Ok(())
}

pub fn favorite_albums(conn: &Connection) -> rusqlite::Result<Vec<Value>> {
    let mut stmt = conn.prepare("SELECT * FROM favorite_albums ORDER BY added_at DESC")?;
    let rows = stmt
        .query_map([], |row| {
            let artist = opt_text(row, "artist")?.unwrap_or_default();
            Ok(json!({
              "id": text(row, "album_id")?,
              "title": text(row, "title")?,
              "artist": artist,
              "artists": [{ "id": Value::Null, "name": artist }],
              "year": opt_num(row, "year")?,
              "thumbnail": opt_text(row, "thumbnail")?,
              "kind": "album",
              "addedAt": num(row, "added_at")?,
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn favorite_album_ids(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    string_list(conn, "SELECT album_id FROM favorite_albums", "album_id", None)
}

pub fn favorite_add_album(conn: &Connection, album: &Value) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO favorite_albums (album_id, title, artist, thumbnail, year, added_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(album_id) DO UPDATE SET
           title = excluded.title,
           artist = excluded.artist,
           thumbnail = COALESCE(excluded.thumbnail, favorite_albums.thumbnail),
           year = excluded.year",
        params![
            str_field(album, "id"),
            str_field(album, "title"),
            str_field(album, "artist"),
            opt_str_field(album, "thumbnail"),
            album.get("year").and_then(Value::as_i64),
            now_ms()
        ],
    )?;
    Ok(())
}

pub fn favorite_remove_album(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM favorite_albums WHERE album_id = ?1", params![id])?;
    Ok(())
}

/* ----------------------------------------------------------- playlists ---- */

fn base36(mut value: u64) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if value == 0 {
        return "0".into();
    }
    let mut out = Vec::new();
    while value > 0 {
        out.push(DIGITS[(value % 36) as usize]);
        value /= 36;
    }
    out.reverse();
    String::from_utf8_lossy(&out).into_owned()
}

fn random_suffix() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64)
        .unwrap_or(0);
    let mixed = nanos
        ^ (std::process::id() as u64).wrapping_mul(31)
        ^ now_ms() as u64;
    let mut out = String::new();
    let mut value = mixed | 1;
    for _ in 0..5 {
        out.push_str(&base36(value % 36));
        value = value / 36 + 7 + (value % 13);
    }
    out
}

pub fn playlists_all(conn: &Connection) -> rusqlite::Result<Vec<Value>> {
    let mut stmt = conn.prepare(
        "SELECT p.*, (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count
         FROM playlists p ORDER BY p.updated_at DESC",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(json!({
              "id": text(row, "id")?,
              "name": text(row, "name")?,
              "description": opt_text(row, "description")?.unwrap_or_default(),
              "cover": opt_text(row, "cover")?,
              "trackCount": num(row, "track_count")?,
              "createdAt": num(row, "created_at")?,
              "updatedAt": num(row, "updated_at")?,
              "source": opt_text(row, "source")?,
            }))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn playlist_create(conn: &Connection, name: &str, description: Option<&str>, source: Option<&str>) -> rusqlite::Result<Value> {
    let now = now_ms();
    let id = format!("pl_{}{}", base36(now as u64), random_suffix());
    let description = description.unwrap_or("");
    conn.execute(
        "INSERT INTO playlists (id, name, description, cover, created_at, updated_at, source) VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6)",
        params![id, name, description, now, now, source],
    )?;
    Ok(json!({
      "id": id,
      "name": name,
      "description": description,
      "cover": Value::Null,
      "trackCount": 0,
      "createdAt": now,
      "updatedAt": now,
      "source": source,
    }))
}

pub fn playlist_rename(conn: &Connection, id: &str, name: &str) -> rusqlite::Result<()> {
    conn.execute("UPDATE playlists SET name = ?1, updated_at = ?2 WHERE id = ?3", params![name, now_ms(), id])?;
    Ok(())
}

pub fn playlist_remove(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM playlists WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn playlist_add_track(conn: &Connection, playlist_id: &str, track: &Value) -> rusqlite::Result<()> {
    library_add(conn, track)?;
    let max: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) FROM playlist_tracks WHERE playlist_id = ?1",
        params![playlist_id],
        |row| row.get(0),
    )?;
    conn.execute(
        "INSERT INTO playlist_tracks (playlist_id, track_id, position, added_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(playlist_id, track_id) DO NOTHING",
        params![playlist_id, str_field(track, "id"), max + 1, now_ms()],
    )?;
    conn.execute("UPDATE playlists SET updated_at = ?1 WHERE id = ?2", params![now_ms(), playlist_id])?;
    Ok(())
}

pub fn playlist_remove_track(conn: &Connection, playlist_id: &str, track_id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
        params![playlist_id, track_id],
    )?;
    Ok(())
}

pub fn playlist_move_track(conn: &mut Connection, playlist_id: &str, track_id: &str, to_index: i64) -> rusqlite::Result<()> {
    let mut ids: Vec<String> = {
        let mut stmt = conn.prepare("SELECT track_id FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position ASC")?;
        let rows = stmt.query_map(params![playlist_id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    let from = match ids.iter().position(|id| id == track_id) {
        Some(index) => index,
        None => return Ok(()),
    };
    ids.remove(from);
    let target = to_index.max(0).min(ids.len() as i64) as usize;
    ids.insert(target, track_id.to_string());

    let tx = conn.transaction()?;
    {
        let mut update = tx.prepare("UPDATE playlist_tracks SET position = ?1 WHERE playlist_id = ?2 AND track_id = ?3")?;
        for (index, id) in ids.iter().enumerate() {
            update.execute(params![index as i64, playlist_id, id])?;
        }
    }
    tx.execute("UPDATE playlists SET updated_at = ?1 WHERE id = ?2", params![now_ms(), playlist_id])?;
    tx.commit()?;
    Ok(())
}

pub fn playlist_tracks(conn: &Connection, playlist_id: &str) -> rusqlite::Result<Vec<Value>> {
    tracks_from(
        conn,
        "SELECT t.* FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
         WHERE pt.playlist_id = ?1 ORDER BY pt.position ASC",
        Some(playlist_id.to_string()),
    )
}

pub fn playlist_cover(conn: &Connection, playlist_id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT t.thumbnail FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
         WHERE pt.playlist_id = ?1 AND t.thumbnail IS NOT NULL ORDER BY pt.position ASC LIMIT 1",
        params![playlist_id],
        |row| row.get::<_, Option<String>>(0),
    )
    .optional()
    .map(|value| value.flatten())
}

/* ------------------------------------------------------------ settings ---- */

pub fn settings_get(conn: &Connection, key: &str) -> rusqlite::Result<Option<Value>> {
    let raw: Option<String> = conn
        .query_row("SELECT value FROM settings WHERE key = ?1", params![key], |row| row.get(0))
        .optional()?;
    Ok(raw.map(|value| safe_parse(&value)))
}

pub fn settings_all(conn: &Connection) -> rusqlite::Result<Value> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?;
    let mut map = Map::new();
    for row in rows {
        let (key, raw) = row?;
        map.insert(key, safe_parse(&raw));
    }
    Ok(Value::Object(map))
}

pub fn settings_set(conn: &Connection, key: &str, value: &Value) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value.to_string()],
    )?;
    Ok(())
}

pub fn queue_save(conn: &Connection, payload: &Value) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO queue_state (id, payload) VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload",
        params![payload.to_string()],
    )?;
    Ok(())
}

pub fn queue_load(conn: &Connection) -> rusqlite::Result<Value> {
    let raw: Option<String> = conn
        .query_row("SELECT payload FROM queue_state WHERE id = 1", [], |row| row.get(0))
        .optional()?;
    Ok(raw.map(|value| safe_parse(&value)).unwrap_or(Value::Null))
}

pub fn stats(conn: &Connection) -> rusqlite::Result<Value> {
    let tracks: i64 = conn.query_row("SELECT COUNT(*) FROM tracks", [], |row| row.get(0))?;
    let playlists: i64 = conn.query_row("SELECT COUNT(*) FROM playlists", [], |row| row.get(0))?;
    Ok(json!({ "tracks": tracks, "playlists": playlists }))
}
