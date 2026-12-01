// 32s cinema cut: five app cards, impact line, download end card.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const out = path.join(here, 'pickC');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const DURATION = 32;
const load = (folder, name) => {
  const dir = path.join(here, folder, name);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
};
const takes = {
  home: load('takes3', 'a'),
  artist: load('takes4', 'g'),
  lyrics: load('takes3', 'b'),
  queue: load('takes4', 'h'),
  imp: load('takes3', 'c'),
};
const segments = [
  { take: 'home', from: 0.2, length: 5.4 },
  { take: 'artist', from: 0.6, length: 5.4 },
  { take: 'lyrics', from: 0.8, length: 5.4 },
  { take: 'queue', from: 0.4, length: 4.8 },
  { take: 'imp', from: 0.3, length: 3.6 },
  { take: 'home', from: 5.6, length: 4.2 },
  { take: 'home', from: 9.8, length: 3.2 },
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
