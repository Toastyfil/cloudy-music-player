// Re-records take d: ensures playback, opens lyrics + fullscreen, logs the
// button labels it finds so a selector miss is visible instead of silent.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes12');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1440, height: 810 });
const cdp = await page.context().newCDPSession(page);

async function record(name, duration, actions) {
  const dir = path.join(root, name);
  await fs.rm(dir, { recursive: true, force: true });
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

const labels = () => page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')).filter(Boolean));

// Clear open dialog.
for (let i = 0; i < 3; i++) {
  if (!(await page.evaluate(() => Boolean(document.querySelector('input[placeholder*="spotify"]'))))) break;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
}

// Play a track from Favorites and confirm it is actually playing.
await page.evaluate(() => document.querySelector('a[aria-label="Favorites"]')?.click());
await page.waitForTimeout(1500);
await page.mouse.click(700, 296); // "It Was A Good Day" row
await page.waitForTimeout(2500);
console.log('labels after row click:', JSON.stringify(await labels()));

// If paused, hit the transport play button.
if (await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.getAttribute('aria-label') === 'Play'))) {
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Play')?.click());
  await page.waitForTimeout(1800);
}

// Open lyrics.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await page.waitForTimeout(2200);
console.log('labels with lyrics open:', JSON.stringify(await labels()));

// Fullscreen lyrics.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /fullscreen/i.test(b.getAttribute('aria-label') ?? ''))?.click());
await page.waitForTimeout(2400);
const state = await page.evaluate(() => {
  const text = document.body.innerText;
  return { lyrics: /I saw you dancing|good day|Good Day/i.test(text), hasClose: Boolean(document.querySelector('button[aria-label*="Close" i]')) };
});
console.log('state:', JSON.stringify(state));
console.log('labels fullscreen:', JSON.stringify(await labels()));

if (state.lyrics) {
  await record('d', 7, async () => {
    await page.mouse.move(760, 430, { steps: 14 });
    await page.waitForTimeout(1400);
    for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 26); await page.waitForTimeout(260); }
    await page.waitForTimeout(900);
  });
  await page.keyboard.press('Escape');
} else {
  console.log('NOT RECORDED — lyrics never appeared');
}
await browser.close();
