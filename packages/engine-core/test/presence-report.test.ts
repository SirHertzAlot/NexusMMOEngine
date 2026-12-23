/**
 * Presence service, the threshold report (PR1): what each kind costs the tick now (its systems'
 * time, by its share of their entities), and the costly systems no kind covers yet.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { presenceReport } from "../src/presence/report.js";
import type { PresenceStats } from "../src/presence/presence-system.js";

const stats: PresenceStats = {
  records: 10, awake: 2, dormant: 8, awakeUnits: 6, budgetUnits: 2000,
  byKind: { creature: { awake: 2, dormant: 8, awakeMembers: 6 } },
};
const timings = [
  { name: "creatures", avg: 1.2, max: 2, ran: 120 },
  { name: "crowd", avg: 0.3, max: 1, ran: 120 },
  { name: "living-x", avg: 0.9, max: 1, ran: 120 },
  { name: "presence", avg: 0.01, max: 0.1, ran: 8 },
];
const kinds = [{ id: "creature", systems: ["creatures", "crowd"] }];

test("a costly system no kind covers is flagged", () => {
  const r = presenceReport({ stats, timings, kinds, thresholdMs: 0.5, entitiesOf: () => 12 });
  assert.deepEqual(r.flags, ["living-x"]);
});

test("a kind's cost is its systems' time by its share of their entities", () => {
  const r = presenceReport({ stats, timings, kinds, thresholdMs: 0.5, entitiesOf: (s: string) => (s === "creatures" ? 12 : undefined) });
  const share = 6 / 12;
  assert.ok(Math.abs(r.byKind.creature!.estimatedMs - (1.2 + 0.3) * share) < 1e-9);
  assert.equal(r.byKind.creature!.awake, 2);
  assert.equal(r.budgetUnits, 2000);
});

test("an unknown population counts the whole system", () => {
  const r = presenceReport({ stats, timings, kinds, thresholdMs: 0.5, entitiesOf: () => undefined });
  assert.ok(Math.abs(r.byKind.creature!.estimatedMs - 1.5) < 1e-9);
});

test("a kind with nothing awake costs nothing, whatever its systems cost", () => {
  const asleep: PresenceStats = { ...stats, awake: 0, dormant: 10, awakeUnits: 0, byKind: { creature: { awake: 0, dormant: 10, awakeMembers: 0 } } };
  const r = presenceReport({ stats: asleep, timings, kinds, thresholdMs: 0.5, entitiesOf: () => 0 });
  assert.equal(r.byKind.creature!.estimatedMs, 0);
});
