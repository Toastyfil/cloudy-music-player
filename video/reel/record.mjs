// Records the real app for the reel. CDP's screencast is used instead of
// screenshot polling because it pushes a frame whenever the page repaints, so
// playing audio, lyric scrolling and theme changes all land at real speed.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');

const here = path.join(process.cwd(), 'video', 'reel');
const framesDir = path.join(here, 'rec');
await fs.rm(framesDir, { recursive: true, force: true });
await fs.mkdir(framesDir, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9476', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1280, height: 720 });

// Start from a clean, dark, cover-background home with a track playing.
await page.evaluate(async () => {
  const settings = window.cloudy.settings;
  for (const [key, value] of Object.entries({
    coverBackground: true,
    themeMode: 'auto',
    bannerOpacity: 100,
    bannerBlur: 0,
    panelBlur: 18,
    nowPlayingBanner: false,
    searchAlign: 'middle',
    sidebarOrder: ['home', 'search', 'favorites', 'library', 'playlists'],
  })) await settings.set(key, value);
});
await page.reload();
await page.waitForTimeout(3000);
await page.evaluate(() => {
  const link = document.querySelector('a[aria-label="Favorites"]');
  link?.click();
});
await page.waitForTimeout(1400);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  const row = rows.find((r) => /Save Your Tears/i.test(r.textContent)) ?? rows[0];
  row?.click();
});
await page.waitForTimeout(2500);
await page.evaluate(() => document.querySelector('a[aria-label="Home"]')?.click());
await page.waitForTimeout(1200);

const cdp = await page.context().newCDPSession(page);
const start = Date.now();
let index = 0;
const saved = [];
cdp.on('Page.screencastFrame', async (event) => {
  index += 1;
  const name = `r${String(index).padStart(5, '0')}.jpg`;
  saved.push({ name, at: Date.now() - start });
  await fs.writeFile(path.join(framesDir, name), Buffer.from(event.data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
});
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 92,
  maxWidth: 1280,
  maxHeight: 720,
  everyNthFrame: 1,
});

const beat = (seconds) => page.waitForTimeout(seconds * 1000);
const move = (x, y, steps = 12) => page.mouse.move(x, y, { steps });

// 0–3 — home, breathing.
await move(980, 300, 20);
await beat(3.0);

// 3–9 — lyrics panel, scroll the lines.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await beat(1.2);
await move(980, 420, 16);
await beat(0.6);
for (let i = 0; i < 3; i++) {
  await page.mouse.wheel(0, 220);
  await beat(0.9);
}
await page.mouse.wheel(0, -160);
await beat(1.6);

// 9–15 — cover-as-background page.
await page.evaluate(() => document.querySelector('button[aria-label="Close lyrics"]')?.click());
await beat(0.6);
await page.evaluate(() => document.querySelector('a[aria-label="Favorites"]')?.click());
await beat(1.0);
await move(700, 360, 18);
await beat(1.2);
await page.mouse.wheel(0, 150);
await beat(2.0);
await move(920, 470, 14);
await beat(0.8);

// 15–21 — settings, switch palettes so the whole window recolours.
await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
await beat(1.0);
await page.getByRole('button', { name: 'Appearance', exact: true }).click();
await beat(0.9);
const scroller = await page.evaluateHandle(() =>
  [...document.querySelectorAll('*')].find((el) => typeof el.className === 'string' && el.className.includes('overflow-y-auto p-6')),
);
await page.evaluate((el) => {
  if (el) el.scrollTop = 150;
}, scroller);
await beat(0.9);
const palettes = ['Macchiato', 'Ocean', 'Forest', 'Ember'];
for (const name of palettes) {
  await page.evaluate((label) => {
    const button = [...document.querySelectorAll('button')].find((b) => b.getAttribute('title') === label);
    button?.click();
  }, name);
  await beat(0.95);
}
await beat(0.8);

// 20.5–26 — library.
await page.keyboard.press('Escape');
await beat(0.8);
await page.evaluate(() => document.querySelector('a[aria-label="Library"]')?.click());
await beat(1.3);
await move(760, 330, 18);
await beat(1.0);
await page.mouse.wheel(0, 160);
await beat(1.4);
await move(980, 430, 14);
await beat(1.6);

// 26–31 — home again, settle.
await page.evaluate(() => document.querySelector('a[aria-label="Home"]')?.click());
await beat(2.0);
await move(1000, 260, 16);
await beat(3.0);

await cdp.send('Page.stopScreencast').catch(() => undefined);
await fs.writeFile(path.join(here, 'rec-index.json'), JSON.stringify(saved));
console.log('frames', saved.length, 'span', ((saved.at(-1)?.at ?? 0) / 1000).toFixed(2), 's');
await browser.close();
