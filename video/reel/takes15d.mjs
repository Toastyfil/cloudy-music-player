// Records take d2: the queue panel with a real drag reorder.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'd2');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(700);
await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(1200);

const queueBtn = page.locator('footer button[aria-label="Queue"]');
if (!(await queueBtn.count())) throw new Error('no queue button');
await queueBtn.first().click();
await page.waitForTimeout(1600);

const rows = page.locator('[draggable="true"]');
const n = await rows.count();
console.log('draggable rows', n);
const texts = async () => (await rows.allInnerTexts()).map((s) => s.split('\n')[0]).slice(0, 5);
console.log('before', JSON.stringify(await texts()));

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

const duration = 5.2;
await page.waitForTimeout(500);
const target = rows.nth(0);
const box = await target.boundingBox();
try {
  await rows.nth(2).dragTo(target, { targetPosition: { x: 240, y: 18 } });
  console.log('dragTo done');
} catch (error) {
  console.log('dragTo failed', String(error).slice(0, 120));
  if (box) {
    const third = await rows.nth(2).boundingBox();
    if (third) {
      await page.mouse.move(third.x + 240, third.y + third.height / 2, { steps: 8 });
      await page.mouse.down();
      await page.mouse.move(third.x + 240, box.y + 18, { steps: 24 });
      await page.waitForTimeout(200);
      await page.mouse.up();
    }
  }
}
await page.waitForTimeout(900);
console.log('after', JSON.stringify(await texts()));
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'd2.png') });
console.log('d2', index.length, 'frames');
await browser.close();
