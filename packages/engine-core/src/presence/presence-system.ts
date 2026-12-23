/**
 * PresenceSystem (PR1): objects nobody can see leave the world.
 *
 * Kinds opt in (PresenceKind). Each managed object is a record in a PresenceStore: dormant (no
 * entity; its kind's formula says where it is) or awake (live entities). Twice a second (rules
 * `everyTicks`) the service:
 *  - wakes the dormant records within their wake radius of an observer (players, and bots unless
 *    the host leaves them out), nearest first, ties by record id;
 *  - puts to sleep the awake records no observer has come near (wake radius plus hysteresis) for
 *    `stillnessSeconds`, once every live member is idle in its kind's eyes.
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
  private nextCheck = 0;
  /** Records emptied by another system (an admin despawn): they wake again only once no observer is near. */
  private readonly rearm = new Set<RecordId>();
  // Scratch, reused each check.
  private readonly candDist = new Map<RecordId, number>();
  private readonly candList: RecordId[] = [];
  private readonly sleepList: RecordId[] = [];

  constructor(private readonly opts: PresenceOptions) {
    this.store = new PresenceStore(opts.capacity ?? 65_536);
  }

  get rules(): PresenceRules {
    return this.opts.rules;
  }

  registerKind(kind: PresenceKind): number {
    if (this.kindIndex.has(kind.id)) throw new Error(`presence kind "${kind.id}" is already registered`);
    const i = this.kinds.length;
    this.kinds.push(kind);
    this.kindIndex.set(kind.id, i);
    return i;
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

  /** The record's live members (empty while dormant). */
  liveEids(r: RecordId): readonly number[] {
    return this.live.get(r) ?? EMPTY;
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
    return { records: s.count, awake, dormant: s.count - awake, awakeUnits: units, budgetUnits: this.opts.rules.budgetUnits, byKind };
  }

  step(sim: SimWorld, _dt: number): void {
    const tick = sim.currentTick;
    if (tick < this.nextCheck) return;
    this.nextCheck = tick + this.opts.rules.everyTicks;
    const observers = this.opts.observers();
    this.sleepPass(sim, tick, observers);
    this.wakePass(sim, tick, observers);
  }

  // ------------------------------------------------------------------ internals

  private cellOf(x: number, z: number): number {
    const c = this.opts.rules.cellM;
    return cellKey(Math.floor(x / c), Math.floor(z / c));
  }

  private wakePass(sim: SimWorld, tick: number, observers: readonly number[]): void {
    const s = this.store;
    const cand = this.candDist;
    cand.clear();
    const cellM = this.opts.rules.cellM;
    const reach = Math.ceil(this.maxRadius / cellM);
    for (const o of observers) {
      if (!entityExists(sim.ecs, o)) continue;
      const ox = C.Transform.px[o]!;
      const oz = C.Transform.pz[o]!;
      const ocx = Math.floor(ox / cellM);
      const ocz = Math.floor(oz / cellM);
      for (let cx = ocx - reach; cx <= ocx + reach; cx++) {
        for (let cz = ocz - reach; cz <= ocz + reach; cz++) {
          const list = this.grid.get(cellKey(cx, cz));
          if (!list) continue;
          for (const r of list) {
            if (s.state[r] !== PresenceState.Dormant || this.rearm.has(r)) continue;
            const dx = s.homeX[r]! - ox;
            const dz = s.homeZ[r]! - oz;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d > this.radius[r]!) continue;
            const prev = cand.get(r);
            if (prev === undefined || d < prev) cand.set(r, d);
          }
        }
      }
    }
    if (cand.size === 0) return;
    const order = this.candList;
    order.length = 0;
    for (const r of cand.keys()) order.push(r);
    order.sort((a, b) => cand.get(a)! - cand.get(b)! || a - b);
    for (const r of order) this.wake(sim, r, tick, "observer");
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
    this.opts.onEvent?.(tick, r, "sleep");
  }
}
