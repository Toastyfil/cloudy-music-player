// Records h (tempo + reverb drags) and i (EQ band drags) at 1080p.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(process.cwd() + '/x.js');
const { chromium } = require('./video/.tools/node_modules/playwright');
const root = path.join(process.cwd(), 'video', 'reel', 'takes15');

const browser = await chromium.connectOverCDP('http://127.0.0.1:9477', { timeout: 30000 });
const page = browser.contexts()[0].pages()[0];
await page.setViewportSize({ width: 1920, height: 1080 });
await page.waitForTimeout(900);
await page.keyboard.press('Escape');
await page.waitForTimeout(600);

const cdp = await page.context().newCDPSession(page);
async function record(name, duration, actions) {
  const dir = path.join(root, name);
  await fs.rm(dir, { recursive: true, force: true });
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
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await actions();
  const elapsed = Date.now() - start;
  if (elapsed < duration * 1000) await page.waitForTimeout(duration * 1000 - elapsed);
  await cdp.send('Page.stopScreencast').catch(() => undefined);
  cdp.off('Page.screencastFrame', handler);
  await fs.writeFile(path.join(dir, 'index.json'), JSON.stringify(index));
  await page.screenshot({ path: path.join(root, `${name}.png`) });
  console.log(name, index.length, 'frames');
}

// open settings -> Audio
const dialogOpen = () => page.evaluate(() => document.body.innerText.includes('Appearance') && document.body.innerText.includes('Playback'));
for (let i = 0; i < 5 && !(await dialogOpen()); i++) {
  await page.evaluate(() => document.querySelector('button[aria-label="Settings"]')?.click());
  await page.waitForTimeout(1400);
}
await page.getByRole('button', { name: 'Audio', exact: true }).first().click();
await page.waitForTimeout(1600);
await page.mouse.move(760, 420);
await page.waitForTimeout(400);

const sliders = await page.evaluate(() => Array.from(document.querySelectorAll('[role="slider"]')).map((n) => {
  const r = n.getBoundingClientRect();
  return { label: n.getAttribute('aria-label'), x: r.x, y: r.y, w: r.width, h: r.height };
}));
console.log('sliders', JSON.stringify(sliders.slice(0, 16)));

const drag = async (box, fromRatio, toRatio, steps = 18) => {
  const y = box.y + box.h / 2;
  await page.mouse.move(box.x + box.w * fromRatio, y, { steps: 8 });
  await page.mouse.down();
  await page.waitForTimeout(120);
  await page.mouse.move(box.x + box.w * toRatio, y, { steps });
  await page.waitForTimeout(180);
  await page.mouse.up();
};

// h — EQ band + tempo
const bands = sliders.filter((s) => /Hz|kHz/.test(s.label || ''));
const tempo = sliders.find((s) => /tempo|speed|pitch/i.test(s.label || ''));
console.log('bands', bands.length, 'tempo', tempo ? tempo.label : 'none');

await record('h', 4.6, async () => {
  if (bands.length) {
    await drag(bands[2], 0.5, 0.82);
    await drag(bands[6], 0.5, 0.24);
  }
  await page.waitForTimeout(800);
  if (tempo) await drag(tempo, 0.5, 0.34, 22);
  await page.waitForTimeout(900);
});

// i — reverb + tempo again, scrolled
await page.mouse.move(760, 500);
await page.mouse.wheel(0, 520);
await page.waitForTimeout(1200);
const sliders2 = await page.evaluate(() => Array.from(document.querySelectorAll('[role="slider"]')).map((n) => {
  const r = n.getBoundingClientRect();
  return { label: n.getAttribute('aria-label'), x: r.x, y: r.y, w: r.width, h: r.height };
}));
console.log('sliders2', JSON.stringify(sliders2.slice(0, 16)));
const reverb = sliders2.find((s) => /reverb/i.test(s.label || ''));
const size = sliders2.find((s) => /size|room/i.test(s.label || ''));

await record('i', 4.2, async () => {
  if (reverb) await drag(reverb, 0.35, 0.72);
  await page.waitForTimeout(600);
  if (size) await drag(size, 0.5, 0.78);
  await page.waitForTimeout(700);
});

await browser.close();
