// Locating the helpers that ship with the app.
//
// The app carries its own yt-dlp and Node. Resolving them from the running
// executable rather than from the working directory is what makes that work in
// the bundle: the shell starts the backend with `server/` as its cwd, while both
// binaries sit one level up in `bin/`. Looking only under `cwd/bin` silently
// falls back to a system yt-dlp, and a machine without one cannot play anything
// that is not already cached.
import fs from 'node:fs';
import path from 'node:path';

const EXE = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const NODE = process.platform === 'win32' ? 'node.exe' : 'node';
let resolved = null;

function usable(candidate) {
  if (!candidate) return false;
  try {
    if (!fs.statSync(candidate).isFile()) return false;
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function ytDlpPath() {
  if (resolved) return resolved;

  const exeDir = path.dirname(process.execPath);
  const cwd = process.cwd();
  const candidates = [
    process.env.CLOUDY_YTDLP,
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', EXE) : null,
    // Packaged app: node.exe and yt-dlp.exe ship side by side in bin/, and the
    // backend runs on that node.
    path.join(exeDir, EXE),
    path.join(exeDir, 'bin', EXE),
    path.join(exeDir, '..', 'bin', EXE),
    path.join(exeDir, '..', '..', 'bin', EXE),
    // Backend started with server/ as cwd, from a checkout or a bundle.
    path.join(cwd, '..', 'bin', EXE),
    path.join(cwd, 'bin', EXE),
  ];

  resolved = candidates.find(usable) ?? 'yt-dlp';
  console.log(`[cloudy] yt-dlp: ${resolved}`);
  return resolved;
}

/**
 * Node is the JavaScript runtime yt-dlp needs to solve YouTube's player
 * challenges. Only deno is enabled by default, and a clean Windows machine has
 * neither, so point yt-dlp at the Node the app already ships instead of hoping
 * the user installed one.
 */
export function ytDlpRuntimeArgs() {
  const runtime = [
    process.env.CLOUDY_NODE,
    path.join(path.dirname(ytDlpPath()), NODE),
    /node(\.exe)?$/i.test(process.execPath) ? process.execPath : null,
  ].find(usable);
  return runtime ? ['--js-runtimes', `node:${runtime}`] : [];
}
