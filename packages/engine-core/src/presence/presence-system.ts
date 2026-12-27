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
  /**
   * Whether the ground at (x, z) is in (its chunk loaded): a record whose home is not waits to wake, so
   * nothing is spawned over missing terrain. Due wakes (raids) do not wait. Default: always.
   */
  groundReady?: (x: number, z: number) => boolean;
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
  /** The wire ids on the meta list: every creature woken since the last save (a snapshot may hold any of them). */
  private readonly listed = new Set<string>();
  /** Each awake record's members' wire ids, beside `live`: a recycled eid is not the member any more. */
  private readonly liveWires = new Map<RecordId, bigint[]>();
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
  private readonly victimList: RecordId[] = [];
  private readonly obsList: number[] = [];
  private readonly sleepList: RecordId[] = [];
  /** Eviction candidates' nearest-observer distance, by record (valid for the records evictOrder returned). */
  private evictD = new Float64Array(0);
  /** Each awake record's squared distance to its nearest observer, as of the tick in nearTick (the sleep pass). */
  private nearD2 = new Float64Array(0);
  private nearTick = new Float64Array(0);
  private readonly byEvict = (a: RecordId, b: RecordId): number =>
    this.evictD[b]! - this.evictD[a]! || this.store.lastSeenTick[a]! - this.store.lastSeenTick[b]! || a - b;
  private budgetOverride: number | null = null;
  // Due checks: a binary min-heap by (tick, record id).
  private heapTick = new Float64Array(256);
  private heapRec = new Int32Array(256);
  private heapSize = 0;

  constructor(private readonly opts: PresenceOptions) {
    this.store = new PresenceStore(opts.capacity ?? 65_536);
    this.candD = new Float64Array(this.store.capacity);
    this.candStamp = new Uint32Array(this.store.capacity);
    this.evictD = new Float64Array(this.store.capacity);
    this.nearD2 = new Float64Array(this.store.capacity);
    this.nearTick = new Float64Array(this.store.capacity).fill(-1);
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

  /** A world snapshot was just saved: the meta list may shrink to what is live now. */
  onSaved(sim: SimWorld): void {
    this.listed.clear();
    for (const eids of this.live.values()) for (const e of eids) this.listed.add(sim.wireId(e).toString());
    this.opts.meta?.setMeta(META_KEY, JSON.stringify([...this.listed]));
    this.liveDirty = false;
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
    // Only additions are written between saves: a creature that slept may still be in the last snapshot,
    // so it stays listed until the next save (onSaved) and a crash in between cannot leave it unmanaged.
    if (this.liveDirty && this.opts.meta) this.opts.meta.setMeta(META_KEY, JSON.stringify([...this.listed]));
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
    // A full budget: a waiting record can wake only by displacing an idle one further from every observer than
    // it is (least relevant first). With nothing to displace, look at nothing.
    let victims: RecordId[] | null = null;
    let bound = Number.POSITIVE_INFINITY;
    if (budget - units < this.minCost) {
      victims = this.evictOrder(sim, tick);
      if (victims.length === 0) return;
      bound = this.evictD[victims[0]!]!;
    }
    const ground = this.opts.groundReady;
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
            if (d > this.radius[r]! || d >= bound) continue;
            if (candStamp[r] !== stamp) {
              // Its ground first: nothing wakes over a chunk that is not loaded (asked once per record per check).
              candStamp[r] = stamp;
              if (ground && !ground(s.homeX[r]!, s.homeZ[r]!)) { candD[r] = Number.NaN; continue; }
              candD[r] = d;
              order.push(r);
            } else if (d < candD[r]!) candD[r] = d; // NaN (no ground) never compares less: stays out
          }
        }
      }
    }
    if (order.length === 0) return;
    order.sort(this.byCandDist);
    let vi = 0;
    for (let i = 0; i < order.length; i++) {
      const r = order[i]!;
      const cost = this.kinds[s.kind[r]!]!.costUnits * s.members[r]!;
      if (units + cost > budget) {
        // Room from records further than this one, if enough of it can be had; otherwise it waits.
        victims ??= this.evictOrder(sim, tick);
        let free = 0;
        let j = vi;
        for (; j < victims.length && units - free + cost > budget; j++) {
          const v = victims[j]!;
          if (this.evictD[v]! <= candD[r]!) break;
          if (this.live.has(v) && this.wokenTick.get(v) !== tick) free += this.costOf(v);
        }
        if (units - free + cost > budget) continue;
        for (; vi < j; vi++) {
          const v = victims[vi]!;
          if (!this.live.has(v) || this.wokenTick.get(v) === tick) continue;
          units -= this.costOf(v);
          this.sleep(sim, v, tick);
        }
      }
      this.wake(sim, r, tick, "observer");
      units += cost;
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
    for (const r of this.evictOrder(sim, tick)) {
      if (units <= budget) break;
      units -= this.costOf(r);
      this.sleep(sim, r, tick);
    }
  }

  /** What an awake record costs the budget now. */
  private costOf(r: RecordId): number {
    return this.kinds[this.store.kind[r]!]!.costUnits * (this.live.get(r)?.length ?? 0);
  }

  /**
   * The awake records that may be put back to sleep for room, least relevant first: idle, and further than
   * `neverEvictM` from every observer; furthest first, then longest unseen, then id. Distances in evictDist.
   */
  private evictOrder(sim: SimWorld, tick: number): RecordId[] {
    const s = this.store;
    const keep = this.opts.rules.neverEvictM;
    const keep2 = keep * keep;
    const evictD = this.evictD;
    const order = this.victimList;
    order.length = 0;
    for (const [r, eids] of this.live) {
      // Distances from this check's sleep pass; a record woken since (a due wake) is not evicted in its own check.
      if (this.nearTick[r] !== tick) continue;
      const d2 = this.nearD2[r]!;
      if (d2 <= keep2) continue;
      const kind = this.kinds[s.kind[r]!]!;
      let idle = true;
      for (let i = 0; i < eids.length; i++) if (!kind.isIdle(sim, eids[i]!)) { idle = false; break; }
      if (!idle) continue;
      evictD[r] = Math.sqrt(d2);
      order.push(r);
    }
    order.sort(this.byEvict);
    return order;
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
    const keep = this.opts.rules.neverEvictM;
    const keep2 = keep * keep;
    const px = C.Transform.px;
    const pz = C.Transform.pz;
    const obs = this.obsList;
    obs.length = 0;
    for (let i = 0; i < observers.length; i++) if (entityExists(sim.ecs, observers[i]!)) obs.push(observers[i]!);
    for (const [r, eids] of this.live) {
      // Members another system removed (a kill, an admin despawn) leave the record; so does an eid
      // recycled into another entity meanwhile, which the pack lets go of without touching.
      const wires = this.liveWires.get(r)!;
      for (let i = eids.length - 1; i >= 0; i--) {
        const e = eids[i]!;
        if (!entityExists(sim.ecs, e) || sim.wireId(e) !== wires[i]) {
          if (this.recordByEid.get(e) === r) this.recordByEid.delete(e);
          eids.splice(i, 1);
          wires.splice(i, 1);
        }
      }
      if (eids.length === 0) {
        this.live.delete(r);
        this.liveWires.delete(r);
        s.state[r] = PresenceState.Dormant;
        this.rearm.add(r);
        continue;
      }
      const near = this.radius[r]! + hyst;
      const near2 = near * near;
      // The nearest observer, kept for eviction this check (it only needs it beyond neverEvictM, so stop inside).
      let d2 = Number.POSITIVE_INFINITY;
      for (let oi = 0; oi < obs.length && d2 > keep2; oi++) {
        const ox = px[obs[oi]!]!;
        const oz = pz[obs[oi]!]!;
        for (let i = 0; i < eids.length; i++) {
          const dx = px[eids[i]!]! - ox;
          const dz = pz[eids[i]!]! - oz;
          const dd = dx * dx + dz * dz;
          if (dd < d2) d2 = dd;
        }
      }
      this.nearD2[r] = d2;
      this.nearTick[r] = tick;
      if (d2 <= near2) { s.lastSeenTick[r] = tick; continue; }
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
    this.live.set(r, eids.slice());
    const wires: bigint[] = [];
    this.liveWires.set(r, wires);
    for (const e of eids) {
      this.recordByEid.set(e, r);
      const w = sim.wireId(e);
      wires.push(w);
      const key = w.toString();
      if (!this.listed.has(key)) { this.listed.add(key); this.liveDirty = true; }
    }
    this.opts.onEvent?.(tick, r, "wake");
  }

  private sleep(sim: SimWorld, r: RecordId, tick: number): void {
    const s = this.store;
    const kind = this.kinds[s.kind[r]!]!;
    const eids = this.live.get(r) ?? [];
    kind.sleep(sim, s, r, eids, tick);
    for (const e of eids) if (this.recordByEid.get(e) === r) this.recordByEid.delete(e);
    this.live.delete(r);
    this.liveWires.delete(r);
    s.state[r] = PresenceState.Dormant;
    this.opts.onEvent?.(tick, r, "sleep");
  }
}
