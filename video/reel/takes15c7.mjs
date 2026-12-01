// c7: fullscreen lyrics after seeking past the intro.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'c7');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(1200);

const seek = () => page.evaluate(() => {
  const n = document.querySelector('[role="slider"][aria-label="Seek"]');
  return n?.getAttribute('aria-valuenow') || 'n/a';
});

const inFullscreen = await page.evaluate(() => !document.querySelector('[role="slider"][aria-label="Seek"]'));
if (inFullscreen) { await page.keyboard.press('Escape'); await page.waitForTimeout(1500); }

const bar = await page.evaluate(() => {
  const n = document.querySelector('[role="slider"][aria-label="Seek"]');
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
console.log('seekbar', JSON.stringify(bar));
if (bar) { await page.mouse.click(bar.x + bar.w * 0.46, bar.y + bar.h / 2); await page.waitForTimeout(2500); }
console.log('clock after seek', await seek());
await page.screenshot({ path: path.join(root, 'c7-inline.png') });

const expand = page.locator('button[aria-label="Fullscreen lyrics"]');
if (await expand.count()) { await expand.first().click(); await page.waitForTimeout(3200); }
console.log('clock fullscreen', await seek());
await page.screenshot({ path: path.join(root, 'c7-pre.png') });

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
const duration = 7.6;
await page.waitForTimeout(900);
await page.mouse.move(1200, 780, { steps: 8 });
await page.waitForTimeout(1400);
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'c7.png') });
console.log('c7', index.length, 'frames', 'end', await seek());
await browser.close();
