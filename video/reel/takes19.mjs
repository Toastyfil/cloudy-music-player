// Take j: Audio tab, scrolling from the EQ down to tempo and reverb.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'j');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const all = browser.contexts()[0].pages();
const page = all.find((p) => !p.url().includes('#/mini')) ?? all[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(900);
await page.keyboard.press('Escape');
await page.waitForTimeout(700);

const has = (t) => page.evaluate((x) => document.body.innerText.includes(x), t);
for (let i = 0; i < 6 && !(await has('Equalizer')); i++) {
  await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
  await page.waitForTimeout(1400);
}
console.log('dialog open', await has('Equalizer'));
await page.screenshot({ path: path.join(root, 'j-open.png') });

const panel = await page.evaluate(() => {
  const node = Array.from(document.querySelectorAll('*')).find((n) => n.children.length === 0 && n.textContent?.trim() === 'Equalizer');
  if (!node) return null;
  const box = node.closest('[class*="overflow"]') || node.parentElement;
  const r = (box || node).getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
console.log('panel', JSON.stringify(panel));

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

const cx = panel ? panel.x + panel.w / 2 : 960;
const cy = panel ? panel.y + panel.h / 2 : 540;
await page.mouse.move(cx, cy);
await page.waitForTimeout(500);
for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 150); await page.waitForTimeout(260); }
await page.waitForTimeout(2200);

await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'j.png') });
console.log('j', index.length, 'frames');
console.log('tail text', (await page.evaluate(() => document.body.innerText)).slice(-260).replace(/\n/g, ' | '));
await browser.close();
