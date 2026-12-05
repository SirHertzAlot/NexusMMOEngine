/**
 * This kit's boundary with the engine (`ES5t`), and the behaviour half of
 * `ES5s`'s gate, which came with the code it exercises.
 *
 * `kit-combat`, `kit-economy`, `kit-quests` and `kit-progress` each have a
 * file like this; the cross-kit scan lives in `kit-economy`'s copy, because
 * that is the kit holding the only `src` exception, and the general clause —
 * that nothing in `engine-core/src` imports a kit by any route — is in
 * `engine-core/test/economy/engine-boundary.test.ts` and covers every kit.
 *
 * What is worth holding here is this kit's own side, and it is the most
 * interesting side so far. A run is a *host*: its own world, its own gateway
 * on its own port, its own tick order. So this kit asks the engine for four
 * names no other kit needs — `buildSpawn`, `TransportKind`,
 * `PcgAssetLibrary`, `mountPcgService` — and the list below is the whole
 * demand, named rather than counted, so a review reads what a hosting kit
 * costs instead of inferring it from a number that moved.
 *
 * The two slots stayed behind on purpose. `DungeonCombatContext` and
 * `DungeonWorldContext` are declared in `engine-core/src/dungeons/`, which
 * is now the only thing in that directory, because `kit-combat` and
 * `kit-economy` implement them and no kit may import another: the
 * declaration has to belong to the one package all three depend on. That
 * is asserted from this side too, below, so a later tidy-up that "finishes
 * the move" by dragging them in here fails with the reason.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import type { InstanceResults, InstanceService } from "@mmo-engine/engine-core";
import { DEFAULT_INSTANCE_RULES, type DungeonContent } from "../src/content.js";
import { DungeonPool } from "../src/pool.js";
import { InstanceManager } from "../src/manager.js";
import { MemoryInstanceResultStore, flushInstanceResults } from "../src/results.js";
import type { InstanceResult } from "../src/instance.js";

/** This test runs from packages/kit-dungeons/dist/test. */
const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = join(REPO, "packages", "kit-dungeons", "src");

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

describe("kit boundary (ES5t)", () => {
  const files = sources(SRC);

  it("reaches the engine only through its public entry", () => {
    // A kit written outside this repository would have the bare specifier and
    // nothing more, so these sources have the same. A deep `dist/src/...`
    // path would compile and work, and would also be a claim this kit cannot
    // be written by anyone else.
    assert.ok(files.length >= 10, `expected this kit's sources, found ${files.length}`);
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
        assert.equal(other, "@mmo-engine/kit-dungeons", `${file.slice(REPO.length)} imports ${other}`);
      }
    }
  });

  it("asks the engine for exactly these names, and four of them are for hosting", () => {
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
    // Named, not counted. Four of these exist on the engine's public entry
    // *because* of this kit (ES5t): a kit that only ticks never needs to put
    // a spawn down, choose a transport, or hand a client the asset library
    // and RPC mount for a generated layout.
    for (const hosting of ["buildSpawn", "TransportKind", "PcgAssetLibrary", "mountPcgService"]) {
      assert.ok(imported.has(hosting), `${hosting} is what makes this kit a host; it should still be asked for`);
    }
    assert.deepEqual(
      [...imported].sort(),
      [
        "ArmourKind",
        "CharacterStore",
        "CreatureSystem",
        "CredentialStore",
        "DungeonAnchor",
        "DungeonCombatFactory",
        "DungeonWorld",
        "DungeonWorldFactory",
        "ExtensionPlayer",
        "GameRules",
        "Gateway",
        "GatewayExtension",
        "InstanceOutcome",
        "InstanceResult",
        "IntegrateSystem",
        "IntentSystem",
        "LifeEvent",
        "NO_DUNGEON_COMBAT",
        "NO_DUNGEON_WORLD",
        "PcgAssetLibrary",
        "ScaleResolver",
        "SimSystem",
        "SimWorld",
        "StatsSystem",
        "TransportKind",
        "Weapon",
        "buildSpawn",
        "gameContentPath",
        "hash",
        "mountPcgService",
        "spawnScatterEntity",
      ],
      "this kit's demand on the engine changed; say so in the roadmap if it grew",
    );
  });

  it("does not declare the slots it fills from, which belong to the engine", () => {
    // Two other kits implement these. If this kit declared them, satisfying a
    // run's combat slot would mean importing this kit from kit-combat, which
    // the clause above forbids — so the declaration stays in the one package
    // all three depend on, and a well-meant tidy-up fails here.
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const name of ["DungeonCombatContext", "DungeonWorldContext"]) {
        assert.doesNotMatch(
          text,
          new RegExp(`(?:interface|type)\\s+${name}\\b`),
          `${file.slice(REPO.length)} declares ${name}; kit-combat and kit-economy implement it, so the engine declares it`,
        );
      }
    }
  });
});

describe("ES5s: what the host asks for is what the dungeons do", () => {
  // The behaviour half of `ES5s`'s gate. The source-text half — that none of
  // the four files a server boots through names a dungeon — stayed in
  // `engine-core/test/dungeons/host-boundary.test.ts`, because it is an
  // assertion about the engine. This half came with the code it runs.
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
    const module = readFileSync(join(REPO, "modules", "dungeons", "server.js"), "utf8");
    assert.match(module, /ctx\.stores\.instanceResults = \{/, "the module should publish an object of its own");
    assert.match(module, /flush: \(report\) => flushInstanceResults\(instanceResults, report\)/);
    assert.match(module, /close: \(\) => instanceResults\.close\(\)/);
  });
});
