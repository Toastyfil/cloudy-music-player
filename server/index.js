import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import searchRoutes from './routes/search.js';
import artistRoutes from './routes/artist.js';
import albumRoutes from './routes/album.js';
import trackRoutes from './routes/track.js';
import streamRoutes from './routes/stream.js';
import playlistRoutes from './routes/playlist.js';
import importRoutes from './routes/import.js';
import resolveRoutes from './routes/resolve.js';
import lyricsRoutes from './routes/lyrics.js';
import artRoutes from './routes/art.js';
import cloudRoutes from './cloud/routes.js';
import { sharePage } from './cloud/sharePage.js';
import { initCloudStore } from './cloud/store.js';
import { getClient } from './lib/youtube.js';
import { initTrackStore, cacheStats, clearAudioCache, ensureTrack } from './lib/tracks.js';
import { initLyricsCache } from './lib/lyrics.js';

initTrackStore(process.env.CLOUDY_AUDIO_DIR ?? path.join(os.homedir(), '.cloudy', 'audio'));
initLyricsCache(process.env.CLOUDY_LYRICS_DIR ?? path.join(os.homedir(), '.cloudy', 'lyrics'));
initCloudStore(process.env.CLOUDY_DATA_DIR ?? path.join(os.homedir(), '.cloudy', 'cloud'));

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');

// An explicit `0` means "let the OS pick one" — the desktop app uses that when
// its usual port is taken and reads the real port back from the log line below.
// An empty value (a container passing PORT="") still gets the default.
const requestedPort = process.env.PORT ?? process.env.CLOUDY_API_PORT;
const PORT = requestedPort === undefined || requestedPort === '' ? 3456 : Number(requestedPort);
// Loopback by default, so the desktop bundle exposes nothing. A container sets
// HOST=0.0.0.0 and puts Caddy or a tunnel in front of it.
const HOST = process.env.HOST || process.env.CLOUDY_HOST || '127.0.0.1';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ limit: '6mb' }));

// One router, mounted twice: the desktop renderer calls the bare paths and the
// browser build calls `/api/*`, so both hit exactly the same handlers.
const api = express.Router();

api.get('/health', async (_req, res) => {
  let catalog = 'pending';
  try {
    await getClient();
    catalog = 'ready';
  } catch (err) {
    catalog = `error: ${err.message}`;
  }
  res.json({ ok: true, catalog, uptime: process.uptime(), hosted: Boolean(process.env.CLOUDY_HOSTED) });
});

api.use('/search', searchRoutes);
api.use('/artist', artistRoutes);
api.use('/album', albumRoutes);
api.use('/track', trackRoutes);
api.use('/stream', streamRoutes);
api.use('/playlist', playlistRoutes);
api.use('/import', importRoutes);
api.use('/resolve', resolveRoutes);
api.use('/lyrics', lyricsRoutes);
api.use('/art', artRoutes);
api.use('/cloud', cloudRoutes);

api.get('/cache/stats', async (_req, res) => res.json(await cacheStats()));
api.post('/cache/clear', async (_req, res) => res.json(await clearAudioCache()));

// Warm the audio store for tracks the user is likely to click next.
let prefetchQueue = [];
let prefetchRunning = 0;
const prefetched = new Set();

function pumpPrefetch() {
  while (prefetchRunning < 2 && prefetchQueue.length) {
    const id = prefetchQueue.shift();
    if (!id || prefetched.has(id)) continue;
    prefetched.add(id);
    prefetchRunning += 1;
    ensureTrack(id)
      .catch(() => undefined)
      .finally(() => {
        prefetchRunning -= 1;
        pumpPrefetch();
      });
  }
}

api.post('/prefetch', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => typeof id === 'string').slice(0, 12) : [];
  for (const id of ids) if (!prefetched.has(id) && !prefetchQueue.includes(id)) prefetchQueue.push(id);
  pumpPrefetch();
  res.json({ queued: prefetchQueue.length, running: prefetchRunning });
});

app.use('/', api);
app.use('/api', api);
// A share link works before the interface loads, so it is a server page.
app.get('/s/:id', sharePage);

// The built interface, when there is one. The desktop app has its own copy of
// the renderer, but a hosted instance serves it from the same origin as the API
// so `/api` needs no proxy at all.
const distDir = path.join(rootDir, 'dist');
const indexPath = path.join(distDir, 'index.html');
if (fs.existsSync(indexPath)) {
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  app.use(express.static(distDir, { index: 'index.html', maxAge: '1h' }));
  app.use((req, res, next) => {
    const isAsset = /\.[a-z0-9]+$/i.test(req.path);
    if (req.method !== 'GET' || req.path.startsWith('/api/') || isAsset || !req.accepts('html')) {
      next();
      return;
    }
    // The renderer uses hash routing, so this only catches someone opening a
    // real path like /library by hand.
    res.type('html').setHeader('Cache-Control', 'no-cache').send(indexHtml);
  });
}

app.use((req, res) => res.status(404).json({ error: `No route for ${req.method} ${req.path}` }));

app.use((err, _req, res, _next) => {
  console.error('[cloudy-api]', err?.stack ?? err);
  if (res.headersSent) return res.end();
  res.status(500).json({ error: err?.message ?? 'Internal error' });
});

const server = app.listen(PORT, HOST, () => {
  const bound = server.address();
  const port = typeof bound === 'object' && bound ? bound.port : PORT;
  // The desktop app parses this line to learn where the service ended up, so it
  // reports the real port rather than the requested one.
  console.log(`[cloudy-api] listening on http://${HOST}:${port}`);
  if (fs.existsSync(path.join(distDir, 'index.html'))) console.log('[cloudy-api] serving the interface from dist/');
  getClient()
    .then(() => console.log('[cloudy-api] music catalog session ready'))
    .catch((err) => console.error('[cloudy-api] catalog session failed:', err.message));
});
