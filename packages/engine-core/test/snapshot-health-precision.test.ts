/**
 * Health rows at display precision (PF11): the client shows Math.round(health)
 * and treats health <= 0 as dead, so a health row is sent when the rounded
 * value changes, health crosses zero, or the maximum changes; not for every
 * fraction of a point an injured body part heals in a tick.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { addComponent } from "bitecs";
import { DeltaTracker, Health, SimWorld } from "../src/index.js";

function setup(current: number, max = 100): { sim: SimWorld; e: number; tracker: DeltaTracker; tick: (hp: number, mx?: number) => boolean } {
  const sim = new SimWorld();
  const e = sim.spawn();
  addComponent(sim.ecs, Health, e);
  Health.current[e] = current;
  Health.max[e] = max;
  const tracker = new DeltaTracker();
  tracker.commit(sim);
  sim.endTick();
  const tick = (hp: number, mx = Health.max[e]): boolean => {
    Health.current[e] = hp;
    Health.max[e] = mx;
    const sent = tracker.diff(sim, new Set()).healths.includes(e);
    tracker.commit(sim);
    return sent;
  };
  return { sim, e, tracker, tick };
}

test("healing by fractions sends a row only when the shown value changes", () => {
  const { tick } = setup(90.2);
  let sent = 0;
  let hp = 90.2;
  for (let i = 0; i < 300; i++) {
    hp += 0.01; // 0.3 HP a second at 30 Hz: 90.2 to 93.2 over 10 s
    if (tick(hp)) sent++;
  }
  assert.equal(sent, 3, "one row per whole point shown (91, 92, 93)");
});

test("the row that is sent carries the exact value", () => {
  const { e, tick } = setup(49.4);
  assert.equal(tick(49.45), false);
  assert.equal(tick(49.55), true);
  assert.ok(Math.abs(Health.current[e] - 49.55) < 1e-4);
});

test("crossing zero is always sent, even within the same shown value", () => {
  const { tick } = setup(0.3);
  assert.equal(tick(0.2), false, "0.3 to 0.2 both show 0 and both are alive");
  assert.equal(tick(0), true, "dead now: the client must know");
  assert.equal(tick(0.1), true, "alive again");
});

test("a change of the maximum is always sent", () => {
  const { tick } = setup(50, 100);
  assert.equal(tick(50, 100.2), true);
});

test("a hit of a whole point or more is sent at once", () => {
  const { tick } = setup(80);
  assert.equal(tick(79), true);
  assert.equal(tick(55.3), true);
});
