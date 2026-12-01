// Captures a clean library (Songs tab) and playlists view at 1920x1080.
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const out = (name) => path.join(process.cwd(), 'video', 'reel', name);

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
const tabs = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map((b) => b.textContent?.trim()).filter(Boolean).slice(0, 20));
console.log('tabs', JSON.stringify(tabs));
const songs = page.getByRole('button', { name: 'Songs', exact: true });
if (await songs.count()) { await songs.first().click(); await page.waitForTimeout(1600); }
await page.mouse.move(960, 800);
await page.waitForTimeout(600);
await page.screenshot({ path: out('ref8-library2.png') });

await page.evaluate(() => { location.hash = '#/favorites'; });
await page.waitForTimeout(2000);
await page.screenshot({ path: out('ref8-favorites.png') });
console.log('captured');
await browser.close();
