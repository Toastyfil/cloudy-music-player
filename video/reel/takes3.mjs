// Takes for the Download (5)-style cut: home (impact background), fullscreen
// lyrics (window + zoom), import dialog.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes3');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1024, height: 576 });
const cdp = await page.context().newCDPSession(page);

async function record(name, duration, actions) {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  let count = 0;
  const index = [];
  const start = Date.now();
  const handler = async (event) => {
    count += 1;
    const file = `f${String(count).padStart(5, '0')}.jpg`;
    index.push({ file, at: Date.now() - start });
    await fs.writeFile(path.join(dir, file), Buffer.from(event.data, 'base64'));
    await cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
  };
  cdp.on('Page.screencastFrame', handler);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 1024, maxHeight: 576, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  console.log(name, index.length, 'frames', ((index.at(-1)?.at ?? 0) / 1000).toFixed(2), 's');
}

await page.evaluate(async () => {
  const settings = window.cloudy.settings;
  for (const [key, value] of Object.entries({
    coverBackground: false,
    themeMode: 'auto',
    bannerOpacity: 100,
    bannerBlur: 0,
    panelBlur: 16,
    sidebarOrder: ['home', 'search', 'favorites', 'library', 'playlists'],
    nowPlayingToolbarPosition: 'bottom-center',
  })) await settings.set(key, value);
  await settings.set('themeId', 'midnight');
});
await page.reload();
await page.waitForTimeout(3000);
await page.evaluate(() => document.querySelector('a[aria-label="Favorites"]')?.click());
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  const row = rows.find((r) => /Save Your Tears/i.test(r.textContent)) ?? rows[0];
  row?.click();
});
await page.waitForTimeout(2600);
await page.evaluate(() => document.querySelector('a[aria-label="Home"]')?.click());
await page.waitForTimeout(1400);

// a — home, 11s.
await record('a', 11, async () => {
  await page.mouse.move(980, 300, { steps: 24 });
  await page.waitForTimeout(3500);
  await page.mouse.wheel(0, 90);
  await page.waitForTimeout(2600);
  await page.mouse.move(720, 420, { steps: 18 });
  await page.waitForTimeout(2600);
});

// b — fullscreen lyrics, 12s.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await page.waitForTimeout(900);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /fullscreen/i.test(b.getAttribute('aria-label') ?? ''))?.click());
await page.waitForTimeout(1600);
await record('b', 12, async () => {
  await page.mouse.move(980, 420, { steps: 14 });
  await page.waitForTimeout(900);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 150);
    await page.waitForTimeout(1400);
  }
  await page.mouse.wheel(0, -90);
  await page.waitForTimeout(1200);
});
await page.keyboard.press('Escape');
await page.waitForTimeout(700);
await page.evaluate(() => document.querySelector('button[aria-label="Close lyrics"]')?.click());
await page.waitForTimeout(600);

// c — import dialog, 5.6s.
await page.evaluate(() => document.querySelector('button[aria-label="Import playlist"]')?.click());
await page.waitForTimeout(1200);
await record('c', 5.6, async () => {
  await page.mouse.move(700, 360, { steps: 14 });
  await page.waitForTimeout(1400);
  await page.mouse.move(760, 400, { steps: 10 });
  await page.waitForTimeout(1400);
});
await page.keyboard.press('Escape');
await browser.close();
