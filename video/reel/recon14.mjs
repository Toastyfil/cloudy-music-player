// Recon: walk every promo state once and screenshot it so the take list is correct.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'recon14');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
const shot = async (name) => { await page.screenshot({ path: path.join(root, `${name}.png`) }); console.log('shot', name); };
const labels = () => page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label]')).map((n) => n.getAttribute('aria-label')));

await page.waitForTimeout(1500);
await shot('01-home-1920');

// ---- search
await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(1200);
const searchInput = page.locator('main input').first();
await searchInput.click();
await searchInput.type('midnight city', { delay: 90 });
await page.waitForTimeout(6000);
await shot('02-search-results');
console.log('rows', await page.locator('.cloudy-track-row').count());
console.log('resultText', (await page.locator('main').innerText()).slice(0, 700));
console.log('labels', JSON.stringify(await labels()));

// ---- play first row
await page.locator('.cloudy-track-row').first().click();
await page.waitForTimeout(4500);
await shot('03-playing');
console.log('player', (await page.evaluate(() => document.body.innerText)).slice(-260));

// ---- now playing panel (click cover in player bar)
await page.locator('footer img, [class*="player"] img').first().click().catch(() => undefined);
await page.waitForTimeout(1600);
await shot('04-nowplaying');

// ---- lyrics
await page.locator('button[aria-label="Lyrics"]').first().click();
await page.waitForTimeout(2500);
await shot('05-lyrics');
console.log('lyricLabels', JSON.stringify(await labels()));
await browser.close();
