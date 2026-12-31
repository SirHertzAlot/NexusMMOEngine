/**
 * ChunkStreamer.plan keeps per-chunk counts of nearby players and updates
 * them only for players who changed chunk (PF11). What it loads, in what
 * order, and what it unloads, must stay exactly what the whole-square scan
 * gave: a reference model of that scan drives the same scenario and the
 * streamer's load/unload sequence must match it, tick by tick.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { addComponent } from "bitecs";
import {
  ChunkEntityStore,
  ChunkStreamer,
  packChunk,
  PlayerIntent,
  SimWorld,
  Transform,
  type ChunkDataSource,
} from "../../src/index.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const SIZE = 16;
const flat: ChunkDataSource = { chunkSamples: 256, generateChunk: (_s, _cx, _cz, _l, out) => out.fill(0) };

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

interface Opts { R: number; U: number; delay: number; every: number; maxLoads: number; bounds: { minCx: number; maxCx: number; minCz: number; maxCz: number }; pinned: Array<[number, number]> }

/** The whole-square scan, as plan() did it, plus the queue and unload rules around it. */
class Reference {
  loaded = new Set<number>();
  since = new Map<number, number>();
  queue: number[] = [];
  at = 0;
  tick = 0;
  constructor(private readonly o: Opts) {}
  private inB(cx: number, cz: number): boolean {
    const b = this.o.bounds;
    return cx >= b.minCx && cx <= b.maxCx && cz >= b.minCz && cz <= b.maxCz;
  }
  step(players: Array<[number, number]>, log: string[]): void {
    this.tick++;
    if ((this.tick - 1) % this.o.every === 0) this.plan(players, log);
    let n = 0;
    while (this.at < this.queue.length && n < this.o.maxLoads) {
      const key = this.queue[this.at++];
      if (this.loaded.has(key)) continue;
      this.loaded.add(key);
      this.since.delete(key);
      log.push(`load ${key}`);
      n++;
    }
  }
  private plan(players: Array<[number, number]>, log: string[]): void {
    const { R, U } = this.o;
    const wanted = new Map<number, number>();
    const pinned = this.o.pinned.filter(([cx, cz]) => this.inB(cx, cz)).map(([cx, cz]) => packChunk(cx, cz));
    for (const k of pinned) wanted.set(k, 0);
    const keep = new Set<number>(pinned);
    for (const [x, z] of players) {
      const pcx = Math.floor(x / SIZE), pcz = Math.floor(z / SIZE);
      if (!Number.isFinite(pcx) || !Number.isFinite(pcz)) continue;
      for (let dz = -U; dz <= U; dz++) for (let dx = -U; dx <= U; dx++) {
        const cx = pcx + dx, cz = pcz + dz;
        if (!this.inB(cx, cz)) continue;
        const key = packChunk(cx, cz);
        keep.add(key);
        const d = Math.max(Math.abs(dx), Math.abs(dz));
        const near = wanted.get(key);
        if (d <= R && (near === undefined || d < near)) wanted.set(key, d);
      }
    }
    const missing: Array<[number, number]> = [];
    for (const [k, d] of wanted) if (!this.loaded.has(k)) missing.push([k, d]);
    missing.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    this.queue = missing.map(([k]) => k);
    this.at = 0;
    const expired: number[] = [];
    for (const k of this.loaded) {
      if (keep.has(k)) { this.since.delete(k); continue; }
      const s = this.since.get(k);
      if (s === undefined) this.since.set(k, this.tick);
      else if (this.tick - s >= this.o.delay) expired.push(k);
    }
    for (const k of expired) { this.loaded.delete(k); this.since.delete(k); log.push(`unload ${k}`); }
  }
}

function scenario(seed: number, o: Opts, ticks: number): void {
  const rand = mulberry32(seed);
  const sim = new SimWorld();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mmo-plan-"));
  const store = new ChunkEntityStore(path.join(dir, "r.db"));
  const got: string[] = [];
  const s = new ChunkStreamer({
    terrain: flat, worldSeed: 1n, chunkWorldSize: SIZE, store, loadBudgetMs: 1e9,
    loadRadius: o.R, unloadRadius: o.U, unloadDelayTicks: o.delay, planEveryTicks: o.every,
    maxLoadsPerTick: o.maxLoads, bounds: o.bounds, pinned: o.pinned,
  });
  s.attachContents(sim, {
    load: (_w, cx, cz) => got.push(`load ${packChunk(cx, cz)}`),
    unload: (_w, cx, cz) => got.push(`unload ${packChunk(cx, cz)}`),
  });
  const ref = new Reference(o);
  const want: string[] = [];
  const players: number[] = [];
  const span = (o.bounds.maxCx - o.bounds.minCx + 6) * SIZE;
  const spawnPlayer = (): void => {
    const e = sim.spawn();
    addComponent(sim.ecs, Transform, e);
    addComponent(sim.ecs, PlayerIntent, e);
    Transform.px[e] = (o.bounds.minCx - 3) * SIZE + rand() * span;
    Transform.pz[e] = (o.bounds.minCz - 3) * SIZE + rand() * span;
    players.push(e);
  };
  for (let i = 0; i < 6; i++) spawnPlayer();
  for (let t = 0; t < ticks; t++) {
    for (const e of players) {
      const r = rand();
      if (r < 0.02) { Transform.px[e] += (rand() - 0.5) * span; Transform.pz[e] += (rand() - 0.5) * span; } // teleport
      else if (r < 0.03) Transform.px[e] = NaN; // a broken position: skipped
      else { if (!Number.isFinite(Transform.px[e])) Transform.px[e] = 0; Transform.px[e] += (rand() - 0.5) * 12; Transform.pz[e] += (rand() - 0.5) * 12; }
    }
    if (rand() < 0.05 && players.length > 1) sim.despawn(players.splice(Math.floor(rand() * players.length), 1)[0]);
    if (rand() < 0.05) spawnPlayer();
    // The query's order (bitECS dense order), as plan() saw it.
    const at: Array<[number, number]> = players.map((e) => [Transform.px[e], Transform.pz[e]]);
    s.step(sim);
    ref.step(at, want);
    sim.endTick();
    assert.deepEqual(got, want, `seed ${seed}, tick ${t}`);
  }
  assert.ok(want.some((l) => l.startsWith("unload")), "the scenario unloads");
}

test("plan loads and unloads exactly as the whole-square scan did", () => {
  const bounds = { minCx: -12, maxCx: 12, minCz: -12, maxCz: 12 };
  for (let seed = 1; seed <= 6; seed++) {
    scenario(seed, { R: 3, U: 5, delay: 4, every: 1, maxLoads: 7, bounds, pinned: [[0, 0], [40, 40]] }, 200);
  }
  scenario(7, { R: 2, U: 2, delay: 0, every: 3, maxLoads: 4, bounds, pinned: [] }, 200);
  scenario(8, { R: 0, U: 1, delay: 1, every: 2, maxLoads: 100, bounds, pinned: [[-12, 12]] }, 200);
});
