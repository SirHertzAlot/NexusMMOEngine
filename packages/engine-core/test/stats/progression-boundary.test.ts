/**
 * What the host may no longer know about the progression (`ES5q`, `ES5r`).
 *
 * `ES5q` turned three reaches into questions: the gateway had held the
 * mastery system and written its skill sheet's typed arrays, `server.ts` had
 * built a scratch `SkillSheet` from the system's index to credit an offline
 * gather, and `characters/store.ts` and `world/character-sync.ts` had both
 * known what a saved skill row looks like. `ES5r` then moved the code into
 * `@mmo-engine/kit-progress`, so this file is what keeps the engine from
 * learning any of it again.
 *
 * It reads the engine's own source text rather than running anything, which
 * is why it stayed when the port's behaviour tests went with the system to
 * `packages/kit-progress/test/mastery-port.test.ts`. The signatures are
 * matched **anchored at end of line**, not with `includes`: a demand widened
 * to `string | null | undefined` contains the narrow one, and a substring
 * check would call that the same demand.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** This test runs from packages/engine-core/dist/test/stats. */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "src");
const source = (...parts: string[]): string => readFileSync(join(SRC, ...parts), "utf8");

/** What `ES5r` moved into `@mmo-engine/kit-progress`. */
const MOVED = ["stats/mastery.ts", "stats/mastery-system.ts", "stats/needs-system.ts"] as const;

/**
 * Names the engine's own wiring may not use again. `MasteryPort`,
 * `MasteryService` and the `mastery` key are deliberately not here: those are
 * the engine's words for what it asks, and a key imports nothing.
 */
const NAMES = ["MasterySystem", "NeedsSystem", "SkillIndex", "SkillSheet", "SkillSave", "skillRowsOf", "DisciplineView", "USE_EVERY_SECONDS", "SWIM_DIFFICULTY", "ATHLETICS_DIFFICULTY"] as const;

describe("none of what moved into the progression kit is back in the engine (ES5r)", () => {
  it("the files are gone, and so is nothing else in stats/", () => {
    for (const rel of MOVED) assert.equal(existsSync(join(SRC, rel)), false, `${rel} should be in kit-progress`);
    // The three that stayed, and why: a stat book is a field of `SimWorld`,
    // the stats system only copies what the engine keeps into components,
    // and the telemetry counters are the gateway's own.
    for (const rel of ["stats/stat-book.ts", "stats/stats-system.ts", "stats/telemetry.ts"]) {
      assert.equal(existsSync(join(SRC, rel)), true, `${rel} belongs to the engine`);
    }
  });

  it("nothing in the engine imports a kit, or names one of this kit's exports", () => {
    const files = allSources(SRC);
    assert.ok(files.length > 100, "expected to be reading the whole of src");
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const where = file.slice(SRC.length + 1);
      // Specifiers, not prose: `dungeons/combat-slot.ts` explains in its own
      // doc block why the fighting could leave for `@mmo-engine/kit-combat`,
      // and saying so is not importing it.
      for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
        assert.doesNotMatch(m[1] as string, /^@mmo-engine\/kit-/, `${where} imports a kit`);
      }
      for (const rel of MOVED) {
        const stem = rel.replace(/^stats\//, "").replace(/\.ts$/, "");
        assert.doesNotMatch(text, new RegExp(`["'./]stats/${stem}\\.js["']`), `${where} still imports ${rel}`);
      }
      for (const name of NAMES) {
        // A comment may still explain what used to be here, and `net/ports.ts`
        // and `services.ts` say in prose what they replaced.
        for (const line of text.split("\n")) {
          if (/^\s*(\*|\/\/)/.test(line)) continue;
          assert.ok(!new RegExp(`\\b${name}\\b`).test(line), `${where} names ${name}: ${line.trim()}`);
        }
      }
    }
  });
});

function allSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...allSources(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("what the host may no longer know (ES5q)", () => {
  it("the character store keeps progress as rows, not as a shape it knows", () => {
    const text = source("characters", "store.ts");
    assert.match(text, /^\s*saveSkills\?\(characterId: number, skills: unknown\): void;$/m);
    assert.match(text, /^\s*loadSkills\?\(characterId: number\): unknown \| null;$/m);
    assert.doesNotMatch(text, /\bSkillSave\b/, "the store should not name the sheet's save shape");
  });

  it("the world record carries them the same way, and validates no row", () => {
    const text = source("world", "character-sync.ts");
    assert.doesNotMatch(text, /\bSkillSave\b/);
    assert.doesNotMatch(
      text,
      /isSkillSave/,
      "a host-side row validator is a game's progression the host knows the shape of",
    );
    assert.match(text, /skills: Record<string, unknown> \| null;/);
  });

  it("the service declares exactly what the entry point calls", () => {
    // End-of-line anchored, not a substring: a demand widened to
    // `unknown | null` contains the narrow one, and `includes` would have
    // called the weaker demand the same demand (the lesson from `ES5o`).
    const text = source("services.ts");
    for (const member of [
      "levelOf(eid: number, skill: string): number;",
      "train(eid: number, skill: string, difficulty: number, targetKey: number, nowMs: number): void;",
      "trainSaved(rows: unknown, skill: string, difficulty: number, targetKey: number, nowMs: number): unknown | null;",
      "familiarity(eid: number, family: string): number;",
      "useFamily(eid: number, family: string, nowMs: number): void;",
      "knows(eid: number, technique: string): boolean;",
    ]) {
      assert.match(
        text,
        new RegExp(`^\\s*${member.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"),
        `services.ts should declare exactly: ${member}`,
      );
    }
    assert.match(text, /mastery: MasteryService;/, "and the registry's row should be the interface");
  });

  it("the gateway holds no sheet and writes no array of one", () => {
    const text = source("net", "gateway.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    assert.ok(text.includes('this.ports.first("mastery")'), "it should ask for the port");
    assert.doesNotMatch(text, /\bsheetOf\b/, "no reaching through the system for a sheet");
    assert.doesNotMatch(text, /mastery\??\.index\b/, "no reading the game's skill index");
    // The option that handed the system over, which was a field of
    // `GatewayOptions` at the start of its own line. (A lesson's
    // `info: { npc: string; mastery?: string }` is a different thing and
    // stays, which is why this is anchored rather than a substring.)
    assert.doesNotMatch(text, /^ {2}mastery\?: /m, "no option handing the system over");
  });
});
