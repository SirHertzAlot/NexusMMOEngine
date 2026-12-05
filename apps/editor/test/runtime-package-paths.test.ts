/**
 * The editor reaches things in the server's build at run time, by path rather
 * than by import: a quest loader, a terrain tool, the persistence core, every
 * schema the Rules panel validates against. A path is a string, so `tsc`
 * cannot see it, and the root build stays green when the file it names moves
 * to another package. `ES5p` moved `engine-core/src/quests/` into
 * `@mmo-engine/kit-quests` and the editor's story host kept pointing at the
 * old place; the only thing that noticed was a test that happened to exercise
 * that route.
 *
 * So this holds every such path against the tree: each must name a source file
 * that exists. It needs no build, which is the point — it fails the moment a
 * file moves, not the next time someone runs the suite that uses it.
 *
 * A path can be spelled five ways here, and a guard that knows four of them is
 * worse than useless, because it reads as cover. So the last test closes that
 * hole directly: every place in the editor that builds one of these paths must
 * be a form this file recognises, which makes a new spelling fail here rather
 * than pass unnoticed.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = dirname(fileURLToPath(new URL("../../../../package.json", import.meta.url)));
const SRC = join(REPO, "apps", "editor", "src");

/** Every `.ts` under `src`, at any depth. */
function sources(dir = SRC, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const abs = join(dir, e);
    if (statSync(abs).isDirectory()) sources(abs, out);
    else if (e.endsWith(".ts")) out.push(abs);
  }
  return out;
}

interface Ref {
  readonly file: string;
  readonly pkg: string;
  /** Path under the package's `dist`, e.g. `src/quests/content.js`. */
  readonly inDist: string;
}

/** `join(repoRoot, "packages", "<pkg>", "dist", …, "<name>.js")`. */
const JOINED = /join\(\s*repoRoot\s*,\s*"packages"\s*,\s*"([^"]+)"\s*,\s*"dist"\s*((?:,\s*"[^"]+"\s*)+)\)/g;
/** The same path written out: `"packages/<pkg>/dist/src/….js"`. */
const SLASHED = /"packages\/([^/"]+)\/dist\/([^"]*\.js)"/g;
/** `packageModule(repoRoot, "<pkg>", "<rel>")` — rel is under `dist/src`. */
const PACKAGE_MODULE = /packageModule\(\s*\w+\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)/g;
/** `engineModule(repoRoot, "<rel>")`, and `engineSchema(doc, "<rel>", name)`. */
const ENGINE_MODULE = /engineModule\(\s*\w+\s*,\s*"([^"]+)"\s*\)/g;
const ENGINE_SCHEMA = /engineSchema\(\s*"[^"]*"\s*,\s*"([^"]+)"\s*,/g;

function refs(): Ref[] {
  const out: Ref[] = [];
  for (const abs of sources()) {
    const file = abs.slice(SRC.length + 1);
    const text = readFileSync(abs, "utf8");
    for (const m of text.matchAll(JOINED)) {
      const parts = [...m[2].matchAll(/"([^"]+)"/g)].map((q) => q[1]);
      out.push({ file, pkg: m[1], inDist: parts.join("/") });
    }
    for (const m of text.matchAll(SLASHED)) out.push({ file, pkg: m[1], inDist: m[2] });
    for (const m of text.matchAll(PACKAGE_MODULE)) out.push({ file, pkg: m[1], inDist: `src/${m[2]}` });
    for (const m of text.matchAll(ENGINE_MODULE)) out.push({ file, pkg: "engine-core", inDist: `src/${m[1]}` });
    for (const m of text.matchAll(ENGINE_SCHEMA)) out.push({ file, pkg: "engine-core", inDist: `src/${m[1]}` });
  }
  return out;
}

describe("the editor's runtime package paths", () => {
  it("finds the paths it is meant to be checking", () => {
    const found = refs();
    // A rewrite that stops using these forms would silently empty this test;
    // it should fail and be rewritten instead.
    assert.ok(found.length >= 15, `expected the editor's runtime package paths, found ${found.length}`);
    assert.ok(
      found.some((r) => r.pkg === "kit-quests"),
      "the quest loader should come from kit-quests; if that moved again, update this and the paths",
    );
  });

  it("names a file that exists, for every one", () => {
    const missing: string[] = [];
    for (const r of refs()) {
      if (!existsSync(join(REPO, "packages", r.pkg, "package.json"))) {
        missing.push(`${r.file}: no package at packages/${r.pkg}`);
        continue;
      }
      // dist/src/a/b.js is built from src/a/b.ts.
      if (!r.inDist.endsWith(".js")) continue;
      const source = join(REPO, "packages", r.pkg, r.inDist.replace(/\.js$/, ".ts"));
      if (!existsSync(source)) missing.push(`${r.file}: packages/${r.pkg}/${r.inDist} has no source at ${source.slice(REPO.length + 1)}`);
    }
    assert.deepEqual(missing, [], `the editor points at files that are not there:\n  ${missing.join("\n  ")}`);
  });

  it("recognises every place that loads a module out of a package's build", () => {
    // Scoped to modules loaded from a build: a line naming a `.js` under some
    // package's `dist`. Directories, a `package.json`, a working directory and
    // a fixture under `examples/` are other things and not this test's business.
    // `packageModule` is the one helper allowed to assemble such a path itself;
    // anything else doing it is a spelling the tests above cannot see, which
    // would read as cover while checking nothing.
    const unrecognised: string[] = [];
    for (const abs of sources()) {
      const file = abs.slice(SRC.length + 1);
      const text = readFileSync(abs, "utf8");
      for (const [i, line] of text.split("\n").entries()) {
        const loadsModule = /"packages"[^)]*"dist"[^)]*\.js"/.test(line) || /"packages\/[^"]*\/dist\/[^"]*\.js"/.test(line);
        if (!loadsModule) continue;
        const known =
          JOINED.test(line) ||
          SLASHED.test(line) ||
          // packageModule's own definition, which every helper form routes through.
          (file === "content-docs-host.ts" && /join\(repoRoot, "packages", pkg, "dist", "src", rel\)/.test(line));
        // matchAll/test share lastIndex on a /g regex; reset before reuse.
        JOINED.lastIndex = 0;
        SLASHED.lastIndex = 0;
        if (!known) unrecognised.push(`${file}:${i + 1}: ${line.trim()}`);
      }
    }
    assert.deepEqual(
      unrecognised,
      [],
      `these build a path into a package's build in a form this test does not match, so nothing checks them:\n  ${unrecognised.join("\n  ")}\nAdd a regex for the form above, or route it through packageModule().`,
    );
  });
});
