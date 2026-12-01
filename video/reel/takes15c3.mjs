// Re-records the lyrics scene on a clean track; rejects explicit lyric text.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
const dir = path.join(root, 'c3');
const BAD = /\b(fuck\w*|shit\w*|bitch\w*|nigga\w*|pussy|dick|hoe|thot|cocaine|ecstasy|percs?|molly|xans?|stab\w*|gun)\b/i;

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.keyboard.press('Escape');
await page.waitForTimeout(1000);

async function attempt(query, needle) {
  await page.evaluate(() => { location.hash = '#/search'; });
  await page.waitForTimeout(900);
  const input = page.locator('main input').first();
  await input.click();
  await input.fill('');
  await input.type(query, { delay: 30 });
  await page.waitForTimeout(5200);
  const rows = page.locator('.cloudy-track-row');
  const n = await rows.count();
  let target = null;
  for (let i = 0; i < n; i++) {
    const text = (await rows.nth(i).innerText()).toLowerCase();
    if (text.includes(needle)) { target = rows.nth(i); break; }
  }
  if (!target) { console.log('no row for', query); return null; }
  console.log('playing', (await target.innerText()).split('\n')[0]);
  await target.click();
  await page.waitForTimeout(4000);

  const slider = await page.evaluate(() => {
    const n2 = Array.from(document.querySelectorAll('[role="slider"]')).find((s) => s.getAttribute('aria-label') === 'Seek');
    if (!n2) return null;
    const r = n2.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  if (slider) { await page.mouse.click(slider.x + slider.w * 0.38, slider.y + slider.h / 2); await page.waitForTimeout(2200); }

  const has = await page.evaluate(() => document.body.innerText.includes('LYRICS'));
  if (!has) { await page.locator('button[aria-label="Lyrics"]').first().click(); await page.waitForTimeout(2600); }
  const expand = page.locator('button[aria-label="Fullscreen lyrics"]');
  if (await expand.count()) { await expand.first().click(); await page.waitForTimeout(3200); }
  const text = await page.evaluate(() => document.body.innerText);
  const hit = text.match(BAD);
  console.log('lyric screen', hit ? `REJECTED (${hit[0]})` : 'clean', 'chars', text.length);
  if (hit) {
    await page.screenshot({ path: path.join(root, `c3-rejected-${needle.replace(/\W+/g, '')}.png`) });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    return null;
  }
  await page.screenshot({ path: path.join(root, 'c3-pre.png') });
  return text;
}

let ok = await attempt('sunflower post malone', 'sunflower');
if (!ok) ok = await attempt('golden hour jvke', 'golden hour');
if (!ok) ok = await attempt('levitating dua lipa', 'levitating');
if (!ok) throw new Error('no clean track found');

await fs.rm(dir, { recursive: true, force: true });
await fs.mkdir(dir, { recursive: true });
const cdp = await page.context().newCDPSession(page);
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
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
const duration = 6.2;
await page.waitForTimeout(700);
await page.mouse.move(900, 700, { steps: 6 });
await page.waitForTimeout(2200);
const elapsed = Date.now() - start;
if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
await cdp.send('Page.stopScreencast').catch(() => undefined);
cdp.off('Page.screencastFrame', handler);
await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
await page.screenshot({ path: path.join(root, 'c3.png') });
console.log('c3', index.length, 'frames');
await browser.close();
