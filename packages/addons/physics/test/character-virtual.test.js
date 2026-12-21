// @mmo-engine/addon-physics tests: Jolt CharacterVirtual (the first slice).
//
// A capsule walking at a static box stops at the box's face, and walks the full
// distance when nothing is in its way (the control, so the stop is the box's
// doing). Also the lifecycle and the input checks.

'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createWorld, ShapeKind, MotionType } = require('../index.js');

const RADIUS = 0.4;
const HALF_HEIGHT = 0.9;
const DT = 1 / 30;
const STEPS = 120; // 4 s at 30 Hz

// A static box centred on (x, 0, z) with half extents (1, 2, 1): its faces are at x - 1 and x + 1.
function addBox(w, id, x, z = 0) {
  w.addBodies({
    count: 1,
    entityIds: new BigUint64Array([id]),
    shapeKind: new Uint8Array([ShapeKind.Box]),
    halfExtents: new Float32Array([1, 2, 1]),
    radius: new Float32Array([0]),
    mass: new Float32Array([0]),
    friction: new Float32Array([0.8]),
    restitution: new Float32Array([0]),
    motionType: new Uint8Array([MotionType.Static]),
    layer: new Uint8Array([0]),
    pos: new Float32Array([x, 0, z]),
    quat: new Float32Array([0, 0, 0, 1]),
    linVel: new Float32Array(3),
    angVel: new Float32Array(3),
  });
}

// Walks the character at 4 m/s along +x for STEPS updates; returns the furthest and the last x.
function walk(w, id) {
  w.setCharacterVelocity(id, 4, 0, 0);
  let furthest = -Infinity;
  for (let i = 0; i < STEPS; i++) {
    w.updateCharacter(id, DT, 0, 0, 0);
    furthest = Math.max(furthest, w.characterPosition(id)[0]);
  }
  return { furthest, x: w.characterPosition(id)[0] };
}

test('a capsule walking at a box stops at its face, not in it', () => {
  const w = createWorld();
  addBox(w, 1n, 4); // the near face is at x = 3
  assert.equal(w.addCharacter(2n, RADIUS, HALF_HEIGHT, 0, 0, 0), true);
  const { furthest, x } = walk(w, 2n);
  // The surface stops at x = 3, so the centre stops at 3 - 0.4 = 2.6, less Jolt's
  // 0.02 m contact padding.
  assert.ok(x > 2.5 && x < 2.62, `stopped at x=${x}, want about 2.6`);
  assert.ok(furthest < 2.65, `went into the box: furthest x=${furthest}`);
  w.destroy();
});

test('with nothing in its way the same capsule walks the full distance (the control)', () => {
  const w = createWorld();
  assert.equal(w.addCharacter(2n, RADIUS, HALF_HEIGHT, 0, 0, 0), true);
  const { x } = walk(w, 2n);
  assert.ok(x > 15.5, `only reached x=${x}; 4 m/s for 4 s should give about 16`);
  w.destroy();
});

test('a duplicate id and a zero radius are refused, and removal is idempotent', () => {
  const w = createWorld();
  assert.equal(w.addCharacter(5n, RADIUS, HALF_HEIGHT, 0, 0, 0), true);
  assert.equal(w.addCharacter(5n, RADIUS, HALF_HEIGHT, 9, 0, 0), false);
  assert.equal(w.addCharacter(6n, 0, HALF_HEIGHT, 0, 0, 0), false);
  assert.equal(w.characterCount(), 1);
  assert.deepEqual(w.characterPosition(5n), [0, 0, 0]);
  w.removeCharacter(5n);
  w.removeCharacter(5n);
  assert.equal(w.characterCount(), 0);
  assert.ok(w.characterPosition(5n).every(Number.isNaN));
  w.destroy();
});

test('ids must be BigInts', () => {
  const w = createWorld();
  assert.throws(() => w.addCharacter(1, RADIUS, HALF_HEIGHT, 0, 0, 0), TypeError);
  w.destroy();
});

test('followCharacters moves characters exactly as characterPosition, setCharacterVelocity and updateCharacter', () => {
  // Same box, same walkers, two worlds: one moved by the single calls, one by the batch. Positions match bit for
  // bit; a walker too far from its target is flagged, not moved; an unknown id gives NaN.
  const make = () => {
    const w = createWorld();
    addBox(w, 1n, 0);
    for (let i = 0; i < 6; i++) assert.strictEqual(w.addCharacter(BigInt(10 + i), RADIUS, HALF_HEIGHT, -4 + i * 0.3, HALF_HEIGHT + RADIUS, i - 3), true);
    return w;
  };
  const single = make();
  const batch = make();
  try {
    const ids = new BigUint64Array([10n, 11n, 12n, 13n, 14n, 15n, 99n]);
    const targets = new Float64Array(ids.length * 3);
    const out = new Float32Array(ids.length * 4);
    for (let t = 0; t < 60; t++) {
      for (let i = 0; i < ids.length; i++) {
        const cur = batch.characterPosition(ids[i]);
        targets[3 * i] = cur[0] + 0.12 * Math.cos(i + t * 0.1);
        targets[3 * i + 1] = cur[1];
        targets[3 * i + 2] = cur[2] + 0.05;
      }
      if (t === 30) targets[0] += 5; // too far: flagged
      batch.followCharacters(ids, targets, ids.length, DT, 2, out);
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        const cur = single.characterPosition(id);
        const dx = targets[3 * i] - cur[0], dy = targets[3 * i + 1] - cur[1], dz = targets[3 * i + 2] - cur[2];
        const far = dx * dx + dy * dy + dz * dz > 4;
        if (!far) {
          single.setCharacterVelocity(id, dx / DT, dy / DT, dz / DT);
          single.updateCharacter(id, DT, 0, 0, 0);
        }
        assert.strictEqual(out[4 * i + 3], far ? 1 : 0, `flag of ${id} at tick ${t}`);
        if (far) continue;
        const at = single.characterPosition(id);
        for (let k = 0; k < 3; k++) assert.ok(Object.is(out[4 * i + k], Math.fround(at[k])), `${id} axis ${k} at tick ${t}: ${out[4 * i + k]} vs ${at[k]}`);
      }
    }
    assert.ok(Number.isNaN(out[4 * 6]), 'an unknown id gives NaN');
    batch.followCharacters(ids, targets, 0, DT, 2, new Float32Array(0)); // nothing to do
    assert.throws(() => batch.followCharacters(ids, targets, ids.length, DT, 2, new Float32Array(4)), RangeError);
    assert.throws(() => batch.followCharacters(ids, new Float32Array(21), ids.length, DT, 2, out), TypeError);
  } finally {
    single.destroy();
    batch.destroy();
  }
});

test('followCharacters reuses a settled sweep, and still moves every character exactly as the single calls (PF9)', () => {
  // Two worlds, the same calls: bumpy terrain, eight walkers standing still, four walking, a static box that appears
  // beside one idle walker, and a kinematic box that drives through another. One world is moved by the single calls,
  // which never reuse anything; the other by the batch. Every position must match bit for bit on every tick, and the
  // batch must have skipped sweeps, so the reuse is both taken and exact.
  const N = 32; // the height field's side must be even
  const samples = new Float32Array(N * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) samples[z * N + x] = 0.6 * Math.sin(x * 0.7) * Math.cos(z * 0.5) + 0.3 * Math.sin(x * 1.9 + z);
  const ground = (x, z) => 0.6 * Math.sin((x + 16) * 0.7) * Math.cos((z + 16) * 0.5) + 0.3 * Math.sin((x + 16) * 1.9 + z + 16);
  const KIN = 500n;
  const make = () => {
    const w = createWorld();
    assert.strictEqual(w.addTerrain(1n, -16, -16, 1, samples, 0.8), true);
    w.addBodies({
      count: 1, entityIds: new BigUint64Array([KIN]), shapeKind: new Uint8Array([ShapeKind.Box]),
      halfExtents: new Float32Array([0.5, 1, 0.5]), radius: new Float32Array([0]), mass: new Float32Array([0]),
      friction: new Float32Array([0.8]), restitution: new Float32Array([0]), motionType: new Uint8Array([MotionType.Kinematic]),
      layer: new Uint8Array([0]), pos: new Float32Array([-12, 2, 4]), quat: new Float32Array([0, 0, 0, 1]),
      linVel: new Float32Array(3), angVel: new Float32Array(3),
    });
    return w;
  };
  const single = make();
  const batch = make();
  try {
    // Twelve walkers in two rows, then a field of forty more standing on the bumps: on a height field a few
    // characters never settle but cycle by a fraction of a micrometre, and they must keep being swept.
    const W = 52;
    const ids = new BigUint64Array(W);
    const targets = new Float64Array(3 * W);
    for (let i = 0; i < W; i++) {
      const k = i - 12;
      const x = i < 12 ? -9 + (i % 6) * 3.1 : -14.2 + (k % 8) * 3.3, z = i < 6 ? -3 : i < 12 ? 4 : -14.6 + Math.floor(k / 8) * 2.1;
      ids[i] = BigInt(20 + i);
      const y = ground(x, z) + HALF_HEIGHT + RADIUS + 0.3;
      for (const w of [single, batch]) assert.strictEqual(w.addCharacter(ids[i], RADIUS, HALF_HEIGHT, x, y, z), true);
      targets.set([x, ground(x, z) + HALF_HEIGHT + RADIUS, z], 3 * i);
    }
    const moving = (i) => i < 12 && i % 3 === 2; // 2, 5, 8, 11 walk; the rest stand
    const out = new Float32Array(4 * W);
    const one = (v) => new Float32Array([v]);
    let pushed = 0;
    const idleB = 7; // stands at z = 4 in the kinematic box's path
    let bBefore = null;
    let aBefore = null;
    for (let t = 0; t < 240; t++) {
      if (t === 60) {
        // A static box appears overlapping idle walker 1 (its face 0.2 m inside the capsule): only the geometry
        // revision can tell the walker's memo that the world changed, and the sweep has to push it out.
        for (const w of [single, batch]) addBox(w, 600n, targets[3] + 1.2, targets[5]);
        aBefore = batch.characterPosition(ids[1]);
      }
      if (t >= 120 && t < 180) {
        const x = -12 + (t - 120) * 0.25;
        for (const w of [single, batch]) {
          w.syncBodies(1, new BigUint64Array([KIN]), new Int32Array([0]), one(x), one(ground(x, 4) + 1), one(4), one(0), one(0), one(0), one(1), new Uint8Array([0]), DT);
        }
      }
      for (const w of [single, batch]) w.step(DT, 1);
      if (t === 119) bBefore = batch.characterPosition(ids[idleB]);
      for (let i = 0; i < W; i++) {
        if (!moving(i)) continue;
        targets[3 * i] += 0.04 * Math.cos(t * 0.05 + i);
        targets[3 * i + 1] = ground(targets[3 * i], targets[3 * i + 2]) + HALF_HEIGHT + RADIUS;
      }
      batch.followCharacters(ids, targets, W, DT, 50, out);
      if (bBefore) pushed = Math.max(pushed, Math.hypot(out[4 * idleB] - bBefore[0], out[4 * idleB + 2] - bBefore[2]));
      for (let i = 0; i < W; i++) {
        const cur = single.characterPosition(ids[i]);
        const dx = targets[3 * i] - cur[0], dy = targets[3 * i + 1] - cur[1], dz = targets[3 * i + 2] - cur[2];
        single.setCharacterVelocity(ids[i], dx / DT, dy / DT, dz / DT);
        single.updateCharacter(ids[i], DT, 0, 0, 0);
        const at = single.characterPosition(ids[i]);
        for (let k = 0; k < 3; k++) assert.ok(Object.is(out[4 * i + k], Math.fround(at[k])), `${ids[i]} axis ${k} at tick ${t}: ${out[4 * i + k]} vs ${at[k]}`);
      }
    }
    const aAfter = batch.characterPosition(ids[1]);
    assert.ok(Math.abs(aAfter[0] - aBefore[0]) > 0.05, `the box that appeared pushed idle walker 1 out (${aAfter[0] - aBefore[0]} m)`);
    assert.ok(pushed > 0.05, `the kinematic box pushed the idle walker in its path (${pushed} m at most), so its surroundings changed under it`);
    const stats = batch.followStats();
    assert.ok(stats.reused > 0.25 * 48 * 240, `settled walkers reuse their sweep: ${JSON.stringify(stats)}`);
    assert.strictEqual(stats.swept + stats.reused, W * 240, 'every character is either swept or reused');
    assert.deepStrictEqual(single.followStats(), { swept: 0, reused: 0 }, 'the single calls never count');
  } finally {
    single.destroy();
    batch.destroy();
  }
});

test('a character with a dynamic body within its reach is always swept, since its sweep can push the body (PF9)', () => {
  // Jolt's character update applies an impulse to a dynamic body it touches; a reused sweep would leave that push
  // out. A dynamic crate at rest 0.3 m from a standing character's capsule (within its reach, not touching) keeps
  // it sweeping; the same character with the crate gone settles and is reused.
  const w = createWorld();
  try {
    addBox(w, 1n, 0, 0); // the floor's stand-in: a static box the crate rests on, the character beside it
    w.addBodies({
      count: 1, entityIds: new BigUint64Array([2n]), shapeKind: new Uint8Array([ShapeKind.Box]),
      halfExtents: new Float32Array([0.3, 0.3, 0.3]), radius: new Float32Array([0]), mass: new Float32Array([20]),
      friction: new Float32Array([0.8]), restitution: new Float32Array([0]), motionType: new Uint8Array([MotionType.Dynamic]),
      layer: new Uint8Array([1]), pos: new Float32Array([0.6, 2.3, 0]), quat: new Float32Array([0, 0, 0, 1]),
      linVel: new Float32Array(3), angVel: new Float32Array(3),
    });
    for (let t = 0; t < 120; t++) w.step(DT, 1); // the crate comes to rest and sleeps
    assert.strictEqual(w.addCharacter(7n, RADIUS, HALF_HEIGHT, 1.6, 2 + HALF_HEIGHT + RADIUS + 0.05, 0), true);
    const ids = new BigUint64Array([7n]);
    const target = new Float64Array([1.6, 2 + HALF_HEIGHT + RADIUS, 0]);
    const out = new Float32Array(4);
    const run = (ticks) => {
      const before = w.followStats();
      for (let t = 0; t < ticks; t++) {
        w.step(DT, 1);
        w.followCharacters(ids, target, 1, DT, 50, out);
      }
      const after = w.followStats();
      return { swept: after.swept - before.swept, reused: after.reused - before.reused };
    };
    const beside = run(60);
    assert.deepStrictEqual(beside, { swept: 60, reused: 0 }, `beside a dynamic crate: swept every tick (${JSON.stringify(beside)})`);
    w.removeBodies(new BigUint64Array([2n]));
    const alone = run(60);
    assert.ok(alone.reused > 50, `with the crate gone it settles and is reused: ${JSON.stringify(alone)}`);
  } finally {
    w.destroy();
  }
});
