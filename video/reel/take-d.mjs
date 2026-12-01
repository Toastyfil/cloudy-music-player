// Re-records the settings take on a wider viewport so the palette grid is not
// clipped by the dialog's width.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const dir = path.join(here, 'takes', 'd');
await fs.rm(dir, { recursive: true, force: true });
await fs.mkdir(dir, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9476', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1440, height: 810 });
await page.waitForTimeout(1200);
await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Appearance', exact: true }).click();
await page.waitForTimeout(900);
await page.evaluate(() => {
  const pane = [...document.querySelectorAll('*')].find(
    (el) => typeof el.className === 'string' && el.className.includes('overflow-y-auto p-6'),
  );
  if (pane) pane.scrollTop = 205;
});
await page.waitForTimeout(700);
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
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
for (const name of ['Ocean', 'Forest', 'Ember', 'Macchiato']) {
  await page.evaluate((label) => {
    [...document.querySelectorAll('button')].find((b) => b.getAttribute('title') === label)?.click();
  }, name);
  await page.waitForTimeout(1050);
}
await page.waitForTimeout(700);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
console.log('d', index.length, 'frames', ((index.at(-1)?.at ?? 0) / 1000).toFixed(2), 's');
await page.keyboard.press('Escape');
await page.setViewportSize({ width: 1280, height: 720 });
await browser.close();
