/**
 * Presence service (PR1): the awake budget sleeps the least relevant idle objects first and
 * never touches what is near a player or busy; due checks wake records whatever the observers
 * and the budget (a raid); the same inputs give the same sequence of wakes and sleeps.
 */

import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/components.js";
import { engineDefaults } from "@mmo-engine/rules";
import { SimWorld, Transform } from "../src/index.js";
import { PresenceSystem } from "../src/presence/presence-system.js";
import { fakeKind, INTEREST, observerAt, setup } from "./presence-helpers.js";

test("over budget the furthest idle records sleep first", () => {
  const { sim, observers, presence, rules, run } = setup({ budgetUnits: 3, neverEvictM: 48 });
  presence.registerKind(fakeKind());
  const ids = [10, 60, 70, 80, 90].map((d, i) => presence.add("fake", `r${i}`, d, 0, i, 1));
  observers.push(observerAt(sim, 0, 0));
  // Wake all five past the budget by raising it, then lower it back.
  presence.setBudgetUnits(100);
  run(rules.everyTicks);
  assert.equal(presence.stats().awake, 5);
  presence.setBudgetUnits(3);
  run(rules.everyTicks);
  const awake = ids.filter((r) => presence.liveEids(r).length > 0);
  assert.deepEqual(awake, [ids[0], ids[1], ids[2]], "the 80 and 90 m records sleep");
});

test("nothing near or busy is evicted, even far over budget", () => {
  const busy = new Set<number>();
  const { sim, observers, presence, rules, run } = setup({ budgetUnits: 100, neverEvictM: 48 });
  presence.registerKind(fakeKind({ busy }));
  const a = presence.add("fake", "a", 10, 0, 1, 1);
  const b = presence.add("fake", "b", 20, 0, 2, 1);
  const c = presence.add("fake", "c", 140, 0, 3, 1);
  observers.push(observerAt(sim, 0, 0));
  run(rules.everyTicks);
  busy.add(presence.liveEids(c)[0]!);
  presence.setBudgetUnits(1);
  run(4 * rules.everyTicks);
  for (const r of [a, b, c]) assert.equal(presence.liveEids(r).length, 1);
});

test("wakes wait for the budget, nearest first", () => {
  const { sim, observers, presence, rules, run } = setup({ budgetUnits: 2 });
  presence.registerKind(fakeKind());
  const far = presence.add("fake", "far", 30, 0, 1, 1);
  const near = presence.add("fake", "near", 10, 0, 2, 1);
  const mid = presence.add("fake", "mid", 20, 0, 3, 1);
  observers.push(observerAt(sim, 0, 0));
  run(rules.everyTicks);
  assert.equal(presence.liveEids(near).length, 1);
  assert.equal(presence.liveEids(mid).length, 1);
  assert.equal(presence.liveEids(far).length, 0);
});

test("a due wake ignores the observers and the budget", () => {
  const { presence, rules, run } = setup({ budgetUnits: 0 });
  const kind = { ...fakeKind({ id: "raider" }), due: (_s: unknown, _r: number, tick: number) => (tick >= 90 ? "wake" as const : 90) };
  presence.registerKind(kind);
  const r = presence.add("raider", "a", 5000, 5000, 1, 1);
  run(89);
  assert.equal(presence.liveEids(r).length, 0);
  run(rules.everyTicks);
  assert.equal(presence.liveEids(r).length, 1);
});

test("same inputs give the same sequence of wakes and sleeps", () => {
  const once = (): string => {
    const events: string[] = [];
    const sim = new SimWorld();
    const obs: number[] = [];
    const presence = new PresenceSystem({
      rules: { ...engineDefaults().presence, budgetUnits: 60 },
      interest: INTEREST,
      observers: () => obs,
      tickHz: 30,
      onEvent: (t, r, what) => events.push(`${t}:${r}:${what}`),
    });
    presence.registerKind(fakeKind());
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < 200; i++) presence.add("fake", `r${i}`, (rnd() - 0.5) * 2000, (rnd() - 0.5) * 2000, i, 1);
    for (let i = 0; i < 6; i++) obs.push(observerAt(sim, (rnd() - 0.5) * 2000, (rnd() - 0.5) * 2000));
    for (let t = 0; t < 3000; t++) {
      for (let i = 0; i < obs.length; i++) {
        Transform.px[obs[i]!] = Transform.px[obs[i]!]! + Math.cos(i + t * 0.002) * 4;
        Transform.pz[obs[i]!] = Transform.pz[obs[i]!]! + Math.sin(i * 2 + t * 0.003) * 4;
      }
      sim.currentTick++;
      presence.step(sim, 1 / 30);
    }
    assert.ok(events.length > 20, `something happened (${events.length} events)`);
    return events.join(",");
  };
  assert.equal(once(), once());
});

test("with the budget full, a check looks at no dormant record", () => {
  const { sim, observers, presence, rules, run } = setup({ budgetUnits: 1 });
  presence.registerKind(fakeKind());
  const first = presence.add("fake", "first", 5, 0, 1, 1);
  for (let i = 0; i < 50; i++) presence.add("fake", "w" + i, 10 + i, 0, 2 + i, 1);
  observers.push(observerAt(sim, 0, 0));
  run(rules.everyTicks);
  assert.equal(presence.liveEids(first).length, 1);
  run(rules.everyTicks);
  assert.equal(presence.lastWakeScan, 0);
});

test("with the budget full, a pack next to a player displaces a further idle one", () => {
  const { sim, observers, presence, rules, run } = setup({ budgetUnits: 1 });
  presence.registerKind(fakeKind());
  const far = presence.add("fake", "far", 300, 0, 1, 1);
  const a = observerAt(sim, 300, 0);
  observers.push(a);
  run(rules.everyTicks);
  assert.equal(presence.liveEids(far).length, 1);
  C.Transform.px[a] = 380; // 80 m off: still in sight, beyond neverEvictM
  const near = presence.add("fake", "near", 0, 0, 2, 1);
  observers.push(observerAt(sim, 0, 0));
  run(rules.everyTicks);
  assert.equal(presence.liveEids(near).length, 1, "the pack beside the new player woke");
  assert.equal(presence.liveEids(far).length, 0, "the further idle one made room");
});
