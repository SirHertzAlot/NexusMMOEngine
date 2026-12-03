/**
 * The host stops naming the dungeons (roadmap `ES5s`).
 *
 * This is the run-up `ES5h`, `ES5n`, `ES5o` and `ES5q` each did before their
 * kit's files moved, and it is the half worth guarding: once the host asks
 * for behaviour by name, the move that follows is a rewrite of import paths
 * and nothing else. It was written while the code was still in
 * `src/dungeons/`, and `ES5t` then moved the code without touching a line of
 * what follows, because none of it mentions where the code lives — which was
 * the claim. `ES5t`'s own clauses are the second `describe` below, and the
 * behaviour half of `ES5s`'s gate went with the code it exercises, to
 * `kit-dungeons/test/kit-boundary.test.ts`.
 *
 * Four holds came off:
 *
 * 1. `services.ts` imported `InstanceManager` to type the registry's
 *    `dungeons` row, so the engine's service table knew a dungeon class.
 *    It declares `InstanceService` now — the two questions the host asks a
 *    run manager, and nothing else the class happens to have.
 * 2. `server.ts` imported `loadDungeonContent` to read a game's
 *    `content/dungeons/entrances.json` itself, through an `(e: any)`, to
 *    find somewhere to stand a character who logged out underground. That
 *    is a game's content shape in the engine's entry point. The manager
 *    answers `respawnAnchors()` now, which is the same list without the
 *    file format.
 * 3. `server.ts` cast `moduleCtx.stores.instanceResults` back to
 *    `SqliteInstanceResultStore` and called `flushInstanceResults` on it —
 *    the engine importing a dungeon in order to report a dungeon. The
 *    module publishes an `InstanceResults` facade now (two functions), and
 *    `modules/dungeons/server.js` is where the store's class is known.
 * 4. `InstanceResult` and `InstanceOutcome` were declared in
 *    `dungeons/instance.ts`, which made `world/client.ts` and the gateway
 *    import a dungeon for a row they only pass along. They are vocabulary
 *    now, beside `LifeEvent` and the rest, with `DungeonAnchor` added for
 *    the door list. `dungeons/instance.ts` re-exports both, so a kit or a
 *    test that imports them from there still compiles.
 *
 * What is NOT claimed: that the engine has no dungeons. It still has all of
 * them, and `ES5t` is the move. The claim is narrower and is the one that
 * makes the move cheap — no file the host boots through can name one.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** This test runs from packages/engine-core/dist/test/dungeons. */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "src");
const read = (rel: string): string => readFileSync(join(SRC, rel), "utf8");

/**
 * The files a server boots through. Not every file in the engine: the point
 * is that the *host* — the entry point, the service table, the gateway and
 * the world client — is free of the dungeons, so that moving them is a
 * change to one module and one kit.
 */
const HOST = ["server.ts", "services.ts", "net/gateway.ts", "world/client.ts"];

/** Names that only the dungeon code should have. */
const DUNGEON_NAMES = [
  "InstanceManager",
  "DungeonInstance",
  "DungeonPool",
  "SqliteInstanceResultStore",
  "MemoryInstanceResultStore",
  "InstanceResultStore",
  "flushInstanceResults",
  "loadDungeonContent",
  "DungeonContent",
  "DEFAULT_DUNGEON_CONTENT",
];

/** Every module specifier a file imports, static or dynamic. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) found.push(m[1] as string);
  return found;
}

/** Lines that are not comments, which is where a name counts as a reference. */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

describe("ES5s: the host does not name the dungeons", () => {
  for (const file of HOST) {
    it(`${file} imports nothing out of the dungeon folder`, () => {
      for (const spec of specifiers(read(file))) {
        assert.doesNotMatch(spec, /dungeons\//, `${file} imports ${spec}`);
      }
    });

    it(`${file} names no dungeon class or loader`, () => {
      const text = code(read(file));
      for (const name of DUNGEON_NAMES) {
        assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`), `${file} names ${name}`);
      }
    });
  }

  it("server.ts asks for the doors and the flush by name", () => {
    const server = code(read("server.ts"));
    // The two replacements, pinned so that a revert to the old shape fails
    // here rather than passing quietly on a cast.
    assert.match(server, /respawnAnchors\(\)/, "server.ts should ask the service for the doors");
    assert.match(server, /instanceResults\.flush\(/, "server.ts should ask the facade for one flush");
    assert.doesNotMatch(server, /entrances\.json/, "reading a game's entrance file is the module's job");
  });

  it("the service table types its dungeons row as the host's interface", () => {
    assert.match(code(read("services.ts")), /dungeons:\s*InstanceService;/);
  });

  it("the result rows are vocabulary, and the dungeon still re-exports them", () => {
    const vocab = read("vocabulary.ts");
    for (const name of ["InstanceOutcome", "InstanceResult", "DungeonAnchor"]) {
      assert.match(vocab, new RegExp(`export (?:type|interface) ${name}\\b`), `${name} should be vocabulary`);
    }
    // A kit or a test that had them from the run keeps compiling. `ES5t`
    // moved that file into `@mmo-engine/kit-dungeons`, so this is read from
    // there — the assertion is about the re-export, not about where it is.
    const run = readFileSync(join(SRC, "..", "..", "kit-dungeons", "src", "instance.ts"), "utf8");
    assert.match(run, /export type \{ InstanceOutcome, InstanceResult \};/);
  });
});

/**
 * What moved into `@mmo-engine/kit-dungeons`, by the path it used to have.
 *
 * Kept as the old paths on purpose: the failure this guards against is
 * someone re-adding one of these here rather than in the kit, and the message
 * naming the path it used to live at is the useful one.
 */
const MOVED = [
  "dungeons/content.ts",
  "dungeons/instance.ts",
  "dungeons/interiors.ts",
  "dungeons/manager.ts",
  "dungeons/placement.ts",
  "dungeons/pool.ts",
  "dungeons/prop-mesh.ts",
  "dungeons/results.ts",
  "dungeons/walls.ts",
];

/**
 * The kit's exports, which nothing in the engine should be able to name.
 *
 * `InstanceResult` and `InstanceOutcome` are deliberately absent: `ES5s` made
 * them vocabulary, so the engine declares them and the kit re-exports them —
 * a name the host owns too is not a coupling. Same reason `QuestService` was
 * left out of the quests' list and `lessonTerms` out of the economy's.
 */
const NAMES = [
  "DungeonInstance",
  "DungeonPool",
  "DungeonWallSystem",
  "InstanceManager",
  "MemoryInstanceResultStore",
  "SqliteInstanceResultStore",
  "InstanceResultStore",
  "flushInstanceResults",
  "loadDungeonContent",
  "parseDungeonContent",
  "DEFAULT_DUNGEON_CONTENT",
  "DEFAULT_INSTANCE_RULES",
  "EMPTY_DUNGEON_CONTENT",
  "InstanceRulesSchema",
  "EntrancesSchema",
  "DungeonPropsSchema",
  "DungeonLooksSchema",
  "readLayout",
  "walkableAt",
  "propMesh",
  "placeChestsAndTraps",
  "interiorSpawns",
];

/** Every `.ts` under `src`, recursively. */
function engineSources(dir: string = SRC, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) engineSources(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("ES5t: the engine has no dungeon", () => {
  it("none of what moved is back in src", () => {
    for (const rel of MOVED) {
      assert.equal(existsSync(join(SRC, rel)), false, `${rel} belongs to @mmo-engine/kit-dungeons now`);
    }
  });

  it("src/dungeons holds the two slots and nothing else", () => {
    // The directory survives on purpose, and this is the only reason it may:
    // `kit-combat` and `kit-economy` implement `DungeonCombatContext` and
    // `DungeonWorldContext`, and no kit may import another, so the
    // declaration belongs to the package all three depend on. Anything else
    // appearing here is the dungeons coming back.
    assert.deepEqual(readdirSync(join(SRC, "dungeons")).sort(), ["combat-slot.ts", "world-slot.ts"]);
  });

  it("names none of the kit's exports in code", () => {
    for (const file of engineSources()) {
      const text = code(readFileSync(file, "utf8"));
      const where = file.slice(SRC.length + 1);
      for (const name of NAMES) {
        assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`), `${where} names ${name}`);
      }
    }
  });
});
