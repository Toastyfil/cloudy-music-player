import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.keyboard.press('Escape');
await page.waitForTimeout(800);
await page.evaluate(() => document.querySelector('a[aria-label="Playlists"]')?.click());
await page.waitForTimeout(2500);
const btn = page.locator('button[aria-label="Import playlist"]').first();
if (await btn.count()) { await btn.click(); } else { await page.getByText('Import a playlist', { exact: false }).first().click(); }
await page.waitForTimeout(2000);
await page.screenshot({ path: 'docs/screenshots/import.png' });
console.log('import shot');
await page.keyboard.press('Escape');
await browser.close();
console.log('done');
