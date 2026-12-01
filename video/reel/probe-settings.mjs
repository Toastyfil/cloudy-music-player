import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const pages = browser.contexts()[0].pages();
console.log('pages', pages.length, pages.map((p) => p.url().slice(-40)));
const page = pages[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
console.log('url', page.url());
console.log('text', (await page.evaluate(() => document.body.innerText)).slice(0, 200).replace(/\n/g, ' | '));
const btns = await page.evaluate(() => Array.from(document.querySelectorAll('button')).map((b) => b.getAttribute('aria-label') || b.textContent?.trim().slice(0, 20)).filter(Boolean).slice(0, 40));
console.log('buttons', JSON.stringify(btns));

// try a real mouse click on the settings button
const btn = page.locator('button[aria-label="Settings"]').first();
console.log('settings count', await btn.count(), await btn.isVisible().catch(() => false));
if (await btn.count()) {
  await btn.click({ force: true }).catch((e) => console.log('click err', String(e).slice(0, 120)));
  await page.waitForTimeout(1800);
}
console.log('after click equalizer?', await page.evaluate(() => document.body.innerText.includes('Equalizer')));
await page.keyboard.press('Control+Comma').catch(() => undefined);
await page.waitForTimeout(1500);
console.log('after shortcut equalizer?', await page.evaluate(() => document.body.innerText.includes('Equalizer')));
await page.screenshot({ path: 'video/reel/probe-settings.png' });
await browser.close();
