import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
for (let i = 0; i < 4; i++) {
  const open = await page.evaluate(() => document.body.innerText.includes('Import a playlist'));
  if (!open) break;
  const info = await page.evaluate(() => {
    const overlay = document.querySelector('div.fixed.z-\\[70\\]');
    const buttons = overlay ? Array.from(overlay.querySelectorAll('button')).map((b) => b.getAttribute('aria-label') || b.textContent?.trim()) : [];
    return { buttons };
  });
  console.log('open, overlay buttons', JSON.stringify(info));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  let still = await page.evaluate(() => document.body.innerText.includes('Import a playlist'));
  if (still) { await page.mouse.click(960, 980); await page.waitForTimeout(700); still = await page.evaluate(() => document.body.innerText.includes('Import a playlist')); }
  if (still) {
    // the X sits at the dialog's top-right corner
    const box = await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('*')).find((n) => n.children.length === 0 && n.textContent?.trim() === 'Import a playlist');
      if (!heading) return null;
      const r = heading.getBoundingClientRect();
      return { x: r.right, y: r.top };
    });
    console.log('heading box', box);
    if (box) { await page.mouse.click(box.x + 210, box.y - 12); await page.waitForTimeout(700); }
  }
}
console.log('still open', await page.evaluate(() => document.body.innerText.includes('Import a playlist')));
await browser.close();
