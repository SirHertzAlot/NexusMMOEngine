/**
 * This kit's boundary with the engine (`ES6c`).
 *
 * The other five kits have a version of this file. This one matters most,
 * because this kit is the largest and the one the engine held longest: nine
 * of its ten files were `engine-core/src/civic/`, `src/world/civic-sync.ts`
 * and `src/logging/civic-metrics.ts`, and two of those three were reachable
 * from the engine's own barrels. The tenth is `civic-rules.ts`, which was
 * `@mmo-engine/rules`' `civic.ts` until `ES6e`. A move that big is exactly where one import of an
 * engine internal slips in and nobody notices for a release.
 *
 * The engine's side of the same line is `engine-core/test/civic/host-boundary.test.ts`,
 * which holds that the host names nothing in here and that the engine has no
 * civic file left at all.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

/** This test runs from packages/kit-logistics/dist/test. */
const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = join(REPO, "packages", "kit-logistics", "src");

/** Every `.ts` under a directory, recursively. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/**
 * A file's code with its comments taken out.
 *
 * The gates below are about what the code names, not what a doc comment
 * explains. `spawn-pool-solver.ts` says in prose that its option used to be a
 * whole `CivicRules`, which is worth keeping and is not a dependency.
 */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

/** Every module specifier a file imports, static or dynamic. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) found.push(m[1] as string);
  return found;
}

describe("kit boundary (ES6c)", () => {
  const files = sources(SRC);

  it("reaches the engine only through its public entry", () => {
    // A kit written outside this repository would have the bare specifier and
    // nothing else. A deep `dist/src/...` path compiles and works, which is
    // why it needs a test: it would also be a quiet claim that only a kit
    // inside this repo can be written. (The *tests* do reach
    // `engine-core/dist/test` for the headless client and the auth harness,
    // as the other kits' gateway tests do; that is a harness, not a
    // dependency of the code.)
    assert.equal(files.length, 10, `expected this kit's ten sources, found ${files.length}`);
    const specs = files.flatMap((f) => specifiers(readFileSync(f, "utf8")));
    assert.ok(specs.includes("@mmo-engine/engine-core"), "this kit should reach the engine");
    for (const spec of specs) {
      assert.doesNotMatch(
        spec,
        /^@mmo-engine\/engine-core\//,
        `a source imports an engine internal (${spec}); a kit outside this repo could not`,
      );
    }
  });

  it("imports no other kit", () => {
    for (const file of files) {
      for (const spec of specifiers(readFileSync(file, "utf8"))) {
        if (!spec.startsWith("@mmo-engine/kit-")) continue;
        const other = spec.split("/").slice(0, 2).join("/");
        assert.equal(other, "@mmo-engine/kit-logistics", `${file.slice(REPO.length)} imports ${other}`);
      }
    }
  });

  it("asks the engine for nineteen names, and they are all engine vocabulary", () => {
    // Named rather than counted, so the list is read in a review. Nothing
    // here is a civic word: five components, a body config and two physics
    // enums to put a bridge in the world; the gateway extension contract and
    // the admin-command contract from `ES6a`; the system and world
    // interfaces; and the respawn pool, which is the one to watch — see the
    // last case.
    const imported = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"@mmo-engine\/engine-core"/g)) {
        for (const part of (m[1] as string).split(",")) {
          const name = part.trim().replace(/^type\s+/, "");
          if (name) imported.add(name);
        }
      }
    }
    assert.deepEqual(
      [...imported].sort(),
      [
        "AdminCommandContext",
        "AdminCommandResult",
        "AssetRef",
        "BodyConfig",
        "ExtensionPlayer",
        "GatewayExtension",
        "Health",
        "INVALID_POOL_HANDLE",
        "MotionType",
        "PoolSlotFlags",
        "RespawnKind",
        "ShapeKind",
        "SimSystem",
        "SimWorld",
        "SlotState",
        "SpawnPoolSoA",
        "SystemAccess",
        "Transform",
        "Velocity",
      ],
      "this kit's demand on the engine changed; say so in the roadmap if it grew",
    );
  });

  it("holds its own rules, and the engine names them nowhere", () => {
    // The end of the thread `ES6c` left hanging, and the case that used to
    // say the opposite.
    //
    // `ES6c` moved the code and left the schema in `@mmo-engine/rules`,
    // because the engine's pool solver took a `CivicRules` to read one array
    // out of it. `ES6d` gave the solver the six fields it actually reads and
    // took `server.ts` off the loader, leaving one build step —
    // `pools/bake-pools.ts`, which read `civic.json` as civic rules to find
    // that array. `ES6e` reads it as a file of finite nodes instead, so the
    // engine is out of this kit's rules entirely and the schema lives here.
    //
    // Which is why this asks for zero, not for a list: the previous two
    // versions of this case both pinned a hold, and a hold that is gone
    // should fail loudly if it comes back.
    const engineSrc = join(REPO, "packages", "engine-core", "src");
    const namesRules = sources(engineSrc)
      .filter((f) => /\bCivicRules\b|loadCivicRules|parseCivicRules/.test(code(readFileSync(f, "utf8"))))
      .map((f) => f.slice(engineSrc.length + 1))
      .sort();
    assert.deepEqual(namesRules, [], "the engine names this kit's rules again");

    // And the schema is here, with its loader, reachable from the entry.
    const entry = readFileSync(join(SRC, "index.ts"), "utf8");
    for (const name of ["CivicRulesSchema", "loadCivicRules", "parseCivicRules", "EMPTY_CIVIC_RULES"]) {
      assert.match(entry, new RegExp(`\\b${name}\\b`), `${name} should be on this kit's public entry`);
    }
  });

  it("reaches @mmo-engine/rules for one name, and it is item vocabulary", () => {
    // `VeinTraitDef` stayed in the engine's rules package on purpose: what a
    // trait *does* to an item is read by `items/trait-modifiers.ts`, so the
    // declaration has an implementor on each side of the line and stays on
    // the line (`ES5v`'s rule). It is the only thing this kit still takes
    // from there, which is the fact worth pinning — a second name would mean
    // either the split is incomplete or the engine has kept something of
    // ours.
    const imported = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"@mmo-engine\/rules"/g)) {
        for (const part of (m[1] as string).split(",")) {
          const name = part.trim().replace(/^type\s+/, "");
          if (name) imported.add(name);
        }
      }
    }
    assert.deepEqual([...imported].sort(), ["VeinTraitDef", "VeinTraitDefSchema"]);
  });
});
