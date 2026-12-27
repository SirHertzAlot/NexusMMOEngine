/**
 * Interest rules (PR2): distance rings for update rates and the transform noise floor.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contentPath } from "@mmo-engine/test-paths";
import { loadRules, parseRules, RulesError } from "../src/index.js";

const OUR_RULES = contentPath("rules");

const refuses = (interest: unknown, path: RegExp): void =>
  assert.throws(
    () => parseRules({ interest }),
    (e: unknown) => e instanceof RulesError && e.issues.some((i) => i.file === "interest.json" && path.test(i.path + " " + i.message)),
  );

describe("interest rules (content/rules/interest.json)", () => {
  it("our file has the approved rings and the 1 mm floor", () => {
    const r = loadRules(OUR_RULES).interest;
    assert.deepEqual(r.rings, [
      { beyondM: 32, every: 2 },
      { beyondM: 64, every: 4 },
      { beyondM: 96, every: 8 },
    ]);
    assert.equal(r.noiseFloorM, 0.001);
    assert.equal(r.noiseFloorQuat, 0.001);
  });

  it("absent: no rings (every tick) and the default floor", () => {
    const r = parseRules({}).interest;
    assert.equal(r.rings, undefined);
    assert.equal(r.noiseFloorM, 0.001);
    assert.equal(r.noiseFloorQuat, 0.001);
  });

  it("refuses rings out of order, a rate past the history, and a negative floor", () => {
    refuses({ rings: [{ beyondM: 64, every: 2 }, { beyondM: 32, every: 4 }] }, /rings/);
    refuses({ rings: [{ beyondM: 32, every: 9 }] }, /every/);
    refuses({ rings: [{ beyondM: 32, every: 0 }] }, /every/);
    refuses({ noiseFloorM: -0.1 }, /noiseFloorM/);
  });
});
