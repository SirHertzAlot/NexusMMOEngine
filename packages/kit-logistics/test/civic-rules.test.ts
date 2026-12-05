/**
 * The civic rules: schema strictness, cross-reference checks, the loader,
 * and the three pure evaluators (survey bearings, anti-whale contribution
 * weight, safe escrow totals). Plus the gate that keeps the sample game's
 * place names out of the shipped source.
 *
 * This was `packages/rules/test/civic.test.ts` until `ES6e`, when the schema
 * followed its code out of the engine's rules package. What stayed behind
 * there is `foreign-rules-files.test.ts`, which is about `loadRules` rather
 * than about civic, and `traits.ts` — `VeinTraitDef` is item vocabulary and
 * has an implementor on the engine's side of the line.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, relative, sep } from "node:path";
import {
  EMPTY_CIVIC_RULES,
  baselineTraitIdOf,
  computeContractTotals,
  computeSurveyBearing,
  effectiveContributionWeight,
  loadCivicRules,
  parseCivicRules,
} from "../src/index.js";

/**
 * The sample game's civic rules (`ES6b`). They were `DEFAULT_CIVIC_RULES`
 * in this package until the Redwater Crossing slice moved to the game pack;
 * what the engine ships now is `EMPTY_CIVIC_RULES`, which has nothing to
 * survey or restore, so a test that wants a town reads the pack.
 */
const SAMPLE_CIVIC_RULES = loadCivicRules(join(fileURLToPath(new URL("../../../../", import.meta.url)), "content", "rules", "civic.json"));
if (SAMPLE_CIVIC_RULES.sites.length === 0) {
  throw new Error("civic fixture not found: expected content/rules/civic.json relative to this test");
}

describe("civic rules schema & cross-checks", () => {
  it("parses SAMPLE_CIVIC_RULES cleanly and rejects unknown keys or bad cross-references", () => {
    const ok = parseCivicRules(SAMPLE_CIVIC_RULES);
    assert.equal(ok.sites[0]!.id, "redwater-bridge");
    assert.equal(ok.foundries.length, 2);
    assert.equal(ok.foundries[0]!.maturityThresholdPermille, 500);
    assert.equal(ok.foundries[0]!.reforgeGoldCost, 25);
    assert.deepEqual(ok.foundries[0]!.repairKitCost, { iron: 2, wood: 2 });
    assert.equal(ok.foundries[1]!.maturityThresholdPermille, 500);

    // Custom foundry maturity/reforge/repairKit overrides validate cleanly
    const customFoundry = structuredClone(SAMPLE_CIVIC_RULES);
    customFoundry.foundries[1]!.maturityThresholdPermille = 300;
    customFoundry.foundries[1]!.reforgeGoldCost = 40;
    customFoundry.foundries[1]!.repairKitCost = { iron: 3, wood: 1 };
    const parsedCustom = parseCivicRules(customFoundry);
    assert.equal(parsedCustom.foundries[1]!.maturityThresholdPermille, 300);
    assert.equal(parsedCustom.foundries[1]!.reforgeGoldCost, 40);
    assert.deepEqual(parsedCustom.foundries[1]!.repairKitCost, { iron: 3, wood: 1 });

    // Negative gold cost or invalid repairKitCost qty rejected strictly
    const badCost = structuredClone(SAMPLE_CIVIC_RULES) as unknown as {
      foundries: Array<{ reforgeGoldCost: number }>;
    };
    badCost.foundries[0]!.reforgeGoldCost = -1;
    assert.throws(() => parseCivicRules(badCost));

    // Unknown trait ref in vein template
    const badTrait = structuredClone(SAMPLE_CIVIC_RULES) as unknown as {
      veins: Array<{ traitPool: string[] }>;
    };
    badTrait.veins[0]!.traitPool = ["nonexistent-trait"];
    assert.throws(() => parseCivicRules(badTrait), /unknown trait/);

    // Non-sequential stage numbering
    const badStage = structuredClone(SAMPLE_CIVIC_RULES) as unknown as {
      sites: Array<{ stages: Array<{ stage: number }> }>;
    };
    badStage.sites[0]!.stages[1]!.stage = 3;
    assert.throws(() => parseCivicRules(badStage), /sequentially indexed/);

    // Strict extra property rejected
    const badStrict = { ...SAMPLE_CIVIC_RULES, extraGarbage: true };
    assert.throws(() => parseCivicRules(badStrict));
  });

  it("loadCivicRules has no town when the file is absent (ES6b)", () => {
    // It used to fall back to the Redwater Crossing slice, so a fork that
    // deleted content/rules/civic.json got our bridge anyway.
    const loaded = loadCivicRules("/definitely/absent/civic.json");
    assert.deepEqual(loaded, EMPTY_CIVIC_RULES);
    assert.deepEqual([loaded.sites, loaded.veins, loaded.foundries], [[], [], []]);
    // One trait, because the schema needs one, with no bonus to anything —
    // and since `ES6f` its id is just an id. It had to be `"bog-standard"`
    // before, because ten places treated that exact spelling as "no trait",
    // two of them in the engine's own item maths. `"plain"` here is the
    // evidence that they are gone.
    assert.deepEqual(loaded.traits.map((tr) => tr.id), ["plain"]);
    assert.equal(baselineTraitIdOf(loaded), "plain", "with no declaration, the first trait is the baseline");
    const [neutral] = loaded.traits;
    assert.deepEqual(
      [neutral!.powerBonusPct, neutral!.durabilityBonusPct, neutral!.staminaReductionPct, neutral!.armourPenetrationPct],
      [0, 0, 0, 0],
    );
    // And the surveying and contract numbers are still the engine's defaults.
    assert.equal(loaded.surveying.scanRangeM, SAMPLE_CIVIC_RULES.surveying.scanRangeM);
  });
});

describe("survey bearing & distance bucketing", () => {
  it("returns pinpoint inside pinpointRadiusM and bucketed 10m steps outside", () => {
    const pin = computeSurveyBearing(10, 10, 15, 16, 180, 14);
    assert.equal(pin.band, "pinpoint");
    assert.equal(pin.direction, "here");
    assert.equal(pin.distanceBucketM, 0);

    const north = computeSurveyBearing(0, 100, 0, 0, 180, 14);
    assert.equal(north.band, "warm");
    assert.equal(north.direction, "N");
    assert.equal(north.distanceBucketM, 100);

    const eastHot = computeSurveyBearing(0, 0, 24, 0, 180, 14);
    assert.equal(eastHot.band, "hot");
    assert.equal(eastHot.direction, "E");
    assert.equal(eastHot.distanceBucketM, 20);

    const far = computeSurveyBearing(0, 0, 500, 500, 180, 14);
    assert.equal(far.band, "none");
  });
});

describe("anti-whale diminishing contribution weight", () => {
  it("applies 1.0x up to cap, 0.5x up to 2*cap, and 0.2x above 2*cap without blocking material dumps", () => {
    assert.equal(effectiveContributionWeight(0, 100, 200), 100);
    assert.equal(effectiveContributionWeight(150, 100, 200), 75); // 50*1 + 50*0.5
    assert.equal(effectiveContributionWeight(200, 200, 200), 100); // 200*0.5
    assert.equal(effectiveContributionWeight(400, 100, 200), 20); // 100*0.2
    assert.equal(effectiveContributionWeight(0, -10, 200), 0);
  });
});

describe("safe escrow contract totals", () => {
  it("computes integer subtotal + floored fee and blocks overflows/invalid inputs", () => {
    assert.deepEqual(computeContractTotals(50, 10, 0.02), {
      ok: true,
      subtotal: 500,
      fee: 10,
      totalLock: 510,
    });
    assert.equal(computeContractTotals(0, 10, 0.02).ok, false);
    assert.equal(computeContractTotals(10, 0, 0.02).ok, false);
    assert.equal(computeContractTotals(1.5, 10, 0.02).ok, false);
    assert.equal(computeContractTotals(1_000_000_000, 10_000_000_000, 0.02).ok, false);
  });
});

/**
 * The game's place names stay in the game's pack (`ES6b`).
 *
 * `DEFAULT_CIVIC_RULES` put one town's bridge, veins and foundry inside this
 * package, and the name travelled: nine file headers described the engine as
 * that town's slice, a module manifest advertised it, and a gateway notice
 * told every player that "route across Redwater Gorge Bridge is impassable"
 * — on a server whose rules named no such bridge. The notice reads the
 * site's own name now.
 *
 * So this walks the shipped source and fails on any of the pack's own proper
 * names. It derives them from `content/rules/civic.json`, which means a fork
 * that replaces the pack gets the gate for its own names for free.
 *
 * The one allowed file is this package's `src/civic-rules.ts`, whose doc comment
 * says what `EMPTY_CIVIC_RULES` replaced and why; that history is the point
 * of the comment, so it is pinned here with its reason rather than removed.
 */
describe("the game pack's names are not in the engine (ES6b)", () => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  const ALLOWED = new Map([["packages/kit-logistics/src/civic-rules.ts", "the doc comment recording what EMPTY_CIVIC_RULES replaced"]]);

  const named = [...SAMPLE_CIVIC_RULES.sites, ...SAMPLE_CIVIC_RULES.foundries];
  /** Full names ("Redwater Gorge Bridge") plus the place word alone ("Redwater"). */
  const forbidden = [
    ...new Set([
      ...named.map((n) => n.name),
      ...named.map((n) => n.name.split(" ")[0]!),
      ...SAMPLE_CIVIC_RULES.traits.map((t) => t.name),
    ]),
  ].filter((w) => w.length > 4 && w !== "Standard");

  it("ships no source file naming a site, foundry or trait of the sample game", () => {
    assert.ok(forbidden.includes("Redwater Gorge Bridge"), "the pack should still have a named bridge to look for");

    const roots = ["packages", "apps", "modules"];
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (["node_modules", "dist", "dist-app", "build", "coverage", "test", ".git", "data"].includes(entry.name)) continue;
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx|js|mjs|json)$/.test(entry.name)) continue;
        const rel = relative(root, full).split(sep).join("/");
        if (ALLOWED.has(rel)) continue;
        const text = readFileSync(full, "utf8");
        for (const word of forbidden) {
          if (text.includes(word)) hits.push(`${rel}: ${word}`);
        }
      }
    };
    for (const r of roots) walk(join(root, r));

    assert.deepEqual(hits, [], `the sample game's names belong in content/rules/civic.json:\n${hits.join("\n")}`);
  });

  it("pins every allowed file with a reason, and each still exists and still has a name in it", () => {
    for (const [rel, reason] of ALLOWED) {
      assert.ok(reason.length > 10, `${rel} needs a reason, not "${reason}"`);
      const text = readFileSync(join(root, rel), "utf8");
      assert.ok(
        forbidden.some((w) => text.includes(w)),
        `${rel} no longer names the sample game, so drop it from ALLOWED`,
      );
    }
  });
});
