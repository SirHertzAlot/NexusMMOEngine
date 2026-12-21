/**
 * The editor's MCP server (roadmap MCP1): it starts, names itself, and the
 * result helpers shape tool replies the way every tool group relies on.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createEditorMcpServer, DEFAULT_EDITOR_URL } from "../src/mcp/server.js";
import { errorResult, jsonResult } from "../src/mcp/results.js";

describe("editor MCP server", () => {
  it("connects and reports its name", async () => {
    const server = createEditorMcpServer({ repoRoot: process.cwd(), editorUrl: "http://127.0.0.1:1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(a), client.connect(b)]);
    assert.equal(client.getServerVersion()?.name, "nexus-editor");
    await client.close();
  });

  it("shapes results as one JSON text block, errors flagged", () => {
    const ok = jsonResult({ a: 1 });
    assert.equal(ok.isError, undefined);
    assert.deepEqual(JSON.parse((ok.content[0] as { text: string }).text), { a: 1 });
    const bad = errorResult("nope", { issues: [1] });
    assert.equal(bad.isError, true);
    assert.deepEqual(JSON.parse((bad.content[0] as { text: string }).text), { error: "nope", issues: [1] });
  });

  it("looks for the editor where Vite serves it: localhost, which may be IPv6 only", () => {
    // Vite binds "localhost"; on a machine where that is ::1 alone, 127.0.0.1 gets no answer.
    assert.equal(DEFAULT_EDITOR_URL, "http://localhost:5174");
  });
});
