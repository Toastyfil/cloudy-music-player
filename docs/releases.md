# Releasing Cloudy

`.github/workflows/release.yml` builds every installer with the Tauri bundler and
publishes them on a GitHub Release. It runs on any tag starting with `v`, and
can also be started by hand from the Actions tab (a manual run builds the
installers but does not publish).

## Cutting a release

1. Bump the version everywhere the build reads it:

   | File | Why |
   | --- | --- |
   | `package.json` | npm metadata, and what `npm version` names |
   | `src-tauri/tauri.conf.json` | installer file names and the version the app reports in Settings → About |
   | `src-tauri/Cargo.toml` | the Rust crate version; keep it in step, and a build updates `Cargo.lock` |

   ```sh
   npm version 1.5.0 --no-git-tag-version
   # then set "version" in src-tauri/tauri.conf.json and src-tauri/Cargo.toml
   ```

   The installers are named from the Tauri version, so `1.5.0` produces
   `Cloudy_1.5.0_x64-setup.exe`, `Cloudy_1.5.0_aarch64.dmg`,
   `Cloudy_1.5.0_x64.dmg`, `Cloudy_1.5.0_amd64.AppImage` and
   `Cloudy_1.5.0_amd64.deb`. Quote those exact names in the notes.

2. Add the same version to `CHANGELOG.md` under a `## 1.5.0 — <date>` heading,
   with **Added**, **Changed** and **Fixed** bullets: what a user would notice,
   not which files were touched.

3. Commit, then tag and push:

   ```sh
   git commit -am "1.5.0"
   git tag v1.5.0
   git push origin main --tags
   ```

## What the workflow runs

| Job | Runner | Output |
| --- | --- | --- |
| Windows installer | `windows-latest` | NSIS `.exe` |
| macOS DMG (arm64) | `macos-15` | Apple Silicon `.dmg` |
| macOS DMG (x64) | `macos-15-intel` | Intel `.dmg` |
| Linux AppImage and deb | `ubuntu-22.04` | `.AppImage` and `.deb` |
| Publish release | `ubuntu-latest` | the GitHub Release |

Each build job installs `server/node_modules` (`npm ci --prefix server`), because
the local catalog service is a Node program, then fills `bin/` before building:

- **Windows** downloads `yt-dlp.exe` and `node.exe` from the official Node zip.
- **macOS** downloads `yt-dlp_macos` and the `darwin-arm64` or `darwin-x64`
  Node tarball, keeping only `bin/node` from it.
- **Linux** downloads `yt-dlp_linux` and the `linux-x64` Node tarball.

`NODE_VERSION` at the top of the workflow pins the runtime for all three, so
they cannot drift apart. `src-tauri/tauri.conf.json` copies `../server/` and
`../bin/` into the bundle as `resources/server` and `resources/bin`, which is
where the Rust shell looks for the service, the Node runtime and yt-dlp.

### Bundle targets

`bundle.targets` in `tauri.conf.json` is `["nsis"]`, the Windows installer, so
each job asks for its own platform's bundles explicitly:

- macOS: `npm run app:build -- --target <arch> --bundles dmg`
- Linux: `npm run app:build -- --bundles appimage,deb`

Without the `--bundles` flag `tauri build` on macOS only compiles the binary and
produces no `.app` and no DMG, while still exiting successfully — which is how a
release can quietly ship nothing.

The Linux job deliberately builds on 22.04: a newer runner would link the
AppImage against a newer glibc and it would refuse to start on older
distributions.

### Verification

Each job checks the artifact before uploading it, so a broken package fails the
release instead of shipping:

- **Windows** checks the setup exists and that the staged resources contain
  `server/index.js`, `server/node_modules/express` and `bin/node.exe`.
- **Linux** checks `server/index.js`, `server/node_modules/express`, an
  executable `bin/node` and `bin/yt-dlp`, and runs the bundled `node -v`.
- **macOS** mounts the DMG it just built — Tauri removes the `.app` once the
  image is compressed — and checks the service, its `express` dependency, `node`
  and `yt-dlp` inside `Cloudy.app`, then runs that `node -v`.

There is no launch test: nothing starts the packaged app on a virtual display, so
a package that installs but crashes on launch is not caught by CI.

## Publishing

The publish job waits for all four build jobs, so a failed build blocks the
release rather than publishing three of four platforms. It then:

1. Downloads every artifact. Each one keeps the bundle layout it was uploaded
   with, so the Linux files arrive under `appimage/` and `deb/`.
2. Flattens `dist/` into `files/` — the notes, the checksums and
   `gh release create` all work on one folder of files. `sha256sum ./*` fails on
   the artifact directories if this step is skipped.
3. Writes the release notes (below) and creates the release with `files/*`.

Builds stay available as workflow artifacts for 14 days even when the release
job does not run.

## Release notes

Nobody writes the release page by hand. The publish job checks out the full
history and builds a **What's new** section with
`git log --no-merges --pretty='- %s' <previous tag>..<this tag>`, so every
release lists what changed since the previous one, with a compare link.

That makes the commit subject the line a user reads, so write it as a change:

- `Add a mini player while Cloudy is minimized` — good, it is the bullet users see.
- `wip`, `fix stuff`, merge commits — dropped or useless in the notes.

Anything worth a paragraph (a new catalog, a redesign, a behaviour change) also
goes into `CHANGELOG.md`, which the notes link to. The two together are the
update story: the release page for the details of one version, the changelog for
reading the history in order.

The notes template lives in the **Write release notes** step. `__VERSION__` is
replaced with the version, so a file name that needs a separator on both sides
writes it as `Cloudy___VERSION___x64-setup.exe`; with only one underscore on
each side the placeholder swallows it and the page lists
`Cloudy_1.5.0x64-setup.exe`, which matches no asset.

## Signing

Nothing is signed today: the workflow passes no certificate variables and the
release notes say the builds are unsigned and unnotarized. The Tauri bundler
does the signing itself when it is given credentials, so turning it on means
adding the secrets from [signing.md](signing.md) and
[macos-signing.md](macos-signing.md) as `env:` on the **Build installer**,
**Build DMG** and **Build AppImage and deb** steps — there is no separate
signing script.

A standard OV/EV code-signing certificate costs money and, since 2023, ships on a
hardware token or cloud HSM. Signing removes the "Unknown publisher" line from
the installer; SmartScreen's reputation warning fades only after enough clean
downloads, so a brand-new certificate can still warn at first.
