// electron-builder's file matcher drops `node_modules` from extraResources, and
// that is exactly why an installed Cloudy could open with "the backend is not
// running": the service shipped without express. The bundled service is copied
// here instead, whole, so every packaged build carries its own dependencies.
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  const projectDir = context.packager?.projectDir ?? process.cwd();
  const source = path.join(projectDir, 'server');
  const target = path.join(context.appOutDir, 'resources', 'server');

  if (!fs.existsSync(path.join(source, 'node_modules'))) {
    throw new Error('server/node_modules is missing — run `npm ci --prefix server` before packaging.');
  }
  if (!fs.existsSync(path.join(source, 'node_modules', 'express', 'package.json'))) {
    throw new Error('server/node_modules has no express — the bundled service would not start.');
  }

  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, { recursive: true });
  console.log(`[cloudy] bundled backend copied to ${target}`);
};
