// Records c4: search page with the inline lyrics panel, verified playing.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'c4');
const BAD = /\b(fuck\w*|shit\w*|bitch\w*|nigga\w*|pussy|dick|hoe|thot|cocaine|ecstasy|percs?|molly|xans?|stab\w*|gun)\b/i;

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(900);

const clock = () => page.evaluate(() => {
  const seek = document.querySelector('[role="slider"][aria-label="Seek"]');
  return seek?.getAttribute('aria-valuetext') || seek?.getAttribute('aria-valuenow') || 'n/a';
});

await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(1000);
const input = page.locator('main input').first();
await input.click();
await input.fill('');
await input.type('sunflower post malone', { delay: 30 });
await page.waitForTimeout(5200);
const rows = page.locator('.cloudy-track-row');
const n = await rows.count();
let target = null;
for (let i = 0; i < n; i++) { if ((await rows.nth(i).innerText()).toLowerCase().includes('sunflower')) { target = rows.nth(i); break; } }
if (!target) throw new Error('no sunflower row');
await target.click();
await page.waitForTimeout(2500);

let t0 = await clock();
await page.waitForTimeout(2000);
let t1 = await clock();
console.log('clock', t0, '->', t1);
if (t0 === t1) {
  await page.locator('footer button[aria-label="Play"]').first().click().catch(() => undefined);
  await page.waitForTimeout(2500);
  t0 = await clock();
  await page.waitForTimeout(2000);
  t1 = await clock();
  console.log('after play click', t0, '->', t1);
}

const has = await page.evaluate(() => document.body.innerText.includes('LYRICS'));
if (!has) { await page.locator('button[aria-label="Lyrics"]').first().click(); await page.waitForTimeout(2600); }
const text = await page.evaluate(() => document.body.innerText);
const hit = text.match(BAD);
console.log('lyric screen', hit ? `REJECTED ${hit[0]}` : 'clean');
await page.screenshot({ path: path.join(root, 'c4-pre.png') });
if (hit) throw new Error('explicit lyrics');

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
const duration = 6.4;
await page.waitForTimeout(600);
await page.mouse.move(1300, 700, { steps: 8 });
await page.waitForTimeout(900);
await page.mouse.move(1500, 640, { steps: 8 });
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'c4.png') });
console.log('c4', index.length, 'frames', 'clock end', await clock());
await browser.close();
