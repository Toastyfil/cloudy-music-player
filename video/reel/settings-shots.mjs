// Screenshots each settings tab so the showcase copy matches the real UI.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'settings-shots');
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1440, height: 810 });
await page.evaluate(async () => {
  await window.cloudy.settings.set('themeId', 'mono');
  await window.cloudy.settings.set('coverBackground', false);
});
await page.reload();
await page.waitForTimeout(5000);

const dialogOpen = () => page.evaluate(() => {
  const text = document.body.innerText;
  return /Appearance/.test(text) && /Playback/.test(text);
});

for (let attempt = 0; attempt < 6 && !(await dialogOpen()); attempt++) {
  await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
  await page.waitForTimeout(1500);
  console.log('open attempt', attempt, await dialogOpen());
}
if (!(await dialogOpen())) {
  console.log('settings dialog never opened');
  await browser.close();
  process.exit(1);
}

const tabs = ['You', 'Interface', 'Integrations', 'Appearance', 'Banners', 'Tracks', 'Playback', 'Audio', 'Shortcuts', 'Storage', 'Advanced', 'About'];
for (const tab of tabs) {
  const ok = await page.getByRole('button', { name: tab, exact: true }).first().click().then(() => true).catch(() => false);
  await page.waitForTimeout(1300);
  const slug = tab.toLowerCase().replace(/\s+/g, '-');
  await page.screenshot({ path: path.join(out, `${slug}.png`) });
  const text = await page.evaluate(() => {
    const panels = [...document.querySelectorAll('div')].filter((n) => n.scrollHeight > n.clientHeight + 40 && n.clientHeight > 300);
    const panel = panels.at(-1);
    return (panel?.innerText ?? document.body.innerText).split('\n').filter(Boolean).slice(0, 26).join(' | ');
  });
  console.log(`--- ${tab} (clicked ${ok})`);
  console.log(text.slice(0, 340));
}
await browser.close();
