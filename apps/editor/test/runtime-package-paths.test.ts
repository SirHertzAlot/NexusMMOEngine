/**
 * The editor reaches a few things in the server's build at run time, by path
 * rather than by import: a quest loader, a terrain tool, the persistence core.
 * A path is a string, so `tsc` cannot see it, and the root build stays green
 * when the file it names moves to another package. `ES5p` moved
 * `engine-core/src/quests/` into `@mmo-engine/kit-quests` and the editor's
 * story host kept pointing at the old place; the only thing that noticed was a
 * test that happened to exercise that route.
 *
 * So this holds every such path against the tree: each one must name a source
 * file that exists. It needs no build, which is the point — it fails the
 * moment a file moves, not the next time someone runs the suite that uses it.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = dirname(fileURLToPath(new URL("../../../../package.json", import.meta.url)));
const SRC = join(REPO, "apps", "editor", "src");

/** `join(repoRoot, "packages", "<pkg>", "dist", "src", …, "<name>.js")`. */
const JOINED = /join\(\s*repoRoot\s*,\s*"packages"\s*,\s*"([^"]+)"\s*,\s*"dist"\s*((?:,\s*"[^"]+"\s*)+)\)/g;
/** The same path written out: `"packages/<pkg>/dist/src/….js"`. */
const SLASHED = /"packages\/([^/"]+)\/dist\/([^"]*\.js)"/g;

interface Ref {
  readonly file: string;
  readonly pkg: string;
  /** Path under the package's `dist`, e.g. `src/quests/content.js`. */
  readonly inDist: string;
}

function refs(): Ref[] {
  const out: Ref[] = [];
  for (const name of readdirSync(SRC).filter((f) => f.endsWith(".ts"))) {
    const text = readFileSync(join(SRC, name), "utf8");
    for (const m of text.matchAll(JOINED)) {
      const parts = [...m[2].matchAll(/"([^"]+)"/g)].map((q) => q[1]);
      out.push({ file: name, pkg: m[1], inDist: parts.join("/") });
    }
    for (const m of text.matchAll(SLASHED)) out.push({ file: name, pkg: m[1], inDist: m[2] });
  }
  return out;
}

describe("the editor's runtime package paths", () => {
  it("finds the paths it is meant to be checking", () => {
    const found = refs();
    // A rewrite that stops using `join(repoRoot, "packages", …)` would silently
    // empty this test; it should fail and be rewritten instead.
    assert.ok(found.length >= 5, `expected several runtime package paths, found ${found.length}`);
    assert.ok(
      found.some((r) => r.pkg === "kit-quests"),
      "the quest loader should come from kit-quests; if that moved again, update this and the paths",
    );
  });

  it("names a file that exists, for every one", () => {
    const missing: string[] = [];
    for (const r of refs()) {
      // dist/src/a/b.js is built from src/a/b.ts; dist/x.js from src/x.ts.
      const source = join(REPO, "packages", r.pkg, r.inDist.replace(/^src\//, "src/").replace(/\.js$/, ".ts"));
      const pkgJson = join(REPO, "packages", r.pkg, "package.json");
      if (!existsSync(pkgJson)) {
        missing.push(`${r.file}: no package at packages/${r.pkg}`);
        continue;
      }
      // A path into a package's dist that is not a compiled source file (a
      // whole directory, say) only has to have its package exist.
      if (!r.inDist.endsWith(".js")) continue;
      if (!existsSync(source)) missing.push(`${r.file}: packages/${r.pkg}/${r.inDist} has no source at ${source.slice(REPO.length + 1)}`);
    }
    assert.deepEqual(missing, [], `the editor points at files that are not there:\n  ${missing.join("\n  ")}`);
  });
});
