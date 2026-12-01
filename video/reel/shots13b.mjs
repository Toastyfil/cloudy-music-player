// Second pass: artist, releases, album, lyrics and fullscreen shots.
import { createRequire } from 'node:module';

const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
const log = (...a) => console.log(...a);
const shot = async (name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
  log('shot', name, await page.evaluate(() => location.pathname));
};
const search = async (query) => {
  await page.click('a[aria-label="Search"]');
  await page.waitForTimeout(800);
  const input = page.locator('input[placeholder*="…"]').first();
  await input.click();
  await input.fill('');
  await input.type(query, { delay: 50 });
  await page.waitForSelector('.cloudy-track-row', { timeout: 30000 }).catch(() => log('no rows'));
  await page.waitForTimeout(2500);
};

await search('frank ocean');
log('rows', await page.locator('.cloudy-track-row').count());

const artistsTab = page.getByRole('tab', { name: 'Artists', exact: true }).first();
await artistsTab.click();
await page.waitForTimeout(3000);

const openedArtist = await page.evaluate(() => {
  const row = [...document.querySelectorAll('button')].find((b) => /\nArtist$/.test(b.innerText.trim()));
  row?.click();
  return Boolean(row);
});
log('opened artist', openedArtist);
await page.waitForTimeout(7000);
await shot('artist');

const albumsHeader = await page.evaluate(() => {
  const head = [...document.querySelectorAll('h2, h3')].find((h) => h.textContent.trim() === 'Albums');
  head?.scrollIntoView({ block: 'start' });
  return Boolean(head);
});
log('albums header', albumsHeader);
await page.waitForTimeout(1500);
await shot('artist-albums');

const openedAlbum = await page.evaluate(() => {
  const head = [...document.querySelectorAll('h2, h3')].find((h) => h.textContent.trim() === 'Albums');
  const card = head?.parentElement?.querySelector('button');
  card?.click();
  return Boolean(card);
});
log('opened album', openedAlbum);
await page.waitForTimeout(7000);
await shot('album');

// --- play -> lyrics -> fullscreen
await search('sza');
const row = page.locator('.cloudy-track-row').first();
log('play rows', await row.count());
await row.click();
await page.waitForTimeout(14000);
const lyrics = page.locator('button[aria-label="Lyrics"]').first();
log('lyrics btn', await lyrics.count());
if (await lyrics.count()) {
  await lyrics.click();
  await page.waitForTimeout(5500);
  await shot('lyrics');
  const full = page.locator('button[aria-label="Fullscreen lyrics"]').first();
  log('fullscreen btn', await full.count());
  if (await full.count()) {
    await full.click();
    await page.waitForTimeout(4500);
    await shot('fullscreen');
    const close = page.locator('button[aria-label="Close lyrics"]').first();
    if (await close.count()) await close.click();
  }
}

await browser.close();
log('done');
