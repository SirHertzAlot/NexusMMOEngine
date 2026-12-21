/**
 * Every workspace builds alone from a clean checkout: `npm run build -w <pkg>`
 * must build each workspace package the code imports before its own `tsc`
 * runs. Each package does that with `node ../../scripts/dep-build.mjs <dep>`
 * in its scripts, directly or through a dependency that builds it.
 *
 * The root `npm run build` orders everything itself (MMO_ORDERED_BUILD), so a
 * missing step only shows on a fresh clone building one package — which is
 * exactly when nobody is looking. This reads the imports and the scripts and
 * fails on the gap instead.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

const IMPORT = /(?:from|import)\s*\(?\s*["'](@mmo-engine\/[\w-]+)/g;

function importsIn(dir, out = new Set()) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== "dist") importsIn(p, out);
    } else if (/\.(ts|tsx|mts)$/.test(e.name) && !e.name.endsWith(".d.ts")) {
      for (const m of readFileSync(p, "utf8").matchAll(IMPORT)) out.add(m[1]);
    }
  }
  return out;
}

/**
 * Does importing this package need its build? Yes, unless its declared types
 * are a hand-written file outside `dist/` — a native addon's `index.d.ts`,
 * whose build makes the `.node` for running, not types for another `tsc`.
 * A package with no entry at all is imported by its `dist/` path.
 */
const typesFromBuild = (pkg) => {
  const declared = pkg.types ?? pkg.typings ?? pkg.main;
  return declared === undefined || /(^|\/)dist\//.test(declared);
};

/** name → { builds: what its scripts build first, imports: what its tsc sees, needsBuild } */
function workspaces() {
  const map = new Map();
  for (const dir of readJson(join(ROOT, "package.json")).workspaces) {
    const pkg = readJson(join(ROOT, dir, "package.json"));
    const scripts = Object.values(pkg.scripts ?? {}).join(" ");
    const builds = new Set([...scripts.matchAll(/dep-build\.mjs (@mmo-engine\/[\w-]+)/g)].map((m) => m[1]));
    for (const m of scripts.matchAll(/--workspace[= ](@mmo-engine\/[\w-]+)/g)) builds.add(m[1]);
    const imports = importsIn(join(ROOT, dir, "src"));
    importsIn(join(ROOT, dir, "test"), imports);
    map.set(pkg.name, { builds, imports, needsBuild: Boolean(pkg.scripts?.build) && typesFromBuild(pkg) });
  }
  return map;
}

function builtBefore(map, name, seen = new Set()) {
  for (const dep of map.get(name)?.builds ?? []) {
    if (seen.has(dep)) continue;
    seen.add(dep);
    builtBefore(map, dep, seen);
  }
  return seen;
}

describe("workspace build order", () => {
  it("every package builds the workspace packages it imports before its own build", () => {
    const map = workspaces();
    const gaps = [];
    for (const [name, ws] of map) {
      const before = builtBefore(map, name);
      const missing = [...ws.imports].filter((dep) => dep !== name && map.get(dep)?.needsBuild && !before.has(dep));
      if (missing.length > 0) gaps.push(`${name} imports ${missing.join(", ")} but never builds it first`);
    }
    assert.deepEqual(gaps, [], `add \`node ../../scripts/dep-build.mjs <dep> &&\` to the build script:\n${gaps.join("\n")}`);
  });
});
