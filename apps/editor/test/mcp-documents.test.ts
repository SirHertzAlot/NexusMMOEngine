/**
 * MCP document kinds (MCP1): every kind lists and reads through the editor's
 * own host functions, saves are validated and version-guarded, and no name
 * can reach outside content/. Writes go to a throwaway repo root that holds
 * copies of the real content and a link to the built packages.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { emptyScene } from "@mmo-engine/scene";
import { DOCUMENT_KINDS, saveGuarded, versionOf, type DocKind } from "../src/mcp/documents.js";

// dist/test/x.test.js → repo root is four levels up.
const REPO = resolve(fileURLToPath(import.meta.url), "..", "..", "..", "..", "..");
const KINDS = Object.keys(DOCUMENT_KINDS) as DocKind[];

function fakeRepo(): string {
  const root = join(tmpdir(), `mmo-mcp-docs-${process.pid}-${Math.floor(Math.random() * 1e9)}`);
  for (const d of ["scenes", "rules", "playtests", "crafting", "species"]) {
    const from = join(REPO, "content", d);
    if (existsSync(from)) cpSync(from, join(root, "content", d), { recursive: true });
  }
  mkdirSync(join(root, "content", "prefabs"), { recursive: true });
  symlinkSync(join(REPO, "packages"), join(root, "packages"), "dir");
  return root;
}

function allFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
}

describe("MCP document kinds", () => {
  it("every kind lists names and reads with a version", async () => {
    const root = fakeRepo();
    try {
      for (const kind of KINDS) {
        if (kind === "prefab") continue; // the repo ships none; covered by the prefab test
        const names = await DOCUMENT_KINDS[kind].list(root);
        assert.ok(names.length > 0, `${kind} lists something`);
        const content = await DOCUMENT_KINDS[kind].read(root, names[0]);
        assert.ok(content !== undefined && content !== null, `${kind} reads ${names[0]}`);
        const v = versionOf(DOCUMENT_KINDS[kind].file(root, names[0]));
        assert.match(v, /^([0-9a-f]{64}|absent)$/, `${kind} version`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a refused save writes nothing and lists its issues", async () => {
    const root = fakeRepo();
    try {
      const name = (await DOCUMENT_KINDS.scene.list(root))[0];
      const file = DOCUMENT_KINDS.scene.file(root, name);
      const before = readFileSync(file);
      const doc = { ...(await DOCUMENT_KINDS.scene.read(root, name) as object), name: "someone-else" };
      await assert.rejects(saveGuarded(root, "scene", name, doc, versionOf(file)), (e: { status: number; issues: unknown[] }) => {
        assert.equal(e.status, 400);
        assert.ok(e.issues.length > 0);
        return true;
      });
      assert.deepEqual(readFileSync(file), before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("an escaping name is refused before anything is written", async () => {
    const root = fakeRepo();
    try {
      const before = allFiles(root).length;
      for (const kind of KINDS) {
        for (const bad of ["../rules", "assets/x", "a/b", "/etc/passwd", "", "..", "x\\y"]) {
          await assert.rejects(saveGuarded(root, kind, bad, {}, undefined), (e: { status: number }) => {
            assert.ok(e.status === 404 || e.status === 400, `${kind} "${bad}" → ${e.status}`);
            return true;
          });
          await assert.rejects(Promise.resolve().then(() => DOCUMENT_KINDS[kind].read(root, bad)));
        }
      }
      assert.equal(allFiles(root).length, before);
      assert.ok(!existsSync(join(root, "assets")));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses a save of an existing file without the version it was read at", async () => {
    const root = fakeRepo();
    try {
      const name = (await DOCUMENT_KINDS.scene.list(root))[0];
      const file = DOCUMENT_KINDS.scene.file(root, name);
      const doc = await DOCUMENT_KINDS.scene.read(root, name);
      await assert.rejects(saveGuarded(root, "scene", name, doc, undefined), (e: { status: number; message: string }) => {
        assert.equal(e.status, 409);
        assert.match(e.message, /read .* first/);
        return true;
      });
      await assert.rejects(saveGuarded(root, "scene", name, doc, "0".repeat(64)), (e: { status: number; message: string }) => {
        assert.equal(e.status, 409);
        assert.match(e.message, /changed since you read it/);
        return true;
      });
      const out = await saveGuarded(root, "scene", name, doc, versionOf(file));
      assert.equal(out.version, versionOf(file));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("creates a new scene when the version says it was absent", async () => {
    const root = fakeRepo();
    try {
      const out = await saveGuarded(root, "scene", "made-by-mcp", emptyScene("made-by-mcp", "world"), "absent");
      const file = DOCUMENT_KINDS.scene.file(root, "made-by-mcp");
      assert.ok(existsSync(file));
      assert.equal(out.version, versionOf(file));
      await assert.rejects(saveGuarded(root, "scene", "made-by-mcp", emptyScene("made-by-mcp", "world"), "absent"), { status: 409 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("saving one prefab keeps every other prefab", async () => {
    const root = fakeRepo();
    try {
      await saveGuarded(root, "prefab", "crate-a", { version: 1, name: "crate-a", kind: "group" }, undefined);
      await saveGuarded(root, "prefab", "crate-b", { version: 1, name: "crate-b", kind: "group" }, undefined);
      assert.deepEqual((await DOCUMENT_KINDS.prefab.list(root)).sort(), ["crate-a", "crate-b"]);
      const a = DOCUMENT_KINDS.prefab.file(root, "crate-a");
      await saveGuarded(root, "prefab", "crate-a", { version: 1, name: "crate-a", kind: "group", components: {} }, versionOf(a));
      assert.deepEqual((await DOCUMENT_KINDS.prefab.list(root)).sort(), ["crate-a", "crate-b"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a rules save of a gameplay table runs the grid checks too", async () => {
    const root = fakeRepo();
    try {
      const file = DOCUMENT_KINDS.rules.file(root, "loot");
      const loot = (await DOCUMENT_KINDS.rules.read(root, "loot")) as { tables: Record<string, unknown> };
      const broken = { ...loot, tables: { ...loot.tables, "mcp-bad": { entries: [{ base: "no-such-item-anywhere", chance: 1 }] } } };
      await assert.rejects(saveGuarded(root, "rules", "loot", broken, versionOf(file)), { status: 400 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a playtest scenario saves through the same validation as the editor", async () => {
    const root = fakeRepo();
    try {
      const file = DOCUMENT_KINDS.playtest.file(root, "smoke");
      const doc = (await DOCUMENT_KINDS.playtest.read(root, "smoke")) as Record<string, unknown>;
      await assert.rejects(saveGuarded(root, "playtest", "smoke", { ...doc, bots: -5 }, versionOf(file)), { status: 400 });
      await saveGuarded(root, "playtest", "smoke", { ...doc, description: "changed" }, versionOf(file));
      assert.equal(((await DOCUMENT_KINDS.playtest.read(root, "smoke")) as { description: string }).description, "changed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a recipes save that changes the other section is refused, not silently dropped", async () => {
    const root = fakeRepo();
    try {
      const file = DOCUMENT_KINDS.gameplay.file(root, "refining");
      const before = readFileSync(file);
      const recipes = (await DOCUMENT_KINDS.gameplay.read(root, "refining")) as Record<string, unknown>;
      const edited = { ...recipes, reagents: { ...(recipes.reagents as object), "mcp-new-reagent": {} } };
      await assert.rejects(saveGuarded(root, "gameplay", "refining", edited, versionOf(file)), (e: { status: number; issues: Array<{ message: string }> }) => {
        assert.equal(e.status, 400);
        assert.match(e.issues.map((i) => i.message).join(" "), /save it as gameplay\/reagents/);
        return true;
      });
      assert.deepEqual(readFileSync(file), before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
