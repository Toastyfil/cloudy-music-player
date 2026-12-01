// 33.32s vertical cut: intro, lyrics window, lyrics push, import, impact, end.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickE');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 33.320635;
const load = (folder, name) => {
  const dir = path.join(here, folder, name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('takes6', 'a'), b: load('takes6', 'b'), b2: load('takes6b', 'b2'), c: load('takes6', 'c') };
const segments = [
  { take: 'a', from: 0.1, length: 4.2 },
  { take: 'b', from: 0.2, length: 6.2 },
  { take: 'b2', from: 0.4, length: 5.6 },
  { take: 'c', from: 0.3, length: 5.5 },
  { take: 'a', from: 5.4, length: 5.5 },
  { take: 'a', from: 6.0, length: 6.32 },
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
