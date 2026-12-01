// Records take g: clean library (Songs tab) with a slow scroll, 1080p.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'g');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(1200);
await page.evaluate(async () => {
  await window.cloudy.settings.set('themeId', 'mono');
  await window.cloudy.settings.set('coverBackground', false);
});
await page.waitForTimeout(1200);
await page.evaluate(() => { location.hash = '#/library'; });
await page.waitForTimeout(2200);
const songs = page.getByRole('button', { name: 'Songs', exact: true });
if (await songs.count()) { await songs.first().click(); await page.waitForTimeout(1400); }
await page.mouse.move(960, 780);
await page.waitForTimeout(600);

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
await page.waitForTimeout(500);
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 30); await page.waitForTimeout(320); }
await page.waitForTimeout(2200);
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -30); await page.waitForTimeout(320); }
await page.waitForTimeout(1500);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'g.png') });
console.log('g', index.length, 'frames');
await browser.close();
