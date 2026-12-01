// Re-records only take d (fullscreen lyrics) into takes12/d.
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

// Clear whatever dialog is open.
for (let i = 0; i < 3; i++) {
  const open = await page.evaluate(() => Boolean(document.querySelector('input[placeholder*="spotify"]')));
  if (!open) break;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
}
if (await page.evaluate(() => Boolean(document.querySelector('input[placeholder*="spotify"]')))) {
  await page.mouse.click(999, 151);
  await page.waitForTimeout(700);
}

// Make sure a track is playing so the Lyrics button exists.
await page.evaluate(() => document.querySelector('a[aria-label="Favorites"]')?.click());
await page.waitForTimeout(1400);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.cloudy-track-row')];
  (rows.find((r) => /Save Your Tears/i.test(r.textContent)) ?? rows[0])?.click();
});
await page.waitForTimeout(3000);

await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Lyrics')?.click());
await page.waitForTimeout(1000);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /fullscreen/i.test(b.getAttribute('aria-label') ?? ''))?.click());
await page.waitForTimeout(2000);
const fullscreen = await page.evaluate(() => document.body.innerText.includes('I saw you dancing'));
console.log('fullscreen lyrics visible:', fullscreen);

await record('d', 7, async () => {
  await page.mouse.move(760, 430, { steps: 14 });
  await page.waitForTimeout(1400);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 26); await page.waitForTimeout(260); }
  await page.waitForTimeout(900);
});
await page.keyboard.press('Escape');
await browser.close();
