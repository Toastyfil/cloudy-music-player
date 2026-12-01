// 1440x810 mono clips for the TikTok cut: home with hover + eased scroll,
// fullscreen lyrics, a live import (typed, not submitted), Settings → You.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes12');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1440, height: 810 });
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
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 96, maxWidth: 1440, maxHeight: 810, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  await page.screenshot({ path: path.join(root, `${name}.png`) });
  console.log(name, index.length, 'frames');
}

await page.evaluate(async () => {
  for (const [key, value] of Object.entries({
    coverBackground: false, themeMode: 'auto', bannerOpacity: 100, bannerBlur: 0, panelBlur: 16, mono: false,
  })) await window.cloudy.settings.set(key, value);
  await window.cloudy.settings.set('themeId', 'mono');
});
await page.reload();
await page.waitForTimeout(3000);

// Start a track so the transport and waveform are alive in every take.
await page.evaluate(() => document.querySelector('a[aria-label="Favorites"]')?.click());
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  (rows.find((r) => /Save Your Tears/i.test(r.textContent)) ?? rows[0])?.click();
});
await page.waitForTimeout(3000);

// a — home: hover a card, then an eased scroll down and back up
await page.evaluate(() => document.querySelector('a[aria-label="Home"]')?.click());
await page.waitForTimeout(2000);
await record('a', 8, async () => {
  await page.mouse.move(300, 470, { steps: 20 });
  await page.waitForTimeout(1100);
  for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, 34); await page.waitForTimeout(230); }
  await page.waitForTimeout(700);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -24); await page.waitForTimeout(200); }
  await page.waitForTimeout(900);
});

// c — import: open the dialog and type a real playlist link (never submitted)
await page.evaluate(() => document.querySelector('a[aria-label="Playlists"]')?.click());
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelector('button[aria-label="Import playlist"]')?.click());
await page.waitForTimeout(1400);
await record('c', 5, async () => {
  const field = page.locator('input[placeholder*="spotify"]').first();
  await field.click();
  await page.waitForTimeout(400);
  await page.keyboard.type('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', { delay: 55 });
  await page.waitForTimeout(500);
  await page.mouse.move(1090, 400, { steps: 14 });
  await page.waitForTimeout(1200);
});
await page.keyboard.press('Escape');
await page.waitForTimeout(900);

// d — fullscreen lyrics, eased scroll through the lines
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await page.waitForTimeout(900);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /fullscreen/i.test(b.getAttribute('aria-label') ?? ''))?.click());
await page.waitForTimeout(1900);
await record('d', 7, async () => {
  await page.mouse.move(760, 430, { steps: 14 });
  await page.waitForTimeout(1400);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 26); await page.waitForTimeout(260); }
  await page.waitForTimeout(900);
});
await page.keyboard.press('Escape');
await page.waitForTimeout(800);

// e — settings → You (no account, no sign-in)
await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'You', exact: true }).first().click();
await page.waitForTimeout(1200);
await record('e', 4.5, async () => {
  await page.mouse.move(720, 430, { steps: 16 });
  await page.waitForTimeout(3200);
});
await page.keyboard.press('Escape');
await browser.close();
