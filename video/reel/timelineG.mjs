// 26.17s cut frames: lyrics, import, library clips; blanks elsewhere.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickG');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 26.17;
const load = (name) => {
  const dir = path.join(here, 'takes8', name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = { a: load('a'), b: load('b'), c: load('c') };
const libDir = path.join(here, 'takes9', 'lib');
const libIndex = JSON.parse(fs.readFileSync(path.join(libDir, 'index.json'), 'utf8'));
const lib = { dir: libDir, index: libIndex, duration: libIndex.at(-1).at };
takes.lib = lib;
const homeDir = path.join(here, 'takes6', 'a');
const homeIndex = JSON.parse(fs.readFileSync(path.join(homeDir, 'index.json'), 'utf8'));
takes.home = { dir: homeDir, index: homeIndex, duration: homeIndex.at(-1).at };
const segments = [
  { take: 'a', from: 0.0, length: 7.0, still: true },
  { take: 'a', from: 0.5, length: 4.0 },
  { take: 'b', from: 0.3, length: 3.6 },
  { take: 'home', from: 5.6, length: 3.4 },
  { take: 'a', from: 0.0, length: 8.17, still: true },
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
