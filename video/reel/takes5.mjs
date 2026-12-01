// Fresh clips for the Download (2) replica: home, lyrics panel, audio settings.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes5');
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
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 96, maxWidth: 1024, maxHeight: 576, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  console.log(name, index.length);
}

await page.evaluate(async () => {
  for (const [key, value] of Object.entries({
    coverBackground: false, themeMode: 'auto', bannerOpacity: 100, bannerBlur: 0, panelBlur: 16, mono: false,
  })) await window.cloudy.settings.set(key, value);
  await window.cloudy.settings.set('themeId', 'mono');
});
await page.reload();
await page.waitForTimeout(3000);
await page.evaluate(() => document.querySelector('a[aria-label="Favorites"]')?.click());
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  (rows.find((r) => /Save Your Tears/i.test(r.textContent)) ?? rows[0])?.click();
});
await page.waitForTimeout(2500);
await page.evaluate(() => document.querySelector('a[aria-label="Home"]')?.click());
await page.waitForTimeout(1500);

await record('a', 9, async () => {
  await page.mouse.move(760, 340, { steps: 20 });
  await page.waitForTimeout(3200);
  await page.mouse.move(560, 460, { steps: 16 });
  await page.waitForTimeout(2800);
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(2200);
});

await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await page.waitForTimeout(1800);
await record('b', 6, async () => {
  await page.mouse.move(820, 420, { steps: 14 });
  await page.waitForTimeout(2400);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(2800);
});
await page.evaluate(() => document.querySelector('button[aria-label="Close lyrics"]')?.click());
await page.waitForTimeout(700);

await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Settings')?.click());
await page.waitForTimeout(1200);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Audio')?.click());
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const pane = [...document.querySelectorAll('div')].find((d) => /overflow-y-auto/.test(d.className) && /Audio/i.test(d.textContent ?? ''));
  pane?.scrollTo({ top: 260 });
});
await page.waitForTimeout(700);
await record('c', 9, async () => {
  await page.mouse.move(820, 380, { steps: 16 });
  await page.waitForTimeout(2600);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(2800);
  await page.mouse.wheel(0, -60);
  await page.waitForTimeout(2600);
});
await page.keyboard.press('Escape');
await browser.close();
