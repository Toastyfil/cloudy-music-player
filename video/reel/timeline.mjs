// Splices the takes into one 31.13s sequence at 30fps: 0-4.4 home, 4.4-10.2
// lyrics, 10.2-15.6 cover, 15.6-20.9 settings, 20.9-25.8 library, then home
// again under the end card.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pick');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const load = (name) => {
  const dir = path.join(here, 'takes', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), b: load('b'), c: load('c'), d: load('d'), e: load('e') };
const plan = [
  { take: 'a', from: 0, to: 4.4 },
  { take: 'b', from: 0, to: 5.8 },
  { take: 'c', from: 0, to: 5.4 },
  { take: 'd', from: 0, to: 4.9 },
  { take: 'e', from: 0, to: 4.9 },
  { take: 'a', from: 0, to: 5.73 },
];
const FPS = 30;
const frames = [];
for (const block of plan) {
  const { dir, index, duration } = takes[block.take];
  const count = Math.round(block.to * FPS);
  for (let i = 0; i < count; i++) {
    const local = Math.min((i / FPS) * 1000 + block.from * 1000, duration - 1);
    let pick = index[0];
    for (const frame of index) {
      if (frame.at <= local) pick = frame;
      else break;
    }
    frames.push({ src: path.join(dir, pick.file) });
  }
}
for (let i = frames.length; i < Math.round(31.1333 * FPS); i++) frames.push(frames.at(-1));
frames.forEach((frame, i) => fs.copyFileSync(frame.src, path.join(out, `f${String(i).padStart(4, '0')}.jpg`)));
console.log('frames', frames.length);
