/**
 * The gate for ES2: with no `game.json` and no `MMO_*` variable set, every
 * path `@mmo-engine/sdk` resolves is the constant the engine already had.
 *
 * Each case imports the real constant rather than restating its path, so a
 * constant that moves fails here instead of silently disagreeing with the
 * manifest. The few seams whose default lives inline in `server.ts` or in
 * a package engine-core does not depend on are checked against that file's
 * own text, the same way `rules-hook-overrides.test.ts` guards the hook
 * call sites.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { DEFAULT_CRAFTING_FILE } from "@mmo-engine/crafting";
import { ENGINE_ROOT, SEAMS, SEAM_KEYS, openGameProject, type GameProject, type SeamKey } from "@mmo-engine/sdk";
import { DEFAULT_COMBAT_FILE } from "../src/combat-content.js";
import { DEFAULT_PCG_ASSETS } from "../src/pcg/boot.js";
import { DEFAULT_BIOME_REGISTRY } from "../src/procgen/biome-registry.js";
import { DEFAULT_NATURAL_WEAPONS } from "../src/procgen/wildlife-creatures.js";
import { DEFAULT_WILDLIFE_TABLE } from "../src/procgen/wildlife-table.js";
import { DEFAULT_ECOLOGY_PLAN } from "../src/procgen/world-populator.js";
import { DEFAULT_RULES_DIR } from "../src/rules/boot.js";
import { DEFAULT_SCALE_FILE } from "../src/scale.js";
import { DEFAULT_PREFABS_DIR, DEFAULT_SCENES_DIR } from "../src/scene-spawn.js";
import { DEFAULT_SERVER_SETTINGS_DIR } from "../src/server-settings.js";
import { DEFAULT_SPECIES_FILE } from "../src/species-roster.js";

/** This test runs from packages/engine-core/dist/test. */
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const source = (rel: string): string => readFileSync(join(REPO_ROOT, rel), "utf8");

/** No manifest anywhere, no variables: the engine as it was. */
const bare = (): GameProject => openGameProject({ env: {}, cwd: REPO_ROOT, exists: () => false });

/** The engine's own constant for each seam that exports one. */
const CONSTANTS: Partial<Record<SeamKey, string>> = {
  rulesDir: DEFAULT_RULES_DIR,
  scenesDir: DEFAULT_SCENES_DIR,
  prefabsDir: DEFAULT_PREFABS_DIR,
  serverSettingsDir: DEFAULT_SERVER_SETTINGS_DIR,
  combatFile: DEFAULT_COMBAT_FILE,
  craftingFile: DEFAULT_CRAFTING_FILE,
  speciesFile: DEFAULT_SPECIES_FILE,
  scaleFile: DEFAULT_SCALE_FILE,
  pcgAssetsDir: DEFAULT_PCG_ASSETS,
  biomesFile: DEFAULT_BIOME_REGISTRY,
  ecologyFile: DEFAULT_ECOLOGY_PLAN,
  wildlifeTableFile: DEFAULT_WILDLIFE_TABLE,
  naturalWeaponsFile: DEFAULT_NATURAL_WEAPONS,
};

describe("ES2: the resolver's defaults are the engine's own", () => {
  const project = bare();

  for (const [key, constant] of Object.entries(CONSTANTS) as [SeamKey, string][]) {
    it(`${key} is the engine's constant`, () => {
      assert.equal(project.paths[key], constant);
      assert.equal(project.sources[key], "default");
    });
  }

  it("covers the engine's exported path constants: a new one has to be added here", () => {
    // Every DEFAULT_* constant in engine-core's sources that resolves to a
    // content path. If this list grows, the seam table and CONSTANTS above
    // grow with it rather than the engine gaining a path a game cannot move.
    //
    // ES7a changed what this has to look for. These constants used to spell
    // `content/` into a URL or a `path.resolve`, so the pattern matched the
    // literal; they call `gameContentPath()` / `engineContentPath()` now, and
    // a pattern over `content/` would have quietly matched nothing and passed
    // — the same blind spot ES5u, ES6c, ES6d and ES6f each hit from a
    // different angle. So it matches either spelling, and the count is
    // asserted: a pattern that finds nothing fails here.
    const files = [
      "packages/engine-core/src/combat-content.ts",
      "packages/kit-dungeons/src/content.ts",
      "packages/engine-core/src/pcg/boot.ts",
      "packages/engine-core/src/procgen/biome-registry.ts",
      "packages/engine-core/src/procgen/wildlife-creatures.ts",
      "packages/engine-core/src/procgen/wildlife-table.ts",
      "packages/engine-core/src/procgen/world-populator.ts",
      "packages/kit-quests/src/content.ts",
      "packages/engine-core/src/rules/boot.ts",
      "packages/engine-core/src/scale.ts",
      "packages/engine-core/src/scene-spawn.ts",
      "packages/engine-core/src/server-settings.ts",
      "packages/engine-core/src/species-roster.ts",
    ];
    const found = new Set<string>();
    for (const rel of files) {
      const text = source(rel);
      for (const m of text.matchAll(/export const (DEFAULT_[A-Z_]+)\s*=[^;]*content\//g)) {
        found.add(m[1] as string);
      }
      for (const m of text.matchAll(
        /export const (DEFAULT_[A-Z_]+)\s*=\s*(?:game|engine)ContentPath\(/g,
      )) {
        found.add(m[1] as string);
      }
    }
    const covered = new Set([
      "DEFAULT_COMBAT_FILE",
      "DEFAULT_DUNGEON_CONTENT",
      "DEFAULT_PCG_ASSETS",
      "DEFAULT_BIOME_REGISTRY",
      "DEFAULT_NATURAL_WEAPONS",
      "DEFAULT_WILDLIFE_TABLE",
      "DEFAULT_ECOLOGY_PLAN",
      "DEFAULT_QUEST_DIR",
      "DEFAULT_RULES_DIR",
      "DEFAULT_SCALE_FILE",
      "DEFAULT_SCENES_DIR",
      "DEFAULT_PREFABS_DIR",
      "DEFAULT_SERVER_SETTINGS_DIR",
      "DEFAULT_SPECIES_FILE",
    ]);
    const missing = [...found].filter((n) => !covered.has(n));
    assert.deepEqual(missing, [], `these constants are not in the seam table yet: ${missing.join(", ")}`);
    // The pattern has to keep seeing them. Thirteen of the fourteen covered
    // names are declared in the files above (DEFAULT_CRAFTING_FILE lives in
    // @mmo-engine/crafting), so anything much below that means the match
    // stopped working, not that the engine got tidier.
    assert.ok(found.size >= 13, `expected to find the path constants, found ${found.size}: ${[...found].join(", ")}`);
  });

  it("ES7a: only content-root.ts works out where a game's content is", () => {
    // Thirteen files used to answer that question for themselves, seven with
    // a `candidate5`/`candidate4`/cwd ladder and six with a fixed depth into
    // a URL — right only when the module runs from `dist/`, since the level
    // the build adds is baked into the count. Neither survives the game
    // moving (ES7), and a depth count is a string tsc never checks, which is
    // how #776 reddened main. One file holds the answer now, and this names
    // it: a new resolver in a second file fails here rather than being found
    // by the next move.
    const SRC = join(REPO_ROOT, "packages", "engine-core", "src");
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.name.endsWith(".ts")) continue;
        const code = readFileSync(full, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
        // A path that lands on a content root, in either shape the engine
        // used: `..` segments ending in a `content` path *segment* (so this
        // file's own `../content-root.js` import is not one), or `content`
        // joined onto a root. The lookahead is the whole trick — matching
        // `content` as a word would make the import of the fix look like the
        // thing being forbidden.
        if (/(?:\.\.\/)+content(?=["'`/])/.test(code) || /(?:join|resolve)\([^)]*"content"/.test(code)) {
          offenders.push(relative(SRC, full).split(sep).join("/"));
        }
      }
    };
    walk(SRC);
    assert.deepEqual(offenders, ["content-root.ts"]);
  });

  it("resolves the seams whose default is inline in server.ts to the same place", () => {
    const text = source("packages/engine-core/src/server.ts");
    // server.ts built these from REPO_ROOT before ES2; it now reads them
    // from the project, so what is asserted is the resolved value plus the
    // fact that server.ts no longer spells the path out.
    const inline: [SeamKey, string][] = [
      ["vendorsFile", join(REPO_ROOT, "content", "vendors.json")],
      ["structuresFile", join(REPO_ROOT, "content", "structures.json")],
      ["civicRulesFile", join(REPO_ROOT, "content", "rules", "civic.json")],
      ["settlementsDir", join(REPO_ROOT, "content", "settlements")],
      ["lessonsFile", join(REPO_ROOT, "content", "lessons.json")],
      ["modulesSetFile", join(REPO_ROOT, "content", "modules.json")],
      ["modulesDir", join(REPO_ROOT, "modules")],
    ];
    for (const [key, expected] of inline) {
      assert.equal(project.paths[key], expected, key);
    }
    assert.doesNotMatch(text, /path\.join\(REPO_ROOT, "content"/, "server.ts should read content paths from the project");
  });

  it("leaves no MMO_* || DEFAULT_* pair behind, which would ignore a manifest", () => {
    // Each of these resolves the same seam the project already resolved, so a
    // `game.json` that moved it would be read everywhere but here. Three such
    // pairs survived the first pass (questDir, dungeonDir, respawnAnchors).
    const text = source("packages/engine-core/src/server.ts");
    const pairs = [...text.matchAll(/process\.env\.(MMO_[A-Z_]+)\s*(?:\|\||\?\?)\s*(DEFAULT_[A-Z_]+)/g)].map(
      (m) => `${m[1]} || ${m[2]}`,
    );
    assert.deepEqual(pairs, [], `server.ts should read these from the project: ${pairs.join(", ")}`);
  });

  it("agrees with the settlement CLIs' own resolver, which engine-core does not depend on", () => {
    // packages/settlement/src/paths.ts keeps its own copy by design (the
    // packages do not depend on each other), so this reads its text.
    const text = source("packages/settlement/src/paths.ts");
    for (const [key, literal] of [
      ["settlementRulesFile", 'resolve(root, "content", "settlements", "rules.json")'],
      ["characterRulesFile", 'resolve(root, "content", "settlements", "character.json")'],
      ["settlementsDir", 'resolve(content, "settlements")'],
      ["scenesDir", 'resolve(content, "scenes")'],
      ["scaleFile", 'resolve(content, "scale.json")'],
      ["scaleLocalFile", 'resolve(content, "scale.local.json")'],
      ["catalogFile", 'resolve(assets, "catalog.json")'],
    ] as [SeamKey, string][]) {
      assert.ok(text.includes(literal), `${key}: ${literal} is no longer in settlement/src/paths.ts`);
      assert.equal(project.sources[key], "default");
    }
    assert.equal(project.paths.settlementRulesFile, join(REPO_ROOT, "content", "settlements", "rules.json"));
    assert.equal(project.paths.characterRulesFile, join(REPO_ROOT, "content", "settlements", "character.json"));
    assert.equal(project.paths.scaleLocalFile, join(REPO_ROOT, "content", "scale.local.json"));
    assert.equal(project.paths.catalogFile, join(REPO_ROOT, "assets", "catalog.json"));
    assert.equal(
      project.paths.characterCatalogFile,
      join(REPO_ROOT, "assets", "models", "glb", "modular-fantasy-hero", "Rigged", "catalog.json"),
    );
  });

  it("agrees with the dungeons kit's own constant, which engine-core does not depend on", () => {
    // `DEFAULT_DUNGEON_CONTENT` left with the dungeons (ES5t), so this reads
    // the kit's text and asserts both halves — the kit still resolves
    // `content/dungeons`, and the seam the engine hands a module resolves to
    // the same place. It cannot be in CONSTANTS any more, because that table
    // is "the engine's own constant" and this one is a kit's.
    //
    // Unlike the quests below, this kit no longer works the path out for
    // itself: ES7a gave the engine one question for where a game's content
    // is, and the ES7a/ES5t merge pointed the kit at it. So what is asserted
    // is that it asks `gameContentPath` rather than that it still carries
    // the three fallbacks ES7a took out.
    const text = source("packages/kit-dungeons/src/content.ts");
    assert.match(text, /export const DEFAULT_DUNGEON_CONTENT = gameContentPath\("dungeons"\);/);
    assert.match(text, /import \{ gameContentPath \} from "@mmo-engine\/engine-core";/);
    assert.ok(
      !/resolveDungeonContent|content-root\.js/.test(text),
      "kit-dungeons/src/content.ts has gone back to working the path out itself (ES7a)",
    );
    assert.equal(project.paths.dungeonsDir, join(REPO_ROOT, "content", "dungeons"));
    assert.equal(project.sources.dungeonsDir, "default");
  });

  it("agrees with the quests kit's own constant, which engine-core does not depend on", () => {
    // `DEFAULT_QUEST_DIR` moved to `@mmo-engine/kit-quests` with the rest of
    // the quests (ES5p), and the engine may not import a kit — so this reads
    // the kit's text, the same way the settlement CLIs' resolver is read
    // below. What is asserted is both halves: the kit still resolves
    // `content/quests`, and the seam the engine hands a module resolves to
    // the same place.
    const text = source("packages/kit-quests/src/content.ts");
    assert.match(text, /export const DEFAULT_QUEST_DIR = resolveQuestDir\(\);/);
    for (const literal of ['"../../../../../content/quests"', '"../../../../content/quests"', 'resolve(process.cwd(), "content/quests")']) {
      assert.ok(text.includes(literal), `${literal} is no longer in kit-quests/src/content.ts`);
    }
    assert.equal(project.paths.questsDir, join(REPO_ROOT, "content", "quests"));
    assert.equal(project.sources.questsDir, "default");
  });

  it("reads every variable the engine documents for a path", () => {
    const text = source("docs/CONFIGURATION.md");
    for (const seam of SEAMS) {
      for (const name of seam.env) {
        assert.ok(text.includes(`\`${name}\``), `${name} (${seam.key}) is not in CONFIGURATION.md`);
      }
    }
  });

  it("puts the checkout where the engine's own constants put it", () => {
    assert.equal(ENGINE_ROOT, REPO_ROOT.replace(/\/$/, ""));
    assert.equal(project.root, ENGINE_ROOT);
    assert.equal(project.contentDir, join(ENGINE_ROOT, "content"));
  });

  it("leaves nothing in the table unchecked", () => {
    const checked = new Set<string>([
      ...Object.keys(CONSTANTS),
      // Both of these are a kit's constant rather than the engine's, so they
      // cannot be in CONSTANTS; each has a clause of its own above that reads
      // the kit's text (ES5p for the quests, ES5t for the dungeons).
      "dungeonsDir",
      "questsDir",
      "vendorsFile",
      "structuresFile",
      "civicRulesFile",
      "settlementsDir",
      "lessonsFile",
      "modulesSetFile",
      "modulesDir",
      "settlementRulesFile",
      "characterRulesFile",
      "characterCreationFile",
      "scaleLocalFile",
      "catalogFile",
      "characterCatalogFile",
      "speciesDir",
      "synthesisFile",
      "animationClipsFile",
      "graphFile",
      "creditsFile",
      "worldSpecFile",
      "dataDir",
    ]);
    assert.deepEqual([...SEAM_KEYS].filter((k) => !checked.has(k)), []);
  });

  it("resolves the remaining seams where the repo actually keeps them", () => {
    assert.equal(project.paths.speciesDir, join(REPO_ROOT, "content", "species"));
    assert.equal(project.paths.characterCreationFile, join(REPO_ROOT, "content", "character-creation.json"));
    assert.equal(project.paths.synthesisFile, join(REPO_ROOT, "content", "synthesis", "fantasy-kingdom.local.json"));
    assert.equal(project.paths.animationClipsFile, join(REPO_ROOT, "content", "animation", "clips.json"));
    assert.equal(project.paths.graphFile, join(REPO_ROOT, "content", "graph", "ecs-graph.json"));
    assert.equal(project.paths.creditsFile, join(REPO_ROOT, "content", "credits.json"));
    assert.equal(project.paths.worldSpecFile, join(REPO_ROOT, "packages", "engine-core", "worlds", "default.world.json"));
    // dataDir has always been relative to where the process was started.
    assert.equal(openGameProject({ env: {}, cwd: "/srv/run", exists: () => false }).paths.dataDir, join("/srv", "run", "data"));
  });
});
