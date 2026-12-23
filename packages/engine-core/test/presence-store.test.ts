/**
 * Presence store (PR1): the records the presence service keeps for objects that may sleep.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { PresenceState, PresenceStore } from "../src/presence/store.js";

test("add is idempotent by key", () => {
  const s = new PresenceStore(8);
  const a = s.add("a", 0, 1, 2, 7, 3);
  assert.equal(s.add("a", 0, 1, 2, 7, 3), a);
  assert.equal(s.count, 1);
  assert.equal(s.find("a"), a);
  assert.equal(s.find("b"), -1);
});

test("columns hold what was added", () => {
  const s = new PresenceStore(8);
  const id = s.add("a", 2, 1, 2, 7, 3);
  assert.equal(s.kind[id], 2);
  assert.equal(s.homeX[id], 1);
  assert.equal(s.homeZ[id], 2);
  assert.equal(s.seed[id], 7);
  assert.equal(s.members[id], 3);
  assert.equal(s.state[id], PresenceState.Dormant);
});

test("the store lives on one SharedArrayBuffer", () => {
  const s = new PresenceStore(8);
  const id = s.add("a", 0, 12.5, 2, 7, 3);
  assert.ok(s.buffer instanceof SharedArrayBuffer);
  const again = PresenceStore.view(s.buffer, 8);
  assert.equal(again.homeX[id], 12.5);
});

test("a full store throws", () => {
  const s = new PresenceStore(2);
  s.add("a", 0, 0, 0, 0, 1);
  s.add("b", 0, 0, 0, 0, 1);
  assert.throws(() => s.add("c", 0, 0, 0, 0, 1), { name: "RangeError", message: /presence store full/ });
});
