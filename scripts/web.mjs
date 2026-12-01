// Runs the renderer build without the desktop shell: the Rust app owns the
// window now, so Vite only ever produces the web assets in `dist/`.
import { spawn } from 'node:child_process';

const mode = process.argv[2] === 'dev' ? 'dev' : 'build';
const vite = new URL('../node_modules/vite/bin/vite.js', import.meta.url).pathname;

const child = spawn(process.execPath, [decodeURIComponent(vite).replace(/^\/([A-Za-z]:)/, '$1'), mode], {
  stdio: 'inherit',
  env: { ...process.env, CLOUDY_NO_ELECTRON: '1' },
});

child.on('exit', (code) => process.exit(code ?? 0));
