/**
 * Presence service and the open world's wild packs (PR1): a chunk's packs become records when it
 * loads, a reload reuses them, an unload drops nothing, and a chunk with an awake pack is held.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { engineDefaults } from "@mmo-engine/rules";
import { SimWorld } from "../src/world.js";
import { CreatureSystem } from "../src/creatures.js";
import { loadGameRules } from "../src/rules/boot.js";
import { parseBiomeRegistry } from "../src/procgen/biome-registry.js";
import { WildCreatures } from "../src/procgen/wild-creatures.js";
import { PresenceSystem } from "../src/presence/presence-system.js";
import { createCreatureKind } from "../src/presence/creature-kind.js";
import * as C from "../src/components.js";
import { INTEREST, observerAt } from "./presence-helpers.js";

const game = loadGameRules();
const CHUNK = 64;

function setup() {
  SimWorld.resetEntityCursorForTesting();
  const sim = new SimWorld();
  const creatures = new CreatureSystem({ creatures: game.rules.creatures.creatures, bases: game.rules.items.bases });
  const observers: number[] = [];
  const rules = engineDefaults().presence;
  const presence = new PresenceSystem({ rules, interest: INTEREST, observers: () => observers, tickHz: 30 });
  presence.registerKind(createCreatureKind({
    creatures, rules: game.rules.creatures.creatures, settlements: () => [], timeOfDay: () => null, tickHz: 30,
    legSeconds: rules.creatureLegSeconds, wakeRadiusM: (f: boolean) => presence.defaultWakeRadiusM(f),
  }));
  const registry = parseBiomeRegistry({ version: 1, biomes: { forest: { name: "Forest", creatures: { packsPerKm2: 1e6 / (CHUNK * CHUNK), table: [{ kind: "goblin", weight: 1, pack: [2, 3] }] } } } });
  const wild = new WildCreatures({ registry, spawner: creatures, seed: 1, chunkWorldSize: CHUNK, biomeAt: () => "forest", presence });
  const run = (n: number) => { for (let i = 0; i < n; i++) { sim.beginTick(sim.currentTick + 1); presence.step(sim, 1 / 30); creatures.step(sim); } };
  return { sim, creatures, presence, observers, wild, run, rules };
}

test("chunk load creates records, not creatures", () => {
  const { sim, creatures, presence, wild } = setup();
  wild.load(sim, 0, 0);
  assert.ok(presence.stats().records >= 1);
  assert.equal([...creatures.entities()].length, 0);
});

test("reloading a chunk reuses its records: no duplicates", () => {
  const { sim, creatures, presence, observers, wild, run, rules } = setup();
  wild.load(sim, 0, 0);
  const n = presence.stats().records;
  wild.unload(sim, 0, 0);
  wild.load(sim, 0, 0);
  assert.equal(presence.stats().records, n);
  observers.push(observerAt(sim, 32, 32));
  run(rules.everyTicks);
  const live = [...creatures.entities()].length;
  let members = 0;
  for (let r = 0; r < presence.store.count; r++) members += presence.store.members[r]!;
  assert.equal(live, members, "each pack once");
});

test("unload drops nothing: a dormant pack wakes when an observer returns", () => {
  const { sim, presence, observers, wild, run, rules } = setup();
  wild.load(sim, 0, 0);
  wild.unload(sim, 0, 0);
  observers.push(observerAt(sim, 32, 32));
  run(rules.everyTicks);
  assert.ok(presence.stats().awake >= 1);
});

test("a chunk with an awake pack is held; once it sleeps the chunk is released", () => {
  const { sim, creatures, presence, observers, wild, run, rules } = setup();
  wild.load(sim, 0, 0);
  const o = observerAt(sim, 32, 32);
  observers.push(o);
  run(rules.everyTicks);
  const live = [...creatures.entities()];
  assert.ok(live.length >= 1);
  const cx = Math.floor(C.Transform.px[live[0]!]! / CHUNK), cz = Math.floor(C.Transform.pz[live[0]!]! / CHUNK);
  assert.equal(wild.holds(cx, cz), true, "the chunk a live member stands in is held");
  C.Transform.px[o] = 100_000;
  run((rules.stillnessSeconds + 2) * 30);
  assert.equal(presence.stats().awake, 0);
  assert.equal(wild.holds(cx, cz), false);
});
