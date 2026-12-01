// Retakes for the second cut: home, lyrics side panel, fullscreen lyrics,
// settings (no palette clicks, so the theme never jumps) and library.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');

const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes2');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1280, height: 720 });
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
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  console.log(name, index.length, 'frames', ((index.at(-1)?.at ?? 0) / 1000).toFixed(2), 's');
}

const click = (selector) => page.evaluate((sel) => document.querySelector(sel)?.click(), selector);

// Fixed look: dark Midnight palette for the whole video, no cover backdrop.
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
await click('a[aria-label="Favorites"]');
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  const row = rows.find((r) => /Save Your Tears/i.test(r.textContent)) ?? rows[0];
  row?.click();
});
await page.waitForTimeout(2600);

// A — Home.
await click('a[aria-label="Home"]');
await page.waitForTimeout(1400);
await record('a', 4.2, async () => {
  await page.mouse.move(980, 300, { steps: 18 });
  await page.waitForTimeout(800);
});

// B — lyrics side panel.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await page.waitForTimeout(900);
await record('b', 5.0, async () => {
  await page.mouse.move(980, 430, { steps: 12 });
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(900);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(900);
  await page.mouse.wheel(0, -80);
  await page.waitForTimeout(700);
});

// F — fullscreen lyrics.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /fullscreen/i.test(b.getAttribute('aria-label') ?? ''))?.click());
await page.waitForTimeout(1500);
await record('f', 6.0, async () => {
  await page.mouse.move(980, 420, { steps: 14 });
  await page.waitForTimeout(600);
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 170);
    await page.waitForTimeout(1100);
  }
  await page.mouse.wheel(0, -110);
  await page.waitForTimeout(900);
});
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
await click('button[aria-label="Close lyrics"]');
await page.waitForTimeout(500);

// D — settings, static theme, just browsing.
await click('button[aria-label="Settings"]');
await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Appearance', exact: true }).click();
await page.waitForTimeout(900);
await page.evaluate(() => {
  const pane = [...document.querySelectorAll('*')].find(
    (el) => typeof el.className === 'string' && el.className.includes('overflow-y-auto p-6'),
  );
  if (pane) pane.scrollTop = 205;
});
await page.waitForTimeout(700);
await record('d', 5.5, async () => {
  await page.mouse.move(660, 420, { steps: 14 });
  await page.waitForTimeout(1200);
  await page.mouse.move(840, 430, { steps: 10 });
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const pane = [...document.querySelectorAll('*')].find(
      (el) => typeof el.className === 'string' && el.className.includes('overflow-y-auto p-6'),
    );
    if (pane) pane.scrollTop = 520;
  });
  await page.waitForTimeout(1400);
  await page.mouse.move(900, 300, { steps: 10 });
});
await page.keyboard.press('Escape');
await page.waitForTimeout(700);

// E — library.
await click('a[aria-label="Library"]');
await page.waitForTimeout(1500);
await record('e', 5.0, async () => {
  await page.mouse.move(760, 330, { steps: 14 });
  await page.waitForTimeout(1300);
  await page.mouse.wheel(0, 130);
  await page.waitForTimeout(1300);
});

await browser.close();
