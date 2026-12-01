// Artist page + queue panel, for the cinema cut.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes4');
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
    coverBackground: false,
    themeMode: 'auto',
    bannerOpacity: 100,
    bannerBlur: 0,
    panelBlur: 16,
  })) await window.cloudy.settings.set(key, value);
  await window.cloudy.settings.set('themeId', 'midnight');
});
await page.reload();
await page.waitForTimeout(3000);
await page.evaluate(() => {
  const input = document.querySelector('input[placeholder*="Search"], input[type="search"], header input');
  if (input) { input.focus(); input.value = 'the weeknd'; input.dispatchEvent(new Event('input', { bubbles: true })); }
});
await page.waitForTimeout(700);
await page.keyboard.type('the weeknd', { delay: 40 });
await page.waitForTimeout(1800);
await page.keyboard.press('Enter');
await page.waitForTimeout(2200);

await record('g', 6, async () => {
  await page.mouse.move(700, 300, { steps: 18 });
  await page.waitForTimeout(2200);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(2400);
});

// queue take: play a track, open queue
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  rows[0]?.click();
});
await page.waitForTimeout(2000);
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => /queue/i.test(b.getAttribute('aria-label') ?? ''));
  btn?.click();
});
await page.waitForTimeout(1500);
await record('h', 6, async () => {
  await page.mouse.move(780, 320, { steps: 16 });
  await page.waitForTimeout(2600);
  await page.mouse.wheel(0, 80);
  await page.waitForTimeout(2600);
});
await browser.close();
