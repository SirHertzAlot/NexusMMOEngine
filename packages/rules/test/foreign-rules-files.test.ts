/**
 * `loadRules` and a file in the rules folder that another loader owns
 * (`ES6b`, moved here by `ES6e`).
 *
 * `loadRules` refuses to boot on an unknown `<name>.json` in the rules
 * folder, which is deliberate — `skils.json` should stop the server rather
 * than be skipped — but it closed the folder to files other loaders own.
 * The `civicRulesFile` seam had pointed at `content/rules/civic.json` since
 * that slice was written, nothing had ever put a file there, and so nobody
 * found out that writing one would have **refused the boot**. The seam was
 * not unused; it was unusable, and a fallback was hiding it.
 *
 * `FOREIGN_FILES` names the files another loader owns. These three cases pin
 * both halves of the guard: such a file passes, a typo of it still does not,
 * and `loadRules` never reads inside it. The civic rules themselves — the
 * schema, the loader, the evaluators — are
 * `@mmo-engine/kit-logistics`' since `ES6e`; this file deliberately imports
 * nothing of theirs, because a kit depends on this package and not the other
 * way round.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { loadRules } from "../src/index.js";

describe("loadRules passes over a foreign file but still catches a typo (ES6b)", () => {
  const withRulesDir = (files: Record<string, string>, run: (dir: string) => void): void => {
    const dir = mkdtempSync(join(tmpdir(), "rules-foreign-"));
    try {
      for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
      run(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("loads a folder holding civic.json, and the real content/rules folder", () => {
    withRulesDir({ "civic.json": "{}" }, (dir) => {
      const loaded = loadRules(dir);
      // Everything else defaulted, and no complaint about the civic file.
      assert.ok(loaded.skills.skills.length >= 0);
    });

    // The shipped folder, which now has one: this is what a real boot does.
    const content = join(fileURLToPath(new URL("../../../../", import.meta.url)), "content", "rules");
    assert.ok(loadRules(content));
  });

  it("still refuses a misspelt file, and names the civic file among the expected ones", () => {
    withRulesDir({ "civc.json": "{}" }, (dir) => {
      assert.throws(
        () => loadRules(dir),
        (e: Error) => e.message.includes("civc.json") && e.message.includes("not a rules file") && e.message.includes("civic.json"),
      );
    });
  });

  it("does not parse the civic file as rules: broken JSON in it is its own loader's problem, not the boot's", () => {
    withRulesDir({ "civic.json": "{ not json" }, (dir) => {
      assert.ok(loadRules(dir), "loadRules never reads it");
      // And it really is broken, so "loadRules booted" is not a pass by
      // accident. Whoever owns the file is the one that throws on it; this
      // package cannot say so without importing a kit.
      assert.throws(() => JSON.parse(readFileSync(join(dir, "civic.json"), "utf8")) as unknown);
    });
  });

  it("ignores a file that is not JSON at all, foreign or not", () => {
    // The loop only looks at `.json`, so `civic.jsonn` is not a misspelling
    // it can see — worth a case, because the obvious fourth assertion here
    // is that one and it passes for the wrong reason.
    withRulesDir({ "civic.jsonn": "{}", "notes.txt": "hello" }, (dir) => {
      assert.ok(loadRules(dir), "neither file is a rules file, and neither is a typo of one");
    });
  });
});
