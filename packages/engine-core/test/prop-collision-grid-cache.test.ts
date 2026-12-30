/**
 * PropCollisionSystem's static grid is rebuilt only when the statics change
 * (PF11): rebuilding it every tick over a spread-out world's ~16,000 props was
 * the largest cost on the server's tick, with its garbage. A cached grid must
 * still follow every change: a static moved, resized, added, removed, or a
 * body that becomes static.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { addComponent, hasComponent } from "bitecs";
import {
  AssetRef,
  attachDefaultCollider,
  BodyConfig,
  CHARACTER_CAPSULE,
  IntegrateSystem,
  IntentSystem,
  MotionType,
  PlayerIntent,
  PropCollisionSystem,
  ShapeKind,
  SimWorld,
  STEP_MS,
  Transform,
  Velocity,
} from "../src/index.js";
import { Noclip as NoclipTag } from "../src/components.js";

const dt = STEP_MS / 1000;

/** A static box prop at (x, y, z), e.g. the oak in forest.spawn-table.json. */
function spawnBoxProp(
  sim: SimWorld,
  x: number,
  y: number,
  z: number,
  hx: number,
  hy: number,
  hz: number,
): number {
  const eid = sim.spawn();
  addComponent(sim.ecs, Transform, eid);
  addComponent(sim.ecs, AssetRef, eid);
  Transform.px[eid] = x;
  Transform.py[eid] = y;
  Transform.pz[eid] = z;
  Transform.qw[eid] = 1;
  addComponent(sim.ecs, Velocity, eid);
  addComponent(sim.ecs, BodyConfig, eid);
  BodyConfig.shapeKind[eid] = ShapeKind.Box;
  BodyConfig.halfX[eid] = hx;
  BodyConfig.halfY[eid] = hy;
  BodyConfig.halfZ[eid] = hz;
  BodyConfig.radius[eid] = 0;
  BodyConfig.mass[eid] = 0;
  BodyConfig.motionType[eid] = MotionType.Static;
  BodyConfig.layer[eid] = 0;
  BodyConfig.friction[eid] = 0.8;
  BodyConfig.restitution[eid] = 0;
  return eid;
}

/** A static sphere prop (a rock) at (x, y, z) with radius r. */
function spawnSphereProp(sim: SimWorld, x: number, y: number, z: number, r: number): number {
  const eid = spawnBoxProp(sim, x, y, z, 0, 0, 0);
  BodyConfig.shapeKind[eid] = ShapeKind.Sphere;
  BodyConfig.radius[eid] = r;
  return eid;
}

/** A walking player at (x, y, z): kinematic capsule via the collider default. */
function spawnWalker(sim: SimWorld, x: number, y: number, z: number): number {
  const eid = sim.spawn();
  addComponent(sim.ecs, Transform, eid);
  Transform.px[eid] = x;
  Transform.py[eid] = y;
  Transform.pz[eid] = z;
  Transform.qw[eid] = 1;
  addComponent(sim.ecs, PlayerIntent, eid);
  attachDefaultCollider(sim, eid);
  assert.equal(BodyConfig.shapeKind[eid], ShapeKind.Capsule);
  assert.equal(BodyConfig.motionType[eid], MotionType.Kinematic);
  return eid;
}

/** Walk `ticks` ticks of intent -> integrate -> prop-collision. */
function walk(
  sim: SimWorld,
  systems: { step(s: SimWorld, dt: number): void }[],
  eid: number,
  mx: number,
  mz: number,
  ticks: number,
): void {
  for (let t = 0; t < ticks; t++) {
    PlayerIntent.mx[eid] = mx;
    PlayerIntent.mz[eid] = mz;
    for (const s of systems) s.step(sim, dt);
  }
}

function pipeline(): { step(s: SimWorld, dt: number): void }[] {
  return [new IntentSystem(), new IntegrateSystem(), new PropCollisionSystem()];
}


test("a world whose statics do not change builds the grid once", () => {
  const sim = new SimWorld();
  for (let i = 0; i < 50; i++) spawnBoxProp(sim, i * 3, 0, 10, 0.5, 2, 0.5);
  const player = spawnWalker(sim, -3, 0, 0);
  const prop = new PropCollisionSystem();
  walk(sim, [new IntentSystem(), new IntegrateSystem(), prop], player, 1, 0, 30);
  assert.equal(prop.gridBuilds, 1);
});

test("a static moved into the path blocks the walker", () => {
  const sim = new SimWorld();
  const box = spawnBoxProp(sim, 0, 0, 20, 0.5, 2, 0.5);
  const player = spawnWalker(sim, -3, 0, 0);
  const systems = pipeline();
  walk(sim, systems, player, 0, 0, 2);
  Transform.pz[box] = 0;
  walk(sim, systems, player, 1, 0, 60);
  assert.ok(Transform.px[player] <= -0.5 - CHARACTER_CAPSULE.radius + 1e-3, `walked through the moved box: x=${Transform.px[player]}`);
});

test("a static grown into the path blocks the walker", () => {
  const sim = new SimWorld();
  const rock = spawnSphereProp(sim, 0, 0, 3, 0.5);
  const player = spawnWalker(sim, -4, 0, 0);
  const systems = pipeline();
  walk(sim, systems, player, 0, 0, 2);
  BodyConfig.radius[rock] = 3.2;
  walk(sim, systems, player, 1, 0, 60);
  assert.ok(Math.hypot(Transform.px[player], Transform.pz[player] - 3) >= 3.2 + CHARACTER_CAPSULE.radius - 1e-3, "walked into the grown rock");
});

test("a static spawned in the path blocks the walker; removed, it lets it pass", () => {
  const sim = new SimWorld();
  spawnBoxProp(sim, 50, 0, 50, 0.5, 2, 0.5);
  const player = spawnWalker(sim, -3, 0, 0);
  const systems = pipeline();
  walk(sim, systems, player, 0, 0, 2);
  const box = spawnBoxProp(sim, 0, 0, 0, 0.5, 2, 0.5);
  walk(sim, systems, player, 1, 0, 60);
  assert.ok(Transform.px[player] <= -0.5 - CHARACTER_CAPSULE.radius + 1e-3, `walked through the new box: x=${Transform.px[player]}`);
  sim.despawn(box);
  walk(sim, systems, player, 1, 0, 60);
  assert.ok(Transform.px[player] > 1, `still blocked by the removed box: x=${Transform.px[player]}`);
});

test("a body that becomes static blocks the walker", () => {
  const sim = new SimWorld();
  const crate = spawnBoxProp(sim, 0, 0, 0, 0.5, 2, 0.5);
  BodyConfig.motionType[crate] = MotionType.Dynamic;
  const player = spawnWalker(sim, -3, 0, 0);
  const systems = pipeline();
  walk(sim, systems, player, 0, 0, 2);
  BodyConfig.motionType[crate] = MotionType.Static;
  walk(sim, systems, player, 1, 0, 60);
  assert.ok(Transform.px[player] <= -0.5 - CHARACTER_CAPSULE.radius + 1e-3, `walked through the now-static crate: x=${Transform.px[player]}`);
});
