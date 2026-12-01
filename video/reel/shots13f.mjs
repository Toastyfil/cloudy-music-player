import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
const shot = async (n) => { await page.waitForTimeout(900); await page.screenshot({ path: `docs/screenshots/${n}.png` }); console.log('shot', n, await page.evaluate(() => `${innerWidth}x${innerHeight}`)); };
await page.keyboard.press('Escape');
await page.waitForTimeout(900);
for (const [label, name] of [['Home', 'home'], ['Library', 'library'], ['Favorites', 'favorites'], ['Playlists', 'playlists']]) {
  await page.evaluate((l) => document.querySelector(`a[aria-label="${l}"]`)?.click(), label);
  await page.waitForTimeout(3500);
  await shot(name);
}
await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
await page.waitForTimeout(1600);
for (const [label, name] of [['Appearance', 'appearance'], ['Audio', 'settings-playback']]) {
  const tab = page.getByText(label, { exact: true }).first();
  if (await tab.count()) { await tab.click(); await page.waitForTimeout(1600); await shot(name); }
}
await page.keyboard.press('Escape');
await page.waitForTimeout(800);
await page.evaluate(() => document.querySelector('a[aria-label="Home"]')?.click());
await page.waitForTimeout(2500);
await shot('home');
await browser.close();
console.log('done');
