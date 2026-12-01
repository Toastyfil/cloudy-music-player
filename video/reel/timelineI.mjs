// 24.53s / 9:16 frames from the takes12 clips.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickI');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 24.5333;
const load = (name) => {
  const dir = path.join(here, 'takes12', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), c: load('c'), d: load('d'), e: load('e') };
const segments = [
  { take: 'a', from: 0, length: 6.0, still: true },
  { take: 'a', from: 0.5, length: 5.4 },
  { take: 'd', from: 0.9, length: 5.4 },
  { take: 'c', from: 0.5, length: 3.2 },
  { take: 'e', from: 0.2, length: 4.53 },
];
const frames = [];
for (const seg of segments) {
  const { dir, index, duration } = takes[seg.take];
  const count = Math.round(seg.length * FPS);
  for (let i = 0; i < count; i++) {
    if (seg.still) { frames.push(path.join(dir, index[0].file)); continue; }
    const local = Math.min((seg.from + i / FPS) * 1000, duration - 1);
    let pick = index[0];
    for (const frame of index) {
      if (frame.at <= local) pick = frame;
      else break;
    }
    frames.push(path.join(dir, pick.file));
  }
}
const total = Math.round(DURATION * FPS);
while (frames.length < total) frames.push(frames.at(-1));
frames.length = total;
frames.forEach((file, i) => fs.copyFileSync(file, path.join(out, `f${String(i).padStart(4, '0')}.jpg`)));
console.log('frames', total);
