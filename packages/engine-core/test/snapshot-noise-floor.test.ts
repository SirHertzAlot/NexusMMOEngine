/**
 * Transform noise floor (PR2): a position move under the floor on every axis, or a rotation move under the
 * quaternion floor in every component, is not a change. The baseline stays at the last value sent, so slow
 * drift goes out once it adds up past the floor, and a position-only row does not swallow a slow turn.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addComponent } from "bitecs";
import { DeltaTracker, SimWorld, Transform } from "../src/index.js";

function setup(floorM: number, floorQ: number): { sim: SimWorld; tracker: DeltaTracker; e: number } {
  const sim = new SimWorld();
  const e = sim.spawn();
  addComponent(sim.ecs, Transform, e);
  Transform.px[e] = 10; Transform.qw[e] = 1;
  Transform.sx[e] = Transform.sy[e] = Transform.sz[e] = 1;
  const tracker = new DeltaTracker();
  tracker.setNoiseFloor(floorM, floorQ);
  tracker.commit(sim);
  sim.endTick();
  return { sim, tracker, e };
}

/** One tick: diff (what would be sent), commit, end the tick. */
function step(sim: SimWorld, tracker: DeltaTracker): { rows: number[]; positionOnly: Set<number> } {
  const d = tracker.diff(sim, new Set());
  const out = { rows: [...d.transforms], positionOnly: new Set(d.positionOnly) };
  tracker.commit(sim);
  sim.endTick();
  return out;
}

describe("transform noise floor", () => {
  it("a sub-floor move is not sent; drift is sent once it adds up past the floor", () => {
    const { sim, tracker, e } = setup(0.001, 0.001);
    Transform.px[e] += 0.0004;
    assert.deepEqual(step(sim, tracker).rows, [], "0.4 mm: not a change");
    Transform.px[e] += 0.0004;
    assert.deepEqual(step(sim, tracker).rows, [], "0.8 mm since the last send: not yet");
    Transform.px[e] += 0.0004;
    assert.deepEqual(step(sim, tracker).rows, [e], "1.2 mm since the last send: sent");
    Transform.px[e] += 0.0004;
    assert.deepEqual(step(sim, tracker).rows, [], "the baseline moved to what was sent");
  });

  it("a sub-floor turn is not sent, and a position-only row does not swallow it", () => {
    const { sim, tracker, e } = setup(0.001, 0.001);
    const turn = (dq: number): void => {
      Transform.qy[e] += dq;
      Transform.qw[e] = Math.sqrt(1 - Transform.qy[e] ** 2);
    };
    turn(0.0006);
    Transform.px[e] += 0.01;
    const a = step(sim, tracker);
    assert.deepEqual(a.rows, [e], "the walk is sent");
    assert.ok(a.positionOnly.has(e), "as a position-only row (the turn is under the floor)");
    turn(0.0006);
    Transform.px[e] += 0.01;
    const b = step(sim, tracker);
    assert.deepEqual(b.rows, [e]);
    assert.ok(!b.positionOnly.has(e), "1.2e-3 of turn since the last rotation sent: a full row");
  });

  it("a move at or past the floor is sent; scale compares exactly", () => {
    const { sim, tracker, e } = setup(0.001, 0.001);
    Transform.pz[e] -= 0.001;
    assert.deepEqual(step(sim, tracker).rows, [e], "exactly 1 mm");
    Transform.sx[e] = 1.0000001;
    assert.deepEqual(step(sim, tracker).rows, [e], "any scale change");
  });

  it("with no floor every change is sent", () => {
    const { sim, tracker, e } = setup(0, 0);
    Transform.px[e] += 1e-5; // 10 µm: well under any floor, and representable in float32 at 10 m
    assert.deepEqual(step(sim, tracker).rows, [e]);
  });
});
