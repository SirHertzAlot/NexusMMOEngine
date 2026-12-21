/**
 * `npm run mcp` (MCP1): the launcher builds the editor and then speaks MCP on
 * stdout — and nothing else, because a stray line there (npm's banner, a
 * build message, a host module's console.log) breaks the client.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("editor MCP launcher", () => {
  it("speaks only MCP on stdout", { timeout: 240_000 }, async () => {
    const child = spawn(process.execPath, [join(ROOT, "scripts", "editor-mcp.mjs")], { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.setEncoding("utf8");
    const firstLine = new Promise((resolve, reject) => {
      child.stdout.on("data", (chunk) => {
        out += chunk;
        if (out.includes("\n")) resolve(out.slice(0, out.indexOf("\n")));
      });
      child.on("exit", (code) => reject(new Error(`launcher exited ${code} before answering`)));
    });
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } })}\n`,
    );
    try {
      const line = await firstLine;
      const msg = JSON.parse(line);
      assert.equal(msg.jsonrpc, "2.0");
      assert.equal(msg.result.serverInfo.name, "nexus-editor");
      for (const l of out.split("\n").filter(Boolean)) assert.doesNotThrow(() => JSON.parse(l), l);
    } finally {
      child.kill();
    }
  });
});
