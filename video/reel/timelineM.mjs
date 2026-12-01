// Builds the 1108-frame plan: which take frame plays at each moment.
import fs from 'node:fs';
import path from 'node:path';
const here = path.join(process.cwd(), 'video', 'reel');
const FPS = 30;
const DURATION = 36.9333;
const TOTAL = Math.round(DURATION * FPS);

function load(dirRel) {
  const dir = path.join(here, dirRel);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  return { dir, index, duration: index.at(-1).at };
}

const takes = {
  a: load('takes15/a'),
  c7: load('takes15/c7'),
  d3: load('takes15/d3'),
  g: load('takes15/g'),
  audioB: load('takes13/b'),
  audioC: load('takes13/c'),
  j: load('takes15/j'),
};

// [startTime, takeKey, fromSeconds, lengthSeconds]
const SEGMENTS = [
  [7.20, 'a', 1.15, 3.90],
  [11.10, 'c7', 2.20, 1.50],
  [12.60, 'j', 5.40, 1.90],
  [14.50, 'audioB', 0.40, 1.70],
  [16.20, 'g', 0.60, 3.30],
  [21.50, 'g', 3.40, 2.00],
  [28.00, 'a', 3.20, 1.00],
  [29.00, 'c7', 3.00, 1.00],
  [30.00, 'audioC', 3.20, 1.00],
  [31.00, 'g', 1.80, 1.00],
  [32.00, 'd3', 1.20, 1.00],
];

const frames = new Array(TOTAL).fill(null);
for (const [startTime, key, from, length] of SEGMENTS) {
  const take = takes[key];
  const startIndex = Math.round(startTime * FPS);
  const count = Math.round(length * FPS);
  for (let i = 0; i < count; i++) {
    const globalIndex = startIndex + i;
    if (globalIndex >= TOTAL) break;
    const local = Math.min((from + i / FPS) * 1000, take.duration - 1);
    let pick = take.index[0];
    for (const frame of take.index) {
      if (frame.at <= local) pick = frame;
      else break;
    }
    frames[globalIndex] = path.relative(here, path.join(take.dir, pick.file)).split(path.sep).join('/');
  }
}

fs.mkdirSync(path.join(here, 'pickM'), { recursive: true });
fs.writeFileSync(path.join(here, 'pickM', 'frames.js'), `window.DURATION = ${DURATION};\nwindow.FRAMES = ${JSON.stringify(frames)};\n`);
const filled = frames.filter(Boolean).length;
console.log('frames', TOTAL, 'with footage', filled, 'graphic-only', TOTAL - filled);
