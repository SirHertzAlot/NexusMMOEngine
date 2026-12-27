// Characters on terrain through the addon: what followCharacters costs a tick
// when some of the crowd stands still (PF9).
//
// A 64 m terrain height field and 100 characters, moved by followCharacters as
// the engine's character bridge does: each tick every character gets a target,
// the walkers' moving round a 1.5 m circle and the standing ones' where they
// stand. For a standing share of 0 %, 50 %, 80 % and 100 % it times the call
// and reads followStats(): how many sweeps ran and how many were reused.
//
// The callgrind gate (npm run valgrind:perf) cannot run this: valgrind does not
// decode an AVX instruction in Jolt's triangle collider
// (CollideConvexVsTriangles::Collide), which every capsule-on-height-field
// sweep reaches. So this is wall-clock time; take the median of a few runs.
//
// Usage: node bench/addon-character-settle.mjs [--ticks 600]

'use strict';

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createWorld } = require('../index.js');

const ticksAt = process.argv.indexOf('--ticks');
const TICKS = ticksAt > 0 ? Number(process.argv[ticksAt + 1]) : 600;
const WARM = 60;
const COUNT = 100;
const DT = 1 / 30;
const RADIUS = 0.4;
const HALF_HEIGHT = 0.9;

const height = (x, z) => 0.6 * Math.sin(x * 0.31) * Math.cos(z * 0.23) + 0.25 * Math.sin(x * 1.7 + z * 0.9);

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(standing) {
  const w = createWorld();
  const side = 64;
  const samples = new Float32Array(side * side);
  for (let z = 0; z < side; z++) for (let x = 0; x < side; x++) samples[z * side + x] = height(x - 32, z - 32);
  if (!w.addTerrain(1n, -32, -32, 1, samples, 0.8)) throw new Error('terrain refused');
  const prng = mulberry32(17);
  const ids = new BigUint64Array(COUNT);
  const home = new Float64Array(2 * COUNT);
  const targets = new Float64Array(3 * COUNT);
  const out = new Float32Array(4 * COUNT);
  const foot = HALF_HEIGHT + RADIUS;
  for (let i = 0; i < COUNT; i++) {
    const x = (prng() - 0.5) * 56, z = (prng() - 0.5) * 56;
    ids[i] = BigInt(i + 1);
    home[2 * i] = x;
    home[2 * i + 1] = z;
    w.addCharacter(ids[i], RADIUS, HALF_HEIGHT, x, height(x, z) + foot, z);
  }
  const walks = (i) => i >= Math.round(standing * COUNT);
  const tick = (t) => {
    for (let i = 0; i < COUNT; i++) {
      let x = home[2 * i], z = home[2 * i + 1];
      if (walks(i)) {
        const a = t * 0.05 + i;
        x += 1.5 * Math.cos(a);
        z += 1.5 * Math.sin(a);
      }
      targets[3 * i] = x;
      targets[3 * i + 1] = height(x, z) + foot;
      targets[3 * i + 2] = z;
    }
    w.followCharacters(ids, targets, COUNT, DT, 50, out);
  };
  for (let t = 0; t < WARM; t++) tick(t);
  const stats = () => (w.followStats ? w.followStats() : { swept: NaN, reused: NaN }); // NaN: an addon from before PF9
  const before = stats();
  const t0 = process.hrtime.bigint();
  for (let t = WARM; t < WARM + TICKS; t++) tick(t);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / TICKS;
  const after = stats();
  w.destroy();
  const swept = after.swept - before.swept, reused = after.reused - before.reused;
  return { ms, swept, reused };
}

console.log(`${COUNT} characters on a 64 m height field, ${TICKS} ticks after ${WARM} warm-up`);
console.log('standing  ms/tick  sweeps run  reused');
for (const standing of [0, 0.5, 0.8, 1]) {
  const r = run(standing);
  const share = (100 * r.reused) / (r.swept + r.reused);
  console.log(`${String(Math.round(standing * 100)).padStart(7)} %  ${r.ms.toFixed(3).padStart(7)}  ${String(r.swept).padStart(10)}  ${share.toFixed(1).padStart(5)} %`);
}
