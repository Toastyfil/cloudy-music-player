// c6: fullscreen lyrics, live playback, seeked into the vocal.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'c6');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(900);

const seek = () => page.evaluate(() => {
  const n = document.querySelector('[role="slider"][aria-label="Seek"]');
  return n?.getAttribute('aria-valuenow') || 'n/a';
});

// The lyrics panel should already hold Midnight City; make sure playback runs.
const has = await page.evaluate(() => document.body.innerText.includes('LYRICS'));
if (!has) {
  await page.evaluate(() => { location.hash = '#/search'; });
  await page.waitForTimeout(1000);
  const input = page.locator('main input').first();
  await input.click();
  await input.fill('');
  await input.type('midnight city', { delay: 30 });
  await page.waitForTimeout(5000);
  await page.locator('.cloudy-track-row').first().click();
  await page.waitForTimeout(2600);
  await page.locator('button[aria-label="Lyrics"]').first().click();
  await page.waitForTimeout(2800);
}
let a = await seek();
await page.waitForTimeout(2000);
let b = await seek();
console.log('clock', a, '->', b);
if (a === b) {
  await page.locator('footer button[aria-label="Play"]').first().click().catch(() => undefined);
  await page.waitForTimeout(2500);
  a = await seek();
  await page.waitForTimeout(2000);
  b = await seek();
  console.log('after play', a, '->', b);
}

const expand = page.locator('button[aria-label="Fullscreen lyrics"]');
if (await expand.count()) { await expand.first().click(); await page.waitForTimeout(3000); }
a = await seek();
await page.waitForTimeout(2000);
b = await seek();
console.log('fullscreen clock', a, '->', b);
await page.screenshot({ path: path.join(root, 'c6-pre.png') });

await fs.rm(dir, { recursive: true, force: true });
await fs.mkdir(dir, { recursive: true });
const cdp = await page.context().newCDPSession(page);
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
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
const duration = 7.4;
await page.waitForTimeout(900);
await page.mouse.move(1200, 760, { steps: 8 });
await page.waitForTimeout(1000);
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'c6.png') });
console.log('c6', index.length, 'frames', 'end', await seek());
await browser.close();
