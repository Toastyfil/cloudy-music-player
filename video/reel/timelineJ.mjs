// 24.53s settings showcase: five 4s tab scenes plus the end card.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickJ');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 24.5333;
const load = (name) => {
  const dir = path.join(here, 'takes13', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), b: load('b'), c: load('c'), d: load('d'), e: load('e') };
const segments = [
  { take: 'a', from: 0.4, length: 4.0 },
  { take: 'b', from: 0.4, length: 4.0 },
  { take: 'c', from: 0.4, length: 4.0 },
  { take: 'd', from: 0.4, length: 4.0 },
  { take: 'e', from: 0.4, length: 4.0 },
  { take: 'e', from: 0, length: 4.5333 },
];
const frames = [];
for (const seg of segments) {
  const { dir, index, duration } = takes[seg.take];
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
while (frames.length < total) frames.push(frames.at(-1));
frames.length = total;
frames.forEach((file, i) => fs.copyFileSync(file, path.join(out, `f${String(i).padStart(4, '0')}.jpg`)));
console.log('frames', total);
