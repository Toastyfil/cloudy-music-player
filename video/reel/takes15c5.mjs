// c5: same "midnight city" session, inline lyrics panel, seeked into the vocal.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'c5');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(900);

const seek = () => page.evaluate(() => {
  const n = document.querySelector('[role="slider"][aria-label="Seek"]');
  return n?.getAttribute('aria-valuenow') || 'n/a';
});

await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(1000);
const input = page.locator('main input').first();
await input.click();
await input.fill('');
await input.type('midnight city', { delay: 30 });
await page.waitForTimeout(5200);
// Keep the header field in step with the page so no two queries are visible.
const header = page.locator('header input').first();
if (await header.count()) { await header.click(); await header.fill('midnight city'); await page.waitForTimeout(400); }
await page.mouse.move(960, 780);
await page.waitForTimeout(600);

const rows = page.locator('.cloudy-track-row');
let target = null;
for (let i = 0; i < (await rows.count()); i++) {
  const text = (await rows.nth(i).innerText()).toLowerCase();
  if (text.includes('m83')) { target = rows.nth(i); break; }
}
if (!target) target = rows.first();
await target.click();
await page.waitForTimeout(2600);

const bar = await page.evaluate(() => {
  const n = document.querySelector('[role="slider"][aria-label="Seek"]');
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
if (bar) { await page.mouse.click(bar.x + bar.w * 0.36, bar.y + bar.h / 2); await page.waitForTimeout(1200); }
let before = await seek();
await page.waitForTimeout(2200);
let after = await seek();
console.log('seek', before, '->', after);
if (before === after) {
  await page.locator('footer button[aria-label="Play"]').first().click().catch(() => undefined);
  await page.waitForTimeout(2500);
  before = await seek();
  await page.waitForTimeout(2000);
  after = await seek();
  console.log('after play', before, '->', after);
}

const has = await page.evaluate(() => document.body.innerText.includes('LYRICS'));
if (!has) { await page.locator('button[aria-label="Lyrics"]').first().click(); await page.waitForTimeout(2800); }
await page.screenshot({ path: path.join(root, 'c5-pre.png') });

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
const duration = 6.6;
await page.waitForTimeout(700);
await page.mouse.move(1420, 620, { steps: 10 });
await page.waitForTimeout(900);
await page.mouse.move(1600, 560, { steps: 10 });
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'c5.png') });
console.log('c5', index.length, 'frames', 'end', await seek());
await browser.close();
