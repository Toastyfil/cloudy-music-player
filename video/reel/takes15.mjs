// Records the six promo clips at 1920x1080 for cinema11.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(root, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
const cdp = await page.context().newCDPSession(page);
const W = 1920;
const H = 1080;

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
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  await page.screenshot({ path: path.join(root, `${name}.png`) });
  console.log(name, index.length, 'frames', ((index.at(-1)?.at ?? 0) / 1000).toFixed(2) + 's');
}

const body = () => page.evaluate(() => document.body.innerText);
const lyricsOpen = () => page.evaluate(() => document.body.innerText.includes('LYRICS'));
const dialogOpen = () => page.evaluate(() => document.body.innerText.includes('Import a playlist'));

// ---- deterministic look
await page.evaluate(async () => {
  await window.cloudy.settings.set('themeId', 'mono');
  await window.cloudy.settings.set('coverBackground', false);
  await window.cloudy.settings.set('bannerOpacity', 100);
  await window.cloudy.settings.set('bannerBlur', 0);
  await window.cloudy.settings.set('panelBlur', 16);
});
await page.waitForTimeout(1800);

// ============ a — search
await page.evaluate(() => { location.hash = '#/search'; });
await page.waitForTimeout(1400);
const input = page.locator('main input').first();
await input.click();
await input.fill('');
await page.waitForTimeout(500);
await record('a', 7.2, async () => {
  await page.waitForTimeout(350);
  await input.type('midnight city', { delay: 62 });
  await page.waitForTimeout(3600);
  await page.mouse.move(1180, 700, { steps: 14 });
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 26); await page.waitForTimeout(210); }
  await page.waitForTimeout(700);
});

// ============ b — play, now the player bar
const rows = page.locator('.cloudy-track-row');
console.log('rows', await rows.count());
await rows.first().click();
await page.waitForTimeout(3500);
const playing = await page.evaluate(() => !!document.querySelector('button[aria-label="Pause"]'));
console.log('playing', playing);
await record('b', 5.2, async () => {
  await page.waitForTimeout(300);
  await page.mouse.move(1500, 960, { steps: 12 });
  await page.waitForTimeout(900);
  await page.mouse.move(1720, 965, { steps: 10 });
  await page.waitForTimeout(2400);
});

// ============ c — fullscreen lyrics
if (!(await lyricsOpen())) {
  await page.locator('button[aria-label="Lyrics"]').first().click();
  await page.waitForTimeout(2600);
}
console.log('lyrics open', await lyricsOpen());
const expand = page.locator('button[aria-label="Fullscreen lyrics"]');
console.log('expand buttons', await expand.count());
if (await expand.count()) {
  await expand.first().click();
  await page.waitForTimeout(3400);
}
await record('c', 5.4, async () => {
  await page.waitForTimeout(2600);
  await page.mouse.move(960, 700, { steps: 8 });
  await page.waitForTimeout(2200);
});
await page.keyboard.press('Escape');
await page.waitForTimeout(1500);
if (await lyricsOpen()) {
  const close = page.locator('button[aria-label="Close lyrics"]');
  if (await close.count()) await close.first().click().catch(() => undefined);
  await page.waitForTimeout(900);
}

// ============ d — queue panel
await page.locator('footer button[aria-label="Queue"]').first().click();
await page.waitForTimeout(1800);
await record('d', 4.8, async () => {
  await page.waitForTimeout(600);
  const queueRows = page.locator('aside .cloudy-track-row, [data-queue] .cloudy-track-row');
  const n = await queueRows.count();
  console.log('queue rows', n);
  if (n > 3) {
    const third = queueRows.nth(2);
    const box = await third.boundingBox();
    if (box) {
      await page.mouse.move(box.x + 220, box.y + box.height / 2, { steps: 10 });
      await page.mouse.down();
      await page.waitForTimeout(200);
      await page.mouse.move(box.x + 220, box.y - 66, { steps: 18 });
      await page.waitForTimeout(260);
      await page.mouse.up();
    }
  }
  await page.waitForTimeout(1500);
});
await page.keyboard.press('Escape');
await page.waitForTimeout(900);

// ============ e — import dialog, link pasted
await page.locator('button[aria-label="Import playlist"]').first().click();
await page.waitForTimeout(1400);
if (!(await dialogOpen())) {
  await page.locator('button[aria-label="Import playlist"]').first().click();
  await page.waitForTimeout(1400);
}
const link = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M';
await record('e', 4.8, async () => {
  await page.keyboard.type(link, { delay: 12 });
  await page.waitForTimeout(600);
  await page.mouse.move(1201, 258, { steps: 12 });
  await page.waitForTimeout(3200);
});
// close the dialog without importing
await page.keyboard.press('Escape');
await page.waitForTimeout(900);
console.log('dialog still open', await dialogOpen());
if (await dialogOpen()) {
  await page.mouse.click(960, 980);
  await page.waitForTimeout(700);
}

// ============ f — library
await page.evaluate(() => { location.hash = '#/library'; });
await page.waitForTimeout(2200);
await record('f', 5.0, async () => {
  await page.waitForTimeout(500);
  await page.mouse.move(1200, 640, { steps: 14 });
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 40); await page.waitForTimeout(240); }
  await page.waitForTimeout(900);
});

await browser.close();
