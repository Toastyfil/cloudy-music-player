// 33.32s cut: home under the intro, fullscreen lyrics (window then zoom),
// import dialog, home again for the impact line and end card.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pick');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const load = (name) => {
  const dir = path.join(here, 'takes3', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), b: load('b'), c: load('c') };
const plan = [
  { take: 'a', from: 0, to: 4.2 },
  { take: 'b', from: 0, to: 11.8 },
  { take: 'c', from: 0, to: 5.5 },
  { take: 'a', from: 0, to: 11.82 },
];
const FPS = 30;
const DURATION = 33.32;
const frames = [];
for (const block of plan) {
  const { dir, index, duration } = takes[block.take];
  const count = Math.round(block.to * FPS);
  for (let i = 0; i < count; i++) {
    const local = Math.min((i / FPS) * 1000, duration - 1);
    let pick = index[0];
    for (const frame of index) {
      if (frame.at <= local) pick = frame;
      else break;
    }
    frames.push(path.join(dir, pick.file));
  }
}
const total = Math.round(DURATION * FPS);
for (let i = frames.length; i < total; i++) frames.push(frames.at(-1));
frames.forEach((file, i) => fs.copyFileSync(file, path.join(out, `f${String(i).padStart(4, '0')}.jpg`)));
console.log('frames', frames.length);
