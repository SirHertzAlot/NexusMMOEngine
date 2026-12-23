/**
 * Presence service (PR1): objects wake when an observer comes within reach and sleep after
 * the observers have been gone a while, with hysteresis against flicker. A fake kind spawns
 * one bare entity per record at its home.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { entityExists } from "bitecs";
import * as C from "../src/components.js";
import { engineDefaults } from "@mmo-engine/rules";
import { Transform } from "../src/index.js";
import { fakeKind, INTEREST, observerAt, setup, TICK_HZ } from "./presence-helpers.js";

const R = INTEREST.leaveM + engineDefaults().presence.wakeMarginM; // 152 m

test("a record wakes when an observer comes within its radius, and not beyond", () => {
  const { sim, observers, presence, rules, run } = setup();
  const kind = fakeKind();
  presence.registerKind(kind);
  const near = presence.add("fake", "near", 0, 0, 1, 1);
  const far = presence.add("fake", "far", 1000, 0, 2, 1);
  observers.push(observerAt(sim, R - 1, 0)); // within R of "near"; "far" is 1000 - (R - 1) away
  run(rules.everyTicks);
  assert.equal(presence.liveEids(near).length, 1);
  assert.equal(presence.liveEids(far).length, 0);
  Transform.px[observers[0]!] = 1000 - R - 1; // just beyond "far"
  run(rules.everyTicks);
  assert.equal(presence.liveEids(far).length, 0, "one metre beyond the radius: still dormant");
});

test("an observer appearing inside range wakes it within one check", () => {
  const { sim, observers, presence, rules, run } = setup();
  presence.registerKind(fakeKind());
  const r = presence.add("fake", "a", 50, 50, 1, 1);
  run(3);
  observers.push(observerAt(sim, 50, 50)); // a login or a teleport onto it
  run(rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 1);
});

test("it sleeps only after the stillness delay, and its entity is gone", () => {
  const { sim, observers, presence, rules, run } = setup();
  presence.registerKind(fakeKind());
  const r = presence.add("fake", "a", 0, 0, 1, 1);
  const o = observerAt(sim, 0, 0);
  observers.push(o);
  run(rules.everyTicks);
  const [e] = presence.liveEids(r);
  assert.ok(e !== undefined);
  Transform.px[o] = R + rules.hysteresisM + 1;
  const delay = rules.stillnessSeconds * TICK_HZ;
  run(delay - rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 1, "still awake before the delay");
  run(2 * rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 0, "asleep after it");
  assert.equal(entityExists(sim.ecs, e!), false);
  assert.equal(presence.stats().dormant, 1);
});

test("hysteresis stops flicker at the edge", () => {
  const { sim, observers, presence, rules, run } = setup();
  const kind = fakeKind();
  presence.registerKind(kind);
  presence.add("fake", "a", 0, 0, 1, 1);
  const o = observerAt(sim, R - 1, 0);
  observers.push(o);
  for (let t = 0; t < 600; t += rules.everyTicks) {
    Transform.px[o] = (t / rules.everyTicks) % 2 === 0 ? R - 1 : R + rules.hysteresisM - 1;
    run(rules.everyTicks);
  }
  assert.equal(kind.woken, 1);
  assert.equal(kind.slept, 0);
});

test("a busy object does not sleep", () => {
  const busy = new Set<number>();
  const { sim, observers, presence, run } = setup();
  presence.registerKind(fakeKind({ busy }));
  const r = presence.add("fake", "a", 0, 0, 1, 1);
  const o = observerAt(sim, 0, 0);
  observers.push(o);
  run(15);
  busy.add(presence.liveEids(r)[0]!);
  Transform.px[o] = 5000;
  run(20 * TICK_HZ);
  assert.equal(presence.liveEids(r).length, 1);
});

test("the far-visible wake radius is farM plus the margin", () => {
  const { presence, rules } = setup();
  assert.equal(presence.defaultWakeRadiusM(true), INTEREST.farM! + rules.wakeMarginM);
  assert.equal(presence.defaultWakeRadiusM(false), INTEREST.leaveM + rules.wakeMarginM);
});

test("a member removed by another system leaves the record; emptied, it is dormant until the next visit", () => {
  const { sim, observers, presence, rules, run } = setup();
  presence.registerKind(fakeKind());
  const r = presence.add("fake", "a", 0, 0, 1, 1);
  observers.push(observerAt(sim, 0, 0));
  run(rules.everyTicks);
  sim.despawn(presence.liveEids(r)[0]!);
  run(rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 0);
  assert.equal(presence.stats().dormant, 1);
  run(5 * rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 0, "not woken again while the observer is still there");
  Transform.px[observers[0]!] = 5000; // everyone leaves; it re-arms
  run(rules.everyTicks);
  Transform.px[observers[0]!] = 0; // and comes back
  run(rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 1, "woken on the next visit");
});

test("a record waits for its ground: no wake while its home chunk is not loaded", () => {
  let ready = false;
  const { sim, observers, presence, rules, run } = setup({}, { groundReady: () => ready });
  presence.registerKind(fakeKind());
  const r = presence.add("fake", "a", 10, 0, 1, 1);
  observers.push(observerAt(sim, 0, 0));
  run(rules.everyTicks * 3);
  assert.equal(presence.liveEids(r).length, 0);
  ready = true;
  run(rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 1);
});

test("a member id another entity has taken over is not the pack's: its sleep leaves that entity alone", () => {
  const { sim, observers, presence, rules, run } = setup({ stillnessSeconds: 0 });
  presence.registerKind(fakeKind());
  const r = presence.add("fake", "a", 10, 0, 1, 2);
  const o = observerAt(sim, 0, 0);
  observers.push(o);
  run(rules.everyTicks);
  const [gone] = presence.liveEids(r);
  sim.despawn(gone!);
  const stranger = sim.spawn();
  assert.equal(stranger, gone, "precondition: the id was recycled");
  C.Transform.px[o] = 5000;
  run(rules.everyTicks * 2);
  assert.equal(presence.liveEids(r).length, 0, "the pack slept");
  assert.ok(entityExists(sim.ecs, stranger), "the stranger is still there");
});
