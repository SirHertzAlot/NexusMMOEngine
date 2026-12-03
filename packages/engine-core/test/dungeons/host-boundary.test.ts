/**
 * The host stops naming the dungeons (roadmap `ES5s`).
 *
 * This is the run-up `ES5h`, `ES5n`, `ES5o` and `ES5q` each did before their
 * kit's files moved, and it is the half worth guarding: once the host asks
 * for behaviour by name, the move that follows is a rewrite of import paths
 * and nothing else. The code is still in `src/dungeons/` while this file is
 * written; `ES5t` moves it, and this test should pass unchanged across that
 * move, because none of what it checks mentions where the code lives.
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
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { DungeonPool } from "../../src/dungeons/pool.js";
import { InstanceManager } from "../../src/dungeons/manager.js";
import { MemoryInstanceResultStore, flushInstanceResults } from "../../src/dungeons/results.js";
import { DEFAULT_INSTANCE_RULES, type DungeonContent } from "../../src/dungeons/content.js";
import type { InstanceResults, InstanceService } from "../../src/services.js";
import type { InstanceResult } from "../../src/vocabulary.js";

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
    // A kit or a test that had them from the dungeon keeps compiling.
    assert.match(read("dungeons/instance.ts"), /export type \{ InstanceOutcome, InstanceResult \};/);
  });
});

describe("ES5s: what the host asks for is what the dungeons do", () => {
  // A source-text gate alone would pass on a service nothing implements, so
  // both halves are checked: the manager conforms to the interface at
  // compile time, and answers it correctly at run time.
  type Conforms<T extends U, U> = T;
  type _Manager = Conforms<InstanceManager, InstanceService>;

  /**
   * Two doors and nothing else. Written here rather than loaded from the
   * repo's `content/dungeons`, because a door list is a game's content and
   * this test is about the shape the host reads it through.
   */
  const content: DungeonContent = {
    rules: DEFAULT_INSTANCE_RULES,
    entrances: {
      "barrow-mouth": { name: "The Barrow Mouth", x: 12, z: -40, radius: 6, rank: null, themes: [] },
      "flooded-stair": { name: "The Flooded Stair", x: -300.5, z: 88.25, radius: 4, rank: 2, themes: ["water"] },
    },
    props: { archetypes: {}, lift: {} } as DungeonContent["props"],
    looks: null,
    artAssets: {},
    artScales: {},
  };

  it("the manager answers respawnAnchors with a door per entrance", () => {
    const manager = new InstanceManager({
      content,
      pool: new DungeonPool("./data/dungeons-absent-on-purpose"),
      game: () => ({}) as never,
      credentialStore: null as never,
      characterStore: null as never,
      partyOf: () => null,
      weaponOf: () => null,
      armourOf: () => null,
      combat: { build: () => [] } as never,
      world: { build: () => [] } as never,
      lootPool: () => [],
      chestPool: () => [],
      grant: () => undefined,
      endpoint: (p: number) => `ws://127.0.0.1:${p}`,
      results: new MemoryInstanceResultStore(),
      log: () => undefined,
    } as never);
    // Name and coordinates, carried through unrounded; the radius, rank and
    // themes stay behind, because standing a character at a door needs none
    // of them. `server.ts` used to read all six out of the file itself.
    assert.deepEqual(
      [...manager.respawnAnchors()],
      [
        { name: "The Barrow Mouth", x: 12, z: -40 },
        { name: "The Flooded Stair", x: -300.5, z: 88.25 },
      ],
    );
  });

  it("answers an empty list when the game has no dungeons", () => {
    // The `?? []` in server.ts covers the module being off; this covers the
    // module being on with nothing baked, which is a fresh game.
    const manager = new InstanceManager({
      content: { ...content, entrances: {} },
      pool: new DungeonPool("./data/dungeons-absent-on-purpose"),
      results: new MemoryInstanceResultStore(),
    } as never);
    assert.deepEqual([...manager.respawnAnchors()], []);
  });

  it("the module's facade is an InstanceResults", async () => {
    // The same two functions modules/dungeons/server.js publishes, over a
    // store the host never sees.
    const store = new MemoryInstanceResultStore();
    const row: InstanceResult = {
      instance: "run-1",
      dungeon: "d",
      entrance: "e",
      outcome: "cleared",
      startedAt: 1,
      endedAt: 2,
      members: [1],
      kills: [],
      deaths: [],
      loot: [],
    };
    store.record(row, 0, 0);
    const facade: InstanceResults = {
      flush: (report) => flushInstanceResults(store, report),
    };
    const sent: InstanceResult[][] = [];
    const out = await facade.flush(async (results) => {
      sent.push(results);
      return results.map((r) => r.instance);
    });
    assert.equal(out.reported, 1);
    assert.deepEqual(sent[0]?.map((r) => r.instance), ["run-1"]);
    // Reported once: a second flush has nothing to carry.
    assert.equal((await facade.flush(async () => [])).reported, 0);
  });

  it("modules/dungeons/server.js publishes the facade, not the store", () => {
    const module = readFileSync(resolve(SRC, "..", "..", "..", "modules", "dungeons", "server.js"), "utf8");
    assert.match(module, /ctx\.stores\.instanceResults = \{/, "the module should publish an object of its own");
    assert.match(module, /flush: \(report\) => flushInstanceResults\(instanceResults, report\)/);
    assert.match(module, /close: \(\) => instanceResults\.close\(\)/);
  });
});
