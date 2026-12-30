/**
 * DeltaTracker compares each field with the loop for its array type (PF11),
 * against a baseline of the same type. Every tracked field, whatever its type
 * (f32, f64, u8, u16, u32, i8), must report a change to that field alone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { addComponent } from "bitecs";
import * as C from "../src/components.js";
import { DeltaTracker, SimWorld } from "../src/index.js";

type Store = Record<string, ArrayLike<number> & { [i: number]: number }>;

// Mirrors the tracker's list (snapshot.ts TRACKED), Health aside: it is compared at display precision.
const TRACKED: Array<[string, object, string[]]> = [
  ["transforms", C.Transform, ["px", "py", "pz", "qx", "qy", "qz", "qw", "sx", "sy", "sz"]],
  ["velocities", C.Velocity, ["lx", "ly", "lz", "ax", "ay", "az"]],
  ["intents", C.PlayerIntent, ["mx", "my", "mz", "lookYaw", "lookPitch", "jump", "buttons"]],
  ["chunks", C.Chunk, ["chunkIdHi", "chunkIdLo", "seedHi", "seedLo", "lod"]],
  ["staminas", C.Stamina, ["current", "max"]],
  ["bodies", C.BodyConfig, ["shapeKind", "halfX", "halfY", "halfZ", "radius", "mass", "motionType", "layer", "friction", "restitution"]],
  ["assets", C.AssetRef, ["assetHash", "variant"]],
  ["locomotions", C.Locomotion, ["mode", "abilities", "breath"]],
  ["appearances", C.Appearance, ["look"]],
  ["actions", C.Action, ["move", "started", "seq", "yaw"]],
  ["characterRefs", C.CharacterRef, ["idHi", "idLo"]],
  ["animations", C.Animation, ["clipId", "startTick", "rate", "layerMask"]],
  ["vfxEmitters", C.VfxEmitter, ["template", "intensity"]],
];

test("a change to any one tracked field, of any array type, is reported", () => {
  const sim = new SimWorld();
  const e = sim.spawn();
  const other = sim.spawn();
  for (const [, comp] of TRACKED) {
    addComponent(sim.ecs, comp as never, e);
    addComponent(sim.ecs, comp as never, other);
  }
  const tracker = new DeltaTracker();
  tracker.commit(sim);
  sim.endTick();
  const types = new Set<string>();
  for (const [key, comp, fields] of TRACKED) {
    for (const f of fields) {
      const store = (comp as Store)[f];
      types.add(store.constructor.name);
      store[e] = store[e] + 1;
      const diff = tracker.diff(sim, new Set()) as unknown as Record<string, number[]>;
      assert.deepEqual(diff[key], [e], `${key}.${f} (${store.constructor.name}) changed`);
      for (const [k] of TRACKED) if (k !== key) assert.deepEqual(diff[k], [], `${k} untouched by ${key}.${f}`);
      tracker.commit(sim);
      sim.endTick();
    }
  }
  for (const t of ["Float32Array", "Uint8Array", "Uint32Array"]) assert.ok(types.has(t), `covers ${t}`);
});
