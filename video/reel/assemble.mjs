import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
const here = path.join(process.cwd(), 'video', 'reel');
const frames = JSON.parse(fs.readFileSync(path.join(here, 'rec-index.json'), 'utf8'));
const target = path.join(here, 'pick');
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
const FPS = 30, DURATION = 31.1333, total = Math.round(FPS * DURATION);
for (let i = 0; i < total; i++) {
  const ms = (i / FPS) * 1000;
  let pick = frames[0];
  for (const frame of frames) { if (frame.at <= ms) pick = frame; else break; }
  fs.copyFileSync(path.join(here, 'rec', pick.name), path.join(target, `f${String(i).padStart(4, '0')}.jpg`));
}
execSync(`ffmpeg -v error -y -framerate 30 -i "${path.join(target, 'f%04d.jpg')}" -c:v libx264 -crf 16 -pix_fmt yuv420p "${path.join(here, 'app-recording.mp4')}"`, { stdio: 'inherit' });
console.log('assembled', total);
