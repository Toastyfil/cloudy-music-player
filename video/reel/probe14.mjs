// One-off probe: current UI, routes and clickable labels for the promo captures.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'probe14');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1440, height: 810 });
await page.waitForTimeout(800);
console.log('url', page.url());
await page.screenshot({ path: path.join(root, '1-home.png') });

const labels = await page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label],a[aria-label]')).map((n) => `${n.tagName.toLowerCase()}[aria-label="${n.getAttribute('aria-label')}"]`));
console.log('labels', JSON.stringify(labels));

await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(900);
const input = page.locator('input[type="search"], input[placeholder]').first();
await input.click();
await input.fill('midnight city');
await page.waitForTimeout(4500);
await page.screenshot({ path: path.join(root, '2-search.png') });
console.log('rows', await page.locator('.cloudy-track-row').count());
console.log('body', (await page.evaluate(() => document.body.innerText)).slice(0, 900));
await browser.close();
