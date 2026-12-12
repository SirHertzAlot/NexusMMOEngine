/**
 * `ES7b`: a test asks where the game's content is; it does not count `../`.
 *
 * Before this, 42 test files across 11 workspaces spelled a fixed depth into
 * a URL — `new URL("../../../../content/rules", import.meta.url)` and the
 * like — at three different depths, because the right count depends on how
 * deep inside `dist/test/` the compiled file lands. `#776` is what that
 * costs: a path is a string `tsc` never checks, so the first sign is a red
 * suite. And none of them survives `ES7` moving the game into
 * `games/nexus/`.
 *
 * This gate reports a **list of file names** rather than a count, because a
 * gate over a number is one nobody reads in a review.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkoutPath, contentPath, CHECKOUT_ROOT } from "@mmo-engine/test-paths";

/**
 * The one file that must keep counting. `content-root.test.ts` checks that
 * the engine's own `CHECKOUT_ROOT` is the real checkout, and it can only do
 * that by working the answer out a different way; asking the helper would
 * make it agree with itself.
 */
const KEEPS_COUNTING = ["packages/engine-core/test/content-root.test.ts"];

/**
 * A file whose `../`-to-content strings are **assertions about another
 * file's source**, not paths it resolves itself. `game-project-defaults`
 * reads `kit-quests/src/content.ts` as text — the engine may not import a
 * kit — and checks the ladder it still carries, which is `ES7`'s to convert.
 *
 * The entry is not a blanket pass. Every counted string in the file has to
 * be an **expected value** — something compared against, on a line that
 * says so — and none may be a base a path is resolved from. So a genuine
 * counted path added to this file later still fails the gate above, which is
 * the difference between an allowlist and a hole.
 */
const QUOTES_ANOTHER_FILE = ["packages/engine-core/test/game-project-defaults.test.ts"];

/** A counted string that is compared, not resolved: `literal of [...]`, `includes(...)`. */
const IS_EXPECTED_VALUE = (line) => /\bliteral\b|\.includes\(/.test(line) && !line.includes("import.meta.url");

/** A `../`-to-content path in a string or a template literal. */
const COUNTED = /["'`](?:\.\.\/)+content(?=["'`/])/;

function testFiles() {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      if (e === "node_modules" || e === "dist") continue;
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.test\.tsx?$/.test(e)) out.push(p);
    }
  };
  for (const group of ["packages", "apps"]) {
    for (const ws of readdirSync(checkoutPath(group))) {
      const dir = join(checkoutPath(group), ws, "test");
      try {
        if (statSync(dir).isDirectory()) walk(dir);
      } catch {
        /* a workspace with no tests, or a nested group like packages/addons */
      }
    }
  }
  return out;
}

/** Every counted string in the file, as its own line. */
const countedLines = (rel) =>
  readFileSync(checkoutPath(rel), "utf8")
    .split("\n")
    .filter((l) => COUNTED.test(l));

/** True when the file only ever quotes a counted path, never resolves one. */
function quotesOnly(rel) {
  if (!QUOTES_ANOTHER_FILE.includes(rel)) return false;
  const counted = countedLines(rel);
  return counted.length > 0 && counted.every(IS_EXPECTED_VALUE);
}

describe("ES7b: tests ask where the game's content is", () => {
  it("finds the test files to check (so an empty sweep cannot pass)", () => {
    assert.ok(testFiles().length > 300, `expected the repo's test files, found ${testFiles().length}`);
  });

  it("no test file counts `../` to reach content/", () => {
    const offenders = testFiles()
      .filter((f) => COUNTED.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(CHECKOUT_ROOT.length + 1))
      .filter((f) => !KEEPS_COUNTING.includes(f) && !quotesOnly(f))
      .sort();
    assert.deepEqual(offenders, [], "ES7b: import { contentPath } from \"@mmo-engine/test-paths\" instead");
  });

  it("the file that keeps counting is still there, and still counting", () => {
    // If this one is ever converted the gate above loses its independent
    // check, so the allowlist has to keep earning its place.
    for (const f of KEEPS_COUNTING) {
      assert.ok(COUNTED.test(readFileSync(checkoutPath(f), "utf8")), `${f} no longer needs the allowlist`);
    }
  });

  it("a quoting file may not smuggle a real counted path in", () => {
    // The same file, asked the other way round: if one of its counted strings
    // stops being an expected value, it is a path this file resolves and the
    // gate above must see it.
    for (const rel of QUOTES_ANOTHER_FILE) {
      const counted = countedLines(rel);
      assert.ok(counted.length > 0, `${rel} no longer needs its entry`);
      for (const line of counted) {
        assert.ok(IS_EXPECTED_VALUE(line), `${rel}: this counts \`../\` for itself, not for a file it quotes:\n${line.trim()}`);
      }
    }
  });

  it("the helper answers with the content that is actually there", () => {
    const rules = contentPath("rules");
    assert.ok(statSync(rules).isDirectory(), `${rules} should be the game's rules folder`);
    assert.ok(readdirSync(rules).some((f) => f.endsWith(".json")), "and hold its rules files");
  });
});
