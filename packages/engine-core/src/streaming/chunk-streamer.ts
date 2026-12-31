/**
 * ChunkStreamer — the live world holds only the chunks near players.
 *
 * It runs as the first system of every tick:
 *  - every `planEveryTicks` it works out the wanted chunks — within
 *    `loadRadius` of any player, plus the pinned spawn area, inside the
 *    world bounds — and queues the missing ones, nearest first. Loaded
 *    chunks farther than `unloadRadius` from every player for
 *    `unloadDelayTicks` are unloaded (the gap between the two radii and
 *    the delay stop a player on a chunk border from thrashing loads);
 *  - every tick it loads queued chunks until `loadBudgetMs` is spent.
 *
 * Load: the chunk entity (terrain reaches clients through it), then the
 * chunk's contents — spawned back from its ChunkEntityStore row when it
 * has been unloaded before, otherwise populated fresh (scatter). A chunk
 * is populated once, ever: every unload writes a row, even an empty one.
 * Unload: the non-player entities standing in the chunk are written to
 * its row (one transaction per pass, before anything is despawned), then
 * despawned with the chunk entity. Physics bodies follow on their own
 * (PhysicsSystem diffs its membership); terrain colliders and navmesh
 * tiles follow through the optional `colliders` and `navmesh` hooks.
 *
 * Players (PlayerIntent) are never unloaded. Entities standing outside
 * every loaded chunk (movers that wandered off) stay live until the chunk
 * they stand in loads and unloads again.
 *
 * Restarts: `adopt()` takes over the chunk entities of a restored
 * snapshot — those chunks are loaded, and their rows are ignored until
 * they unload again (see ChunkEntityStore for why that is consistent).
 */

import { defineQuery, Not } from "bitecs";
import * as C from "../components.js";
import { joinU64 } from "../components.js";
import type { ChunkEntityStore, ChunkEntitiesRow } from "../persist/chunk-entities.js";
import { chunkCoordsFor, spawnChunk, type ChunkDataSource } from "../procgen/chunk-source.js";
import { collectEntitiesState, decodeSnapshot, encodeSnapshot, type CollectedState } from "../snapshot.js";
import type { SimSystem } from "../systems.js";
import type { SimWorld } from "../world.js";
import { stdioWarn } from "../logging/index.js";

/** Inclusive chunk range a streamer may load. */
export interface ChunkBounds {
  minCx: number;
  minCz: number;
  maxCx: number;
  maxCz: number;
}

/** What a chunk holds the first time it loads (scatter). */
export interface ChunkPopulator {
  populate(world: SimWorld, cx: number, cz: number, heights: Float32Array): void;
}

/** Navmesh tiles that follow loaded chunks (see ChunkNavmesh). */
export interface ChunkNavmeshHook {
  load(cx: number, cz: number): unknown;
  unload(cx: number, cz: number): void;
}

/**
 * Live contents that follow loaded chunks but aren't stored in its row (the
 * biome's wild packs, see WildCreatures): `load` runs on every load, after
 * the chunk's stored or scattered entities are in; `unload` before the
 * chunk's entities are collected.
 */
export interface ChunkContentsHook {
  load(sim: SimWorld, cx: number, cz: number): void;
  unload(sim: SimWorld, cx: number, cz: number): void;
  /**
   * Whether the contents still need chunk (cx, cz) loaded: its unload waits while this says so (the presence
   * service's awake creatures stand on it, PR1). An orderly shutdown (unloadAll) ignores it. Default: never.
   */
  holds?(cx: number, cz: number): boolean;
}

/**
 * Most live entities the streamer holds before it stops loading. bitECS
 * holds 100,000; the physics body pool holds these entities and every loaded
 * chunk's ground (kMaxBodies in packages/addons/physics).
 */
export const ENTITY_BUDGET = 90_000;

/**
 * Static terrain collision that follows loaded chunks (see PhysicsSystem.terrainColliders).
 * `add` returns false when there is no room for the chunk's ground: the chunk waits.
 */
export interface ChunkColliderHook {
  add(cx: number, cz: number, heights: Float32Array): boolean;
  remove(cx: number, cz: number): void;
}

export interface ChunkStreamerOptions {
  terrain: ChunkDataSource;
  worldSeed: bigint;
  chunkWorldSize: number;
  /** Where unloaded chunks' entities live. */
  store: ChunkEntityStore;
  /** First-load contents; absent = chunks start empty. */
  populator?: ChunkPopulator;
  navmesh?: ChunkNavmeshHook;
  colliders?: ChunkColliderHook;
  /** Chunks outside never load. Default: unbounded. */
  bounds?: ChunkBounds | null;
  /** Chunks kept loaded whether or not a player is near (the spawn area). */
  pinned?: ReadonlyArray<readonly [number, number]>;
  /** Chebyshev radius, in chunks, loaded around each player. Default 8 (17x17). */
  loadRadius?: number;
  /** Chunks farther than this from every player unload. Default loadRadius + 2. */
  unloadRadius?: number;
  /** Ticks a chunk must stay out of range before it unloads. Default 150 (5 s). */
  unloadDelayTicks?: number;
  /** Replan every N ticks. Default 10. */
  planEveryTicks?: number;
  /** Per-tick time budget for loads, ms (at least one load always runs). Default 6. */
  loadBudgetMs?: number;
  /** Per-tick load cap. Default 32. */
  maxLoadsPerTick?: number;
  /**
   * Stop loading new chunks while the world holds this many live
   * entities: bitECS worlds have a fixed capacity (100,000 by default)
   * and running out would throw mid-tick. Default 90,000.
   */
  entityBudget?: number;
  /** Warnings (navmesh failures). Default stdio (stderr). */
  warn?: (message: string) => void;
}

export interface ChunkStreamerStats {
  loaded: number;
  queued: number;
  /** Chunks loaded / unloaded since start. */
  loads: number;
  unloads: number;
  /** Loads that populated a chunk fresh vs. restored it from its row. */
  populated: number;
  restored: number;
}

// Chunk coords packed into one number: exact for |cx|, |cz| < 2^25.
const OFFSET = 0x2000000;
const SPAN = 0x4000000;
export const packChunk = (cx: number, cz: number): number => (cx + OFFSET) * SPAN + (cz + OFFSET);
export function unpackChunk(key: number): [number, number] {
  const cz = (key % SPAN) - OFFSET;
  return [(key - (cz + OFFSET)) / SPAN - OFFSET, cz];
}

const playerQuery = defineQuery([C.PlayerIntent, C.Transform]);

function bump(m: Map<number, number>, key: number, by: 1 | -1): void {
  const n = (m.get(key) ?? 0) + by;
  if (n === 0) m.delete(key);
  else m.set(key, n);
}
// Ground items (WorldItem) stay live until they expire: their item lives in
// the ItemService, which a chunk row could not carry.
const propQuery = defineQuery([C.Transform, Not(C.PlayerIntent), Not(C.WorldItem)]);
const chunkQuery = defineQuery([C.Chunk]);

function emptyState(tick: number): CollectedState {
  return {
    tick, baseTick: 0, transforms: [], velocities: [], intents: [], chunks: [],
    healths: [], staminas: [], bodies: [], assets: [], locomotions: [], appearances: [], actions: [], characterRefs: [], animations: [], vfxEmitters: [], spawned: [], despawned: [],
  };
}

export class ChunkStreamer implements SimSystem {
  readonly name = "chunk-streamer";
  private readonly loaded = new Map<number, { cx: number; cz: number; eid: number }>();
  /** Loaded chunk -> tick it was first seen out of range. */
  private readonly outOfRangeSince = new Map<number, number>();
  private readonly pinned: Set<number>;
  private queue: number[] = [];
  private queueAt = 0;
  private tick = 0;
  private readonly loadRadius: number;
  private readonly unloadRadius: number;
  private readonly unloadDelayTicks: number;
  private readonly planEveryTicks: number;
  private readonly loadBudgetMs: number;
  private readonly maxLoadsPerTick: number;
  private readonly entityBudget: number;
  private overBudget = false;
  private noRoom = false;
  private readonly warn: (message: string) => void;
  private readonly counters = { loads: 0, unloads: 0, populated: 0, restored: 0 };
  private contents: ChunkContentsHook | null = null;
  // plan()'s counts (PF11). Each counted player: its chunk, and the plan that last saw it.
  private readonly playerCells = new Map<number, { cx: number; cz: number; on: boolean; gen: number }>();
  private planGen = 0;
  /** Players standing in each chunk. */
  private readonly atCount = new Map<number, number>();
  /** In-bounds chunks within unloadRadius of a player (kept loaded), with how many players. */
  private readonly keepCount = new Map<number, number>();
  /** In-bounds chunks within loadRadius of a player (wanted), with how many players. */
  private readonly wantCount = new Map<number, number>();

  constructor(private readonly opts: ChunkStreamerOptions) {
    this.loadRadius = opts.loadRadius ?? 8;
    this.unloadRadius = opts.unloadRadius ?? this.loadRadius + 2;
    this.unloadDelayTicks = opts.unloadDelayTicks ?? 150;
    this.planEveryTicks = opts.planEveryTicks ?? 10;
    this.loadBudgetMs = opts.loadBudgetMs ?? 6;
    this.maxLoadsPerTick = opts.maxLoadsPerTick ?? 32;
    this.entityBudget = opts.entityBudget ?? ENTITY_BUDGET;
    this.warn = opts.warn ?? stdioWarn;
    for (const [name, v] of [["loadRadius", this.loadRadius], ["unloadRadius", this.unloadRadius], ["unloadDelayTicks", this.unloadDelayTicks]] as const) {
      if (!Number.isInteger(v) || v < 0) throw new RangeError(`chunk streamer: ${name} must be a non-negative integer (got ${v})`);
    }
    if (this.unloadRadius < this.loadRadius) {
      throw new RangeError(`chunk streamer: unloadRadius (${this.unloadRadius}) must be >= loadRadius (${this.loadRadius})`);
    }
    if (!Number.isInteger(this.planEveryTicks) || this.planEveryTicks < 1) {
      throw new RangeError(`chunk streamer: planEveryTicks must be a positive integer (got ${this.planEveryTicks})`);
    }
    this.pinned = new Set(
      (opts.pinned ?? []).filter(([cx, cz]) => this.inBounds(cx, cz)).map(([cx, cz]) => packChunk(cx, cz)),
    );
  }

  get stats(): ChunkStreamerStats {
    return { loaded: this.loaded.size, queued: this.queue.length - this.queueAt, ...this.counters };
  }

  isLoaded(cx: number, cz: number): boolean {
    return this.loaded.has(packChunk(cx, cz));
  }

  /**
   * Live contents that follow chunks (see ChunkContentsHook). Attached once
   * what they need exists; chunks already loaded get them now.
   */
  attachContents(sim: SimWorld, hook: ChunkContentsHook): void {
    this.contents = hook;
    for (const c of this.loaded.values()) hook.load(sim, c.cx, c.cz);
  }

  /** Loaded chunk coords (tests, debug). */
  loadedChunks(): Array<[number, number]> {
    return [...this.loaded.values()].map((c) => [c.cx, c.cz]);
  }

  /**
   * Take over the chunk entities already in the world (a restored
   * snapshot, a baked spawn area). A second entity for the same chunk (a
   * corrupt save) is despawned. Returns how many chunks were adopted.
   */
  adopt(sim: SimWorld): number {
    let adopted = 0;
    for (const eid of Array.from(chunkQuery(sim.ecs))) {
      const { cx, cz } = chunkCoordsFor(joinU64(C.Chunk.chunkIdHi[eid], C.Chunk.chunkIdLo[eid]));
      const key = packChunk(cx, cz);
      if (this.loaded.has(key)) {
        this.warn(`[stream] duplicate chunk entity for ${cx},${cz} in the world; despawned it`);
        sim.despawn(eid);
        continue;
      }
      this.loaded.set(key, { cx, cz, eid });
      if (this.opts.colliders) {
        const heights = new Float32Array(this.opts.terrain.chunkSamples);
        this.opts.terrain.generateChunk(this.opts.worldSeed, cx, cz, 0, heights);
        // Adopted, not spawned: its contents stay. Without room, the ground is missing until it reloads.
        if (!this.opts.colliders.add(cx, cz, heights)) {
          this.warn(`[stream] no room for chunk ${cx},${cz}'s ground (physics bodies are full): its bodies may fall through until it reloads`);
        }
      }
      this.loadNavmesh(cx, cz);
      adopted++;
    }
    return adopted;
  }

  /** Load the pinned chunks now, unbudgeted (boot: the spawn area is ready before anyone connects). */
  warm(sim: SimWorld): number {
    let n = 0;
    for (const key of this.pinned) {
      if (this.loaded.has(key)) continue;
      if (!this.load(sim, key)) {
        // Still queued by plan(): it loads once there is room for its ground.
        if (!this.noRoom) {
          const [cx, cz] = unpackChunk(key);
          this.warn(`[stream] no room for pinned chunk ${cx},${cz}'s ground (physics bodies are full): it loads once there is room`);
        }
        this.noRoom = true;
        continue;
      }
      this.noRoom = false;
      n++;
    }
    return n;
  }

  step(sim: SimWorld): void {
    this.tick++;
    if ((this.tick - 1) % this.planEveryTicks === 0) this.plan(sim);
    this.loadQueued(sim);
  }

  /**
   * Unload every loaded chunk now (orderly shutdown of a region, tests):
   * all contents go to their rows. Pinned chunks included.
   */
  unloadAll(sim: SimWorld): void {
    this.unload(sim, [...this.loaded.keys()]);
    this.queue = [];
    this.queueAt = 0;
  }

  // ------------------------------------------------------------ planning

  private inBounds(cx: number, cz: number): boolean {
    const b = this.opts.bounds;
    return !b || (cx >= b.minCx && cx <= b.maxCx && cz >= b.minCz && cz <= b.maxCz);
  }

  /**
   * Plan from per-chunk player counts, updated only for players who changed chunk since the last plan
   * (PF11): scanning every player's whole unload square every plan cost ~6 ms at 300 players. What is
   * wanted, kept and queued, and the queue's order, are exactly what that scan gave.
   */
  private plan(sim: SimWorld): void {
    const players = playerQuery(sim.ecs);
    const size = this.opts.chunkWorldSize;
    const gen = ++this.planGen;
    for (let i = 0; i < players.length; i++) {
      const e = players[i];
      const pcx = Math.floor(C.Transform.px[e] / size);
      const pcz = Math.floor(C.Transform.pz[e] / size);
      const finite = Number.isFinite(pcx) && Number.isFinite(pcz);
      let p = this.playerCells.get(e);
      if (p === undefined) {
        p = { cx: 0, cz: 0, on: false, gen };
        this.playerCells.set(e, p);
      }
      p.gen = gen;
      if (p.on && finite && p.cx === pcx && p.cz === pcz) continue;
      if (p.on && finite) this.movePlayer(p.cx, p.cz, pcx, pcz);
      else if (p.on) this.countPlayer(p.cx, p.cz, -1);
      else if (finite) this.countPlayer(pcx, pcz, 1);
      p.on = finite;
      if (finite) {
        p.cx = pcx;
        p.cz = pcz;
      }
    }
    for (const [e, p] of this.playerCells) {
      if (p.gen === gen) continue;
      if (p.on) this.countPlayer(p.cx, p.cz, -1);
      this.playerCells.delete(e);
    }

    // Missing chunks, nearest first (ties by key: deterministic order).
    const missing: Array<[number, number]> = [];
    for (const key of this.pinned) if (!this.loaded.has(key)) missing.push([key, 0]);
    for (const key of this.wantCount.keys()) {
      if (this.loaded.has(key) || this.pinned.has(key)) continue;
      const [cx, cz] = unpackChunk(key);
      missing.push([key, this.nearestPlayer(cx, cz)]);
    }
    missing.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    this.queue = missing.map(([key]) => key);
    this.queueAt = 0;

    const expired: number[] = [];
    for (const key of this.loaded.keys()) {
      if (this.pinned.has(key) || this.keepCount.has(key)) {
        this.outOfRangeSince.delete(key);
        continue;
      }
      const since = this.outOfRangeSince.get(key);
      if (since === undefined) this.outOfRangeSince.set(key, this.tick);
      else if (this.tick - since >= this.unloadDelayTicks) {
        if (this.contents?.holds) {
          const [cx, cz] = unpackChunk(key);
          if (this.contents.holds(cx, cz)) continue;
        }
        expired.push(key);
      }
    }
    if (expired.length > 0) this.unload(sim, expired);
  }

  /** Add (+1) or remove (-1) one player standing in chunk (pcx, pcz) from the counts. */
  private countPlayer(pcx: number, pcz: number, by: 1 | -1): void {
    bump(this.atCount, packChunk(pcx, pcz), by);
    const R = this.loadRadius;
    const U = this.unloadRadius;
    for (let dz = -U; dz <= U; dz++) {
      for (let dx = -U; dx <= U; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (!this.inBounds(cx, cz)) continue;
        const key = packChunk(cx, cz);
        bump(this.keepCount, key, by);
        if (dx >= -R && dx <= R && dz >= -R && dz <= R) bump(this.wantCount, key, by);
      }
    }
  }

  /** One counted player moved from chunk (ocx, ocz) to (ncx, ncz): only the cells its squares gained or lost change. */
  private movePlayer(ocx: number, ocz: number, ncx: number, ncz: number): void {
    bump(this.atCount, packChunk(ocx, ocz), -1);
    bump(this.atCount, packChunk(ncx, ncz), 1);
    this.squareDiff(this.keepCount, ocx, ocz, ncx, ncz, this.unloadRadius);
    this.squareDiff(this.wantCount, ocx, ocz, ncx, ncz, this.loadRadius);
  }

  /** In-bounds cells of the radius-r square around (ocx, ocz) and not around (ncx, ncz) lose one; the reverse gain one. */
  private squareDiff(m: Map<number, number>, ocx: number, ocz: number, ncx: number, ncz: number, r: number): void {
    for (let cz = ocz - r; cz <= ocz + r; cz++) {
      for (let cx = ocx - r; cx <= ocx + r; cx++) {
        if (Math.abs(cx - ncx) <= r && Math.abs(cz - ncz) <= r) continue;
        if (this.inBounds(cx, cz)) bump(m, packChunk(cx, cz), -1);
      }
    }
    for (let cz = ncz - r; cz <= ncz + r; cz++) {
      for (let cx = ncx - r; cx <= ncx + r; cx++) {
        if (Math.abs(cx - ocx) <= r && Math.abs(cz - ocz) <= r) continue;
        if (this.inBounds(cx, cz)) bump(m, packChunk(cx, cz), 1);
      }
    }
  }

  /** Chebyshev distance, in chunks, from (cx, cz) to the nearest counted player (within loadRadius: the chunk is wanted). */
  private nearestPlayer(cx: number, cz: number): number {
    const at = this.atCount;
    if (at.has(packChunk(cx, cz))) return 0;
    for (let d = 1; d <= this.loadRadius; d++) {
      for (let k = -d; k <= d; k++) {
        if (at.has(packChunk(cx + k, cz - d)) || at.has(packChunk(cx + k, cz + d))) return d;
        if (k > -d && k < d && (at.has(packChunk(cx - d, cz + k)) || at.has(packChunk(cx + d, cz + k)))) return d;
      }
    }
    return this.loadRadius;
  }

  private loadQueued(sim: SimWorld): void {
    const start = performance.now();
    let n = 0;
    while (this.queueAt < this.queue.length && n < this.maxLoadsPerTick) {
      if (n > 0 && performance.now() - start >= this.loadBudgetMs) break;
      if (sim.liveEntityCount >= this.entityBudget) {
        if (!this.overBudget) {
          this.warn(`[stream] ${sim.liveEntityCount} live entities (budget ${this.entityBudget}): not loading more chunks until some unload`);
          this.overBudget = true;
        }
        return;
      }
      this.overBudget = false;
      const key = this.queue[this.queueAt++];
      if (this.loaded.has(key)) continue;
      if (!this.load(sim, key)) {
        // No room for the chunk's ground: wait for bodies to free up (an unload), as at the budget.
        if (!this.noRoom) {
          const [cx, cz] = unpackChunk(key);
          this.warn(`[stream] no room for chunk ${cx},${cz}'s ground (physics bodies are full): not loading more chunks until some unload`);
        }
        this.noRoom = true;
        return;
      }
      this.noRoom = false;
      n++;
    }
  }

  // ------------------------------------------------------------ load / unload

  /** Loads one chunk. False, with nothing left behind, when its ground has no room in the physics world. */
  private load(sim: SimWorld, key: number): boolean {
    const [cx, cz] = unpackChunk(key);
    const { eid, heights } = spawnChunk(sim, this.opts.terrain, this.opts.worldSeed, cx, cz, 0);
    // Ground first: bodies restored or scattered below must land on it.
    if (this.opts.colliders && !this.opts.colliders.add(cx, cz, heights)) {
      sim.despawn(eid);
      return false;
    }
    this.loaded.set(key, { cx, cz, eid });
    this.outOfRangeSince.delete(key);
    const row = this.opts.store.get(cx, cz);
    if (row) {
      sim.spawnFromState(decodeSnapshot(row.bytes));
      this.counters.restored++;
    } else {
      this.opts.populator?.populate(sim, cx, cz, heights);
      this.counters.populated++;
    }
    this.loadNavmesh(cx, cz);
    this.contents?.load(sim, cx, cz);
    this.counters.loads++;
    return true;
  }

  private loadNavmesh(cx: number, cz: number): void {
    if (!this.opts.navmesh) return;
    try {
      this.opts.navmesh.load(cx, cz);
    } catch (err) {
      // Pathfinding is degraded there, but the world must keep running.
      this.warn(`[stream] navmesh for chunk ${cx},${cz} failed: ${(err as Error).message}`);
    }
  }

  private unload(sim: SimWorld, keys: readonly number[]): void {
    const unloading = new Set(keys);
    if (this.contents) {
      for (const key of unloading) {
        const [cx, cz] = unpackChunk(key);
        this.contents.unload(sim, cx, cz);
      }
    }
    const size = this.opts.chunkWorldSize;
    const members = new Map<number, number[]>();
    for (const key of unloading) members.set(key, []);
    const props = propQuery(sim.ecs);
    for (let i = 0; i < props.length; i++) {
      const e = props[i];
      const group = members.get(packChunk(Math.floor(C.Transform.px[e] / size), Math.floor(C.Transform.pz[e] / size)));
      group?.push(e);
    }

    // Every unloading chunk gets a row — an empty one too, so it is never
    // populated a second time. Rows commit before anything is despawned.
    const rows: ChunkEntitiesRow[] = [];
    for (const [key, eids] of members) {
      const [cx, cz] = unpackChunk(key);
      const state = eids.length > 0 ? collectEntitiesState(sim, eids, this.tick) : emptyState(this.tick);
      // Copy: encodeSnapshot may return a view into a reused builder.
      rows.push({ cx, cz, tick: this.tick, bytes: encodeSnapshot(state).slice() });
    }
    this.opts.store.putMany(rows);

    for (const [key, eids] of members) {
      for (const e of eids) sim.despawn(e);
      const chunk = this.loaded.get(key);
      if (chunk) {
        sim.despawn(chunk.eid);
        this.opts.colliders?.remove(chunk.cx, chunk.cz);
        this.opts.navmesh?.unload(chunk.cx, chunk.cz);
      }
      this.loaded.delete(key);
      this.outOfRangeSince.delete(key);
      this.counters.unloads++;
    }
  }
}
