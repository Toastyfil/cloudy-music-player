// Captures fresh README screenshots from the running app (CDP 9477).
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';

const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');

const out = 'docs/screenshots';
await fs.mkdir(out, { recursive: true });

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
const cdp = await page.context().newCDPSession(page);

try {
  const isMax = await page.evaluate(() => window.cloudy.window.isMaximized());
  if (!isMax) {
    await page.evaluate(() => window.cloudy.window.toggleMaximize());
    await page.waitForTimeout(1500);
  }
  console.log('viewport', await page.evaluate(() => `${innerWidth}x${innerHeight}`));
} catch (e) {
  console.log('resize failed', e.message);
}

const shot = async (name) => {
  await page.waitForTimeout(500);
  const p = `${out}/${name}.png`;
  await page.screenshot({ path: p });
  const size = await page.evaluate(() => [innerWidth, innerHeight]);
  console.log(name, size.join('x'));
};

await page.evaluate(async () => {
  const s = window.cloudy.settings;
  await s.set('themeId', 'mono');
  await s.set('coverBackground', false);
  await s.set('bannerOpacity', 100);
  await s.set('bannerBlur', 0);
  await s.set('panelBlur', 16);
  await s.set('mono', false);
});
await page.reload();
await page.waitForTimeout(2500);

await page.click('a[aria-label="Home"]');
await page.waitForTimeout(1200);
await shot('home');

await page.click('a[aria-label="Search"]');
await page.waitForTimeout(700);
const input = page.locator('input[placeholder]').last();
await input.click();
await input.fill('');
await input.type('frank ocean', { delay: 60 });
await page.waitForTimeout(3000);
await page.waitForSelector('.cloudy-track-row', { timeout: 25000 }).catch(() => console.log('no search rows'));
await page.waitForTimeout(2500);
await shot('search');

const artistLink = page.locator('a[href^="/artist/"]').first();
if (await artistLink.count()) {
  await artistLink.click();
  await page.waitForTimeout(4000);
  await shot('artist');
  const albumsHeader = page.getByText('Albums', { exact: true }).first();
  if (await albumsHeader.count()) {
    await albumsHeader.scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    await shot('artist-albums');
  }
  const albumLink = page.locator('a[href^="/album/"]').first();
  if (await albumLink.count()) {
    await albumLink.click();
    await page.waitForTimeout(4000);
    await shot('album');
  }
}

await page.click('a[aria-label="Library"]');
await page.waitForTimeout(2500);
await shot('library');

await page.click('a[aria-label="Favorites"]');
await page.waitForTimeout(2500);
await shot('favorites');

await page.click('a[aria-label="Playlists"]');
await page.waitForTimeout(2000);
await shot('playlists');

await page.click('a[aria-label="Home"]');
await page.waitForTimeout(1500);
const row = page.locator('.cloudy-track-row').first();
if (await row.count()) {
  await row.click();
  await page.waitForTimeout(11000);
  const lyrics = page.locator('button[aria-label="Lyrics"]').first();
  if (await lyrics.count()) {
    await lyrics.click();
    await page.waitForTimeout(3500);
    await shot('lyrics');
    const full = page.locator('button[aria-label="Fullscreen lyrics"]').first();
    if (await full.count()) {
      await full.click();
      await page.waitForTimeout(3000);
      await shot('fullscreen');
      const close = page.locator('button[aria-label="Close lyrics"]').first();
      if (await close.count()) await close.click();
      await page.waitForTimeout(1200);
    }
  }
}

const queue = page.locator('button[aria-label="Queue"], button[aria-label="queue"]').first();
if (await queue.count()) {
  await queue.click();
  await page.waitForTimeout(1500);
  await shot('queue');
  await queue.click();
  await page.waitForTimeout(800);
}

const settings = page.locator('button[aria-label="Settings"]').first();
if (await settings.count()) {
  await settings.click();
  await page.waitForTimeout(1200);
  for (const [tab, name] of [['Appearance', 'appearance'], ['Audio', 'settings-playback']]) {
    const t = page.getByText(tab, { exact: true }).first();
    if (await t.count()) {
      await t.click();
      await page.waitForTimeout(1200);
      await shot(name);
    }
  }
  await page.keyboard.press('Escape');
}

await browser.close();
console.log('done');
