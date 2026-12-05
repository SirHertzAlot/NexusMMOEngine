/**
 * The mastery port and service, against the real system (`ES5q`, `ES5r`).
 *
 * `ES5q` made the host ask instead of reach: the gateway had held this
 * system, pulled an entity's skill *sheet* out of it, and then read and
 * wrote the sheet's own typed arrays —
 *
 *     sheet.value[i] = v;                       // the `skill` admin command
 *     for (let i = 0; i < sheet.value.length; i++) { ... }   // god mode
 *     rules.skills.map((k, i) => ({ ..., value: tenth(sheet.value[i]) }))
 *
 * — so a game whose progression is not a pair of flat arrays in rules order
 * could not be reached at all without faking that shape. `ES5r` then moved
 * the files here, which is why this test moved with them: the port and the
 * service are the engine's words, but the only thing that can be held to
 * them is a real implementation, and that is this package's.
 *
 * The other half stayed behind, in `engine-core`'s
 * `test/stats/progression-boundary.test.ts`: what the *host* may no longer
 * know. It reads the engine's own source, so it belongs to the engine.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadRules } from "@mmo-engine/rules";
import { PORTS } from "@mmo-engine/sdk";
import { type MasteryPort, type MasteryService, parseWorldCharacterState } from "@mmo-engine/engine-core";
import { MasterySystem } from "../src/mastery-system.js";
import { skillRowsOf } from "../src/mastery.js";

const rules = loadRules(fileURLToPath(new URL("../../../../content/rules", import.meta.url)));
const system = (): MasterySystem => new MasterySystem(rules.skills, () => 1000, rules.disciplines.disciplines);

/**
 * Compile-time gate: the system answers both demands in full.
 *
 * `openPorts` checks the methods at boot from the table row, which catches a
 * provider that is missing one — but only at run time, and only for the
 * names in the row. This is the other half: a member whose *signature* drifts
 * from the port fails `tsc` here instead of at a call site weeks later.
 */
type Conforms<T extends P, P> = T;
export type MasteryConformsToPort = Conforms<MasterySystem, MasteryPort>;
export type MasteryConformsToService = Conforms<MasterySystem, MasteryService>;

describe("the mastery port (ES5q)", () => {
  it("offers the port by name, so the gateway finds it in the tick list", () => {
    assert.deepEqual(system()[PORTS], ["mastery"]);
  });

  it("answers what a player is shown, so the host builds no message of its own", () => {
    const sys = system();
    const msg = sys.skillsMessage(1);
    assert.equal(msg.kind, "skills");
    assert.equal(msg.max, rules.skills.max);
    assert.deepEqual(
      msg.skills.map((k) => k.id),
      rules.skills.skills.map((k) => k.id),
      "every skill, in rules order",
    );
    assert.deepEqual(msg.disciplines, [], "a fresh sheet has earned none");
    assert.deepEqual(
      msg.toward?.map((d) => d.id),
      rules.disciplines.disciplines.map((d) => d.id),
      "and every discipline is still a goal",
    );
    // The stats message's lines are the same skills with their family, which
    // is what the client groups them by.
    const lines = sys.skillLines(1);
    assert.deepEqual(
      lines.map((l) => l.id),
      rules.skills.skills.map((k) => k.id),
    );
    assert.ok(
      lines.every((l) => typeof l.family === "string" && l.family.length > 0),
      "each line carries its rules family",
    );
    assert.equal(sys.skillMax(), rules.skills.max);
  });

  it("sets one skill and refuses one it has not got, which is the console's message", () => {
    const sys = system();
    const id = rules.skills.skills[0]?.id as string;
    assert.equal(sys.set(1, id, 12), null);
    assert.equal(sys.levelOf(1, id), 12);
    const refused = sys.set(1, "no-such-skill", 5);
    assert.ok(refused !== null && refused.includes("no skill \"no-such-skill\""), refused ?? "no refusal");
    assert.ok(refused.includes(id), "the refusal lists what there is");
    assert.equal(sys.levelOf(1, "no-such-skill"), 0, "an unknown skill is 0, not an error");
  });

  it("clamps to the ceiling and keeps the peak, as the sheet's arrays did", () => {
    const sys = system();
    const id = rules.skills.skills[0]?.id as string;
    assert.equal(sys.set(1, id, rules.skills.max + 50), null);
    assert.equal(sys.levelOf(1, id), rules.skills.max);
    assert.equal(sys.set(1, id, 3), null);
    const line = sys.skillLines(1).find((l) => l.id === id);
    assert.equal(line?.value, 3, "set outright, down as well as up");
    assert.equal(line?.peak, rules.skills.max, "but the peak is kept");
  });

  it("peaks every skill, which is what god mode asked the arrays for", () => {
    const sys = system();
    sys.peakAll(1);
    assert.ok(
      sys.skillLines(1).every((l) => l.value === rules.skills.max && l.peak === rules.skills.max),
      "every skill at the ceiling",
    );
  });

  it("trains from a use, and grants a lesson's points outside that curve", () => {
    const sys = system();
    const id = rules.skills.skills[0]?.id as string;
    sys.train(1, id, 1, -1, 1000);
    const trained = sys.levelOf(1, id);
    assert.ok(trained > 0, "one use is worth something");
    sys.grant(1, id, 5, 1000);
    assert.ok(sys.levelOf(1, id) > trained, "a lesson adds to it");
    // An unknown skill is not an error on either path: a game that dropped a
    // skill from its rules should not crash a gather or a lesson.
    sys.train(1, "no-such-skill", 1, -1, 1000);
    sys.grant(1, "no-such-skill", 5, 1000);
  });

  it("notes an item family's use, which is what familiarity is", () => {
    const sys = system();
    assert.equal(sys.familiarity(1, "sword"), 0);
    sys.useFamily(1, "sword", 1000);
    assert.equal(sys.familiarity(1, "sword"), rules.skills.familiarity.perUse);
  });
});

describe("the rows the host moves and does not read (ES5q)", () => {
  it("saves rows, and takes its own back", () => {
    const sys = system();
    const id = rules.skills.skills[0]?.id as string;
    assert.equal(sys.set(1, id, 40), null);
    const rows = sys.save(1);
    const other = system();
    other.load(2, rows);
    assert.equal(other.levelOf(2, id), 40, "the same progress, in another run");
  });

  it("keeps the rows it recognises and drops the rest, rather than refusing the record", () => {
    // The host used to validate these itself, in `parseWorldCharacterState`,
    // and a single bad row made the *whole* world record unusable — position,
    // gold and all. It checks that the payload is an object now and leaves
    // the rows to whatever wrote them, so what survives a corrupt row is
    // every row that was fine.
    const sys = system();
    const id = rules.skills.skills[0]?.id as string;
    const second = rules.skills.skills[1]?.id as string;
    sys.load(1, { [id]: [400, 400, 1000], [second]: "nonsense", "fam:sword": [250, 250, 1000], junk: [1, 2] });
    assert.equal(sys.levelOf(1, id), 40);
    assert.equal(sys.levelOf(1, second), 0);
    assert.equal(sys.familiarity(1, "sword"), 0.25);
  });

  it("a world record with an unreadable row is still that character's record", () => {
    // The behaviour this stage deliberately changes. `skills: { bad: 1 }` is
    // rows this game cannot read; the record carries a position and gold
    // too, and losing those because of one row was the old cost.
    const state = { x: 11, y: 0, z: 22, health: 90, stamina: 50 };
    const kept = parseWorldCharacterState({ state, skills: { bad: 1 } });
    assert.equal(kept?.state?.x, 11, "the record is usable");
    assert.deepEqual(kept?.skills, { bad: 1 }, "and the rows are passed on untouched");
    // Not an object at all is still a record from somewhere else, and the
    // host does reject that: it is a shape question, not a row question.
    assert.equal(parseWorldCharacterState({ state, skills: "junk" }), null);
    assert.equal(parseWorldCharacterState({ state, skills: [1, 2] }), null);
  });

  it("is not a thing to throw over: anything at all comes back as no rows", () => {
    for (const junk of [null, undefined, 7, "rows", [1, 2, 3], true]) {
      assert.deepEqual(skillRowsOf(junk), {}, JSON.stringify(junk) ?? "undefined");
    }
    const sys = system();
    sys.load(1, "not a sheet");
    assert.ok(sys.skillLines(1).every((l) => l.value === 0), "nothing learned, nothing thrown");
  });

  it("recall lets what went unused fade, which plain load does not", () => {
    const id = rules.skills.skills[0]?.id as string;
    const fresh = system();
    // Granted rather than set: what fades is what was *used* and then left,
    // so a skill the console wrote has no last use to count idle days from.
    fresh.grant(1, id, 60, 1000);
    const rows = fresh.save(1);
    const started = fresh.levelOf(1, id);
    const day = 86_400_000;

    const loaded = system();
    loaded.load(1, rows);
    const recalled = system();
    recalled.recall(1, rows, 1000 + 400 * day);
    assert.equal(loaded.levelOf(1, id), started, "rows off the world record are as fresh as the run");
    assert.ok(
      recalled.levelOf(1, id) < started,
      `rows off the character store fade with time away (got ${recalled.levelOf(1, id)} of ${started})`,
    );
    assert.ok(
      recalled.levelOf(1, id) >= started * rules.skills.decay.floorOfPeak - 0.001,
      "but no further than the rules' floor of the peak",
    );
  });

  it("trains rows for a character who is not here, and refuses a skill it has not got", () => {
    const sys = system();
    const id = rules.skills.skills[0]?.id as string;
    const rows = sys.trainSaved(null, id, 1, -1, 1000);
    assert.ok(rows !== null, "no saved rows at all is a character with nothing learned yet");
    const back = system();
    back.load(1, rows);
    assert.ok(back.levelOf(1, id) > 0, "the act counted");
    assert.equal(sys.trainSaved(rows, "no-such-skill", 1, -1, 1000), null, "and an unknown skill changes nothing");
  });
});
