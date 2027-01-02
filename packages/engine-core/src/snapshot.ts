/**
 * Snapshot & Delta codecs (slice 1.2, skill brief §6).
 *
 * Framing (packages/schema/mmo_engine.fbs):
 * - Snapshot: tick + one entity-ID-aligned block per component
 *   (Transform/velocity/intent/chunk/health), each block = parallel
 *   entity_ids[] + entries[] arrays.
 * - Delta: tick + base_tick + spawned[]/despawned[] + the same blocks,
 *   containing only changed (or spawned) entities.
 *
 * Row structs below are plain data (no FlatBuffers types leak out of
 * the encode/decode boundary). The FlatBuffers builders borrow their
 * generated bindings from @mmo-engine/schema's compiled output
 * (packages/schema/generated/js) — the schema stays the single source
 * of truth; this module only maps SoA rows <-> wire tables.
 *
 * DeltaTracker implements changed-only deltas: it keeps a Float64 copy
 * of every tracked field (sized to maxSlotSeen+1, not the full bitECS
 * store allocation), diffs against it per tick, and commits the new
 * baseline after the delta is built. Protocol:
 *   collectFullState(sim, 0) -> encodeSnapshot -> tracker.commit(sim)
 *   ... per tick: beginTick, systems, collectDeltaState(sim, tick,
 *   tick-1, tracker) -> encodeDelta -> tracker.commit(sim), endTick
 * Spawned-this-tick entities are always fully included (their baseline
 * is empty by construction), and generations on wire ids make slot
 * reuse unambiguous.
 */

import * as flatbuffers from "flatbuffers";
import { defineQuery, hasComponent, type Query } from "bitecs";
import * as C from "./components.js";
import { joinU64 } from "./components.js";
import { parseWireEntityId } from "./entity-id.js";
import type { SimWorld } from "./world.js";
import {
  chunkCoordsFor,
  type ChunkDataSource,
} from "./procgen/chunk-source.js";
import {
  encodeDeltaSoA,
  encodeFastDeltaFromSoA,
  encodeSnapshotSoA,
  type CollectedStateSoA,
} from "@mmo-engine/protocol";

// ---------------------------------------------------------------- rows

// ------------------------------------------------------------ rows
//
// Row interfaces and CollectedState live in @mmo-engine/protocol's codec
// (packages/protocol/src/codec.ts) — the wire format belongs to the
// protocol package so the mirror client can share it without depending
// on the sim. Imported for local use and re-exported so existing
// engine-core imports keep working (DRY: one definition).
import type {
  ActionRow,
  AnimationRow,
  AppearanceRow,
  AssetRefRow,
  BodyConfigRow,
  ChunkRow,
  CollectedState,
  HealthRow,
  CharacterRefRow,
  IntentRow,
  LocomotionRow,
  StaminaRow,
  TransformRow,
  VelocityRow,
  VfxEmitterRow,
} from "@mmo-engine/protocol";
export type {
  ActionRow,
  AnimationRow,
  AppearanceRow,
  AssetRefRow,
  BodyConfigRow,
  ChunkRow,
  CollectedState,
  HealthRow,
  CharacterRefRow,
  IntentRow,
  LocomotionRow,
  StaminaRow,
  TransformRow,
  VelocityRow,
  VfxEmitterRow,
} from "@mmo-engine/protocol";
// ------------------------------------------------------------ collection

const qTransform: Query = defineQuery([C.Transform]);
const qVelocity: Query = defineQuery([C.Velocity]);
const qIntent: Query = defineQuery([C.PlayerIntent]);
const qChunk: Query = defineQuery([C.Chunk]);
const qHealth: Query = defineQuery([C.Health]);
const qStamina: Query = defineQuery([C.Stamina]);
const qBody: Query = defineQuery([C.BodyConfig]);
const qAssets: Query = defineQuery([C.AssetRef]);
const qLocomotion: Query = defineQuery([C.Locomotion]);
const qAppearance: Query = defineQuery([C.Appearance]);
const qAction: Query = defineQuery([C.Action]);
const qCharacterRef: Query = defineQuery([C.CharacterRef]);
const qAnimation: Query = defineQuery([C.Animation]);
const qVfxEmitter: Query = defineQuery([C.VfxEmitter]);

function readTransform(sim: SimWorld, eid: number): TransformRow {
  const T = C.Transform;
  return {
    wireId: sim.wireId(eid),
    px: T.px[eid], py: T.py[eid], pz: T.pz[eid],
    qx: T.qx[eid], qy: T.qy[eid], qz: T.qz[eid], qw: T.qw[eid],
    sx: T.sx[eid], sy: T.sy[eid], sz: T.sz[eid],
  };
}

function readVelocity(sim: SimWorld, eid: number): VelocityRow {
  const V = C.Velocity;
  return {
    wireId: sim.wireId(eid),
    lx: V.lx[eid], ly: V.ly[eid], lz: V.lz[eid],
    ax: V.ax[eid], ay: V.ay[eid], az: V.az[eid],
  };
}

function readIntent(sim: SimWorld, eid: number): IntentRow {
  const I = C.PlayerIntent;
  return {
    wireId: sim.wireId(eid),
    mx: I.mx[eid], my: I.my[eid], mz: I.mz[eid],
    lookYaw: I.lookYaw[eid], lookPitch: I.lookPitch[eid],
    jump: I.jump[eid] !== 0, buttons: I.buttons[eid],
  };
}

function readChunk(sim: SimWorld, eid: number): ChunkRow {
  const K = C.Chunk;
  return {
    wireId: sim.wireId(eid),
    chunkId: joinU64(K.chunkIdHi[eid], K.chunkIdLo[eid]),
    seed: joinU64(K.seedHi[eid], K.seedLo[eid]),
    lod: K.lod[eid],
    // Network-only: filled by attachChunkHeights before encodeSnapshot /
    // encodeDelta on the gateway path. The persistence path (SnapshotStore)
    // never attaches — heights stay regenerable, snapshots stay small.
    heights: null,
  };
}

/**
 * Fill `heights` on every chunk row of an already-collected state, from
 * the authoritative ChunkDataSource. Call on the gateway's network path
 * (welcome / periodic snapshots, deltas carrying new chunks) — never on
 * the persistence path.
 */
export function attachChunkHeights(
  state: CollectedState,
  source: ChunkDataSource,
): void {
  for (const c of state.chunks) {
    const { cx, cz } = chunkCoordsFor(c.chunkId);
    const out = new Float32Array(source.chunkSamples);
    source.generateChunk(c.seed, cx, cz, c.lod, out);
    c.heights = out;
  }
}

function readHealth(sim: SimWorld, eid: number): HealthRow {
  const H = C.Health;
  return { wireId: sim.wireId(eid), current: H.current[eid], max: H.max[eid] };
}

function readStamina(sim: SimWorld, eid: number): StaminaRow {
  const S = C.Stamina;
  return { wireId: sim.wireId(eid), current: S.current[eid], max: S.max[eid] };
}

function readBodyConfig(sim: SimWorld, eid: number): BodyConfigRow {
  const B = C.BodyConfig;
  return {
    wireId: sim.wireId(eid),
    shapeKind: B.shapeKind[eid],
    halfX: B.halfX[eid], halfY: B.halfY[eid], halfZ: B.halfZ[eid],
    radius: B.radius[eid],
    mass: B.mass[eid],
    motionType: B.motionType[eid],
    layer: B.layer[eid],
    friction: B.friction[eid],
    restitution: B.restitution[eid],
  };
}

function readAssetRef(sim: SimWorld, eid: number): AssetRefRow {
  const A = C.AssetRef;
  return {
    wireId: sim.wireId(eid),
    assetHash: A.assetHash[eid],
    variant: A.variant[eid],
  };
}

function readLocomotion(sim: SimWorld, eid: number): LocomotionRow {
  const L = C.Locomotion;
  return { wireId: sim.wireId(eid), mode: L.mode[eid], abilities: L.abilities[eid], breath: L.breath[eid] };
}

function readAppearance(sim: SimWorld, eid: number): AppearanceRow {
  return { wireId: sim.wireId(eid), look: sim.lookJson(C.Appearance.look[eid]) };
}

function readAction(sim: SimWorld, eid: number): ActionRow {
  const A = C.Action;
  return { wireId: sim.wireId(eid), move: A.move[eid], started: A.started[eid], seq: A.seq[eid], yaw: A.yaw[eid] };
}

function readAnimation(sim: SimWorld, eid: number): AnimationRow {
  const A = C.Animation;
  return { wireId: sim.wireId(eid), clipId: A.clipId[eid], startTick: A.startTick[eid], rate: A.rate[eid], layerMask: A.layerMask[eid] };
}

function readVfxEmitter(sim: SimWorld, eid: number): VfxEmitterRow {
  const E = C.VfxEmitter;
  return { wireId: sim.wireId(eid), template: E.template[eid], intensity: E.intensity[eid] };
}

function readCharacterRef(sim: SimWorld, eid: number): CharacterRefRow {
  const R = C.CharacterRef;
  return { wireId: sim.wireId(eid), characterId: R.idHi[eid] * 4294967296 + R.idLo[eid] };
}

/** Collect the full state of every entity carrying each component. */
export function collectFullState(sim: SimWorld, tick: number): CollectedState {
  return {
    tick,
    baseTick: 0,
    transforms: qTransform(sim.ecs).map((e) => readTransform(sim, e)),
    velocities: qVelocity(sim.ecs).map((e) => readVelocity(sim, e)),
    intents: qIntent(sim.ecs).map((e) => readIntent(sim, e)),
    chunks: qChunk(sim.ecs).map((e) => readChunk(sim, e)),
    healths: qHealth(sim.ecs).map((e) => readHealth(sim, e)),
    bodies: qBody(sim.ecs).map((e) => readBodyConfig(sim, e)),
    assets: qAssets(sim.ecs).map((e) => readAssetRef(sim, e)),
    locomotions: qLocomotion(sim.ecs).map((e) => readLocomotion(sim, e)),
    appearances: qAppearance(sim.ecs).map((e) => readAppearance(sim, e)),
    actions: qAction(sim.ecs).map((e) => readAction(sim, e)),
    staminas: qStamina(sim.ecs).map((e) => readStamina(sim, e)),
    characterRefs: qCharacterRef(sim.ecs).map((e) => readCharacterRef(sim, e)),
    animations: qAnimation(sim.ecs).map((e) => readAnimation(sim, e)),
    vfxEmitters: qVfxEmitter(sim.ecs).map((e) => readVfxEmitter(sim, e)),
    spawned: [...sim.spawnedWireIds()],
    despawned: [...sim.despawnedWireIds()],
  };
}

/**
 * Collect the full rows of just these entities (an unloading chunk's
 * contents, see ChunkEntityStore). No spawned/despawned lists: this is
 * stored state, not a change.
 */
export function collectEntitiesState(sim: SimWorld, eids: readonly number[], tick: number): CollectedState {
  const having = (component: Parameters<typeof hasComponent>[1]): number[] =>
    eids.filter((e) => hasComponent(sim.ecs, component, e));
  return {
    tick,
    baseTick: 0,
    transforms: having(C.Transform).map((e) => readTransform(sim, e)),
    velocities: having(C.Velocity).map((e) => readVelocity(sim, e)),
    intents: having(C.PlayerIntent).map((e) => readIntent(sim, e)),
    chunks: having(C.Chunk).map((e) => readChunk(sim, e)),
    healths: having(C.Health).map((e) => readHealth(sim, e)),
    bodies: having(C.BodyConfig).map((e) => readBodyConfig(sim, e)),
    assets: having(C.AssetRef).map((e) => readAssetRef(sim, e)),
    locomotions: having(C.Locomotion).map((e) => readLocomotion(sim, e)),
    appearances: having(C.Appearance).map((e) => readAppearance(sim, e)),
    actions: having(C.Action).map((e) => readAction(sim, e)),
    staminas: having(C.Stamina).map((e) => readStamina(sim, e)),
    characterRefs: having(C.CharacterRef).map((e) => readCharacterRef(sim, e)),
    animations: having(C.Animation).map((e) => readAnimation(sim, e)),
    vfxEmitters: having(C.VfxEmitter).map((e) => readVfxEmitter(sim, e)),
    spawned: [],
    despawned: [],
  };
}

// ---------------------------------------------------------- delta diff

type DiffKey = "transforms" | "velocities" | "intents" | "chunks" | "healths" | "staminas" | "bodies" | "assets" | "locomotions" | "appearances" | "actions" | "characterRefs" | "animations" | "vfxEmitters";

interface TrackedComponent {
  key: DiffKey;
  query: Query;
  stores: Record<string, ArrayLike<number>>;
  fields: string[];
}

const TRACKED: TrackedComponent[] = [
  {
    key: "transforms", query: qTransform,
    stores: C.Transform as unknown as Record<string, ArrayLike<number>>,
    fields: ["px", "py", "pz", "qx", "qy", "qz", "qw", "sx", "sy", "sz"],
  },
  {
    key: "velocities", query: qVelocity,
    stores: C.Velocity as unknown as Record<string, ArrayLike<number>>,
    fields: ["lx", "ly", "lz", "ax", "ay", "az"],
  },
  {
    key: "intents", query: qIntent,
    stores: C.PlayerIntent as unknown as Record<string, ArrayLike<number>>,
    fields: ["mx", "my", "mz", "lookYaw", "lookPitch", "jump", "buttons"],
  },
  {
    key: "chunks", query: qChunk,
    stores: C.Chunk as unknown as Record<string, ArrayLike<number>>,
    fields: ["chunkIdHi", "chunkIdLo", "seedHi", "seedLo", "lod"],
  },
  {
    key: "healths", query: qHealth,
    stores: C.Health as unknown as Record<string, ArrayLike<number>>,
    fields: ["current", "max"],
  },
  {
    key: "staminas", query: qStamina,
    stores: C.Stamina as unknown as Record<string, ArrayLike<number>>,
    fields: ["current", "max"],
  },
  {
    key: "bodies", query: qBody,
    stores: C.BodyConfig as unknown as Record<string, ArrayLike<number>>,
    fields: ["shapeKind", "halfX", "halfY", "halfZ", "radius", "mass",
      "motionType", "layer", "friction", "restitution"],
  },
  {
    // Spawn-time config: written once at scatter spawn, never mutated.
    // Rides the spawnedSlots fast path into deltas; zero per-tick churn.
    key: "assets", query: qAssets,
    stores: C.AssetRef as unknown as Record<string, ArrayLike<number>>,
    fields: ["assetHash", "variant"],
  },
  {
    key: "locomotions", query: qLocomotion,
    stores: C.Locomotion as unknown as Record<string, ArrayLike<number>>,
    fields: ["mode", "abilities", "breath"],
  },
  {
    // Configuration: a look id changes only when the look does.
    key: "appearances", query: qAppearance,
    stores: C.Appearance as unknown as Record<string, ArrayLike<number>>,
    fields: ["look"],
  },
  {
    key: "actions", query: qAction,
    stores: C.Action as unknown as Record<string, ArrayLike<number>>,
    fields: ["move", "started", "seq", "yaw"],
  },
  {
    // Configuration: a character ref never changes after spawn.
    key: "characterRefs", query: qCharacterRef,
    stores: C.CharacterRef as unknown as Record<string, ArrayLike<number>>,
    fields: ["idHi", "idLo"],
  },
  {
    key: "animations", query: qAnimation,
    stores: C.Animation as unknown as Record<string, ArrayLike<number>>,
    fields: ["clipId", "startTick", "rate", "layerMask"],
  },
  {
    // Configuration: template/intensity change only via spawn or admin
    // verbs, so this diff is idle in the steady state.
    key: "vfxEmitters", query: qVfxEmitter,
    stores: C.VfxEmitter as unknown as Record<string, ArrayLike<number>>,
    fields: ["template", "intensity"],
  },
];

export interface DiffResult {
  transforms: number[];
  /**
   * The subset of `transforms` whose only change since the last commit is the position (rotation and scale
   * equal their baselines, and the entity is not newly spawned). Empty when MMO_POSITION_ROWS=0.
   */
  positionOnly: Set<number>;
  velocities: number[];
  intents: number[];
  chunks: number[];
  healths: number[];
  staminas: number[];
  bodies: number[];
  assets: number[];
  locomotions: number[];
  appearances: number[];
  actions: number[];
  characterRefs: number[];
  animations: number[];
  vfxEmitters: number[];
}

type Baseline = Float32Array | Float64Array | Uint8Array | Uint16Array | Uint32Array | Int8Array | Int16Array | Int32Array;
type FieldDiff = (store: ArrayLike<number>, prev: Baseline, eids: ArrayLike<number>, tag: Uint32Array, seq: number) => void;

/** A baseline of `n` slots of the store's own typed-array class (Float64Array for anything else). */
function newBaseline(store: ArrayLike<number>, n: number): Baseline {
  if (store instanceof Float32Array) return new Float32Array(n);
  if (store instanceof Uint8Array) return new Uint8Array(n);
  if (store instanceof Uint16Array) return new Uint16Array(n);
  if (store instanceof Uint32Array) return new Uint32Array(n);
  if (store instanceof Int8Array) return new Int8Array(n);
  if (store instanceof Int16Array) return new Int16Array(n);
  if (store instanceof Int32Array) return new Int32Array(n);
  return new Float64Array(n);
}

// One compare loop per array type, written out on purpose: a single generic loop sees every type
// at one site and V8 cannot specialise it (PF11: it was most of DeltaTracker.diff).
const diffF32: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Float32Array, b = p as Float32Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffF64: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Float64Array, b = p as Float64Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffU8: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Uint8Array, b = p as Uint8Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffU16: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Uint16Array, b = p as Uint16Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffU32: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Uint32Array, b = p as Uint32Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffI8: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Int8Array, b = p as Int8Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffI16: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Int16Array, b = p as Int16Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
const diffI32: FieldDiff = (s, p, eids, tag, seq) => {
  const a = s as Int32Array, b = p as Int32Array;
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (a[e] !== b[e]) tag[e] = seq; }
};
/** Any other store (a plain array), against a Float64Array baseline. */
const diffAny: FieldDiff = (s, p, eids, tag, seq) => {
  for (let i = 0; i < eids.length; i++) { const e = eids[i]; if (s[e] !== p[e]) tag[e] = seq; }
};

function fieldDiffFor(store: ArrayLike<number>): FieldDiff {
  if (store instanceof Float32Array) return diffF32;
  if (store instanceof Uint8Array) return diffU8;
  if (store instanceof Uint16Array) return diffU16;
  if (store instanceof Uint32Array) return diffU32;
  if (store instanceof Int8Array) return diffI8;
  if (store instanceof Int16Array) return diffI16;
  if (store instanceof Int32Array) return diffI32;
  if (store instanceof Float64Array) return diffF64;
  return diffAny;
}

/**
 * Changed-only diff against the last commit(). Keeps one Float64 copy
 * per tracked field, sized to maxSlotSeen+1 (not the full bitECS
 * allocation). commit() must run once after the initial snapshot to
 * establish the baseline — before that, everything reads as changed.
 *
 * Hot path (every tick, every entity): baselines live in plain arrays
 * indexed [component][field] and are resolved ONCE per component per
 * tick, so the inner loop is a direct typed-array compare. (Building a
 * "key.field" string and hashing it per entity per field cost ~27 ms/tick
 * at 10k entities — the whole tick budget.)
 */
export class DeltaTracker {
  /** MMO_POSITION_ROWS=0 turns position-only classification off (every changed transform is a full row). */
  private readonly positionRows = process.env.MMO_POSITION_ROWS !== "0";
  /**
   * Baselines, each the same typed-array class as its store (PF11): commit() is then a plain memory
   * copy, and diff() compares two arrays of one type. (They were all Float64Array: every commit
   * converted each value, and the compare loop saw every array type at one site, too slow for V8
   * to specialise.) Values compare exactly as before: f32 and integer values are exact either way.
   */
  private readonly prev: Baseline[][] = TRACKED.map((t) =>
    t.fields.map((f) => newBaseline(t.stores[f], 0)),
  );
  private readonly fieldStores: ArrayLike<number>[][] = TRACKED.map((t) =>
    t.fields.map((f) => t.stores[f]),
  );
  /** Per field, the compare loop for its array type (see FIELD_DIFF). */
  private readonly fieldDiff: FieldDiff[][] = TRACKED.map((t) =>
    t.fields.map((f) => fieldDiffFor(t.stores[f])),
  );
  /** Entities a field compare found changed this component: tagged with changeSeq. */
  private changeTag = new Uint32Array(0);
  private changeSeq = 0;
  private posOnlyTag = new Uint32Array(0);
  private posOnlySeq = 0;
  private posOnlyCount = 0;

  /** True when the most recent diff() recorded at least one position-only entity. */
  hasPositionOnly(): boolean {
    return this.posOnlyCount > 0;
  }

  /** Fast O(1) slot check for whether `eid` was classified position-only in the most recent diff(). */
  isPositionOnly(eid: number): boolean {
    return this.posOnlyTag[eid] === this.posOnlySeq;
  }

  /** This component's baselines, grown (never shrunk) to cover `bound` slots. */
  private baselines(ti: number, bound: number): Baseline[] {
    const row = this.prev[ti];
    const stores = this.fieldStores[ti];
    for (let fi = 0; fi < row.length; fi++) {
      if (row[fi].length < bound) {
        const grown = newBaseline(stores[fi], bound);
        grown.set(row[fi] as unknown as ArrayLike<number>);
        row[fi] = grown;
      }
    }
    return row;
  }

  /**
   * Slot eids whose tracked fields changed since the last commit.
   * Slots in spawnedSlots are always included (fresh baseline).
   */
  diff(sim: SimWorld, spawnedSlots: Set<number>): DiffResult {
    const bound = sim.maxSlotSeen + 1;
    if (this.posOnlyTag.length < bound) {
      this.posOnlyTag = new Uint32Array(Math.max(bound * 2, 1024));
    }
    let seq = (this.posOnlySeq + 1) >>> 0;
    if (seq === 0) {
      seq = 1;
      this.posOnlyTag.fill(0);
    }
    this.posOnlySeq = seq;
    const posOnlyTag = this.posOnlyTag;
    this.posOnlyCount = 0;
    const posOnlyList: number[] = [];
    let lazyPosOnlySet: Set<number> | null = null;
    const out: DiffResult = {
      transforms: [],
      get positionOnly(): Set<number> {
        return (lazyPosOnlySet ??= new Set(posOnlyList));
      },
      velocities: [], intents: [], chunks: [], healths: [],
      staminas: [],
      bodies: [], assets: [], locomotions: [], appearances: [], actions: [], characterRefs: [], animations: [], vfxEmitters: [],
    };
    const hasSpawned = spawnedSlots.size !== 0;
    for (let ti = 0; ti < TRACKED.length; ti++) {
      const t = TRACKED[ti];
      const changed = out[t.key];
      const eids = t.query(sim.ecs);
      if (eids.length === 0) continue;
      const prevs = this.baselines(ti, bound);
      const stores = this.fieldStores[ti];
      const nf = stores.length;
      if (t.key === "transforms" && this.positionRows) {
        const s0 = stores[0], s1 = stores[1], s2 = stores[2];
        const p0 = prevs[0], p1 = prevs[1], p2 = prevs[2];
        for (let i = 0; i < eids.length; i++) {
          const eid = eids[i];
          if (hasSpawned && spawnedSlots.has(eid)) {
            changed.push(eid);
            continue;
          }
          let other = false;
          for (let fi = 3; fi < nf; fi++) {
            if (stores[fi][eid] !== prevs[fi][eid]) {
              other = true;
              break;
            }
          }
          if (other) {
            changed.push(eid);
          } else if (s0[eid] !== p0[eid] || s1[eid] !== p1[eid] || s2[eid] !== p2[eid]) {
            changed.push(eid);
            posOnlyTag[eid] = seq;
            posOnlyList.push(eid);
            this.posOnlyCount++;
          }
        }
        continue;
      }
      if (t.key === "healths") {
        // Display precision (PF11): the client shows Math.round(current) and treats <= 0 as dead,
        // so a row goes out when either of those moves or the maximum changes, not for every
        // fraction of a point a healing body part adds in a tick. The baseline still follows
        // every tick (commit), so each whole-point crossing is caught on the tick it happens.
        const cur = stores[0], max = stores[1], pc = prevs[0], pm = prevs[1];
        for (let i = 0; i < eids.length; i++) {
          const eid = eids[i];
          if (hasSpawned && spawnedSlots.has(eid)) {
            changed.push(eid);
            continue;
          }
          const a = cur[eid], b = pc[eid];
          if (max[eid] !== pm[eid] || (a !== b && (Math.round(a) !== Math.round(b) || (a <= 0) !== (b <= 0) || Number.isNaN(a) !== Number.isNaN(b)))) {
            changed.push(eid);
          }
        }
        continue;
      }
      // Field by field, each with the loop for its array type, tagging what changed; then collect
      // in query order. One site per array type keeps V8's element access specialised.
      if (this.changeTag.length < bound) this.changeTag = new Uint32Array(Math.max(bound * 2, 1024));
      let cs = (this.changeSeq + 1) >>> 0;
      if (cs === 0) {
        cs = 1;
        this.changeTag.fill(0);
      }
      this.changeSeq = cs;
      const tag = this.changeTag;
      const diffs = this.fieldDiff[ti];
      for (let fi = 0; fi < nf; fi++) diffs[fi](stores[fi], prevs[fi], eids, tag, cs);
      for (let i = 0; i < eids.length; i++) {
        const eid = eids[i];
        if (tag[eid] === cs || (hasSpawned && spawnedSlots.has(eid))) changed.push(eid);
      }
    }
    return out;
  }

  /** commit() calls so far (SectorIndex checks it saw every committed tick's diff). */
  get commits(): number {
    return this.commitCount;
  }
  private commitCount = 0;

  /** Copy current field values into the baseline. */
  commit(sim: SimWorld): void {
    this.commitCount++;
    const bound = sim.maxSlotSeen + 1;
    for (let ti = 0; ti < TRACKED.length; ti++) {
      const prevs = this.baselines(ti, bound);
      const stores = this.fieldStores[ti];
      for (let fi = 0; fi < stores.length; fi++) {
        const store = stores[fi];
        const prev = prevs[fi];
        const n = Math.min(bound, store.length);
        if (ArrayBuffer.isView(store)) {
          // Same typed-array class as the baseline: a native memory copy.
          prev.set((store as unknown as Float64Array).subarray(0, n));
        } else {
          for (let i = 0; i < n; i++) prev[i] = store[i];
        }
      }
    }
  }
}

/**
 * Collect a changed-only delta: component rows for entities whose
 * fields differ from the tracker's baseline (plus spawned entities in
 * full), and the tick's spawned/despawned wire-id lists.
 */
export function collectDeltaState(
  sim: SimWorld,
  tick: number,
  baseTick: number,
  tracker: DeltaTracker,
): CollectedState {
  const spawnedSlots = spawnedSlotsOf(sim);
  const d = tracker.diff(sim, spawnedSlots);
  return {
    tick,
    baseTick,
    transforms: d.transforms.map((e) => readTransform(sim, e)),
    velocities: d.velocities.map((e) => readVelocity(sim, e)),
    intents: d.intents.map((e) => readIntent(sim, e)),
    chunks: d.chunks.map((e) => readChunk(sim, e)),
    healths: d.healths.map((e) => readHealth(sim, e)),
    bodies: d.bodies.map((e) => readBodyConfig(sim, e)),
    assets: d.assets.map((e) => readAssetRef(sim, e)),
    locomotions: d.locomotions.map((e) => readLocomotion(sim, e)),
    appearances: d.appearances.map((e) => readAppearance(sim, e)),
    actions: d.actions.map((e) => readAction(sim, e)),
    staminas: d.staminas.map((e) => readStamina(sim, e)),
    characterRefs: d.characterRefs.map((e) => readCharacterRef(sim, e)),
    animations: d.animations.map((e) => readAnimation(sim, e)),
    vfxEmitters: d.vfxEmitters.map((e) => readVfxEmitter(sim, e)),
    spawned: [...sim.spawnedWireIds()],
    despawned: [...sim.despawnedWireIds()],
  };
}

// -------------------------------------------------------------- encode
//
// Snapshot/Delta encoding lives in @mmo-engine/protocol's codec: encoding
// maps plain CollectedState rows to wire tables with no sim dependency,
// so the server (which collects) and test tooling (which builds fixtures)
// share one implementation (DRY). Re-exported here so existing
// engine-core imports keep working.
export {
  decodeDelta,
  decodeFastDelta,
  decodeSnapshot,
  encodeDelta,
  encodeDeltaSoA,
  encodeFastDelta,
  encodeFastDeltaFromSoA,
  encodeSnapshot,
  encodeSnapshotSoA,
  tryDecodeFastDelta,
  FAST_PATH_HEADER_BYTES,
  FAST_PATH_MAGIC,
  FAST_PATH_RECORD_BYTES,
  FAST_PATH_VERSION,
  FastPathError,
} from "@mmo-engine/protocol";
export type {
  CollectedStateSoA,
  FastPathDecodeResult,
  FastPathEntry,
  FastPathTransformColumns,
  FastPathVelocityColumns,
  TransformSoA,
  VelocitySoA,
  IntentSoA,
  ChunkSoA,
  HealthSoA,
  StaminaSoA,
  CharacterRefSoA,
  BodySoA,
  AssetSoA,
  LocomotionSoA,
  AppearanceSoA,
  ActionSoA,
  AnimationSoA,
  VfxEmitterSoA,
} from "@mmo-engine/protocol";

// ------------------------------------------- SoA encode from the sim
//
// Phase 3 (SAB wire encoding): Snapshot/Delta bytes built directly
// from the SAB-backed component stores, with NO intermediate
// CollectedState row-object copy. The per-block `eids` arrays come
// from the same bitECS queries (full state) or the same DeltaTracker
// diff (deltas) the row path uses, and the field stores are the live
// component arrays — the FlatBuffers encoder reads `store[eid]`
// in place. Output is byte-identical to the collect + row-encode
// path for the same world state (snapshot-soa.test.ts).
//
// The row path (collect* + encode*) stays for persistence, chunk
// streaming, and tooling that needs CollectedState rows. The gateway
// hot path (per-tick deltas, welcome snapshots) uses these SoA
// entry points.

const EMPTY_SPAWNED_SLOTS = new Set<number>();

/** Slots spawned this tick, for the tracker's spawned fast path. */
export function spawnedSlotsOf(sim: SimWorld): Set<number> {
  const wids = sim.spawnedWireIds();
  if (wids.length === 0) return EMPTY_SPAWNED_SLOTS;
  const out = new Set<number>();
  for (let i = 0; i < wids.length; i++) {
    out.add(Number(wids[i] & 0xffffffffn));
  }
  return out;
}

export interface SoAEidLists {
  transforms: ArrayLike<number>;
  /** Position-only rows (Delta only): entities in the position stores whose rotation and scale the receiver keeps. */
  positions?: ArrayLike<number>;
  velocities: ArrayLike<number>;
  intents: ArrayLike<number>;
  chunks: ArrayLike<number>;
  healths: ArrayLike<number>;
  staminas: ArrayLike<number>;
  characterRefs: ArrayLike<number>;
  bodies: ArrayLike<number>;
  assets: ArrayLike<number>;
  locomotions: ArrayLike<number>;
  appearances: ArrayLike<number>;
  actions: ArrayLike<number>;
  animations: ArrayLike<number>;
  vfxEmitters: ArrayLike<number>;
}

/** Heights resolver for chunk rows, mirroring attachChunkHeights. */
function heightsOfFor(
  sim: SimWorld,
  chunkSource: ChunkDataSource | null,
): ((eid: number) => Float32Array | null) | undefined {
  if (chunkSource === null) return undefined;
  return (eid: number) => {
    const K = C.Chunk;
    const chunkId = joinU64(K.chunkIdHi[eid], K.chunkIdLo[eid]);
    const seed = joinU64(K.seedHi[eid], K.seedLo[eid]);
    const { cx, cz } = chunkCoordsFor(chunkId);
    const out = new Float32Array(chunkSource.chunkSamples);
    chunkSource.generateChunk(seed, cx, cz, K.lod[eid], out);
    return out;
  };
}

/**
 * Assemble the columnar view for one encode: live SAB-backed stores
 * + the caller's eid lists. No component data is copied — the view
 * only references the stores and the eid arrays. Field lists are
 * explicit (no component spread): bitECS component objects carry
 * symbol-keyed metadata, and the wire field set is the contract.
 */
function soaState(
  sim: SimWorld,
  tick: number,
  baseTick: number,
  eids: SoAEidLists,
  chunkSource: ChunkDataSource | null,
  ids?: { spawned: Iterable<bigint>; despawned: Iterable<bigint> },
): CollectedStateSoA {
  const wireIdOf = (eid: number): bigint => sim.wireId(eid);
  const heightsOf = heightsOfFor(sim, chunkSource);
  const T = C.Transform;
  const V = C.Velocity;
  const I = C.PlayerIntent;
  const K = C.Chunk;
  const H = C.Health;
  const S = C.Stamina;
  const R = C.CharacterRef;
  const B = C.BodyConfig;
  const A = C.AssetRef;
  const L = C.Locomotion;
  const AC = C.Action;
  const AN = C.Animation;
  const VE = C.VfxEmitter;
  return {
    tick,
    baseTick,
    transforms: {
      eids: eids.transforms, wireIdOf,
      px: T.px, py: T.py, pz: T.pz,
      qx: T.qx, qy: T.qy, qz: T.qz, qw: T.qw,
      sx: T.sx, sy: T.sy, sz: T.sz,
    },
    ...(eids.positions && eids.positions.length > 0
      ? { positions: { eids: eids.positions, wireIdOf, px: T.px, py: T.py, pz: T.pz } }
      : {}),
    velocities: {
      eids: eids.velocities, wireIdOf,
      lx: V.lx, ly: V.ly, lz: V.lz, ax: V.ax, ay: V.ay, az: V.az,
    },
    intents: {
      eids: eids.intents, wireIdOf,
      mx: I.mx, my: I.my, mz: I.mz,
      lookYaw: I.lookYaw, lookPitch: I.lookPitch,
      jump: I.jump, buttons: I.buttons,
    },
    chunks: {
      eids: eids.chunks, wireIdOf,
      chunkIdHi: K.chunkIdHi, chunkIdLo: K.chunkIdLo,
      seedHi: K.seedHi, seedLo: K.seedLo, lod: K.lod,
      ...(heightsOf !== undefined ? { heightsOf } : {}),
    },
    healths: { eids: eids.healths, wireIdOf, current: H.current, max: H.max },
    staminas: { eids: eids.staminas, wireIdOf, current: S.current, max: S.max },
    characterRefs: { eids: eids.characterRefs, wireIdOf, idHi: R.idHi, idLo: R.idLo },
    bodies: {
      eids: eids.bodies, wireIdOf,
      shapeKind: B.shapeKind,
      halfX: B.halfX, halfY: B.halfY, halfZ: B.halfZ,
      radius: B.radius, mass: B.mass, motionType: B.motionType,
      layer: B.layer, friction: B.friction, restitution: B.restitution,
    },
    assets: { eids: eids.assets, wireIdOf, assetHash: A.assetHash, variant: A.variant },
    locomotions: {
      eids: eids.locomotions, wireIdOf,
      mode: L.mode, abilities: L.abilities, breath: L.breath,
    },
    appearances: {
      eids: eids.appearances, wireIdOf,
      lookOf: (eid: number) => sim.lookJson(C.Appearance.look[eid]),
    },
    actions: {
      eids: eids.actions, wireIdOf,
      move: AC.move, started: AC.started, seq: AC.seq, yaw: AC.yaw,
    },
    animations: {
      eids: eids.animations, wireIdOf,
      clipId: AN.clipId, startTick: AN.startTick, rate: AN.rate, layerMask: AN.layerMask,
    },
    vfxEmitters: {
      eids: eids.vfxEmitters, wireIdOf,
      template: VE.template, intensity: VE.intensity,
    },
    spawned: ids ? [...ids.spawned] : sim.spawnedWireIds(),
    despawned: ids ? [...ids.despawned] : sim.despawnedWireIds(),
  };
}

/**
 * Encode a full Snapshot directly from the sim's SAB-backed stores.
 * Byte-identical to `encodeSnapshot(collectFullState(sim, tick))`.
 *
 * `opts.builder` reuses a FlatBuffers builder (same contract as
 * `encodeSnapshot`); `opts.chunkSource` attaches authoritative chunk
 * heights on the network path (same role as `attachChunkHeights`
 * on the row path). Never pass a chunk source on the persistence path.
 */
export function encodeSnapshotFromSim(
  sim: SimWorld,
  tick: number,
  opts?: {
    builder?: Parameters<typeof encodeSnapshotSoA>[1];
    chunkSource?: ChunkDataSource | null;
  },
): Uint8Array {
  const eids: SoAEidLists = {
    transforms: qTransform(sim.ecs),
    velocities: qVelocity(sim.ecs),
    intents: qIntent(sim.ecs),
    chunks: qChunk(sim.ecs),
    healths: qHealth(sim.ecs),
    staminas: qStamina(sim.ecs),
    characterRefs: qCharacterRef(sim.ecs),
    bodies: qBody(sim.ecs),
    assets: qAssets(sim.ecs),
    locomotions: qLocomotion(sim.ecs),
    appearances: qAppearance(sim.ecs),
    actions: qAction(sim.ecs),
    animations: qAnimation(sim.ecs),
    vfxEmitters: qVfxEmitter(sim.ecs),
  };
  return encodeSnapshotSoA(
    soaState(sim, tick, 0, eids, opts?.chunkSource ?? null),
    opts?.builder,
  );
}

/**
 * Encode a changed-only Delta directly from the sim's SAB-backed
 * stores. Byte-identical to
 * `encodeDelta(collectDeltaState(sim, tick, baseTick, tracker))`.
 * Read-only w.r.t. the tracker: the caller still owns `commit()`,
 * exactly as on the row path (gateway: encode -> commit -> endTick).
 */
export function encodeDeltaFromSim(
  sim: SimWorld,
  tick: number,
  baseTick: number,
  tracker: DeltaTracker,
  chunkSource?: ChunkDataSource | null,
): Uint8Array {
  const d = tracker.diff(sim, spawnedSlotsOf(sim));
  return encodeDeltaSoA(
    soaState(sim, tick, baseTick, d, chunkSource ?? null),
  );
}

/**
 * Phase 5, Part B: encode the tick's position + linear-velocity changes
 * as a fast-path v1 payload, directly from the SAB-backed stores.
 * Same diff as encodeDeltaFromSim (the tracker's changed-transform /
 * changed-velocity slot lists), intersected to entities with both.
 *
 * Returns null when the fast path doesn't apply (no entity changed
 * both position and linear velocity): the caller sends the FlatBuffers
 * Delta. Read-only w.r.t. the tracker, like encodeDeltaFromSim — the
 * caller still owns commit(). Not wired into the live broadcast yet:
 * the mirror has no fast-path decoder, so the gateway still sends
 * FlatBuffers Deltas; this is the encoder the broadcast will call
 * once the client can decode it.
 */
export function encodeFastDeltaFromSim(
  sim: SimWorld,
  tick: number,
  tracker: DeltaTracker,
): Uint8Array | null {
  const d = tracker.diff(sim, spawnedSlotsOf(sim));
  const wireIdOf = (eid: number): bigint => sim.wireId(eid);
  return encodeFastDeltaFromSoA(
    tick,
    {
      eids: d.transforms,
      wireIdOf,
      px: C.Transform.px,
      py: C.Transform.py,
      pz: C.Transform.pz,
    },
    {
      eids: d.velocities,
      wireIdOf,
      lx: C.Velocity.lx,
      ly: C.Velocity.ly,
      lz: C.Velocity.lz,
    },
  );
}

const EMPTY_POSITIONS_EIDS: readonly number[] = Object.freeze([]);
const EMPTY_WIRE_IDS: readonly bigint[] = Object.freeze([]);

interface ReusableSoAContext {
  state: CollectedStateSoA & {
    positions: NonNullable<CollectedStateSoA["positions"]>;
    vfxEmitters: NonNullable<CollectedStateSoA["vfxEmitters"]>;
  };
  lastChunkSource: ChunkDataSource | null;
}

const reusableSoAByWorld = new WeakMap<SimWorld, ReusableSoAContext>();

function getReusableSoA(sim: SimWorld): ReusableSoAContext {
  let ctx = reusableSoAByWorld.get(sim);
  if (!ctx) {
    const wireIdOf = (eid: number): bigint => sim.wireId(eid);
    const lookOf = (eid: number): string => sim.lookJson(C.Appearance.look[eid]);
    const T = C.Transform;
    const V = C.Velocity;
    const I = C.PlayerIntent;
    const K = C.Chunk;
    const H = C.Health;
    const S = C.Stamina;
    const R = C.CharacterRef;
    const B = C.BodyConfig;
    const A = C.AssetRef;
    const L = C.Locomotion;
    const AC = C.Action;
    const AN = C.Animation;
    const VE = C.VfxEmitter;
    ctx = {
      lastChunkSource: null,
      state: {
        tick: 0,
        baseTick: 0,
        transforms: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          px: T.px, py: T.py, pz: T.pz,
          qx: T.qx, qy: T.qy, qz: T.qz, qw: T.qw,
          sx: T.sx, sy: T.sy, sz: T.sz,
        },
        positions: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          px: T.px, py: T.py, pz: T.pz,
        },
        velocities: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          lx: V.lx, ly: V.ly, lz: V.lz, ax: V.ax, ay: V.ay, az: V.az,
        },
        intents: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          mx: I.mx, my: I.my, mz: I.my,
          lookYaw: I.lookYaw, lookPitch: I.lookPitch,
          jump: I.jump, buttons: I.buttons,
        },
        chunks: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          chunkIdHi: K.chunkIdHi, chunkIdLo: K.chunkIdLo,
          seedHi: K.seedHi, seedLo: K.seedLo, lod: K.lod,
        },
        healths: { eids: EMPTY_POSITIONS_EIDS, wireIdOf, current: H.current, max: H.max },
        staminas: { eids: EMPTY_POSITIONS_EIDS, wireIdOf, current: S.current, max: S.max },
        characterRefs: { eids: EMPTY_POSITIONS_EIDS, wireIdOf, idHi: R.idHi, idLo: R.idLo },
        bodies: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          shapeKind: B.shapeKind,
          halfX: B.halfX, halfY: B.halfY, halfZ: B.halfZ,
          radius: B.radius, mass: B.mass, motionType: B.motionType,
          layer: B.layer, friction: B.friction, restitution: B.restitution,
        },
        assets: { eids: EMPTY_POSITIONS_EIDS, wireIdOf, assetHash: A.assetHash, variant: A.variant },
        locomotions: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          mode: L.mode, abilities: L.abilities, breath: L.breath,
        },
        appearances: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          lookOf,
        },
        actions: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          move: AC.move, started: AC.started, seq: AC.seq, yaw: AC.yaw,
        },
        animations: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          clipId: AN.clipId, startTick: AN.startTick, rate: AN.rate, layerMask: AN.layerMask,
        },
        vfxEmitters: {
          eids: EMPTY_POSITIONS_EIDS, wireIdOf,
          template: VE.template, intensity: VE.intensity,
        },
        spawned: EMPTY_WIRE_IDS,
        despawned: EMPTY_WIRE_IDS,
      },
    };
    ctx.state.intents.mz = I.mz;
    reusableSoAByWorld.set(sim, ctx);
  }
  return ctx;
}

/**
 * Interest management (IM3): a Delta payload for the caller's own eid
 * lists and spawn/despawn ids (one sector's share of the tick, or a
 * sector's full state). Same encoder as encodeDeltaFromSim.
 */
export function encodeEidsFromSim(
  sim: SimWorld,
  tick: number,
  baseTick: number,
  eids: SoAEidLists,
  ids: { spawned: Iterable<bigint>; despawned: Iterable<bigint> },
  chunkSource?: ChunkDataSource | null,
): Uint8Array {
  const ctx = getReusableSoA(sim);
  const cs = chunkSource ?? null;
  if (ctx.lastChunkSource !== cs) {
    ctx.lastChunkSource = cs;
    ctx.state.chunks.heightsOf = heightsOfFor(sim, cs);
  }
  const s = ctx.state;
  s.tick = tick;
  s.baseTick = baseTick;
  s.transforms.eids = eids.transforms;
  s.positions.eids = eids.positions ?? EMPTY_POSITIONS_EIDS;
  s.velocities.eids = eids.velocities;
  s.intents.eids = eids.intents;
  s.chunks.eids = eids.chunks;
  s.healths.eids = eids.healths;
  s.staminas.eids = eids.staminas;
  s.characterRefs.eids = eids.characterRefs;
  s.bodies.eids = eids.bodies;
  s.assets.eids = eids.assets;
  s.locomotions.eids = eids.locomotions;
  s.appearances.eids = eids.appearances;
  s.actions.eids = eids.actions;
  s.animations.eids = eids.animations;
  if (s.vfxEmitters) s.vfxEmitters.eids = eids.vfxEmitters;
  s.spawned = Array.isArray(ids.spawned) ? ids.spawned : [...ids.spawned];
  s.despawned = Array.isArray(ids.despawned) ? ids.despawned : [...ids.despawned];
  return encodeDeltaSoA(s, sharedBuilder, true);
}

const sharedBuilder = new flatbuffers.Builder(4096);

/** Every tracked component's eids now (the full-state lists). */
export function fullEidLists(sim: SimWorld): SoAEidLists {
  return {
    transforms: qTransform(sim.ecs),
    velocities: qVelocity(sim.ecs),
    intents: qIntent(sim.ecs),
    chunks: qChunk(sim.ecs),
    healths: qHealth(sim.ecs),
    staminas: qStamina(sim.ecs),
    characterRefs: qCharacterRef(sim.ecs),
    bodies: qBody(sim.ecs),
    assets: qAssets(sim.ecs),
    locomotions: qLocomotion(sim.ecs),
    appearances: qAppearance(sim.ecs),
    actions: qAction(sim.ecs),
    animations: qAnimation(sim.ecs),
    vfxEmitters: qVfxEmitter(sim.ecs),
  };
}
