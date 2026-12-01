// Renders the 37s 1024x576 replica and muxes it with the reference bed.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('../.tools/node_modules/playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const FPS = 30;
const DURATION = 36.9333;
const pageUrl = pathToFileURL(path.join(here, 'cinema12.html')).href;
const stillsOnly = process.argv.includes('--stills');
const outDir = path.join(here, stillsOnly ? 'stillsL' : 'framesL');
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 576 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
await page.goto(pageUrl, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);
console.log('fonts:', await page.evaluate(() => document.fonts.check('800 40px Inter')));

if (stillsOnly) {
  for (const t of [1.4, 1.0, 3.2, 4.4, 5.6, 6.7, 8.2, 9.6, 11.9, 13.3, 15.3, 17.6, 20.6, 22.6, 25.6, 27.6, 29.5, 31.6, 33.6, 35.6]) {
    await page.evaluate((time) => window.seek(time), t);
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(outDir, `t${t.toFixed(1)}.png`) });
  }
  console.log('stills written');
} else {
  const total = Math.round(DURATION * FPS);
  for (let index = 0; index < total; index++) {
    await page.evaluate((time) => window.seek(time), index / FPS);
    await page.screenshot({ path: path.join(outDir, `f${String(index).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 95 });
    if (index % 150 === 0) console.log(`frame ${index}/${total}`);
  }
  console.log('rendered', total);
  await new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(outDir, 'f%04d.jpg'),
      '-i', path.join(here, '..', 'ref8', 'audio.m4a'),
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
      path.join(here, 'cloudy-one-of-one.mp4')]);
    ffmpeg.stderr.on('data', (chunk) => process.stderr.write(chunk));
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
  });
  console.log('muxed video');
}
if (errors.length) console.log('PAGE ERRORS', errors.slice(0, 5));
await browser.close();
