/**
 * This kit's boundary with the engine.
 *
 * `kit-combat`, `kit-economy` and `kit-quests` have the same file (`ES6a`,
 * `ES5n`, `ES5p`); the cross-kit scan over every kit's `src` lives
 * in `kit-economy`'s copy, beside the one test dependency that is its
 * exception. What this copy holds is this kit's own side of the line, and
 * the progression deserves its own because of what `ES5q` found: the host
 * had been **indexing this system's storage**, not importing it. The sheet's
 * two parallel arrays were read and written from the gateway and rebuilt
 * from `server.ts`, so the pull toward reaching back for an engine internal
 * is stronger here than for a kit the engine only ticks.
 *
 * Two names were added to the engine's public entry for the move:
 * `MasteryPort` and `MasteryService`, which are the engine's own words for
 * what it asks of a progression. They are types, and this kit imports them
 * only in a test, to be held to them at compile time
 * (`test/mastery-port.test.ts`). Its `src` asks for nothing but the
 * vocabulary.
 *
 * The engine's side of the same rule — that nothing in `engine-core/src`
 * imports or names any of this — is pinned in
 * `engine-core/test/stats/progression-boundary.test.ts`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

/** This test runs from packages/kit-progress/dist/test. */
const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = join(REPO, "packages", "kit-progress", "src");

/** Every `.ts` under a directory, recursively. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Every module specifier a file imports, static or dynamic. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) found.push(m[1] as string);
  return found;
}

describe("kit boundary (ES5r)", () => {
  const files = sources(SRC);

  it("reaches the engine only through its public entry", () => {
    // A kit written outside this repository would have the bare specifier and
    // nothing more, so these sources have the same. A deep `dist/src/...`
    // path would compile and work, and would also be a claim this kit cannot
    // be written by anyone else.
    assert.ok(files.length >= 4, `expected this kit's sources, found ${files.length}`);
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
        assert.equal(other, "@mmo-engine/kit-progress", `${file.slice(REPO.length)} imports ${other}`);
      }
    }
  });

  it("asks the engine for the vocabulary and nothing else", () => {
    // Named, not counted: this list is the kit's half of the contract, and it
    // should be read in a review rather than inferred from a number. Every
    // one of these is a component or a world type any kit uses — a
    // progression that grows by what a character *does* has to see their
    // intent, their stance, their health and where they are.
    const imported = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@mmo-engine\/engine-core"/g)) {
        for (const part of (m[1] as string).split(",")) {
          const name = part.trim().replace(/^type\s+/, "");
          if (name) imported.add(name);
        }
      }
    }
    assert.deepEqual(
      [...imported].sort(),
      ["God", "Health", "Locomotion", "Needs", "PlayerIntent", "SimSystem", "SimWorld", "SystemAccess", "Transform"],
      "this kit's demand on the engine changed; say so in the roadmap if it grew",
    );
  });

  it("the port and the service are the engine's words, and only a test holds this kit to them", () => {
    // `MasteryPort` and `MasteryService` joined `engine-core/src/index.ts` for
    // this move. They are the engine's declaration of what it asks for, so a
    // *source* file here naming them would have the dependency the wrong way
    // round: a system answers a port, it does not import one to be one.
    for (const file of files) {
      // Code only: a comment saying which port a method answers is the point
      // of writing one, and `mastery-system.ts` carries exactly that.
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (/^\s*(\*|\/\/)/.test(line)) continue;
        for (const name of ["MasteryPort", "MasteryService"]) {
          assert.ok(!new RegExp(`\\b${name}\\b`).test(line), `${file.slice(REPO.length)} names ${name}: ${line.trim()}`);
        }
      }
    }
    const held = readFileSync(join(REPO, "packages", "kit-progress", "test", "mastery-port.test.ts"), "utf8");
    assert.match(held, /Conforms<MasterySystem, MasteryPort>/);
    assert.match(held, /Conforms<MasterySystem, MasteryService>/);
  });
});
