/**
 * The kinds of document the editor MCP server reads and saves (MCP1), each
 * one a thin table over the host functions the editor's own panels use —
 * so an agent's save is checked exactly as a person's is, and refused the
 * same way, with every issue and nothing written.
 *
 * Every name goes through the kind's whitelisted resolver before anything
 * touches the disk, and every resolved file must sit under content/: there
 * is no route from a name to assets/ or anywhere else.
 *
 * Saves are version-guarded: a read hands out the sha256 of the file's
 * bytes, and a save of an existing file must hand the same one back, so an
 * agent cannot overwrite a change it has not seen. There is no delete and
 * no rename here on purpose.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { PREFAB_NAME_RE } from "@mmo-engine/scene";
import { listScenes, readScene, resolveScenePath, saveScene } from "../scenes-host.js";
import { readRuleFile, resolveRulePath, ruleFileNames, saveRuleFile } from "../rules-host.js";
import { readGameplay, saveGameplay } from "../gameplay-host.js";
import { isGameplayTable } from "../gameplay-tables.js";
import { readPrefabs, saveDataTable } from "../data-host.js";
import { listPlaytests, playtestScenarioFile, readPlaytestScenario, savePlaytestScenario } from "../playtest-host.js";

export const DOC_KINDS = ["scene", "rules", "gameplay", "prefab", "playtest"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const isDocKind = (v: unknown): v is DocKind => typeof v === "string" && (DOC_KINDS as readonly string[]).includes(v);

export interface DocumentKind {
  kind: DocKind;
  /** One line for the agent: what this kind is and where it lives. */
  describe: string;
  list(repo: string): Promise<string[]>;
  /** The file `name` lives in. Throws { status: 404 } for a name the kind does not allow. */
  file(repo: string, name: string): string;
  read(repo: string, name: string): Promise<unknown>;
  /** Validate, then write. Throws { status: 400, issues } and writes nothing when refused. */
  save(repo: string, name: string, content: unknown): Promise<void>;
}

const notFound = (message: string): Error => Object.assign(new Error(message), { status: 404 });

/** The gameplay tables not already covered by `rules` (rules files) or `prefab`. */
const GAMEPLAY_NAMES = ["species", "refining", "reagents"] as const;

function gameplayFile(repo: string, name: string): string {
  if (!(GAMEPLAY_NAMES as readonly string[]).includes(name)) {
    throw notFound(`unknown gameplay table "${name}" (expected one of: ${GAMEPLAY_NAMES.join(", ")})`);
  }
  return name === "species" ? join(repo, "content", "species", "species.json") : join(repo, "content", "crafting", "recipes.json");
}

/**
 * refining and reagents share content/crafting/recipes.json, and a save as
 * one writes that section alone. Reading either returns the whole file, so
 * an edit to the other section would be dropped without a word: refuse it.
 */
function refuseOtherRecipeSections(file: string, name: string, content: unknown): void {
  if (content === null || typeof content !== "object" || Array.isArray(content)) return; // the host refuses that itself
  const disk = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as Record<string, unknown>;
  const next = content as Record<string, unknown>;
  const changed = [...new Set([...Object.keys(disk), ...Object.keys(next)])].filter((k) => k !== name && !isDeepStrictEqual(disk[k], next[k]));
  if (changed.length === 0) return;
  const issues = changed.map((k) => ({
    file: "recipes.json",
    path: k,
    message: `a save as gameplay/${name} writes only "${name}"; this changes "${k}" too — ${(GAMEPLAY_NAMES as readonly string[]).includes(k) ? `save it as gameplay/${k}` : "leave it as read"}`,
  }));
  throw Object.assign(new Error(`invalid ${name}: ${issues.length} problem${issues.length === 1 ? "" : "s"}`), { status: 400, issues });
}

function prefabFile(repo: string, name: string): string {
  if (!PREFAB_NAME_RE.test(name)) throw notFound(`bad prefab name "${name}" (lowercase letters, digits and dashes)`);
  return join(repo, "content", "prefabs", `${name}.prefab.json`);
}

export const DOCUMENT_KINDS: Record<DocKind, DocumentKind> = {
  scene: {
    kind: "scene",
    describe: "Scenes: content/scenes/<name>.scene.json — worlds, interiors and dungeons as node trees.",
    list: async (repo) => listScenes(repo),
    file: resolveScenePath,
    read: async (repo, name) => readScene(repo, name),
    save: async (repo, name, content) => saveScene(repo, name, content),
  },
  rules: {
    kind: "rules",
    describe: "Rules files: content/rules/<name>.json — combat, items, creatures, loot, skills and the rest. An absent file reads as the engine default.",
    list: async () => ruleFileNames(),
    file: resolveRulePath,
    read: async (repo, name) => {
      resolveRulePath(repo, name);
      return readRuleFile(repo, name as Parameters<typeof readRuleFile>[1]).content;
    },
    save: async (repo, name, content) => {
      resolveRulePath(repo, name);
      // A table the Gameplay grids edit gets their extra checks too, as it would from the editor.
      if (isGameplayTable(name)) await saveGameplay(repo, name, content);
      else saveRuleFile(repo, name as Parameters<typeof saveRuleFile>[1], content);
    },
  },
  gameplay: {
    kind: "gameplay",
    describe: "Gameplay tables not in rules: species (content/species/species.json; reads the full roster, saves the overlay), refining and reagents (both content/crafting/recipes.json).",
    list: async () => [...GAMEPLAY_NAMES],
    file: gameplayFile,
    read: async (repo, name) => {
      gameplayFile(repo, name);
      return (await readGameplay(repo)).tables[name as (typeof GAMEPLAY_NAMES)[number]];
    },
    save: async (repo, name, content) => {
      const file = gameplayFile(repo, name);
      if (name !== "species") refuseOtherRecipeSections(file, name, content);
      await saveGameplay(repo, name as (typeof GAMEPLAY_NAMES)[number], content);
    },
  },
  prefab: {
    kind: "prefab",
    describe: "Prefabs: content/prefabs/<name>.prefab.json — reusable node trees a scene places by name.",
    list: async (repo) => Object.keys(readPrefabs(repo)).sort(),
    file: prefabFile,
    read: async (repo, name) => {
      prefabFile(repo, name);
      const doc = readPrefabs(repo)[name];
      if (doc === undefined) throw notFound(`no prefab "${name}"`);
      return doc;
    },
    save: async (repo, name, content) => {
      prefabFile(repo, name);
      if (content === null || typeof content !== "object" || Array.isArray(content)) {
        throw Object.assign(new Error("a prefab is a JSON object"), { status: 400, issues: [{ path: "", message: "a prefab is a JSON object" }] });
      }
      // The prefabs table is saved whole; carry every other prefab along so none is ever removed.
      const rows: Record<string, unknown> = {};
      for (const [n, { version: _v, name: _n, ...rest }] of Object.entries(readPrefabs(repo))) rows[n] = rest;
      const { version: _v, name: _n, ...row } = content as Record<string, unknown>;
      rows[name] = row;
      await saveDataTable(repo, "prefabs", { prefabs: rows });
    },
  },
  playtest: {
    kind: "playtest",
    describe: "Playtest scenarios: content/playtests/<name>.playtest.json — scripted bot runs with assertions.",
    list: async (repo) => listPlaytests(repo),
    file: playtestScenarioFile,
    read: async (repo, name) => readPlaytestScenario(repo, name),
    save: async (repo, name, content) => savePlaytestScenario(repo, name, content),
  },
};

/** sha256 hex of the file's bytes, or "absent" when there is no file. */
export function versionOf(file: string): string {
  if (!existsSync(file)) return "absent";
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

const conflict = (message: string): Error => Object.assign(new Error(message), { status: 409 });

/**
 * Save `content` as `kind`/`name` if the file is still at `version`.
 * Throws { status: 404 } for a name the kind refuses, { status: 409 } when
 * the file moved on since it was read, { status: 400, issues } when the
 * host refuses the content. Returns the file's new version.
 */
export async function saveGuarded(repo: string, kind: DocKind, name: string, content: unknown, version: string | undefined): Promise<{ version: string }> {
  if (!isDocKind(kind)) throw Object.assign(new Error(`unknown kind "${String(kind)}" (expected one of: ${DOC_KINDS.join(", ")})`), { status: 400 });
  const doc = DOCUMENT_KINDS[kind];
  const file = resolve(doc.file(repo, name));
  const contentRoot = resolve(repo, "content");
  if (!file.startsWith(contentRoot + sep)) throw Object.assign(new Error("path escapes content/"), { status: 500 });

  const current = versionOf(file);
  const rel = file.slice(resolve(repo).length + 1).split(sep).join("/");
  if (current === "absent") {
    if (version !== undefined && version !== "absent") throw conflict(`${rel} no longer exists — read it again`);
  } else if (version === undefined || version === "absent") {
    throw conflict(version === undefined ? `read ${rel} first and pass back its version` : `${rel} was created since you read it — read it again`);
  } else if (version !== current) {
    throw conflict(`${rel} changed since you read it — read it again`);
  }
  await doc.save(repo, name, content);
  return { version: versionOf(file) };
}
