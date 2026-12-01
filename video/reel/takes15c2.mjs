// Re-records the lyrics scene after seeking into the vocal, so a line is active.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'c2');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(800);

const sliders = await page.evaluate(() => Array.from(document.querySelectorAll('[role="slider"]')).map((n) => {
  const r = n.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, label: n.getAttribute('aria-label') };
}));
console.log('sliders', JSON.stringify(sliders));

const bar = sliders.find((s) => s.w > 300) ?? sliders[0];
if (!bar) throw new Error('no progress slider');
await page.mouse.click(bar.x + bar.w * 0.42, bar.y + bar.h / 2);
await page.waitForTimeout(1800);
const t1 = await page.evaluate(() => Array.from(document.querySelectorAll('span,div')).map((n) => n.textContent?.trim() ?? '').filter((s) => /^\d{1,2}:\d{2}$/.test(s)).slice(-2));
console.log('clock', t1);

const openLyrics = async () => {
  const has = await page.evaluate(() => document.body.innerText.includes('LYRICS'));
  if (!has) { await page.locator('button[aria-label="Lyrics"]').first().click(); await page.waitForTimeout(2400); }
};
await openLyrics();
const expand = page.locator('button[aria-label="Fullscreen lyrics"]');
console.log('expand', await expand.count());
if (await expand.count()) { await expand.first().click(); await page.waitForTimeout(3000); }
await page.screenshot({ path: path.join(root, 'c2-pre.png') });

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
const duration = 6.2;
await page.waitForTimeout(700);
await page.mouse.move(900, 700, { steps: 6 });
await page.waitForTimeout(900);
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'c2.png') });
console.log('c2', index.length, 'frames');
await browser.close();
