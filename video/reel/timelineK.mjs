// 32s promo: six 1080p clips plus the end card, resampled to 30 fps.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickK');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 32.0;
const load = (name) => {
  const dir = path.join(here, 'takes15', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), b: load('b'), c: load('c7'), e: load('e'), f: load('f') };
const queueName = ['d3', 'd2', 'd'].find((n) => fs.existsSync(path.join(here, 'takes15', n, 'index.json')));
const queueTake = load(queueName);
console.log('queue take', queueName);

const segments = [
  { take: takes.a, from: 0.55, length: 5.5 },
  { take: takes.b, from: 0.20, length: 4.5 },
  { take: takes.c, from: 1.50, length: 4.5 },
  { take: queueTake, from: 0.45, length: 4.5 },
  { take: takes.e, from: 0.10, length: 4.5 },
  { take: takes.f, from: 0.30, length: 4.0 },
];
const frames = [];
for (const seg of segments) {
  const { dir, index, duration } = seg.take;
  const count = Math.round(seg.length * FPS);
  for (let i = 0; i < count; i++) {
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
const lastFootage = frames.at(-1);
while (frames.length < total) frames.push(lastFootage);
frames.length = total;
frames.forEach((file, i) => fs.copyFileSync(file, path.join(out, `f${String(i).padStart(4, '0')}.jpg`)));
console.log('frames', total, 'footage frames', segments.reduce((n, s) => n + Math.round(s.length * FPS), 0));
