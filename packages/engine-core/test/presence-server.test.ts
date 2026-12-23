/**
 * Presence service wiring (PR1): scene creature nodes become records (not entities), the
 * observers include bots only when the rules say so, and the creatures the service woke are
 * remembered in the store's meta table so the next boot clears them like scene spawns.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { entityExists } from "bitecs";
import { engineDefaults } from "@mmo-engine/rules";
import { parseSpawnTableJSON } from "@mmo-engine/scatter";
import { SimWorld } from "../src/world.js";
import { CreatureSystem } from "../src/creatures.js";
import { loadGameRules } from "../src/rules/boot.js";
import { spawnScene, type SceneMeta } from "../src/scene-spawn.js";
import { PresenceSystem, presenceObservers } from "../src/presence/presence-system.js";
import { addCreaturePack, createCreatureKind } from "../src/presence/creature-kind.js";
import { INTEREST, observerAt } from "./presence-helpers.js";

const game = loadGameRules();
const table = parseSpawnTableJSON({ version: 1, archetypes: { oak: { asset: "oak" } } });
const doc = (nodes: unknown[]) => ({ version: 1, name: "t", kind: "arena", nodes });

function setup(meta?: SceneMeta) {
  SimWorld.resetEntityCursorForTesting();
  const sim = new SimWorld();
  const creatures = new CreatureSystem({ creatures: game.rules.creatures.creatures, bases: game.rules.items.bases });
  const observers: number[] = [];
  const rules = engineDefaults().presence;
  const presence = new PresenceSystem({ rules, interest: INTEREST, observers: () => observers, tickHz: 30, meta });
  presence.registerKind(createCreatureKind({
    creatures, rules: game.rules.creatures.creatures, settlements: () => [], timeOfDay: () => null, tickHz: 30,
    legSeconds: rules.creatureLegSeconds, wakeRadiusM: (f: boolean) => presence.defaultWakeRadiusM(f),
  }));
  const deps = { sim, creatures, presence: { addPack: (key: string, kind: string, x: number, z: number, size?: readonly [number, number]) => addCreaturePack(presence, key, kind, x, z, { size }) }, table: () => table, groundHeightAt: () => 0 };
  const run = (n: number) => { for (let i = 0; i < n; i++) { sim.beginTick(sim.currentTick + 1); presence.step(sim, 1 / 30); creatures.step(sim); } };
  return { sim, creatures, presence, observers, deps, run, rules };
}

const camp = { id: "camp", prefab: "camps/goblin", transform: { position: [20, 0, -10] }, components: { Spawner: { creature: "goblin", respawnSeconds: 60 } } };

test("a scene creature node becomes a record, not entities", () => {
  const { creatures, presence, deps } = setup();
  const r = spawnScene(doc([camp]) as never, deps);
  const entry = r.spawned.find((s) => s.id === "camp")!;
  assert.deepEqual(entry.entities, []);
  assert.equal(typeof entry.record, "number");
  assert.equal([...creatures.entities()].length, 0);
  assert.equal(presence.stats().dormant, 1);
});

test("without the service the node spawns its pack as before", () => {
  const { creatures, deps } = setup();
  const { presence: _off, ...without } = deps;
  const r = spawnScene(doc([camp]) as never, without);
  assert.ok(r.spawned.find((s) => s.id === "camp")!.entities.length >= 1);
  assert.ok([...creatures.entities()].length >= 1);
});

test("the node resolves to its live creatures once woken", () => {
  const { sim, presence, observers, deps, run, rules } = setup();
  const r = spawnScene(doc([camp]) as never, deps);
  const rec = r.spawned.find((s) => s.id === "camp")!.record!;
  observers.push(observerAt(sim, 20, -10));
  run(rules.everyTicks);
  assert.ok(presence.liveEids(rec).length >= 1);
});

test("bots observe only when the rules say so", () => {
  assert.deepEqual(presenceObservers([1, 2], [7], true), [1, 2, 7]);
  assert.deepEqual(presenceObservers([1, 2], [7], false), [1, 2]);
});

test("woken creatures are remembered in the meta table, and cleared at the next boot", () => {
  const kv = new Map<string, string>();
  const meta: SceneMeta = { getMeta: (k) => kv.get(k) ?? null, setMeta: (k, v) => void kv.set(k, v) };
  const { sim, presence, observers, deps, run, rules } = setup(meta);
  const rec = spawnScene(doc([camp]) as never, deps).spawned.find((s) => s.id === "camp")!.record!;
  observers.push(observerAt(sim, 20, -10));
  run(rules.everyTicks);
  const eids = [...presence.liveEids(rec)];
  assert.ok(eids.length >= 1);
  const saved = JSON.parse(kv.get("presence:live") ?? "[]") as string[];
  assert.deepEqual(saved.sort(), eids.map((e) => sim.wireId(e).toString()).sort());
  // The next boot, restored from the snapshot with those creatures in it: they are removed.
  const second = new PresenceSystem({ rules, interest: INTEREST, observers: () => [], tickHz: 30, meta });
  second.clearPrevious(sim);
  for (const e of eids) assert.equal(entityExists(sim.ecs, e), false, "the restored creature is gone");
});

test("a creature that slept stays on the meta list until the next save (a crash in between leaves no ghost)", () => {
  const kv = new Map<string, string>();
  const meta: SceneMeta = { getMeta: (k) => kv.get(k) ?? null, setMeta: (k, v) => void kv.set(k, v) };
  const { sim, presence, observers, deps, run, rules } = setup(meta);
  const rec = spawnScene(doc([camp]) as never, deps).spawned.find((s) => s.id === "camp")!.record!;
  const o = observerAt(sim, 20, -10);
  observers.push(o);
  run(rules.everyTicks);
  const wires = presence.liveEids(rec).map((e) => sim.wireId(e).toString()).sort();
  assert.ok(wires.length >= 1);
  observers.length = 0;
  run((rules.stillnessSeconds + 2) * 30);
  assert.equal(presence.liveEids(rec).length, 0, "precondition: the pack slept");
  const listed = JSON.parse(kv.get("presence:live") ?? "[]") as string[];
  for (const w of wires) assert.ok(listed.includes(w), "still listed: the last snapshot may hold it");
  presence.onSaved(sim);
  assert.deepEqual(JSON.parse(kv.get("presence:live") ?? "[]"), [], "after a save, only what is live");
});
