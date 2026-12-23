/**
 * Presence service, the creature kind (PR1): the placement formula, packs waking where it
 * says, the idle rule (no escaping a fight, a dead creature waits for its respawn), raids
 * waking dormant raiders, and woken creatures' needs.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { CreaturesSchema, engineDefaults, type CreaturesRules } from "@mmo-engine/rules";
import { SimWorld } from "../src/world.js";
import * as C from "../src/components.js";
import { CreatureSystem, type RaidSettlement } from "../src/creatures.js";
import { loadGameRules } from "../src/rules/boot.js";
import { PresenceSystem } from "../src/presence/presence-system.js";
import { addCreatureRecord, createCreatureKind, creaturePlacement } from "../src/presence/creature-kind.js";
import { INTEREST, observerAt } from "./presence-helpers.js";

const game = loadGameRules();
const TICK_HZ = 30;

function rules(): CreaturesRules["creatures"] {
  return CreaturesSchema.parse({
    creatures: {
      deer: { name: "Deer", health: 60, aggroRadius: 8, leashRadius: 60, respawnSeconds: 60, weapons: ["bite"], pack: [3, 3], behavior: { temperament: "flee", noticeM: 1, wanderM: 30, activity: "diurnal" } },
      raider: { name: "Raider", health: 80, aggroRadius: 8, leashRadius: 60, respawnSeconds: 60, weapons: ["bite"], pack: [1, 1], behavior: { temperament: "raid", noticeM: 1, raid: { rangeM: 500, minStructures: 1, hungerSeconds: 10 } } },
    },
  }).creatures;
}

const base = { homeX: 100, homeZ: -40, seed: 12345, member: 0, members: 3, grazing: true, wanderM: 30, activity: "diurnal", tickHz: TICK_HZ, legSeconds: 180 };

function world(tod: number | null, settlements: RaidSettlement[] = []) {
  SimWorld.resetEntityCursorForTesting();
  const sim = new SimWorld();
  const creatures = new CreatureSystem({ creatures: rules(), bases: game.rules.items.bases, timeOfDay: () => tod, steer: false, settlements: () => settlements });
  const observers: number[] = [];
  const presRules = engineDefaults().presence;
  const presence = new PresenceSystem({ rules: presRules, interest: INTEREST, observers: () => observers, tickHz: TICK_HZ });
  presence.registerKind(createCreatureKind({
    creatures,
    rules: rules(),
    settlements: () => settlements,
    timeOfDay: () => tod,
    tickHz: TICK_HZ,
    legSeconds: presRules.creatureLegSeconds,
    wakeRadiusM: (far: boolean) => presence.defaultWakeRadiusM(far),
  }));
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      sim.beginTick(sim.currentTick + 1);
      presence.step(sim, 1 / TICK_HZ);
      creatures.step(sim);
    }
  };
  return { sim, creatures, presence, observers, run, presRules };
}

test("placement is deterministic, and the seed matters", () => {
  const p = { ...base, tick: 9000, timeOfDay: 0.5 };
  assert.deepEqual(creaturePlacement(p), creaturePlacement(p));
  assert.notDeepEqual(creaturePlacement(p), creaturePlacement({ ...p, seed: 12346 }));
});

test("asleep near home outside its activity hours", () => {
  const at = creaturePlacement({ ...base, tick: 9000, timeOfDay: 0.1 });
  assert.equal(at.asleep, true);
  assert.ok(Math.hypot(at.x - base.homeX, at.z - base.homeZ) <= 22, "within its pack spread of home");
});

test("found mid-walk, within its home range", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const at = creaturePlacement({ ...base, tick: i * 2777, timeOfDay: 0.5 });
    assert.equal(at.asleep, false);
    assert.ok(Math.hypot(at.x - base.homeX, at.z - base.homeZ) <= base.wanderM + 22, `tick ${i * 2777}`);
    seen.add(`${at.x.toFixed(2)},${at.z.toFixed(2)}`);
  }
  assert.ok(seen.size > 40, "not always the same spot");
});

test("a woken pack stands where the formula says, at full health", () => {
  const { sim, presence, observers, run, presRules } = world(0.5);
  const r = addCreatureRecord(presence, "deer:a", "deer", 100, -40, 12345, 3, true);
  run(10);
  observers.push(observerAt(sim, 100, -40));
  run(presRules.everyTicks);
  const eids = presence.liveEids(r);
  assert.equal(eids.length, 3);
  const tick = presence.wokenAt(r);
  for (let m = 0; m < 3; m++) {
    const want = creaturePlacement({ ...base, member: m, tick, timeOfDay: 0.5 });
    const e = eids[m]!;
    assert.ok(Math.abs(C.Transform.px[e]! - want.x) < 1e-3 && Math.abs(C.Transform.pz[e]! - want.z) < 1e-3, `member ${m}`);
    assert.equal(C.Health.current[e], C.Health.max[e]);
  }
});

test("a hurt creature whose fight is over sleeps (it heals while dormant)", () => {
  const { sim, presence, observers, run, presRules } = world(0.5);
  const r = addCreatureRecord(presence, "deer:a", "deer", 0, 0, 1, 3, true);
  const o = observerAt(sim, 0, 0);
  observers.push(o);
  run(presRules.everyTicks);
  const e = presence.liveEids(r)[0]!;
  C.Health.current[e] = C.Health.max[e]! - 1;
  C.Transform.px[o] = 5000;
  run((presRules.stillnessSeconds + 2) * TICK_HZ);
  assert.equal(presence.liveEids(r).length, 0);
});

test("a fight cannot be escaped: a raiding creature does not sleep", () => {
  const town: RaidSettlement = { x: 300, z: 0, size: 5, radius: 40 };
  const { presence, creatures, run, presRules } = world(0.5, [town]);
  const r = addCreatureRecord(presence, "raider:a", "raider", 0, 0, 7, 1, false);
  run(11 * TICK_HZ);
  const e = presence.liveEids(r)[0]!;
  assert.equal(creatures.modeOf(e), "raid");
  run((presRules.stillnessSeconds + 2) * TICK_HZ);
  assert.equal(creatures.modeOf(e), "raid", "still raiding (precondition)");
  assert.equal(presence.liveEids(r).length, 1, "not slept mid-raid");
});

test("a dead creature waits for its respawn, then sleeps", () => {
  const { sim, creatures, presence, observers, run, presRules } = world(0.5);
  const r = addCreatureRecord(presence, "deer:a", "deer", 0, 0, 1, 1, false);
  const o = observerAt(sim, 0, 0);
  observers.push(o);
  run(presRules.everyTicks);
  const e = presence.liveEids(r)[0]!;
  C.Health.current[e] = 0; // dead, waiting on its respawn
  C.Transform.px[o] = 5000;
  run(20 * TICK_HZ);
  assert.equal(presence.liveEids(r).length, 1, "still there while dead");
  creatures.place(sim, e); // the DeathSystem's respawn: home, full health
  C.Health.current[e] = C.Health.max[e]!;
  run((presRules.stillnessSeconds + 1) * TICK_HZ);
  assert.equal(presence.liveEids(r).length, 0, "asleep once respawned and idle");
});

test("a raid wakes a dormant raider with no player anywhere", () => {
  const town: RaidSettlement = { x: 300, z: 0, size: 5, radius: 40 };
  const { presence, creatures, run } = world(0.5, [town]);
  const r = addCreatureRecord(presence, "raider:a", "raider", 0, 0, 7, 1, false);
  run(5);
  assert.equal(presence.liveEids(r).length, 0, "not hungry yet");
  run(11 * TICK_HZ);
  const eids = presence.liveEids(r);
  assert.equal(eids.length, 1, "woken by its raid");
  assert.equal(creatures.modeOf(eids[0]!), "raid");
});

test("woken creatures are neither starving nor asleep at noon", () => {
  const { sim, creatures, presence, observers, run, presRules } = world(0.5);
  const r = addCreatureRecord(presence, "deer:a", "deer", 0, 0, 3, 3, true);
  observers.push(observerAt(sim, 0, 0));
  run(presRules.everyTicks);
  for (const e of presence.liveEids(r)) {
    const st = creatures.livingSim.getState(e);
    assert.ok(st, "has a living state");
    assert.notEqual(st!.action, "sleeping");
    assert.ok(st!.hunger < 0.6, `hunger ${st!.hunger}`);
  }
});
