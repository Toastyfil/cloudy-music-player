// 35.36s replica: intro card, splash, defocus, discord, audio editor, no catch, download.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickD');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 35.363991;
const load = (name) => {
  const dir = path.join(here, 'takes5', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), b: load('b'), c: load('c') };
const segments = [
  { take: 'a', from: 0.1, length: 4.6 },
  { take: 'a', from: 4.7, length: 4.0 },
  { take: 'b', from: 0.0, length: 3.8 },
  { take: 'a', from: 0.6, length: 7.2 },
  { take: 'c', from: 0.4, length: 9.4 },
  { take: 'b', from: 3.6, length: 3.3 },
  { take: 'a', from: 0.2, length: 1.6 },
  { take: 'a', from: 1.0, length: 1.5 },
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
