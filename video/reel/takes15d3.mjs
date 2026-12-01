// Records take d3: queue panel over live search results, with a drag reorder.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'd3');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(700);

// Rebuild the search so the page behind the queue is not empty.
await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(900);
const queueWasOpen = await page.evaluate(() => document.body.innerText.includes('QUEUE') || document.body.innerText.includes('Queue\n1'));
const input = page.locator('main input').first();
await input.click();
await input.fill('');
await input.type('midnight city', { delay: 40 });
await page.waitForTimeout(5200);
console.log('rows', await page.locator('.cloudy-track-row').count());
await page.mouse.move(960, 700);
await page.waitForTimeout(400);

const queueBtn = page.locator('footer button[aria-label="Queue"]');
await queueBtn.first().click();
await page.waitForTimeout(1500);

const rows = page.locator('[draggable="true"]');
console.log('draggable', await rows.count());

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

await page.waitForTimeout(600);
try {
  await rows.nth(1).dragTo(rows.nth(0), { targetPosition: { x: 240, y: 22 } });
  console.log('drag ok');
} catch (error) {
  console.log('drag failed', String(error).slice(0, 100));
}
await page.waitForTimeout(1200);
const duration = 5.4;
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'd3.png') });
console.log('d3', index.length, 'frames');
await browser.close();
