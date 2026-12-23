/**
 * PresenceSystem (PR1): objects nobody can see leave the world.
 *
 * Kinds opt in (PresenceKind). Each managed object is a record in a PresenceStore: dormant (no
 * entity; its kind's formula says where it is) or awake (live entities). Twice a second (rules
 * `everyTicks`) the service:
 *  - wakes the dormant records within their wake radius of an observer (players, and bots unless
 *    the host leaves them out), nearest first, ties by record id;
 *  - puts to sleep the awake records no observer has come near (wake radius plus hysteresis) for
 *    `stillnessSeconds`, once every live member is idle in its kind's eyes;
 *  - keeps the awake budget (units: a kind's `costUnits` per live member): over it, idle records
 *    beyond `neverEvictM` of every observer sleep, furthest first, then longest unseen, then id;
 *    wakes wait for room, nearest first;
 *  - runs due checks (a kind's `due`: a raid's conditions) for dormant records whose time has
 *    come; a due wake ignores the observers and the budget.
 *
 * Only cells near observers are visited, so the cost of a check does not grow with dormant
 * records. Spec: docs/superpowers/specs/2026-12-23-presence-service-design.md.
 */

import { entityExists } from "bitecs";
import type { PresenceRules } from "@mmo-engine/rules";
import * as C from "../components.js";
import type { SimSystem } from "../systems.js";
import type { SimWorld } from "../world.js";
import type { InterestRadii } from "../net/interest.js";
import type { PresenceKind, WakeReason } from "./kind.js";
import { PresenceState, PresenceStore, type RecordId } from "./store.js";

export interface PresenceOptions {
  rules: PresenceRules;
  interest: InterestRadii;
  /** The eids whose Transform wakes objects: player avatars, and bots when rules say so (the host filters). */
  observers: () => readonly number[];
  tickHz: number;
  /** Records the store holds. Default 65,536. */
  capacity?: number;
  /**
   * The store's meta table: the live creatures' wire ids are kept under "presence:live" so the next
   * boot removes the ones the region snapshot restored (as scene spawns do), and the records wake them fresh.
   */
  meta?: { getMeta(key: string): string | null; setMeta(key: string, value: string): void };
  /** Every wake and sleep, for tests and diagnostics. */
  onEvent?: (tick: number, r: RecordId, what: "wake" | "sleep") => void;
}

export interface PresenceStats {
  records: number;
  awake: number;
  dormant: number;
  awakeUnits: number;
  budgetUnits: number;
  byKind: Record<string, { awake: number; dormant: number; awakeMembers: number }>;
}

const EMPTY: readonly number[] = Object.freeze([]);
const META_KEY = "presence:live";

/** The eids that wake objects: player avatars, and bots when the rules say so. */
export function presenceObservers(players: readonly number[], bots: readonly number[], botsObserve: boolean): number[] {
  return botsObserve ? [...players, ...bots] : [...players];
}
const CELL_BIAS = 32768;
const cellKey = (cx: number, cz: number): number => (cx + CELL_BIAS) * 65536 + (cz + CELL_BIAS);

export class PresenceSystem implements SimSystem {
  readonly name = "presence";
  readonly store: PresenceStore;
  private readonly kinds: PresenceKind[] = [];
  private readonly kindIndex = new Map<string, number>();
  /** Wake radius per record, fixed when it is added. */
  private radius = new Float64Array(1024);
  private maxRadius = 0;
  private readonly grid = new Map<number, number[]>();
  private readonly live = new Map<RecordId, number[]>();
  private readonly recordByEid = new Map<number, RecordId>();
  private readonly wokenTick = new Map<RecordId, number>();
  private nextCheck = 0;
  private liveDirty = false;
  /** Records emptied by another system (an admin despawn): they wake again only once no observer is near. */
  private readonly rearm = new Set<RecordId>();
  // Scratch, reused each check.
  /** Wake candidates: nearest observer distance per record, stamped per pass (no clearing, no allocation). */
  private candD = new Float64Array(0);
  private candStamp = new Uint32Array(0);
  private stamp = 0;
  private readonly byCandDist = (a: RecordId, b: RecordId): number => this.candD[a]! - this.candD[b]! || a - b;
  /** The cheapest a record of any registered kind can be (one member): below this much room, nothing can wake. */
  private minCost = Number.POSITIVE_INFINITY;
  /** Dormant records the last wake pass looked at (diagnostics: 0 when the budget had no room). */
  lastWakeScan = 0;
  private readonly candList: RecordId[] = [];
  private readonly sleepList: RecordId[] = [];
  private readonly evictDist = new Map<RecordId, number>();
  private budgetOverride: number | null = null;
  // Due checks: a binary min-heap by (tick, record id).
  private heapTick = new Float64Array(256);
  private heapRec = new Int32Array(256);
  private heapSize = 0;

  constructor(private readonly opts: PresenceOptions) {
    this.store = new PresenceStore(opts.capacity ?? 65_536);
    this.candD = new Float64Array(this.store.capacity);
    this.candStamp = new Uint32Array(this.store.capacity);
  }

  get rules(): PresenceRules {
    return this.opts.rules;
  }

  registerKind(kind: PresenceKind): number {
    if (this.kindIndex.has(kind.id)) throw new Error(`presence kind "${kind.id}" is already registered`);
    const i = this.kinds.length;
    this.kinds.push(kind);
    this.minCost = Math.min(this.minCost, kind.costUnits);
    this.kindIndex.set(kind.id, i);
    return i;
  }

  /** Removes what the previous boot's service had awake (restored from the snapshot): run once at boot, before the first step. */
  clearPrevious(sim: SimWorld): void {
    const prev = this.opts.meta?.getMeta(META_KEY);
    if (!prev) return;
    for (const wire of JSON.parse(prev) as string[]) {
      const e = sim.resolveWireId(BigInt(wire));
      if (e >= 0) sim.despawn(e);
    }
    this.opts.meta!.setMeta(META_KEY, "[]");
  }

  /** The registered kinds, in registration order. */
  registeredKinds(): readonly PresenceKind[] {
    return this.kinds;
  }

  /** A registered kind by id. */
  kindById(id: string): PresenceKind | undefined {
    const i = this.kindIndex.get(id);
    return i === undefined ? undefined : this.kinds[i];
  }

  /** The default wake radius: what can be seen (interest leaveM, or farM for far-visible objects) plus the margin. */
  defaultWakeRadiusM(farVisible: boolean): number {
    const seen = farVisible ? (this.opts.interest.farM ?? 400) : this.opts.interest.leaveM;
    return seen + this.opts.rules.wakeMarginM;
  }

  /** Adds a dormant record (idempotent by key). `data` fills the kind's data0..data3. */
  add(kindId: string, key: string, homeX: number, homeZ: number, seed: number, members: number, data?: readonly number[]): RecordId {
    const k = this.kindIndex.get(kindId);
    if (k === undefined) throw new Error(`presence kind "${kindId}" is not registered`);
    const known = this.store.find(key);
    if (known >= 0) return known;
    const s = this.store;
    const r = s.add(key, k, homeX, homeZ, seed, members);
    if (this.kinds[k]!.due) this.scheduleDue(r, 0);
    if (data) {
      s.data0[r] = data[0] ?? 0;
      s.data1[r] = data[1] ?? 0;
      s.data2[r] = data[2] ?? 0;
      s.data3[r] = data[3] ?? 0;
    }
    if (r >= this.radius.length) {
      const grown = new Float64Array(this.radius.length * 2);
      grown.set(this.radius);
      this.radius = grown;
    }
    const rad = this.kinds[k]!.wakeRadiusM(s, r);
    this.radius[r] = rad;
    if (rad > this.maxRadius) this.maxRadius = rad;
    const cell = this.cellOf(homeX, homeZ);
    let list = this.grid.get(cell);
    if (!list) this.grid.set(cell, (list = []));
    list.push(r);
    return r;
  }

  /** Overrides the rules' awake budget (admin, tests); null goes back to the rules. */
  setBudgetUnits(units: number | null): void {
    this.budgetOverride = units;
  }

  get budgetUnits(): number {
    return this.budgetOverride ?? this.opts.rules.budgetUnits;
  }

  /** Asks the record's kind (`due`) again at `tick`. */
  scheduleDue(r: RecordId, tick: number): void {
    if (this.heapSize === this.heapTick.length) {
      const t = new Float64Array(this.heapSize * 2); t.set(this.heapTick); this.heapTick = t;
      const q = new Int32Array(this.heapSize * 2); q.set(this.heapRec); this.heapRec = q;
    }
    let i = this.heapSize++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.heapLess(tick, r, this.heapTick[p]!, this.heapRec[p]!)) break;
      this.heapTick[i] = this.heapTick[p]!;
      this.heapRec[i] = this.heapRec[p]!;
      i = p;
    }
    this.heapTick[i] = tick;
    this.heapRec[i] = r;
  }

  /** The record's live members (empty while dormant). */
  liveEids(r: RecordId): readonly number[] {
    return this.live.get(r) ?? EMPTY;
  }

  /** The tick record `r` last woke at (its formula's time), or -1. */
  wokenAt(r: RecordId): number {
    return this.wokenTick.get(r) ?? -1;
  }

  /** The record a live eid belongs to, or -1. */
  recordOf(eid: number): RecordId {
    return this.recordByEid.get(eid) ?? -1;
  }

  /** Whether an awake record has a member standing in chunk (cx, cz): the chunk must not unload under it. */
  holdsChunk(cx: number, cz: number, chunkWorldSize: number): boolean {
    for (const eids of this.live.values()) {
      for (const e of eids) {
        if (Math.floor(C.Transform.px[e]! / chunkWorldSize) === cx && Math.floor(C.Transform.pz[e]! / chunkWorldSize) === cz) return true;
      }
    }
    return false;
  }

  stats(): PresenceStats {
    const byKind: PresenceStats["byKind"] = {};
    for (const k of this.kinds) byKind[k.id] = { awake: 0, dormant: 0, awakeMembers: 0 };
    let awake = 0;
    let units = 0;
    const s = this.store;
    for (let r = 0; r < s.count; r++) {
      const k = this.kinds[s.kind[r]!]!;
      const row = byKind[k.id]!;
      if (s.state[r] === PresenceState.Awake) {
        awake++;
        row.awake++;
        const n = this.liveEids(r).length;
        row.awakeMembers += n;
        units += n * k.costUnits;
      } else row.dormant++;
    }
    return { records: s.count, awake, dormant: s.count - awake, awakeUnits: units, budgetUnits: this.budgetUnits, byKind };
  }

  step(sim: SimWorld, _dt: number): void {
    const tick = sim.currentTick;
    if (tick < this.nextCheck) return;
    this.nextCheck = tick + this.opts.rules.everyTicks;
    const observers = this.opts.observers();
    this.sleepPass(sim, tick, observers);
    this.evictPass(sim, tick, observers);
    // After eviction, so a due wake is not undone in its own check; once awake a raider is busy (raid mode), which keeps it.
    this.duePass(sim, tick);
    this.wakePass(sim, tick, observers);
    if (this.liveDirty && this.opts.meta) {
      const wires: string[] = [];
      for (const eids of this.live.values()) for (const e of eids) wires.push(sim.wireId(e).toString());
      this.opts.meta.setMeta(META_KEY, JSON.stringify(wires));
    }
    this.liveDirty = false;
  }

  // ------------------------------------------------------------------ internals

  private cellOf(x: number, z: number): number {
    const c = this.opts.rules.cellM;
    return cellKey(Math.floor(x / c), Math.floor(z / c));
  }

  private wakePass(sim: SimWorld, tick: number, observers: readonly number[]): void {
    const s = this.store;
    this.lastWakeScan = 0;
    let units = this.awakeUnits();
    const budget = this.budgetUnits;
    // No room for even the cheapest record: nothing can wake, so look at nothing (a full budget is the busy case).
    if (budget - units < this.minCost) return;
    const order = this.candList;
    order.length = 0;
    const stamp = ++this.stamp;
    const candD = this.candD;
    const candStamp = this.candStamp;
    const cellM = this.opts.rules.cellM;
    const reach = Math.ceil(this.maxRadius / cellM);
    for (let oi = 0; oi < observers.length; oi++) {
      const o = observers[oi]!;
      if (!entityExists(sim.ecs, o)) continue;
      const ox = C.Transform.px[o]!;
      const oz = C.Transform.pz[o]!;
      const ocx = Math.floor(ox / cellM);
      const ocz = Math.floor(oz / cellM);
      for (let cx = ocx - reach; cx <= ocx + reach; cx++) {
        for (let cz = ocz - reach; cz <= ocz + reach; cz++) {
          const list = this.grid.get(cellKey(cx, cz));
          if (!list) continue;
          for (let li = 0; li < list.length; li++) {
            const r = list[li]!;
            this.lastWakeScan++;
            if (s.state[r] !== PresenceState.Dormant || this.rearm.has(r)) continue;
            const dx = s.homeX[r]! - ox;
            const dz = s.homeZ[r]! - oz;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d > this.radius[r]!) continue;
            if (candStamp[r] !== stamp) {
              candStamp[r] = stamp;
              candD[r] = d;
              order.push(r);
            } else if (d < candD[r]!) candD[r] = d;
          }
        }
      }
    }
    if (order.length === 0) return;
    order.sort(this.byCandDist);
    for (let i = 0; i < order.length; i++) {
      const r = order[i]!;
      const cost = this.kinds[s.kind[r]!]!.costUnits * s.members[r]!;
      if (units + cost > budget) continue; // waits for room; a nearer one already took it
      this.wake(sim, r, tick, "observer");
      units += cost;
      if (budget - units < this.minCost) break;
    }
  }

  private awakeUnits(): number {
    let units = 0;
    for (const [r, eids] of this.live) units += this.kinds[this.store.kind[r]!]!.costUnits * eids.length;
    return units;
  }

  private duePass(sim: SimWorld, tick: number): void {
    const s = this.store;
    while (this.heapSize > 0 && this.heapTick[0]! <= tick) {
      const r = this.heapRec[0]!;
      this.heapPop();
      const kind = this.kinds[s.kind[r]!]!;
      if (!kind.due) continue;
      if (s.state[r] !== PresenceState.Dormant) {
        this.scheduleDue(r, tick + this.opts.rules.everyTicks); // ask again once it sleeps
        continue;
      }
      const next = kind.due(s, r, tick);
      if (next === "wake") this.wake(sim, r, tick, "due");
      else if (next !== null) this.scheduleDue(r, Math.max(next, tick + 1));
    }
  }

  private evictPass(sim: SimWorld, tick: number, observers: readonly number[]): void {
    const budget = this.budgetUnits;
    let units = this.awakeUnits();
    if (units <= budget) return;
    const s = this.store;
    const keep = this.opts.rules.neverEvictM;
    const dist = this.evictDist;
    dist.clear();
    for (const [r, eids] of this.live) {
      let d = Infinity;
      for (const o of observers) {
        if (!entityExists(sim.ecs, o)) continue;
        for (const e of eids) {
          const dx = C.Transform.px[e]! - C.Transform.px[o]!;
          const dz = C.Transform.pz[e]! - C.Transform.pz[o]!;
          const dd = Math.sqrt(dx * dx + dz * dz);
          if (dd < d) d = dd;
        }
      }
      if (d <= keep) continue;
      const kind = this.kinds[s.kind[r]!]!;
      let idle = true;
      for (const e of eids) if (!kind.isIdle(sim, e)) { idle = false; break; }
      if (idle) dist.set(r, d);
    }
    const order = this.candList;
    order.length = 0;
    for (const r of dist.keys()) order.push(r);
    order.sort((a, b) => dist.get(b)! - dist.get(a)! || s.lastSeenTick[a]! - s.lastSeenTick[b]! || a - b);
    for (const r of order) {
      if (units <= budget) break;
      units -= this.kinds[s.kind[r]!]!.costUnits * (this.live.get(r)?.length ?? 0);
      this.sleep(sim, r, tick);
    }
  }

  private heapLess(ta: number, ra: number, tb: number, rb: number): boolean {
    return ta < tb || (ta === tb && ra < rb);
  }

  private heapPop(): void {
    const n = --this.heapSize;
    if (n === 0) return;
    const t = this.heapTick[n]!;
    const r = this.heapRec[n]!;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= n) break;
      const c = l + 1 < n && this.heapLess(this.heapTick[l + 1]!, this.heapRec[l + 1]!, this.heapTick[l]!, this.heapRec[l]!) ? l + 1 : l;
      if (!this.heapLess(this.heapTick[c]!, this.heapRec[c]!, t, r)) break;
      this.heapTick[i] = this.heapTick[c]!;
      this.heapRec[i] = this.heapRec[c]!;
      i = c;
    }
    this.heapTick[i] = t;
    this.heapRec[i] = r;
  }

  private sleepPass(sim: SimWorld, tick: number, observers: readonly number[]): void {
    const s = this.store;
    const still = this.opts.rules.stillnessSeconds * this.opts.tickHz;
    const hyst = this.opts.rules.hysteresisM;
    const toSleep = this.sleepList;
    toSleep.length = 0;
    for (const [r, eids] of this.live) {
      // Members another system removed (a kill, an admin despawn) leave the record.
      for (let i = eids.length - 1; i >= 0; i--) {
        if (!entityExists(sim.ecs, eids[i]!)) {
          this.recordByEid.delete(eids[i]!);
          eids.splice(i, 1);
        }
      }
      if (eids.length === 0) {
        this.live.delete(r);
        s.state[r] = PresenceState.Dormant;
        this.rearm.add(r);
        continue;
      }
      const near = this.radius[r]! + hyst;
      const near2 = near * near;
      let seen = false;
      for (const o of observers) {
        if (!entityExists(sim.ecs, o)) continue;
        const ox = C.Transform.px[o]!;
        const oz = C.Transform.pz[o]!;
        for (const e of eids) {
          const dx = C.Transform.px[e]! - ox;
          const dz = C.Transform.pz[e]! - oz;
          if (dx * dx + dz * dz <= near2) { seen = true; break; }
        }
        if (seen) break;
      }
      if (seen) { s.lastSeenTick[r] = tick; continue; }
      if (tick - s.lastSeenTick[r]! < still) continue;
      const kind = this.kinds[s.kind[r]!]!;
      let idle = true;
      for (const e of eids) if (!kind.isIdle(sim, e)) { idle = false; break; }
      if (idle) toSleep.push(r);
    }
    for (const r of toSleep) this.sleep(sim, r, tick);
    // An emptied record re-arms once no observer is within its reach.
    for (const r of this.rearm) {
      const near = this.radius[r]! + hyst;
      let seen = false;
      for (const o of observers) {
        if (!entityExists(sim.ecs, o)) continue;
        const dx = s.homeX[r]! - C.Transform.px[o]!;
        const dz = s.homeZ[r]! - C.Transform.pz[o]!;
        if (dx * dx + dz * dz <= near * near) { seen = true; break; }
      }
      if (!seen) this.rearm.delete(r);
    }
  }

  private wake(sim: SimWorld, r: RecordId, tick: number, reason: WakeReason): void {
    const s = this.store;
    const kind = this.kinds[s.kind[r]!]!;
    const eids = kind.wake(sim, s, r, tick, reason);
    s.state[r] = PresenceState.Awake;
    s.lastSeenTick[r] = tick;
    this.wokenTick.set(r, tick);
    this.liveDirty = true;
    this.live.set(r, eids.slice());
    for (const e of eids) this.recordByEid.set(e, r);
    this.opts.onEvent?.(tick, r, "wake");
  }

  private sleep(sim: SimWorld, r: RecordId, tick: number): void {
    const s = this.store;
    const kind = this.kinds[s.kind[r]!]!;
    const eids = this.live.get(r) ?? [];
    kind.sleep(sim, s, r, eids, tick);
    for (const e of eids) this.recordByEid.delete(e);
    this.live.delete(r);
    s.state[r] = PresenceState.Dormant;
    this.liveDirty = true;
    this.opts.onEvent?.(tick, r, "sleep");
  }
}
