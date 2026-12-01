import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
// close the import dialog if it survived
await page.keyboard.press('Escape');
await page.waitForTimeout(600);
await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(900);
const q = page.locator('footer button[aria-label="Queue"]');
console.log('queue buttons', await q.count());
if (await q.count()) await q.first().click();
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const heading = Array.from(document.querySelectorAll('*')).find((n) => n.children.length === 0 && /^QUEUE$/.test(n.textContent?.trim() ?? ''));
  if (!heading) return { found: false };
  let panel = heading;
  for (let i = 0; i < 6; i++) panel = panel.parentElement;
  const rows = Array.from(panel.querySelectorAll('[draggable="true"], li, [role="listitem"]')).slice(0, 6).map((n) => ({
    tag: n.tagName,
    cls: (n.className || '').toString().slice(0, 120),
    draggable: n.getAttribute('draggable'),
    text: (n.textContent || '').trim().slice(0, 40),
  }));
  return { found: true, rows, panelClass: (panel.className || '').toString().slice(0, 120) };
});
console.log(JSON.stringify(info, null, 1));
await browser.close();
