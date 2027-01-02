/**
 * Simulation systems (slice 1.2, Phase 2 physics).
 *
 * SOLID: every system sits behind the narrow SimSystem interface —
 * name + step(world, dt). A future C++ addon (slice 1.6+) replaces a
 * system by implementing the same interface against the same component
 * stores (via shared buffers), without touching the tick loop or the
 * world. Systems never talk to each other directly; they communicate
 * through component data and the world's intent queue (EDA).
 *
 * DOD: queries are created once per system (not per tick); step() only
 * walks flat SoA arrays. No per-entity allocation on the hot path.
 *
 * Systems:
 * - IntentSystem: kinematic character control — PlayerIntent wish-move
 *   becomes Velocity. Any entity carrying PlayerIntent is player-driven;
 *   N such entities are handled identically (multiplayer by
 *   construction, no single-player assumption).
 * - IntegrateSystem: semi-implicit Euler — position += velocity * dt for
 *   Transform+Velocity entities without a simulated body: no BodyConfig,
 *   or a kinematic one (the game moves it; physics follows). Dynamic
 *   bodies are owned by PhysicsSystem instead (never double-stepped).
 * - ColliderSystem: every entity with a Transform gets a collider, so
 *   everything in the world is a physics body, keyed by its wire id.
 * - PhysicsSystem (Phase 2): drives the Jolt native addon behind the
 *   narrow PhysicsBackend interface. JS owns Transform, Velocity and
 *   BodyConfig; the native world owns the PhysicsSystem, the
 *   entity->BodyID map and the simulated state. Per tick:
 *     syncBodies (kinematic targets + teleports) -> step -> copyResults
 *   all in bulk SoA calls — no per-entity N-API on the hot path.
 *   The backend is injected (swappable): production passes the Jolt
 *   addon adapter (createJoltBackend), tests pass a mock.
 */

import type { CharacterBackend } from "./character-bridge.js";
import { tileHeightAt } from "@mmo-engine/protocol";
import { createRequire } from "node:module";
import { addComponent, defineQuery, hasComponent, Not } from "bitecs";
import { stdioWarn } from "./logging/index.js";
import { Ability, IntentButton, LocomotionMode } from "@mmo-engine/protocol";
import {
  AssetRef,
  BodyConfig,
  God,
  Health,
  Injury,
  Locomotion,
  MotionType,
  NO_JUMP,
  Noclip,
  PlayerIntent,
  ShapeKind,
  Transform,
  Velocity,
} from "./components.js";
import type { SimWorld } from "./world.js";
import type { SystemAccess } from "./system-access.js";
import { DEFAULT_MOVEMENT, type MovementRules } from "./movement.js";
import type { ChunkDataSource } from "./procgen/chunk-source.js";

export interface SimSystem {
  readonly name: string;
  /** Optional declarative component/field access contract for static dataflow verification. */
  readonly access?: SystemAccess;
  /** Advance one fixed step. dtSeconds is the fixed step (STEP_MS/1000). */
  step(sim: SimWorld, dtSeconds: number): void;
}

// The speeds, jump, gravity, breath and flight ceiling below are the engine
// defaults; a world moves by its rules (`sim.movement`, content/rules/movement.json).

/** Player movement speed in world units per second (walking), by default. */
export const PLAYER_SPEED = DEFAULT_MOVEMENT.walkSpeed;
/** Horizontal speed swimming and flying, world units per second. */
export const SWIM_SPEED = DEFAULT_MOVEMENT.swimSpeed;
export const FLY_SPEED = DEFAULT_MOVEMENT.flySpeed;
/** Rising / diving speed in water and climbing / descending in flight. */
export const SWIM_VERTICAL_SPEED = DEFAULT_MOVEMENT.swimVerticalSpeed;
export const FLY_VERTICAL_SPEED = DEFAULT_MOVEMENT.flyVerticalSpeed;

/**
 * The entity's movement speed as a factor on every speed it moves itself
 * at: its stat bound to the `moveSpeed` drive (haste, slows, a limp), or
 * 1 when the rules bind none or it has no stats. Never negative.
 */
export function moveSpeedFactor(sim: SimWorld, e: number): number {
  const injury = hasComponent(sim.ecs, Injury, e) ? Injury.move[e] : 1;
  return Math.max(0, (sim.stats.drive(e, "moveSpeed") ?? 1) * injury);
}

/** Horizontal speed for an entity's locomotion mode (walking without one). */
export function modeSpeed(sim: SimWorld, e: number): number {
  const m = sim.movement;
  if (!hasComponent(sim.ecs, Locomotion, e)) return m.walkSpeed;
  const mode = Locomotion.mode[e];
  return mode === LocomotionMode.Swim ? m.swimSpeed : mode === LocomotionMode.Fly ? m.flySpeed : m.walkSpeed;
}

export class IntentSystem implements SimSystem {
  readonly name = "intent";
  readonly access: SystemAccess = {
    system: "intent",
    reads: [
      { component: "PlayerIntent", fields: ["mx", "mz"] },
      { component: "Locomotion", fields: ["mode"] },
      { component: "Injury", fields: ["move"] },
    ],
    writes: [{ component: "Velocity", fields: ["lx", "lz"] }],
  };
  private readonly query = defineQuery([PlayerIntent, Velocity]);

  step(sim: SimWorld, _dtSeconds: number): void {
    const eids = this.query(sim.ecs);
    for (let i = 0; i < eids.length; i++) {
      const e = eids[i] as number;
      // Horizontal axes only — the Y axis belongs to CharacterSystem
      // (gravity/jump/grounding, swimming, flight). Writing ly here would
      // wipe jump velocity every tick.
      const speed = modeSpeed(sim, e) * moveSpeedFactor(sim, e);
      Velocity.lx[e] = PlayerIntent.mx[e] * speed;
      Velocity.lz[e] = PlayerIntent.mz[e] * speed;
    }
  }
}

/** Initial upward velocity on jump, world units/second. */
export const JUMP_SPEED = DEFAULT_MOVEMENT.jumpSpeed;
/** Downward acceleration while airborne, world units/second^2. */
export const GRAVITY = DEFAULT_MOVEMENT.gravity;
/** Distance under which an entity counts as grounded (step tolerance). */
const GROUND_SNAP = 0.08;
/** Water at least this deep (surface − ground) lifts you off your feet: swimming. */
export const SWIM_DEPTH = 1.3;
/** Afloat, the feet hang this far below the surface (the head stays above it). */
export const FLOAT_DEPTH = 1.4;
/** Head height above the feet: under the surface, the breath is held. */
export const HEAD_HEIGHT = 1.7;
/** Air in full lungs, seconds; it comes back three times as fast. */
export const BREATH_SECONDS = DEFAULT_MOVEMENT.breathSeconds;
/** Health lost per second underwater with no air left. */
export const DROWN_DAMAGE_PER_SECOND = DEFAULT_MOVEMENT.drownDamagePerSecond;
/** Highest a flyer can climb above the ground, metres. */
export const MAX_FLIGHT_HEIGHT = DEFAULT_MOVEMENT.flightCeilingM;

/** Water surface height at world (x, z), or null where there is no water. */
export type WaterSurface = (x: number, z: number) => number | null;

/**
 * Heightfields CharacterSystem keeps resident (~1 KiB each): one for every chunk a player may stand
 * in (PF11: 64 missed every tick once players spread over more chunks than that).
 */
const CHARACTER_HEIGHT_CACHE_CHUNKS = 4096;

/**
 * Terrain surface height at chunk-local (lx, lz) — the one surface the
 * client renders, characters stand on, and physics collides with (see
 * @mmo-engine/protocol tileHeightAt). Outside the chunk: its edge.
 */
export function terrainHeightAt(
  heights: Float32Array,
  lx: number,
  lz: number,
  chunkSize: number,
): number {
  return tileHeightAt(heights, lx, lz, chunkSize);
}

export interface CharacterOptions {
  /** Authoritative heightfield source; absent -> flat ground at y=0. */
  chunkSource?: ChunkDataSource;
  /** World seed for heightfield sampling. */
  worldSeed?: bigint;
  /** Chunk edge length in world units. Default 16. */
  chunkSize?: number;
  /**
   * World edge, world units: players are held inside it (beyond it there
   * is no terrain to stand on). Default: unbounded.
   */
  bounds?: { minX: number; minZ: number; maxX: number; maxZ: number };
  /** Where the water is (sea and lakes); absent -> no water, no swimming. */
  water?: WaterSurface;
  /** A walker landed at `speed` m/s (downward): fall damage (M2, BodySystem.applyFall). */
  onLand?: (e: number, speed: number) => void;
}

/**
 * CharacterSystem: server-authoritative kinematic character control —
 * walking (gravity, jumping, terrain grounding), swimming, and flight for
 * player entities.
 *
 * Entities with a Locomotion component move in its mode:
 *  - Ground: as below. Walking into water deeper than SWIM_DEPTH (or
 *    falling into it) starts swimming, for anyone who can swim.
 *  - Swim: afloat with the head above water, bobbing to the float line;
 *    the intent's vertical axis (my) swims up (> 0) or dives (< 0), never
 *    through the bottom or above the float line. Shallow water puts the
 *    feet back on the ground. Underwater the breath runs down; with none
 *    left the swimmer is pushed up and loses health until they surface.
 *  - Fly: for entities with Ability.Fly. The ToggleFlight button (on
 *    press) takes off and lands; my climbs and descends, no gravity, up
 *    to MAX_FLIGHT_HEIGHT above the ground. Descending onto the ground
 *    lands; descending into deep water starts swimming.
 * Entities without Locomotion just walk.
 *
 * Runs AFTER IntegrateSystem (it corrects the integrated Y position in
 * the same tick, so a landing entity never renders a frame sunk into
 * the terrain — the snapshot is collected after all systems run). It
 * owns the Y axis exclusively: IntentSystem only writes the horizontal
 * velocity axes. Jump fires on the rising edge of the intent's jump
 * flag while grounded; airborne entities accelerate downward; grounded
 * entities are glued to the terrain height so walking up slopes and
 * over bumps never floats or sinks.
 *
 * Ground comes from the authoritative ChunkDataSource, interpolated on
 * the exact triangles the mirror client renders (see terrainHeightAt),
 * so a character's feet sit on the visible surface everywhere — not
 * just at sample points. Without a source the ground is y=0 — the
 * client must never apply its own jump physics; it only sends the jump
 * flag upstream in PlayerIntent.
 */
export class CharacterSystem implements SimSystem {
  readonly name = "character";
  readonly access: SystemAccess = {
    system: "character",
    reads: [
      { component: "PlayerIntent", fields: ["my", "jump", "buttons"] },
      { component: "Transform", fields: ["px", "py", "pz"] },
      { component: "Velocity", fields: ["ly"] },
      { component: "Locomotion", fields: ["mode", "abilities", "breath"] },
      { component: "Health", fields: ["current"] },
      { component: "Injury", fields: ["move", "flags"] },
      "Noclip",
      "God",
    ],
    writes: [
      { component: "Transform", fields: ["px", "py", "pz"] },
      { component: "Velocity", fields: ["ly"] },
      { component: "Locomotion", fields: ["mode", "breath"] },
      { component: "Health", fields: ["current"] },
    ],
  };
  private readonly query = defineQuery([PlayerIntent, Velocity, Transform]);
  private readonly source: ChunkDataSource | null;
  private readonly worldSeed: bigint;
  private readonly chunkSize: number;
  private readonly bounds: CharacterOptions["bounds"] | null;
  /**
   * Per-chunk heightfields, keyed by packed (cx, cz). Bounded LRU: players
   * spread across chunks each hit their own entry instead of thrashing a
   * single slot (which re-ran native noise per player per tick).
   */
  private readonly heightCache = new Map<number, Float32Array>();
  /** Eids with jump held last tick — jump fires on the rising edge. */
  private readonly jumpHeld = new Set<number>();
  /** Eids holding ToggleFlight last tick — flight toggles on the press. */
  private readonly flightHeld = new Set<number>();
  private readonly water: WaterSurface | null;
  private readonly onLand: ((e: number, speed: number) => void) | null;

  constructor(opts: CharacterOptions = {}) {
    this.source = opts.chunkSource ?? null;
    this.worldSeed = opts.worldSeed ?? 0n;
    this.chunkSize = opts.chunkSize ?? 16;
    this.bounds = opts.bounds ?? null;
    this.water = opts.water ?? null;
    this.onLand = opts.onLand ?? null;
  }

  /** Terrain height under world (x, z); y=0 without a source. */
  groundHeight(x: number, z: number): number {
    if (this.source === null) return 0;
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    // Exact for |cx|, |cz| < 2^25 (far beyond float32 position precision).
    const key = (cx + 0x2000000) * 0x4000000 + (cz + 0x2000000);
    let heights = this.heightCache.get(key);
    if (heights !== undefined) {
      this.heightCache.delete(key); // refresh recency
    } else {
      heights = new Float32Array(this.source.chunkSamples);
      this.source.generateChunk(this.worldSeed, cx, cz, 0, heights);
      if (this.heightCache.size >= CHARACTER_HEIGHT_CACHE_CHUNKS) {
        this.heightCache.delete(this.heightCache.keys().next().value as number);
      }
    }
    this.heightCache.set(key, heights);
    return terrainHeightAt(
      heights,
      x - cx * this.chunkSize,
      z - cz * this.chunkSize,
      this.chunkSize,
    );
  }

  step(sim: SimWorld, dtSeconds: number): void {
    const eids = this.query(sim.ecs);
    // Drop held-state for entities that left the query (despawn/slot reuse).
    if (this.jumpHeld.size + this.flightHeld.size > eids.length) {
      const live = new Set<number>(eids as unknown as number[]);
      for (const e of this.jumpHeld) if (!live.has(e)) this.jumpHeld.delete(e);
      for (const e of this.flightHeld) if (!live.has(e)) this.flightHeld.delete(e);
    }
    const b = this.bounds;
    for (let k = 0; k < eids.length; k++) {
      const e = eids[k] as number;
      if (b) {
        // Just inside the edge: the last chunk's far side belongs to no chunk.
        Transform.px[e] = Math.min(b.maxX - 0.01, Math.max(b.minX, Transform.px[e]));
        Transform.pz[e] = Math.min(b.maxZ - 0.01, Math.max(b.minZ, Transform.pz[e]));
      }
      const ground = this.groundHeight(Transform.px[e], Transform.pz[e]);
      const wantJump = PlayerIntent.jump[e] !== 0;
      // A useless leg (M2) can't jump.
      const lame = hasComponent(sim.ecs, Injury, e) && (Injury.flags[e] & NO_JUMP) !== 0;
      const jumpPressed = wantJump && !this.jumpHeld.has(e) && !lame;
      if (wantJump) this.jumpHeld.add(e);
      else this.jumpHeld.delete(e);

      if (!hasComponent(sim.ecs, Locomotion, e)) {
        this.walk(sim.movement, e, ground, jumpPressed, dtSeconds);
        continue;
      }
      const wantFlight = (PlayerIntent.buttons[e] & IntentButton.ToggleFlight) !== 0;
      const flightPressed = wantFlight && !this.flightHeld.has(e);
      if (wantFlight) this.flightHeld.add(e);
      else this.flightHeld.delete(e);
      this.move(sim, e, ground, jumpPressed, flightPressed, dtSeconds);
    }
  }

  /** Ground mode: jump on the press, fall when airborne, stick to the terrain. */
  private walk(m: Readonly<MovementRules>, e: number, ground: number, jumpPressed: boolean, dt: number): void {
    const grounded = Transform.py[e] <= ground + GROUND_SNAP;
    if (jumpPressed && grounded) {
      Velocity.ly[e] = m.jumpSpeed;
    } else if (!grounded) {
      Velocity.ly[e] -= m.gravity * dt;
    } else {
      // Grounded: kill downward velocity and glue to the terrain so
      // landing never hovers inside the snap tolerance and walking
      // stays planted on slopes.
      if (Velocity.ly[e] < 0) {
        if (this.onLand && Velocity.ly[e] < -1) this.onLand(e, -Velocity.ly[e]);
        Velocity.ly[e] = 0;
      }
      Transform.py[e] = ground;
    }
  }

  /** Locomotion: pick the mode, move in it, and keep the breath. */
  private move(sim: SimWorld, e: number, ground: number, jumpPressed: boolean, flightPressed: boolean, dt: number): void {
    const L = Locomotion;
    const m = sim.movement;
    const surface = this.water?.(Transform.px[e], Transform.pz[e]) ?? null;
    const depth = surface === null ? -Infinity : surface - ground;
    const canSwim = (L.abilities[e] & Ability.Swim) !== 0;
    const canFly = (L.abilities[e] & Ability.Fly) !== 0;
    const my = PlayerIntent.my[e];
    const py = Transform.py[e];
    const deepHere = canSwim && depth >= SWIM_DEPTH;

    // No-clip: free flight on the intent's vertical axis, no ground clamp,
    // no gravity, no landing or diving transitions. The breath still runs.
    if (hasComponent(sim.ecs, Noclip, e)) {
      L.mode[e] = LocomotionMode.Fly;
      Velocity.ly[e] = my * m.flyVerticalSpeed * moveSpeedFactor(sim, e);
      return;
    }

    let mode = L.mode[e];
    if (mode === LocomotionMode.Fly) {
      if (!canFly || flightPressed) {
        // Wings folded: no more lift, start falling from here.
        mode = deepHere && py < surface! ? LocomotionMode.Swim : LocomotionMode.Ground;
        Velocity.ly[e] = Math.min(0, Velocity.ly[e]);
      } else if (my < 0 && py <= ground + GROUND_SNAP) mode = LocomotionMode.Ground; // landed
      else if (my < 0 && deepHere && py < surface! - FLOAT_DEPTH) mode = LocomotionMode.Swim; // dived in
    } else if (flightPressed && canFly) {
      mode = LocomotionMode.Fly;
      Velocity.ly[e] = 0;
    } else if (mode === LocomotionMode.Swim) {
      if (!canSwim || depth < SWIM_DEPTH - 0.3) mode = LocomotionMode.Ground; // shallows: back on your feet
    } else if (deepHere && py < surface!) {
      mode = LocomotionMode.Swim; // waded in or fell in
    }
    L.mode[e] = mode;

    if (mode === LocomotionMode.Swim) {
      const floatLine = surface! - FLOAT_DEPTH;
      const outOfAir = L.breath[e] <= 0;
      let rise: number;
      // Swimming up or down is the swimmer's own speed; out of air, the
      // rise to the surface is not slowed.
      if (outOfAir) rise = m.swimVerticalSpeed;
      else if (my > 0) rise = m.swimVerticalSpeed * moveSpeedFactor(sim, e);
      else if (my < 0) rise = -m.swimVerticalSpeed * moveSpeedFactor(sim, e);
      else rise = Math.max(-1, Math.min(1, (floatLine - py) * 2)); // bob to the float line
      Velocity.ly[e] = rise;
      // Between the bottom and the float line (the bottom wins where the
      // water is too shallow to float in).
      Transform.py[e] = Math.max(ground + 0.05, Math.min(floatLine, py));
    } else if (mode === LocomotionMode.Fly) {
      // No flying underwater: taking off from a swim climbs clear of it
      // first (diving back in is my < 0, handled above).
      const submerged = surface !== null && py < surface && my >= 0;
      Velocity.ly[e] = submerged ? m.flyVerticalSpeed : my * m.flyVerticalSpeed * moveSpeedFactor(sim, e);
      Transform.py[e] = Math.min(ground + m.flightCeilingM, Math.max(ground, py));
      if (Transform.py[e] <= ground && Velocity.ly[e] < 0) Velocity.ly[e] = 0;
    } else {
      this.walk(m, e, ground, jumpPressed, dt);
    }

    // Breath: held while the head is under the surface, back in the air.
    const under = surface !== null && Transform.py[e] + HEAD_HEIGHT < surface;
    const change = under ? -dt / m.breathSeconds : (m.breathRecovery * dt) / m.breathSeconds;
    L.breath[e] = Math.min(1, Math.max(0, L.breath[e] + change));
    if (under && L.breath[e] <= 0 && hasComponent(sim.ecs, Health, e) && !hasComponent(sim.ecs, God, e)) {
      Health.current[e] = Math.max(0, Health.current[e] - m.drownDamagePerSecond * dt);
    }
  }
}

export class IntegrateSystem implements SimSystem {
  readonly name = "integrate";
  readonly access: SystemAccess = {
    system: "integrate",
    reads: [
      { component: "Transform", fields: ["px", "py", "pz"] },
      { component: "Velocity", fields: ["lx", "ly", "lz"] },
      { component: "BodyConfig", fields: ["motionType"] },
    ],
    writes: [{ component: "Transform", fields: ["px", "py", "pz"] }],
  };
  private readonly free = defineQuery([Transform, Velocity, Not(BodyConfig)]);
  // Dynamic and static bodies are PhysicsSystem's; integrating them here
  // too would double-apply their motion. Kinematic bodies are moved by
  // the game, and physics follows them.
  private readonly bodied = defineQuery([Transform, Velocity, BodyConfig]);

  step(sim: SimWorld, dtSeconds: number): void {
    const free = this.free(sim.ecs);
    for (let i = 0; i < free.length; i++) integrate(free[i] as number, dtSeconds);
    const bodied = this.bodied(sim.ecs);
    for (let i = 0; i < bodied.length; i++) {
      const e = bodied[i] as number;
      if (BodyConfig.motionType[e] === MotionType.Kinematic) integrate(e, dtSeconds);
    }
  }
}

function integrate(e: number, dt: number): void {
  Transform.px[e] += Velocity.lx[e] * dt;
  Transform.py[e] += Velocity.ly[e] * dt;
  Transform.pz[e] += Velocity.lz[e] * dt;
}

// ------------------------------------------------------------ colliders

/** A character's collider: an upright capsule 1.8 m tall, standing on its feet. */
export const CHARACTER_CAPSULE = { radius: 0.35, halfHeight: 0.55, mass: 80 } as const;

/**
 * Every entity with a Transform gets a collider, so everything in the
 * world is a physics body and its physics id is its wire id (the key
 * PhysicsSystem hands Jolt). Spawn code that knows better sets its own
 * BodyConfig; this fills in the rest on the next tick, before physics:
 *
 * - characters (PlayerIntent or Locomotion): a kinematic capsule. The
 *   game moves them (intent, locomotion, grounding); physics follows, so
 *   dynamic bodies bump into them.
 * - anything else that moves (has Velocity): a kinematic box the size of
 *   its scale.
 * - anything that doesn't: a static box the size of its scale.
 *
 * Scenery (AssetRef) is left to its spawn archetype, which gives a
 * collider unless the data says `"shape": "none"` (grass, flowers).
 */
export class ColliderSystem implements SimSystem {
  readonly name = "colliders";
  readonly access: SystemAccess = {
    system: "colliders",
    reads: [
      { component: "Transform", fields: ["sx", "sy", "sz"] },
      "Velocity",
      "PlayerIntent",
      "Locomotion",
    ],
    writes: [
      { component: "Velocity", fields: ["lx", "ly", "lz", "ax", "ay", "az"] },
      {
        component: "BodyConfig",
        fields: [
          "shapeKind",
          "halfX",
          "halfY",
          "halfZ",
          "radius",
          "mass",
          "motionType",
          "layer",
          "friction",
          "restitution",
        ],
      },
    ],
    excludes: ["BodyConfig", "AssetRef"],
  };
  private readonly query = defineQuery([Transform, Not(BodyConfig), Not(AssetRef)]);

  step(sim: SimWorld): void {
    const found = this.query(sim.ecs);
    if (found.length === 0) return;
    // Adding BodyConfig takes the entity out of the query's live array.
    for (const e of [...found] as number[]) attachDefaultCollider(sim, e);
  }
}

/** Give `eid` the collider ColliderSystem would (see there). Exported for spawn code and tests. */
/** A character's body scale: 1 unless the caller says otherwise, and never absurd. */
function scaleOf(scale: number | undefined): number {
  if (scale === undefined || !Number.isFinite(scale) || scale <= 0) return 1;
  return Math.min(16, Math.max(1 / 16, scale));
}

export function attachDefaultCollider(sim: SimWorld, eid: number, characterScale?: number): void {
  const ecs = sim.ecs;
  const moves = hasComponent(ecs, Velocity, eid);
  if (!moves) {
    // PhysicsSystem owns [Transform, Velocity, BodyConfig]; a still one rides along zeroed.
    addComponent(ecs, Velocity, eid);
    Velocity.lx[eid] = 0; Velocity.ly[eid] = 0; Velocity.lz[eid] = 0;
    Velocity.ax[eid] = 0; Velocity.ay[eid] = 0; Velocity.az[eid] = 0;
  }
  addComponent(ecs, BodyConfig, eid);
  const B = BodyConfig;
  const half = (s: number): number => (s !== 0 ? Math.max(Math.abs(s) * 0.5, 0.05) : 0.5);
  if (hasComponent(ecs, PlayerIntent, eid) || hasComponent(ecs, Locomotion, eid)) {
    // A body the size of the thing that wears it: a bear's capsule is not a
    // goblin's. The caller passes the scale, rather than this reading
    // Transform.sx, because an entity id is recycled and its Transform row
    // keeps whatever the last entity in that slot left there — a character
    // spawned into a scaled prop's old slot would otherwise inherit its size.
    const scale = scaleOf(characterScale);
    const r = CHARACTER_CAPSULE.radius * scale;
    const hh = CHARACTER_CAPSULE.halfHeight * scale;
    const m = CHARACTER_CAPSULE.mass * scale * scale * scale;
    B.shapeKind[eid] = ShapeKind.Capsule;
    B.halfX[eid] = r;
    B.halfY[eid] = hh;
    B.halfZ[eid] = r;
    B.radius[eid] = r;
    B.mass[eid] = m;
    B.motionType[eid] = MotionType.Kinematic;
    B.layer[eid] = 1;
    B.friction[eid] = 0.5;
  } else {
    B.shapeKind[eid] = ShapeKind.Box;
    B.halfX[eid] = half(Transform.sx[eid]);
    B.halfY[eid] = half(Transform.sy[eid]);
    B.halfZ[eid] = half(Transform.sz[eid]);
    B.radius[eid] = 0;
    B.mass[eid] = moves ? 1 : 0;
    B.motionType[eid] = moves ? MotionType.Kinematic : MotionType.Static;
    B.layer[eid] = moves ? 1 : 0;
    B.friction[eid] = 0.8;
  }
  B.restitution[eid] = 0;
}

// ------------------------------------------------------------ physics

/** Bulk add batch for PhysicsBackend.addBodies (SoA, sorted by wire id). */
export interface PhysicsAddBatch {
  count: number;
  entityIds: BigUint64Array;
  shapeKind: Uint8Array;
  halfExtents: Float32Array; // 3 * count
  radius: Float32Array;
  mass: Float32Array;
  friction: Float32Array;
  restitution: Float32Array;
  motionType: Uint8Array;
  layer: Uint8Array;
  pos: Float32Array; // 3 * count
  quat: Float32Array; // 4 * count, xyzw
  linVel: Float32Array; // 3 * count, initial linear velocity
  angVel: Float32Array; // 3 * count, initial angular velocity
}

/**
 * Narrow backend contract behind PhysicsSystem (DIP). One method per
 * native bulk op; the entity->BodyID map stays native and BodyIDs never
 * cross to JS — identity on this side is always the u64 wire id.
 */
export interface PhysicsBackend {
  readonly name: string;
  /** Adds the batch. Returns how many bodies it could not create (the pool is full, or a shape was rejected). */
  addBodies(batch: PhysicsAddBatch): number;
  removeBodies(entityIds: BigUint64Array): void;
  /**
   * Phase 2 (zero-copy): px..qw are the SAB-backed bitECS Transform
   * component arrays, indexed by eids[i]. entityIds[i] is the wire id
   * for the native body lookup. The backend reads kinematic/teleport
   * targets directly from the component arrays — no scratch gather.
   */
  syncBodies(
    count: number,
    entityIds: BigUint64Array,
    eids: Int32Array,
    px: Float32Array,
    py: Float32Array,
    pz: Float32Array,
    qx: Float32Array,
    qy: Float32Array,
    qz: Float32Array,
    qw: Float32Array,
    flags: Uint8Array,
    dtSeconds: number,
  ): void;
  step(dtSeconds: number, subSteps: number): void;
  /**
   * Phase 2 (zero-copy): px..az are the SAB-backed bitECS Transform +
   * Velocity component arrays, indexed by eids[i]. The backend writes
   * results directly into them — no dense scratch, no JS copy-back.
   */
  copyResults(
    count: number,
    entityIds: BigUint64Array,
    eids: Int32Array,
    px: Float32Array,
    py: Float32Array,
    pz: Float32Array,
    qx: Float32Array,
    qy: Float32Array,
    qz: Float32Array,
    qw: Float32Array,
    lx: Float32Array,
    ly: Float32Array,
    lz: Float32Array,
    ax: Float32Array,
    ay: Float32Array,
    az: Float32Array,
  ): void;
  bodyCount(): number;
  destroy(): void;
  /**
   * Static terrain collision: one height-field body per chunk tile,
   * keyed by a chunk key (its own id space). Optional: mock backends
   * without terrain skip it. See addon-physics addTerrain.
   */
  addTerrain?(key: bigint, originX: number, originZ: number, spacing: number, samples: Float32Array, friction: number): boolean;
  removeTerrain?(key: bigint): void;
  terrainCount?(): number;
}

/** syncBodies flag: force-set a dynamic body's transform (respawns, restores). */
const SYNC_FLAG_TELEPORT = 0x01;

/**
 * PhysicsSystem — authoritative rigid-body simulation via an injected
 * PhysicsBackend (Jolt addon in production, mock in tests).
 *
 * Membership tracking: the native world is the source of truth for
 * which wire ids have bodies. Each tick the system diffs the current
 * [Transform, Velocity, BodyConfig] query against the previous tick's
 * sorted wire-id list (two-pointer merge — no allocation in steady
 * state) and issues bulk addBodies/removeBodies for the difference.
 * Adds are always issued in ascending wire-id order so the native
 * insertion order is deterministic across processes (Jolt is
 * deterministic given the same binary and the same mutating-API call
 * order).
 *
 * Motion-type handling per tick:
 * - kinematic: syncBodies every tick (JS-side Transform is the target;
 *   Jolt derives velocity from the frame delta),
 * - dynamic: left alone unless teleport() was called (explicit
 *   reposition: respawns, restores),
 * - static: never synced, never copied.
 * After step(), results are copied back into Transform (position +
 * quaternion) and Velocity (linear + angular) for dynamic bodies;
 * kinematic ones are where the game put them already.
 */
/** The first n entries of a and b are the same entities in the same order. */
function sameEids(a: ArrayLike<number>, b: Int32Array, n: number): boolean {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class PhysicsSystem implements SimSystem {
  readonly name = "physics";
  readonly access: SystemAccess = {
    system: "physics",
    reads: [
      { component: "Transform", fields: ["px", "py", "pz", "qx", "qy", "qz", "qw"] },
      { component: "Velocity", fields: ["lx", "ly", "lz", "ax", "ay", "az"] },
      {
        component: "BodyConfig",
        fields: [
          "shapeKind",
          "halfX",
          "halfY",
          "halfZ",
          "radius",
          "mass",
          "friction",
          "restitution",
          "motionType",
          "layer",
        ],
      },
    ],
    writes: [
      { component: "Transform", fields: ["px", "py", "pz", "qx", "qy", "qz", "qw"] },
      { component: "Velocity", fields: ["lx", "ly", "lz", "ax", "ay", "az"] },
    ],
  };
  private readonly query = defineQuery([Transform, Velocity, BodyConfig]);
  private readonly teleports = new Set<bigint>();
  // Bodies the backend could not create, since start, and whether the current
  // run of drops has been reported (a batch that fits again ends the run).
  private dropped = 0;
  private dropping = false;

  // Previous tick's membership, sorted by wire id (two rotating buffers).
  /** Last tick's body list (query order) and the world's lifecycle count then: the membership shortcut. */
  private lastEids = new Int32Array(0);
  private lastN = -1;
  private lastLifecycle = -1;
  /** Bodies minus characters, reused every tick. */
  private bodyBuf = new Int32Array(0);
  private prevA: bigint[] = [];
  private prevAEids: number[] = [];
  private prevB: bigint[] = [];
  private prevBEids: number[] = [];
  private prevSel = 0;

  // Scratch, grown geometrically and reused across ticks.
  private wid: bigint[] = [];
  private seid: number[] = [];
  private order = new Int32Array(0);
  private addIds = new BigUint64Array(0);
  private addShape = new Uint8Array(0);
  private addHalf = new Float32Array(0);
  private addRadius = new Float32Array(0);
  private addMass = new Float32Array(0);
  private addFriction = new Float32Array(0);
  private addRestitution = new Float32Array(0);
  private addMotion = new Uint8Array(0);
  private addLayer = new Uint8Array(0);
  private addPos = new Float32Array(0);
  private addQuat = new Float32Array(0);
  private addLin = new Float32Array(0);
  private addAng = new Float32Array(0);
  private readonly addDesc: PhysicsAddBatch = {
    count: 0,
    entityIds: this.addIds,
    shapeKind: this.addShape,
    halfExtents: this.addHalf,
    radius: this.addRadius,
    mass: this.addMass,
    friction: this.addFriction,
    restitution: this.addRestitution,
    motionType: this.addMotion,
    layer: this.addLayer,
    pos: this.addPos,
    quat: this.addQuat,
    linVel: this.addLin,
    angVel: this.addAng,
  };
  private remIds = new BigUint64Array(0);
  private syncIds = new BigUint64Array(0);
  private syncEids = new Int32Array(0);
  private syncFlags = new Uint8Array(0);
  private copyIds = new BigUint64Array(0);
  private copyEids = new Int32Array(0);

  /**
   * @param backend injected physics backend (Jolt addon or mock).
   * @param subSteps Jolt substeps per tick (fixed-timestep pattern:
   *   dt/subSteps per Update, one collision step each). Default 2.
   * @param warn where a body the backend refuses is reported (default: stdio).
   */
  constructor(
    private readonly backend: PhysicsBackend,
    private readonly subSteps = 2,
    private readonly warn: (message: string) => void = stdioWarn,
    // Walkers a physics character drives (CharacterBridgeSystem) get no body: a body at the walker would push its own character.
    private readonly characters?: { has(e: number): boolean },
  ) {}

  /** Bodies the backend could not create since start (its pool is full, or it rejected a shape). */
  get droppedBodies(): number {
    return this.dropped;
  }

  /** Counts the bodies a batch could not create; warns once per run of drops. */
  private reportDrops(dropped: number, batch: number): void {
    if (dropped === 0) {
      this.dropping = false;
      return;
    }
    this.dropped += dropped;
    if (this.dropping) return;
    this.dropping = true;
    this.warn(
      `[physics] ${dropped} of ${batch} new bodies were not created (the body pool is full, ` +
        "or a shape was rejected). Those entities have no body until they leave and rejoin the physics set.",
    );
  }

  /**
   * Mark an entity for teleport on the next tick: its JS-side
   * Transform is force-set into the native body (respawns, restores).
   * Only meaningful for dynamic bodies; harmless otherwise.
   */
  teleport(sim: SimWorld, eid: number): void {
    this.teleports.add(sim.wireId(eid));
  }

  /** Shut the backend down explicitly (native world teardown). */
  close(): void {
    this.backend.destroy();
  }

  /**
   * Terrain collision for streamed chunks (a ChunkStreamer `colliders`
   * hook): each loaded chunk's tile becomes a static height field, so
   * physics bodies rest on the same surface characters walk on and
   * clients render. `add` returns false when the backend has no room for
   * the tile (its body pool is full). The streamer then holds the chunk
   * back rather than load it without ground. With no terrain support in the
   * backend, `add` does nothing and returns true. A malformed tile throws.
   */
  terrainColliders(chunkWorldSize: number, friction = 0.8): {
    add(cx: number, cz: number, heights: Float32Array): boolean;
    remove(cx: number, cz: number): void;
  } {
    // A zero size would make every spacing invalid, which the backend reports as "no room".
    if (!(chunkWorldSize > 0)) throw new RangeError(`physics: terrain needs a chunk size above zero (got ${chunkWorldSize})`);
    const key = (cx: number, cz: number): bigint =>
      (BigInt.asUintN(32, BigInt(cx)) << 32n) | BigInt.asUintN(32, BigInt(cz));
    return {
      add: (cx, cz, heights) => {
        if (!this.backend.addTerrain) return true;
        const side = Math.round(Math.sqrt(heights.length));
        if (side < 4 || side % 2 !== 0 || side * side !== heights.length) {
          throw new Error(`physics: terrain for chunk ${cx},${cz} must be an even square of at least 4x4 samples`);
        }
        // Samples span the chunk edge to edge (neighbours share borders).
        const spacing = chunkWorldSize / (side - 1);
        return this.backend.addTerrain(key(cx, cz), cx * chunkWorldSize, cz * chunkWorldSize, spacing, heights, friction);
      },
      remove: (cx, cz) => this.backend.removeTerrain?.(key(cx, cz)),
    };
  }

  step(sim: SimWorld, dtSeconds: number): void {
    const B = BodyConfig;
    const T = Transform;
    const V = Velocity;

    const all = this.query(sim.ecs);
    // The bodies minus the characters, into a reused buffer (a filter() copy every tick was garbage).
    let eids: ArrayLike<number> = all;
    if (this.characters) {
      if (this.bodyBuf.length < all.length) this.bodyBuf = new Int32Array(Math.max(64, all.length * 2));
      let k = 0;
      for (let i = 0; i < all.length; i++) {
        const e = all[i] as number;
        if (!this.characters.has(e)) this.bodyBuf[k++] = e;
      }
      eids = this.bodyBuf.subarray(0, k);
    }
    const n = eids.length;
    const prevIds = this.prevSel === 0 ? this.prevA : this.prevB;
    const prevEids = this.prevSel === 0 ? this.prevAEids : this.prevBEids;
    if (n === 0 && prevIds.length === 0) return;
    this.ensure(n);

    // Same bodies as last tick (PF11): nothing spawned or despawned, and the same entities in the
    // same query order. Then membership is unchanged and the wire-id sort and merge are skipped;
    // they were a large part of the tick with a spread-out world's ~16,000 bodies.
    if (sim.lifecycleSeq === this.lastLifecycle && n === this.lastN && sameEids(eids, this.lastEids, n)) {
      this.syncStepCopy(prevIds, prevEids, dtSeconds);
      return;
    }
    this.lastLifecycle = sim.lifecycleSeq;
    this.lastN = n;
    if (this.lastEids.length < n) this.lastEids = new Int32Array(Math.max(64, n * 2));
    for (let i = 0; i < n; i++) this.lastEids[i] = eids[i] as number;

    // Current membership, sorted by wire id (ascending => deterministic
    // native insertion order regardless of bitECS query order).
    const wid = this.wid;
    const seid = this.seid;
    const order = this.order;
    for (let i = 0; i < n; i++) {
      const e = eids[i] as number;
      wid[i] = sim.wireId(e);
      seid[i] = e;
      order[i] = i;
    }
    order.subarray(0, n).sort((a, b) => (wid[a] < wid[b] ? -1 : wid[a] > wid[b] ? 1 : 0));

    // Two-pointer merge against the previous tick: adds (with full
    // BodyConfig SoA) and removals, both in ascending wire-id order.
    const nextIds = this.prevSel === 0 ? this.prevB : this.prevA;
    const nextEids = this.prevSel === 0 ? this.prevBEids : this.prevAEids;
    nextIds.length = 0;
    nextEids.length = 0;
    let a = 0;
    let b = 0;
    let addN = 0;
    let remN = 0;
    while (a < prevIds.length && b < n) {
      const pw = prevIds[a];
      const cw = wid[order[b]];
      if (pw === cw) {
        nextIds.push(pw);
        nextEids.push(seid[order[b]]);
        a++;
        b++;
      } else if (pw < cw) {
        this.remIds[remN++] = pw;
        a++;
      } else {
        // New entity: bulk-add AND join the live set (it simulates
        // from this tick on).
        nextIds.push(cw);
        nextEids.push(seid[order[b]]);
        this.writeAdd(seid[order[b]], cw, addN++);
        b++;
      }
    }
    while (a < prevIds.length) this.remIds[remN++] = prevIds[a++];
    while (b < n) {
      const e = seid[order[b]];
      const w = wid[order[b]];
      nextIds.push(w);
      nextEids.push(e);
      this.writeAdd(e, w, addN++);
      b++;
    }

    if (addN > 0) {
      this.addDesc.count = addN;
      this.reportDrops(this.backend.addBodies(this.addDesc), addN);
    }
    if (remN > 0) {
      this.backend.removeBodies(this.remIds.subarray(0, remN));
    }
    prevIds.length = 0;
    prevEids.length = 0;
    this.prevSel ^= 1;

    this.syncStepCopy(nextIds, nextEids, dtSeconds);
  }

  /** Sync the moving bodies, step the backend, copy dynamic results back (every tick, either path). */
  private syncStepCopy(ids: readonly bigint[], eids_: readonly number[], dtSeconds: number): void {
    const B = BodyConfig;
    const T = Transform;
    const V = Velocity;
    // Sync: kinematic bodies follow the JS-side transform every tick;
    // dynamic bodies only when teleported. Static bodies are skipped.
    // Phase 2 (zero-copy): only id/eid/flag lists are built here — the
    // backend reads Transform directly from the SAB-backed component
    // arrays, so there is no scratch gather.
    let syncN = 0;
    const teleports = this.teleports;
    for (let w = 0; w < ids.length; w++) {
      const e = eids_[w];
      const mt = B.motionType[e];
      if (mt === MotionType.Static) continue; // never synced; and no BigInt set lookup for the ~all statics
      const isTele = teleports.size !== 0 && teleports.has(ids[w]);
      if (mt === MotionType.Kinematic || (mt === MotionType.Dynamic && isTele)) {
        this.syncIds[syncN] = ids[w];
        this.syncEids[syncN] = e;
        this.syncFlags[syncN] = isTele ? SYNC_FLAG_TELEPORT : 0;
        syncN++;
      }
    }
    teleports.clear();
    if (syncN > 0) {
      this.backend.syncBodies(
        syncN,
        this.syncIds.subarray(0, syncN),
        this.syncEids.subarray(0, syncN),
        T.px, T.py, T.pz, T.qx, T.qy, T.qz, T.qw,
        this.syncFlags.subarray(0, syncN),
        dtSeconds,
      );
    }

    this.backend.step(dtSeconds, this.subSteps);

    // Copy results back into Transform + Velocity for simulated
    // (dynamic) bodies. Static ones never move; kinematic ones went where
    // the game put them, which Transform already says.
    let copyN = 0;
    for (let w = 0; w < ids.length; w++) {
      const e = eids_[w];
      if (B.motionType[e] !== MotionType.Dynamic) continue;
      this.copyIds[copyN] = ids[w];
      this.copyEids[copyN] = e;
      copyN++;
    }
    if (copyN > 0) {
      // Phase 2 (zero-copy): the backend writes results directly into
      // the SAB-backed Transform + Velocity component arrays. No dense
      // scratch, no JS copy-back loop.
      this.backend.copyResults(
        copyN,
        this.copyIds.subarray(0, copyN),
        this.copyEids.subarray(0, copyN),
        T.px, T.py, T.pz, T.qx, T.qy, T.qz, T.qw,
        V.lx, V.ly, V.lz, V.ax, V.ay, V.az,
      );
    }
  }

  private writeAdd(e: number, id: bigint, k: number): void {
    const B = BodyConfig;
    const T = Transform;
    const V = Velocity;
    this.addIds[k] = id;
    this.addShape[k] = B.shapeKind[e];
    this.addHalf[k * 3] = B.halfX[e];
    this.addHalf[k * 3 + 1] = B.halfY[e];
    this.addHalf[k * 3 + 2] = B.halfZ[e];
    this.addRadius[k] = B.radius[e];
    this.addMass[k] = B.mass[e];
    this.addFriction[k] = B.friction[e];
    this.addRestitution[k] = B.restitution[e];
    this.addMotion[k] = B.motionType[e];
    this.addLayer[k] = B.layer[e];
    this.addPos[k * 3] = T.px[e];
    this.addPos[k * 3 + 1] = T.py[e];
    this.addPos[k * 3 + 2] = T.pz[e];
    this.addQuat[k * 4] = T.qx[e];
    this.addQuat[k * 4 + 1] = T.qy[e];
    this.addQuat[k * 4 + 2] = T.qz[e];
    this.addQuat[k * 4 + 3] = T.qw[e];
    this.addLin[k * 3] = V.lx[e];
    this.addLin[k * 3 + 1] = V.ly[e];
    this.addLin[k * 3 + 2] = V.lz[e];
    this.addAng[k * 3] = V.ax[e];
    this.addAng[k * 3 + 1] = V.ay[e];
    this.addAng[k * 3 + 2] = V.az[e];
  }

  /** Grow scratch buffers to hold n entities (geometric growth). */
  private ensure(n: number): void {
    if (this.wid.length >= n && this.order.length >= n) return;
    const cap = Math.max(16, n * 2);
    this.wid = new Array(cap);
    this.seid = new Array(cap);
    this.order = new Int32Array(cap);
    this.addIds = new BigUint64Array(cap);
    this.addShape = new Uint8Array(cap);
    this.addHalf = new Float32Array(cap * 3);
    this.addRadius = new Float32Array(cap);
    this.addMass = new Float32Array(cap);
    this.addFriction = new Float32Array(cap);
    this.addRestitution = new Float32Array(cap);
    this.addMotion = new Uint8Array(cap);
    this.addLayer = new Uint8Array(cap);
    this.addPos = new Float32Array(cap * 3);
    this.addQuat = new Float32Array(cap * 4);
    this.addLin = new Float32Array(cap * 3);
    this.addAng = new Float32Array(cap * 3);
    this.remIds = new BigUint64Array(cap);
    this.syncIds = new BigUint64Array(cap);
    this.syncEids = new Int32Array(cap);
    this.syncFlags = new Uint8Array(cap);
    this.copyIds = new BigUint64Array(cap);
    this.copyEids = new Int32Array(cap);
    this.addDesc.entityIds = this.addIds;
    this.addDesc.shapeKind = this.addShape;
    this.addDesc.halfExtents = this.addHalf;
    this.addDesc.radius = this.addRadius;
    this.addDesc.mass = this.addMass;
    this.addDesc.friction = this.addFriction;
    this.addDesc.restitution = this.addRestitution;
    this.addDesc.motionType = this.addMotion;
    this.addDesc.layer = this.addLayer;
    this.addDesc.pos = this.addPos;
    this.addDesc.quat = this.addQuat;
    this.addDesc.linVel = this.addLin;
    this.addDesc.angVel = this.addAng;
  }
}

// ------------------------------------------------------ Jolt backend

interface JoltAddonModule {
  createWorld(): {
    addBodies(desc: unknown): number;
    removeBodies(entityIds: BigUint64Array): void;
    syncBodies(
      count: number,
      entityIds: BigUint64Array,
      eids: Int32Array,
      px: Float32Array,
      py: Float32Array,
      pz: Float32Array,
      qx: Float32Array,
      qy: Float32Array,
      qz: Float32Array,
      qw: Float32Array,
      flags: Uint8Array,
      dt: number,
    ): void;
    step(dt: number, subSteps: number): void;
    copyResults(
      count: number,
      entityIds: BigUint64Array,
      eids: Int32Array,
      px: Float32Array,
      py: Float32Array,
      pz: Float32Array,
      qx: Float32Array,
      qy: Float32Array,
      qz: Float32Array,
      qw: Float32Array,
      lx: Float32Array,
      ly: Float32Array,
      lz: Float32Array,
      ax: Float32Array,
      ay: Float32Array,
      az: Float32Array,
    ): void;
    bodyCount(): number;
    destroy(): void;
    addTerrain(key: bigint, originX: number, originZ: number, spacing: number, samples: Float32Array, friction: number): boolean;
    removeTerrain(key: bigint): void;
    terrainCount(): number;
    addCharacter(id: bigint, radius: number, halfHeight: number, x: number, y: number, z: number): boolean;
    removeCharacter(id: bigint): void;
    setCharacterVelocity(id: bigint, vx: number, vy: number, vz: number): void;
    updateCharacter(id: bigint, dt: number, gx: number, gy: number, gz: number): void;
    characterPosition(id: bigint): [number, number, number];
    followCharacters(ids: BigUint64Array, targets: Float64Array, count: number, dt: number, teleport: number, out: Float32Array): void;
  };
  ShapeKind: { Box: 0; Sphere: 1 };
  MotionType: { Static: 0; Kinematic: 1; Dynamic: 2 };
  SyncFlags: { None: 0; Teleport: 0x01 };
}

/**
 * PhysicsBackend adapter over @mmo-engine/addon-physics (Jolt).
 *
 * The addon is a CJS native binding; require keeps ESM/CJS interop
 * simple (same pattern as the procgen chunk source). Loaded lazily —
 * importing systems.ts never touches the native module, so unit tests
 * with a mock backend stay build-free.
 */
export function createJoltBackend(): PhysicsBackend & CharacterBackend {
  const require = createRequire(import.meta.url);
  const addon = require("@mmo-engine/addon-physics") as JoltAddonModule;
  const world = addon.createWorld();
  return {
    name: "jolt",
    addBodies: (batch) => world.addBodies(batch),
    removeBodies: (entityIds) => world.removeBodies(entityIds),
    syncBodies: (count, entityIds, eids, px, py, pz, qx, qy, qz, qw, flags, dt) =>
      world.syncBodies(count, entityIds, eids, px, py, pz, qx, qy, qz, qw, flags, dt),
    step: (dt, subSteps) => world.step(dt, subSteps),
    copyResults: (count, entityIds, eids, px, py, pz, qx, qy, qz, qw, lx, ly, lz, ax, ay, az) =>
      world.copyResults(count, entityIds, eids, px, py, pz, qx, qy, qz, qw, lx, ly, lz, ax, ay, az),
    bodyCount: () => world.bodyCount(),
    destroy: () => world.destroy(),
    addTerrain: (key, originX, originZ, spacing, samples, friction) =>
      world.addTerrain(key, originX, originZ, spacing, samples, friction),
    removeTerrain: (key) => world.removeTerrain(key),
    terrainCount: () => world.terrainCount(),
    addCharacter: (id, radius, halfHeight, x, y, z) => world.addCharacter(id, radius, halfHeight, x, y, z),
    removeCharacter: (id) => world.removeCharacter(id),
    setCharacterVelocity: (id, vx, vy, vz) => world.setCharacterVelocity(id, vx, vy, vz),
    updateCharacter: (id, dt, gx, gy, gz) => world.updateCharacter(id, dt, gx, gy, gz),
    characterPosition: (id) => world.characterPosition(id),
    followCharacters: (ids, targets, count, dt, teleport, out) => world.followCharacters(ids, targets, count, dt, teleport, out),
  };
}
