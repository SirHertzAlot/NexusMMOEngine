/**
 * MCP Look and Change tools (MCP1), through a real MCP client: the read →
 * save round trip with versions, conflicts, refusals with issues, and
 * content sent as a JSON string.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createEditorMcpServer } from "../src/mcp/server.js";

const REPO = resolve(fileURLToPath(import.meta.url), "..", "..", "..", "..", "..");

function fakeRepo(): string {
  const root = join(tmpdir(), `mmo-mcp-tools-${process.pid}-${Math.floor(Math.random() * 1e9)}`);
  for (const d of ["scenes", "rules", "playtests", "crafting", "species"]) {
    const from = join(REPO, "content", d);
    if (existsSync(from)) cpSync(from, join(root, "content", d), { recursive: true });
  }
  mkdirSync(join(root, "content", "prefabs"), { recursive: true });
  symlinkSync(join(REPO, "packages"), join(root, "packages"), "dir");
  return root;
}

async function connect(root: string): Promise<Client> {
  const server = createEditorMcpServer({ repoRoot: root, editorUrl: "http://127.0.0.1:1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type Reply = { isError?: boolean; body: Record<string, unknown> };
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Reply> {
  const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
  return { isError: r.isError, body: JSON.parse(r.content[0].text) as Record<string, unknown> };
}

describe("MCP content tools", () => {
  it("lists the content tools", async () => {
    const root = fakeRepo();
    const client = await connect(root);
    try {
      const names = (await client.listTools()).tools.map((t) => t.name);
      for (const n of ["list_documents", "read_document", "save_document", "list_problems", "content_catalog", "ecs_graph"]) {
        assert.ok(names.includes(n), n);
      }
    } finally {
      await client.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("read then save round-trips a scene, and a stale version is a conflict", async () => {
    const root = fakeRepo();
    const client = await connect(root);
    try {
      const listed = await call(client, "list_documents", { kind: "scene" });
      const name = ((listed.body.kinds as Array<{ names: string[] }>)[0].names)[0];
      const read = await call(client, "read_document", { kind: "scene", name });
      assert.ok(!read.isError);
      assert.match(String(read.body.file), /^content\/scenes\//);
      const first = String(read.body.version);
      const doc = read.body.content as { nodes: Array<{ id: string }> };
      const content = { ...doc, nodes: [...doc.nodes, { id: "mcp-probe", name: "touched by mcp" }] };
      const saved = await call(client, "save_document", { kind: "scene", name, content, version: first });
      assert.ok(!saved.isError, JSON.stringify(saved.body));
      const again = await call(client, "read_document", { kind: "scene", name });
      assert.ok((again.body.content as { nodes: Array<{ id: string }> }).nodes.some((n) => n.id === "mcp-probe"));
      assert.equal(again.body.version, saved.body.version);
      const stale = await call(client, "save_document", { kind: "scene", name, content, version: first });
      assert.equal(stale.isError, true);
      assert.equal(stale.body.conflict, true);
    } finally {
      await client.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a refused save returns every issue", async () => {
    const root = fakeRepo();
    const client = await connect(root);
    try {
      const read = await call(client, "read_document", { kind: "playtest", name: "smoke" });
      const bad = { ...(read.body.content as object), bots: -5, durationTicks: -1 };
      const r = await call(client, "save_document", { kind: "playtest", name: "smoke", content: bad, version: read.body.version });
      assert.equal(r.isError, true);
      assert.ok((r.body.issues as unknown[]).length >= 1);
    } finally {
      await client.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("accepts content sent as a JSON string and refuses one that isn't JSON", async () => {
    const root = fakeRepo();
    const client = await connect(root);
    try {
      const read = await call(client, "read_document", { kind: "playtest", name: "smoke" });
      const text = JSON.stringify({ ...(read.body.content as object), description: "from a string" });
      const ok = await call(client, "save_document", { kind: "playtest", name: "smoke", content: text, version: read.body.version });
      assert.ok(!ok.isError, JSON.stringify(ok.body));
      const bad = await call(client, "save_document", { kind: "playtest", name: "smoke", content: "{not json", version: ok.body.version });
      assert.equal(bad.isError, true);
      assert.match(String(bad.body.error), /not valid JSON/);
    } finally {
      await client.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("list_problems returns the problems list", async () => {
    const root = fakeRepo();
    const client = await connect(root);
    try {
      const r = await call(client, "list_problems");
      assert.ok(!r.isError, JSON.stringify(r.body));
      assert.ok(Array.isArray(r.body.problems));
    } finally {
      await client.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("save_document tells clients it overwrites files", async () => {
    const root = fakeRepo();
    const client = await connect(root);
    try {
      const save = (await client.listTools()).tools.find((t) => t.name === "save_document");
      assert.equal(save?.annotations?.destructiveHint, true);
      assert.equal(save?.annotations?.readOnlyHint, false);
    } finally {
      await client.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
