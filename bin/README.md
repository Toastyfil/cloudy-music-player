# bin/

Playback needs two helpers that ship inside the app, so a user does not have to
install either one:

- `yt-dlp` — resolves and downloads the audio stream; `server/lib/tools.js` looks
  for it here before falling back to `yt-dlp` on `PATH`.
- `node` — the runtime for the local catalog service (`server/`). The Tauri shell
  spawns it from here (`node_binary` in `src-tauri/src/backend.rs`), so it never
  borrows the Node that happens to be installed on the machine.

Both live in this folder at build time and are copied into the bundle by
`bundle.resources` in `src-tauri/tauri.conf.json` (`bin/` → `resources/bin`).

Put the platform build in this folder before packaging:

- Windows: `yt-dlp.exe` saved as `bin/yt-dlp.exe`, plus `node.exe` from the
  official `win-x64` zip saved as `bin/node.exe`
- macOS: `yt-dlp_macos` saved as `bin/yt-dlp`, plus `bin/node` extracted from the
  `darwin-arm64` or `darwin-x64` tarball, both `chmod +x`
- Linux: `yt-dlp_linux` saved as `bin/yt-dlp`, plus `bin/node` extracted from the
  `linux-x64` tarball, both `chmod +x`

The binaries are git-ignored; `.github/workflows/release.yml` downloads the right
ones for each platform and architecture, and fails the build when the packaged
app is missing either. `CLOUDY_YTDLP=/path/to/yt-dlp` and
`CLOUDY_NODE=/path/to/node` override everything for local testing.
