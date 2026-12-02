# Changelog

What changed in each release of Cloudy, newest first. Every entry matches a git
tag and a GitHub Release; the release pages are generated from the commits in
between, so this file is the human summary of the same history.

## 1.4.7 — 2 December 2026

### Fixed

- **Playback works on a fresh install.** Cloudy ships its own `yt-dlp`, but the
  backend only looked for it in folders a packaged app never has, so it fell
  back to a copy installed on the machine. On a PC without one, every track that
  was not already cached failed with "Track unavailable". The bundled downloader
  is now found where the installer actually puts it.
- **Downloads no longer need a JavaScript runtime.** YouTube challenges the
  extractor, and `yt-dlp` enables only Deno by default. Cloudy now points it at
  the Node the app already ships, so playback does not depend on anything the
  user has installed.
- **Catalog search works on a fresh install.** The bundled Node rejected
  YouTube's larger response headers (`UND_ERR_HEADERS_OVERFLOW`), which surfaced
  as a dead catalog and "This track isn't available to stream" for SoundCloud,
  Deezer and Apple Music results. The backend now starts with a larger header
  limit.
- **An outage is reported as an outage.** When the catalog and the fallback both
  fail, the player bar says the service could not be reached instead of claiming
  the song does not exist, and the retry button asks the service to forget the
  failed match before trying again.

## 1.4.6 — 1 December 2026

### Fixed

- **Cloudy reopens after an update.** A quiet update used to install the new
  build and leave the app closed; the installer now starts it again when it
  finishes.
- **macOS downloads are back.** The bundle step asked only for the Windows
  installer target, so `tauri build` on macOS produced no DMG at all. The DMG is
  built and checked now, and the release page lists the file names it actually
  uploaded.

## 1.4.5 — 1 December 2026

### Added

- **Taskbar transport buttons.** Hovering Cloudy's taskbar icon shows Previous,
  Play/Pause and Next again, now with drawn glyphs and a tooltip that follows
  the playback state.
- **Speed & pitch panel.** The player bar has a speed chip that opens a panel with
  0.8–1.35 presets, ruler sliders and ± steppers for speed and pitch, a
  vinyl-style "link speed to pitch" switch, "keep across tracks" and reverb.
- **Vertical volume popover.** Pointing at the speaker raises a tall volume bar
  with the level underneath, replacing the inline horizontal slider.

### Changed

- **The desktop shell is Rust.** The Electron main process is gone; `src-tauri/`
  is a Tauri 2 application that owns the window, tray, mini player, media keys,
  `cloudy://` links, the SQLite library (via `rusqlite`), the audio cache,
  Discord presence and the in-app updater. The window is now the system webview,
  so there is no bundled Chromium: the app uses roughly 45 MB instead of
  several hundred, and the installer is 47 MB instead of 130 MB.
- The interface, every feature and the saved data are unchanged. The shell
  exposes the same bridge, reads the same `cloudy-library.db` from the same
  folder, and keeps the same settings keys.
- Build and packaging are `npm run app:dev` and `npm run app:build`; the release
  workflow builds with the Tauri bundler on all three platforms.

### Fixed

- **The macOS and Linux downloads can play.** Both installers now carry the Node
  runtime the local service runs on, as the Windows installer already did, so a
  fresh download plays a track without Node installed. The release workflow also
  checks the runtime is inside each package and fails the build instead of
  publishing one without it.
- **Updates arrive again.** 1.4.4 was built and installed but never published, so
  the updater compared it against 1.3.1 and always answered "up to date". 1.4.5 is
  the first release since then, so an installed 1.4.4 now finds it, downloads it
  and installs it in place.

## 1.3.1 — 17 November 2026

### Added

- **Linux builds.** Every release now includes a 64-bit `AppImage` and a `.deb`
  alongside the Windows installer and macOS DMGs, both with `yt-dlp` bundled, so
  playback works on Debian, Ubuntu and their derivatives without extra setup.

### Changed

- The release page and the README list all three platforms, with the Linux
  install steps and the AppImage's FUSE 2 requirement.

## 1.3.0 — 17 November 2026

### Added

- **Mini player.** Minimizing Cloudy now leaves a compact always-on-top window
  with the cover, title and transport instead of dropping it to the taskbar.
- **Now Playing panel.** Artwork, transport and lyrics in one panel, with the
  transport buttons placed under the cover rather than beside it.
- **Draggable layout.** The sidebar rail, the playlist list and the rows inside a
  playlist can be dragged into any order, and the order is remembered.
- **Riff settings sections.** You, Interface, Appearance, Banners, Tracks,
  Playback, Audio, Shortcuts, Advanced, Storage and About are now real, working
  switches rather than previews.

### Changed

- Floating panels have their own blur strength, so the now-playing panel and the
  lyrics panel no longer have to match the rest of the interface.
- Track lists, settings preview rows and the player bar share one row surface, so
  spacing, hover states and artwork size stay identical across the app.
- The interface, theme and banner lists were rebuilt from the Riff design, and
  the layout preview screen was removed now that the switches apply for real.

### Docs

- README rewritten around the five catalogs, with a new 25-second tour video and
  fresh screenshots from this update.

## 1.2.3 and earlier

Earlier releases are listed on the
[Releases page](https://github.com/Toastyfil/cloudy-music-player/releases).
