// Recon 2: ensure real playback, then grab fullscreen lyrics, queue, import and settings.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'recon15');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
const shot = async (n) => { await page.screenshot({ path: path.join(root, `${n}.png`) }); console.log('shot', n); };
const time = () => page.evaluate(() => {
  const m = Array.from(document.querySelectorAll('span,div')).map((n) => n.textContent?.trim() ?? '').filter((s) => /^\d{1,2}:\d{2}$/.test(s));
  return m.join(' ');
});

await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(1200);
const input = page.locator('main input').first();
await input.click();
await input.fill('');
await input.type('midnight city', { delay: 55 });
await page.waitForTimeout(5000);
await page.locator('.cloudy-track-row').first().click();
await page.waitForTimeout(1200);
// Make sure playback is actually running.
const playBtn = page.locator('footer button[aria-label="Play"]');
if (await playBtn.count()) { await playBtn.first().click().catch(() => undefined); }
await page.waitForTimeout(7000);
console.log('time after play', await time());
await shot('01-playing');

// Fullscreen lyrics
await page.locator('button[aria-label="Lyrics"]').first().click();
await page.waitForTimeout(2200);
const fsBtn = page.locator('button[aria-label="Fullscreen lyrics"]');
console.log('fullscreen buttons', await fsBtn.count());
if (await fsBtn.count()) { await fsBtn.first().click(); }
await page.waitForTimeout(4500);
console.log('time in fullscreen', await time());
await shot('02-fullscreen-lyrics');
const labels = await page.evaluate(() => Array.from(document.querySelectorAll('button[aria-label]')).map((n) => n.getAttribute('aria-label')));
console.log('fsLabels', JSON.stringify(labels));
await page.keyboard.press('Escape');
await page.waitForTimeout(1200);
await page.keyboard.press('Escape');
await page.waitForTimeout(900);

// Queue
await page.evaluate(() => { location.hash = '#/queue'; });
await page.waitForTimeout(1600);
await shot('03-queue');
console.log('queueText', (await page.evaluate(() => document.body.innerText)).slice(0, 400));

// Import dialog
await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(900);
await page.locator('button[aria-label="Import playlist"]').first().click();
await page.waitForTimeout(1500);
await shot('04-import');
console.log('importText', (await page.evaluate(() => document.body.innerText)).slice(0, 600));
await page.keyboard.press('Escape');
await page.waitForTimeout(800);

// Library / favorites
await page.evaluate(() => { location.hash = '#/library'; });
await page.waitForTimeout(1800);
await shot('05-library');
await page.evaluate(() => { location.hash = '#/favorites'; });
await page.waitForTimeout(1500);
await shot('06-favorites');

// Settings audio
await page.locator('button[aria-label="Settings"]').first().click();
await page.waitForTimeout(1800);
await page.getByRole('button', { name: 'Audio', exact: true }).first().click();
await page.waitForTimeout(1400);
await shot('07-audio');
console.log('settingsText', (await page.evaluate(() => document.body.innerText)).slice(0, 400));
await browser.close();
