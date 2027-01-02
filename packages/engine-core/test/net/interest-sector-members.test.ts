/**
 * SectorIndex keeps every sector's members across ticks (PF11), so a
 * sector's full state no longer scans every entity (bucketAll). Each sector's
 * lists, and the set of occupied sectors, must equal what the scan gives, as
 * entities move, gain and lose components, despawn and reuse slots, and when a
 * tick commits without a frame or the chunk size changes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { addComponent, entityExists, hasComponent, removeComponent } from "bitecs";
import * as C from "../../src/components.js";
import { DeltaTracker, SimWorld } from "../../src/index.js";
import { bucketAll, SectorIndex, setChunkWorldSize, type SectorFrame } from "../../src/net/interest.js";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OTHERS = [C.Velocity, C.Health, C.BodyConfig, C.AssetRef, C.Animation];

function same(f: SectorFrame, sim: SimWorld, where: string): void {
  const want = bucketAll(sim);
  const occupied = [...f.occupied()].sort();
  assert.deepEqual(occupied, ["g", ...want.keys()].filter((s, i, a) => a.indexOf(s) === i).sort(), `${where}: occupied`);
  for (const [sector, lists] of want) {
    const got = f.sectorLists(sector);
    for (const k of Object.keys(lists) as Array<keyof typeof lists>) {
      assert.deepEqual([...got[k]].sort((a, b) => a - b), [...lists[k]].sort((a, b) => a - b), `${where}: ${sector} ${k}`);
    }
  }
  // A sector nobody lives in has empty lists.
  const empty = f.sectorLists("999,999");
  for (const k of Object.keys(empty) as Array<keyof typeof empty>) assert.equal(empty[k].length, 0, `${where}: empty ${k}`);
}

function scenario(seed: number): void {
  const rand = mulberry32(seed);
  setChunkWorldSize(16);
  const sim = new SimWorld();
  const tracker = new DeltaTracker();
  const index = new SectorIndex();
  const live: number[] = [];
  const spawn = (): void => {
    const e = sim.spawn();
    const r = rand();
    if (r < 0.15) {
      addComponent(sim.ecs, C.Chunk, e);
      C.Chunk.chunkIdHi[e] = Math.floor(rand() * 20) - 10;
      C.Chunk.chunkIdLo[e] = Math.floor(rand() * 20) - 10;
    } else if (r < 0.9) {
      addComponent(sim.ecs, C.Transform, e);
      C.Transform.px[e] = (rand() - 0.5) * 400;
      C.Transform.pz[e] = (rand() - 0.5) * 400;
    } // else: global (no Transform, no Chunk)
    for (const c of OTHERS) if (rand() < 0.4) addComponent(sim.ecs, c, e);
    if (r >= 0.9 && !OTHERS.some((c) => hasComponent(sim.ecs, c, e))) addComponent(sim.ecs, C.Health, e);
    live.push(e);
  };
  for (let i = 0; i < 60; i++) spawn();
  tracker.commit(sim);
  sim.endTick();
  let tick = 0;
  for (let t = 0; t < 250; t++) {
    for (const e of live) {
      const r = rand();
      if (hasComponent(sim.ecs, C.Transform, e)) {
        if (r < 0.3) { C.Transform.px[e] += (rand() - 0.5) * 20; C.Transform.pz[e] += (rand() - 0.5) * 20; }
        else if (r < 0.33) C.Transform.px[e] = (rand() - 0.5) * 400; // teleport
        else if (r < 0.35) removeComponent(sim.ecs, C.Transform, e);
      } else if (r < 0.03) {
        addComponent(sim.ecs, C.Transform, e);
        C.Transform.px[e] = (rand() - 0.5) * 400;
      }
      if (hasComponent(sim.ecs, C.Chunk, e)) {
        if (r > 0.97) C.Chunk.chunkIdHi[e] += 1;
        else if (r > 0.96) removeComponent(sim.ecs, C.Chunk, e);
      } else if (r > 0.995) {
        addComponent(sim.ecs, C.Chunk, e);
        C.Chunk.chunkIdLo[e] = Math.floor(rand() * 20) - 10;
      }
      const c = OTHERS[Math.floor(rand() * OTHERS.length)];
      if (rand() < 0.03) {
        if (hasComponent(sim.ecs, c, e)) removeComponent(sim.ecs, c, e);
        else addComponent(sim.ecs, c, e);
      }
    }
    for (let i = 0; i < 2; i++) {
      if (rand() < 0.3 && live.length > 10) sim.despawn(live.splice(Math.floor(rand() * live.length), 1)[0]);
      if (rand() < 0.3) spawn(); // may reuse a slot freed this tick
    }
    tick++;
    if (rand() < 0.05) {
      // Now and then a tick commits with no frame: what changed in it never reached the index.
      tracker.commit(sim);
      sim.endTick();
      for (const e of live) if (hasComponent(sim.ecs, C.Transform, e)) C.Transform.px[e] += 70;
      // The tick number need not show it: the index must not depend on the caller's numbering.
    }
    if (t === 150) setChunkWorldSize(32);
    const f = index.frame(sim, tick, tracker, null);
    same(f, sim, `seed ${seed} tick ${t}`);
    tracker.commit(sim);
    sim.endTick();
    for (let i = live.length - 1; i >= 0; i--) if (!entityExists(sim.ecs, live[i])) live.splice(i, 1);
  }
  setChunkWorldSize(16);
}

test("each sector's members match the whole-world scan, tick by tick", () => {
  for (let seed = 1; seed <= 6; seed++) scenario(seed);
});
