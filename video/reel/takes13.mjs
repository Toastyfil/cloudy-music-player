// 1440x810 mono clips of five settings tabs for the settings showcase.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const here = path.join(process.cwd(), 'video', 'reel');
const root = path.join(here, 'takes13');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1440, height: 810 });
const cdp = await page.context().newCDPSession(page);

async function record(name, duration, actions) {
  const dir = path.join(root, name);
  await fs.mkdir(dir, { recursive: true });
  let count = 0;
  const index = [];
  const start = Date.now();
  const handler = async (event) => {
    count += 1;
    const file = `f${String(count).padStart(5, '0')}.jpg`;
    index.push({ file, at: Date.now() - start });
    await fs.writeFile(path.join(dir, file), Buffer.from(event.data, 'base64'));
    await cdp.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
  };
  cdp.on('Page.screencastFrame', handler);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 96, maxWidth: 1440, maxHeight: 810, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  await page.screenshot({ path: path.join(root, `${name}.png`) });
  console.log(name, index.length, 'frames');
}

await page.evaluate(async () => {
  await window.cloudy.settings.set('themeId', 'mono');
  await window.cloudy.settings.set('coverBackground', false);
});
await page.waitForTimeout(1500);

const dialogOpen = () => page.evaluate(() => {
  const text = document.body.innerText;
  return /Appearance/.test(text) && /Playback/.test(text);
});
for (let attempt = 0; attempt < 6 && !(await dialogOpen()); attempt++) {
  await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
  await page.waitForTimeout(1500);
}
if (!(await dialogOpen())) throw new Error('settings dialog did not open');

async function tab(name, expect) {
  await page.getByRole('button', { name, exact: true }).first().click();
  await page.waitForTimeout(1100);
  const ok = await page.evaluate((token) => document.body.innerText.includes(token), expect);
  if (!ok) throw new Error(`tab ${name} did not show ${expect}`);
  // Settle the panel at the top.
  await page.mouse.move(760, 360);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(500);
}

// a — Interface: sidebar order and layout controls
await tab('Interface', 'Sidebar order');
await record('a', 5, async () => {
  await page.mouse.move(500, 330, { steps: 16 });
  await page.waitForTimeout(1200);
  for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 34); await page.waitForTimeout(230); }
  await page.waitForTimeout(800);
});

// b — Audio: output device list
await tab('Audio', 'Audio output device');
await record('b', 5, async () => {
  await page.mouse.move(700, 330, { steps: 16 });
  await page.waitForTimeout(1200);
  for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 34); await page.waitForTimeout(230); }
  await page.waitForTimeout(800);
});

// c — Playback: quality, caching, dynamic colour
await tab('Playback', 'Audio quality');
await record('c', 5, async () => {
  await page.mouse.move(760, 340, { steps: 16 });
  await page.waitForTimeout(1200);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 34); await page.waitForTimeout(230); }
  await page.waitForTimeout(800);
});

// d — Integrations: Discord presence
await tab('Integrations', 'Discord');
await record('d', 5, async () => {
  await page.mouse.move(760, 330, { steps: 16 });
  await page.waitForTimeout(1200);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 34); await page.waitForTimeout(250); }
  await page.waitForTimeout(800);
});

// e — Shortcuts: the key table
await tab('Shortcuts', 'Toggle lyrics');
await record('e', 5, async () => {
  await page.mouse.move(700, 350, { steps: 16 });
  await page.waitForTimeout(1200);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 30); await page.waitForTimeout(230); }
  await page.waitForTimeout(800);
});

await browser.close();
