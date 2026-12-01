// The desktop shell's bridge has to exist before anything reads it.
import '@/shared/api/tauriBridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './globals.css';
import { App } from './App';
import { MiniPlayer } from '@/features/mini/ui/MiniPlayer';
import { audioEngine } from '@/features/player/engine/audioEngine';
import { hydrateOnBoot } from '@/shared/cloud/sync';
import { setApiOrigin } from '@/shared/api/client';

// Dev-server only handle so the audio graph can be inspected from the console or
// an automated check. The packaged app loads from file://, so this never runs
// there and the engine stays private in production.
if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
  (window as unknown as { cloudyAudio: typeof audioEngine }).cloudyAudio = audioEngine;
}

// The mini player is the same bundle in a second, tiny window (#/mini), so it
// shares the preload bridge instead of inventing another entry point.
const isMiniWindow = window.location.hash.startsWith('#/mini');

// A hosted build starts by pulling whatever a signed-in account has that this
// device does not. The desktop app keeps its own database, so it opts out.
if (!window.cloudy && !isMiniWindow) void hydrateOnBoot();

// Hash routing keeps deep links working from a file:// bundle in Electron.
function renderUi() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <HashRouter>{isMiniWindow ? <MiniPlayer /> : <App />}</HashRouter>
    </StrictMode>,
  );
}

// The bundled service picks its own port when the default one is taken, so ask
// the main process where it is before anything is fetched from it. A browser
// build answers `/api` and keeps using the dev proxy.
async function boot() {
  if (window.cloudy) {
    try {
      const origin = await window.cloudy.app.apiOrigin();
      if (origin) setApiOrigin(origin);
    } catch {
      /* keep the default origin; requests retry while the service starts */
    }
  }
  renderUi();
}

void boot();
