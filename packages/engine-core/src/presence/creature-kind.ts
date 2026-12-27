/**
 * The creature kind (PR1): creatures as the presence service's first kind.
 *
 * A record is a pack (or a lone creature). Dormant, its formula says where it is:
 *  - outside its activity hours, asleep at home (each member at its pack offset);
 *  - otherwise on a seeded walk round its home range: legs of `legSeconds` between seeded points
 *    within `wanderM` of home, so it is found mid-walk and not always at home.
 * Woken creatures are spawned fresh (full health, fresh needs: a new living state is never
 * starving or asleep). Only idle creatures at full health sleep, so a fight cannot be escaped.
 * Raiders get a due check: when hungry and a settlement qualifies, the raid wakes them.
 *
 * Record data: data0 the creature kind's index (sorted names), data1 1 = grazing spread,
 * data2 the next tick the raider is hungry (0 = not yet scheduled), data3 1 = far-visible.
 */

import type { CreaturesRules } from "@mmo-engine/rules";
import { fnv1a32 } from "@mmo-engine/scatter";
import { isAwake, type CreatureSystem, type RaidSettlement } from "../creatures.js";
import type { SimWorld } from "../world.js";
import type { PresenceKind } from "./kind.js";
import type { PresenceSystem } from "./presence-system.js";
import type { PresenceStore, RecordId } from "./store.js";

/** The widest a pack spreads from its centre (spawnPack's grazing radius is at most 22 m; scouts go to 2x). */
const MAX_PACK_SPREAD_M = 44;

export interface PlacementInput {
  homeX: number;
  homeZ: number;
  seed: number;
  member: number;
  members: number;
  grazing: boolean;
  wanderM: number;
  activity: string;
  tick: number;
  tickHz: number;
  timeOfDay: number | null;
  legSeconds: number;
}

/** A number in [0, 1) from a seed and two salts. */
function unit(seed: number, a: number, b: number): number {
  return fnv1a32(`${seed >>> 0}:${a}:${b}`) / 4294967296;
}

/** Member `member`'s offset from its pack's centre, as spawnPack scatters a pack (seeded instead of random). */
function memberOffset(seed: number, member: number, members: number, grazing: boolean): [number, number] {
  if (members <= 1) return [0, 0];
  const a = (member / members) * Math.PI * 2 + (unit(seed, member, 1) - 0.5) * 0.8;
  const baseRadius = grazing ? Math.max(5.0, Math.min(22.0, 3.5 * Math.sqrt(members))) : 0;
  const isScout = grazing && members >= 3 && (member === 0 || (members >= 6 && member === Math.floor(members / 2)));
  const r = baseRadius > 0
    ? (isScout ? baseRadius * (1.4 + unit(seed, member, 2) * 0.6) : baseRadius * (0.35 + 0.65 * Math.sqrt(unit(seed, member, 3))))
    : 1.5 + unit(seed, member, 4) * 1.5;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** A seeded point within `wanderM` of home for leg `k` (leg 0's start is home itself). */
function legPoint(p: PlacementInput, k: number): [number, number] {
  if (p.wanderM <= 0) return [p.homeX, p.homeZ];
  const a = unit(p.seed, k, 7) * Math.PI * 2;
  const r = p.wanderM * Math.sqrt(unit(p.seed, k, 8));
  return [p.homeX + Math.cos(a) * r, p.homeZ + Math.sin(a) * r];
}

/** Where a dormant creature is at `tick`: pure, the same for every caller. */
export function creaturePlacement(p: PlacementInput): { x: number; z: number; asleep: boolean } {
  const [ox, oz] = memberOffset(p.seed, p.member, p.members, p.grazing);
  if (!isAwake(p.activity, p.timeOfDay)) return { x: p.homeX + ox, z: p.homeZ + oz, asleep: true };
  const legTicks = Math.max(1, p.legSeconds * p.tickHz);
  const k = Math.floor(p.tick / legTicks);
  const frac = p.tick / legTicks - k;
  const [ax, az] = legPoint(p, k);
  const [bx, bz] = legPoint(p, k + 1);
  return { x: ax + (bx - ax) * frac + ox, z: az + (bz - az) * frac + oz, asleep: false };
}

export interface CreatureKindDeps {
  creatures: CreatureSystem;
  rules: CreaturesRules["creatures"];
  settlements: () => readonly RaidSettlement[];
  timeOfDay: (tick: number) => number | null;
  tickHz: number;
  legSeconds: number;
  /** The service's default wake radius (what can be seen plus the margin). */
  wakeRadiusM: (farVisible: boolean) => number;
  /** Seconds between raid rechecks when no settlement qualifies (the ai's raidRescanSeconds). Default 0.5. */
  raidRescanSeconds?: number;
  /** Whether a creature can stand at (x, z) (land, or water cells for the aquatic). Default: everywhere. */
  standable?: (x: number, z: number, aquatic: boolean) => boolean;
}

/** The sorted creature names: data0 indexes into it. */
function kindNames(rules: CreaturesRules["creatures"]): string[] {
  return Object.keys(rules).sort();
}

export type CreatureKind = PresenceKind & { readonly names: readonly string[]; readonly rules: CreaturesRules["creatures"] };

/** Adds a creature record (a pack of `members`) to the presence service's creature kind; idempotent by key. */
export function addCreatureRecord(presence: PresenceSystem, key: string, kind: string, x: number, z: number, seed: number, members: number, grazing: boolean): RecordId {
  const ck = presence.kindById("creature") as CreatureKind | undefined;
  if (!ck) throw new Error("presence: the creature kind is not registered");
  const i = ck.names.indexOf(kind);
  if (i < 0) throw new Error(`presence: unknown creature "${kind}"`);
  const far = ck.rules[kind]?.farVisible === true;
  return presence.add("creature", key, x, z, seed, Math.max(1, Math.min(255, members)), [i, grazing ? 1 : 0, 0, far ? 1 : 0]);
}

/**
 * Adds a pack the way spawnPack would spawn it, as a record: its size drawn from the kind's pack
 * range (or `size`) with a seed from the key, so the same key always holds the same pack.
 */
export function addCreaturePack(presence: PresenceSystem, key: string, kind: string, x: number, z: number, opts: { size?: readonly [number, number]; grazing?: boolean } = {}): RecordId {
  const ck = presence.kindById("creature") as CreatureKind | undefined;
  if (!ck) throw new Error("presence: the creature kind is not registered");
  const [min, max] = opts.size ?? ck.rules[kind]?.pack ?? [1, 1];
  const seed = fnv1a32(key);
  const members = min + Math.floor(unit(seed, 0, 9) * (max - min + 1));
  return addCreatureRecord(presence, key, kind, x, z, seed, members, opts.grazing === true);
}

export function createCreatureKind(deps: CreatureKindDeps): CreatureKind {
  const names = kindNames(deps.rules);
  const def = (s: PresenceStore, r: RecordId) => deps.rules[names[s.data0[r]!]!]!;
  const hungerTicks = (s: PresenceStore, r: RecordId) => Math.round((def(s, r).behavior?.raid?.hungerSeconds ?? 600) * deps.tickHz);
  const standable = deps.standable ?? (() => true);
  return {
    id: "creature",
    names,
    rules: deps.rules,
    costUnits: 1,
    systems: ["creatures", "crowd", "needs", "character-bridge"],
    wakeRadiusM(s, r) {
      // The formula can place it up to its home range plus its pack spread from home: wake that much sooner.
      return deps.wakeRadiusM(s.data3[r] === 1) + (def(s, r).behavior?.wanderM ?? 0) + MAX_PACK_SPREAD_M;
    },
    isIdle: (_sim, e) => deps.creatures.isIdleCreature(e),
    wake(sim: SimWorld, s, r, tick, reason) {
      const kind = names[s.data0[r]!]!;
      const d = def(s, r);
      const aquatic = d.behavior?.habitat === "water";
      const group = deps.creatures.newGroup();
      const members = s.members[r]!;
      const tod = deps.timeOfDay(tick);
      const out: number[] = [];
      for (let m = 0; m < members; m++) {
        const p: PlacementInput = {
          homeX: s.homeX[r]!, homeZ: s.homeZ[r]!, seed: s.seed[r]!, member: m, members, grazing: s.data1[r] === 1,
          wanderM: d.behavior?.wanderM ?? 0, activity: d.behavior?.activity ?? "cathemeral", tick, tickHz: deps.tickHz,
          timeOfDay: tod, legSeconds: deps.legSeconds,
        };
        let { x, z } = reason === "due" ? { x: s.homeX[r]!, z: s.homeZ[r]! } : creaturePlacement(p);
        if (!standable(x, z, aquatic)) ({ x, z } = { x: s.homeX[r]!, z: s.homeZ[r]! });
        const isScout = s.data1[r] === 1 && members >= 3 && (m === 0 || (members >= 6 && m === Math.floor(members / 2)));
        const e = deps.creatures.spawn(sim, kind, x, z, m, group, isScout);
        if (reason === "due") deps.creatures.makeHungry(e);
        out.push(e);
      }
      return out;
    },
    sleep(sim, s, r, eids, tick) {
      for (const e of eids) sim.despawn(e);
      if (def(s, r).behavior?.temperament === "raid") s.data2[r] = tick + hungerTicks(s, r);
    },
    due(s, r, tick) {
      const d = def(s, r);
      const raid = d.behavior?.temperament === "raid" ? d.behavior.raid : undefined;
      if (!raid) return null;
      if (s.data2[r] === 0) s.data2[r] = tick + hungerTicks(s, r); // as a fresh spawn's hunger clock
      if (tick < s.data2[r]!) return s.data2[r]!;
      const hx = s.homeX[r]!;
      const hz = s.homeZ[r]!;
      for (const st of deps.settlements()) {
        if (st.size < raid.minStructures) continue;
        if (Math.hypot(st.x - hx, st.z - hz) <= raid.rangeM) return "wake";
      }
      return tick + Math.max(1, Math.round((deps.raidRescanSeconds ?? 0.5) * deps.tickHz));
    },
  };
}
