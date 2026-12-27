// Type definitions for @mmo-engine/addon-physics.

export declare const ShapeKind: Readonly<{
  Box: 0;
  Sphere: 1;
  Capsule: 2;
}>;

export declare const MotionType: Readonly<{
  Static: 0;
  Kinematic: 1;
  Dynamic: 2;
}>;

export declare const SyncFlags: Readonly<{
  None: 0;
  Teleport: 0x01;
}>;

export interface AddBodiesDescriptor {
  count: number;
  entityIds: BigUint64Array;
  shapeKind: Uint8Array;
  halfExtents: Float32Array; // 3 * count
  radius: Float32Array; // count
  mass: Float32Array; // count
  friction: Float32Array; // count
  restitution: Float32Array; // count
  motionType: Uint8Array;
  layer: Uint8Array;
  pos: Float32Array; // 3 * count
  quat: Float32Array; // 4 * count, xyzw
  linVel: Float32Array; // 3 * count
  angVel: Float32Array; // 3 * count
}

export declare class PhysicsWorld {
  /** Use createWorld(); the argument is the threads option. */
  constructor(threads?: number);
  /** Returns how many bodies it could not create (the pool is full, or a shape was rejected). */
  addBodies(desc: AddBodiesDescriptor): number;
  removeBodies(entityIds: BigUint64Array): void;
  /**
   * Phase 2 (zero-copy): px..qw are the SAB-backed bitECS Transform
   * component arrays, indexed by eids[i]. entityIds[i] is the wire id
   * for the native body lookup.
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
    dt: number,
  ): void;
  step(dt: number, subSteps: number): void;
  /**
   * Phase 2 (zero-copy): px..az are the SAB-backed bitECS Transform +
   * Velocity component arrays, indexed by eids[i]. C++ writes results
   * directly into them; no dense scratch, no JS copy-back.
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
  /** The most bodies this world can hold: the body pool's size. */
  readonly bodyCapacity: number;
  /**
   * One static height-field body per terrain chunk, keyed by `key` (its
   * own id space). samples: side*side heights, row-major, X inner; sample
   * (x, z) at world (originX + x*spacing, h, originZ + z*spacing). Cells
   * split along the (x+1, z)-(x, z+1) diagonal, like the engine's terrain
   * mesh. Re-adding a key replaces it. Returns false on invalid input.
   */
  addTerrain(key: bigint, originX: number, originZ: number, spacing: number, samples: Float32Array, friction: number): boolean;
  removeTerrain(key: bigint): void;
  terrainCount(): number;

  /**
   * Server ragdolls: Jolt's Ragdoll, one per id, in the same physics system as
   * the bodies. `ids` are u64 wire ids; `pos` holds 3 floats per id, the root
   * where each rig is dropped. A full rig costs 5 budget units, a light rig 2;
   * the default budget is 240 (48 full or 120 light rigs). Throws RangeError
   * when the batch would exceed the budget, repeats an id or reuses one already
   * present, or the rig kind is unknown. A refused batch changes nothing.
   */
  addRagdolls(ids: BigUint64Array, rigKind: number, pos: Float32Array): void;
  /** Removes rigs; unknown ids are ignored. */
  removeRagdolls(ids: BigUint64Array): void;
  /** Writes each rig's root position into pos (3 floats per id); NaN if unknown. */
  copyRagdollRoots(ids: BigUint64Array, pos: Float32Array): void;
  /**
   * Writes every body of each rig, in ids order: 13 floats per body (position,
   * rotation x y z w, linear velocity, angular velocity). Returns the floats
   * written. Throws a RangeError, and writes nothing, for an unknown id or an out
   * that is too short for all the bodies.
   */
  copyRagdollBodies(ids: BigUint64Array, out: Float32Array): number;
  ragdollCount(): number;
  ragdollUnits(): number;
  ragdollBudget(): number;
  /** A lower budget refuses new rigs; rigs already present stay. */
  setRagdollBudget(units: number): void;
  /** Point-velocity sleep threshold in m/s (default 0.05, chosen by the sleep benchmark; Jolt's own is 0.03). A larger value lets resting bodies sleep sooner. */
  sleepThreshold(): number;
  setSleepThreshold(metresPerSecond: number): void;
  /** Ragdoll bodies Jolt is simulating now; sleeping bodies do not count. */
  ragdollActiveBodies(): number;
  /**
   * Jolt's update errors for the last step(), OR-ed over its substeps, as
   * UpdateError bits. 0 when every contact was kept. A set ContactConstraintsFull
   * bit means the contact cap was full: Jolt dropped contacts that step.
   */
  lastStepErrors(): number;
  /**
   * Jolt CharacterVirtual: an upright capsule that moves by sweeping against the
   * world's bodies. It is not a body and takes no part in step(); each character
   * moves only when updateCharacter runs. radius and halfHeight give a capsule
   * centred on the position (halfHeight is half the straight section). Returns
   * false, and changes nothing, for a duplicate id, a radius that is not
   * positive, or a negative halfHeight.
   */
  addCharacter(id: bigint, radius: number, halfHeight: number, x: number, y: number, z: number): boolean;
  /** Removes a character; unknown ids are ignored. */
  removeCharacter(id: bigint): void;
  setCharacterVelocity(id: bigint, vx: number, vy: number, vz: number): void;
  /** One Jolt update of the character over dt seconds under gravity (gx, gy, gz). */
  updateCharacter(id: bigint, dt: number, gx: number, gy: number, gz: number): void;
  /** The character's position; each axis is NaN for an unknown id. */
  characterPosition(id: bigint): [number, number, number];
  /**
   * The character bridge's per-tick pass for many walkers in one call. For
   * character i (ids[i]), targets[3i..3i+2] is where it should be: it gets the
   * velocity that reaches it in dt and one update without gravity, then
   * out[4i..4i+2] is its position and out[4i+3] is 0. One more than `teleport`
   * metres from its target is left alone with out[4i+3] = 1 (re-create it
   * there). Unknown ids give NaN positions. Moves each character exactly as
   * characterPosition, setCharacterVelocity and updateCharacter in turn would.
   */
  followCharacters(ids: BigUint64Array, targets: Float64Array, count: number, dt: number, teleport: number, out: Float32Array): void;
  characterCount(): number;
  /**
   * How many sweeps followCharacters has run and how many it reused since the
   * world began. A character is reused (not swept) when the call repeats its
   * last one exactly, its last sweep ended where it began, no static body or
   * terrain was added or removed, and the non-static bodies within its reach
   * are where they were, moving as they were: Jolt is deterministic, so the
   * sweep would return the same position (PF9).
   */
  followStats(): { swept: number; reused: number };
  destroy(): void;
}

/** Rig kinds for PhysicsWorld.addRagdolls: 11 bodies, or 5 with no arms. */
export declare const RagdollRig: Readonly<{
  Full: 0;
  Light: 1;
}>;

/** Bits of PhysicsWorld.lastStepErrors(). */
export declare const UpdateError: Readonly<{
  ManifoldCacheFull: 1;
  BodyPairCacheFull: 2;
  ContactConstraintsFull: 4;
}>;

/** Options for createWorld. */
export interface WorldOptions {
  /**
   * Jolt job threads. 0 (the default) runs the simulation on one thread. 1 to
   * 64 starts a Jolt thread pool of that size. The README's Determinism section
   * says what each choice guarantees.
   */
  threads?: number;
}

export declare function createWorld(options?: WorldOptions): PhysicsWorld;
