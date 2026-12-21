#!/usr/bin/env node
/**
 * `npm run mcp` — the editor as an MCP server over stdio (roadmap MCP1,
 * docs/EDITOR-MCP.md). `.mcp.json` runs this file with node directly:
 * through npm, npm's own banner would land on stdout ahead of the protocol.
 *
 * stdout belongs to the protocol. The build's output goes to stderr, and so
 * does anything a host module logs with console.log/info.
 *
 *   MMO_EDITOR_URL   where the running editor answers (default http://localhost:5174)
 */

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

console.log = console.error;
console.info = console.error;

const build = spawnSync("npm", ["run", "build:lib", "--workspace", "@mmo-engine/editor"], {
  cwd: root,
  stdio: ["ignore", 2, 2],
  shell: process.platform === "win32",
});
if (build.status !== 0) {
  console.error(
    "[editor-mcp] the editor did not build (above). If a package it uses is not built yet, run `npm run build --workspace apps/editor` once, then try again.",
  );
  process.exit(1);
}

const { createEditorMcpServer, DEFAULT_EDITOR_URL } = await import(pathToFileURL(join(root, "apps", "editor", "dist", "src", "mcp", "server.js")).href);
const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");

const server = createEditorMcpServer({ repoRoot: root, editorUrl: process.env.MMO_EDITOR_URL ?? DEFAULT_EDITOR_URL });
await server.connect(new StdioServerTransport());
console.error("[editor-mcp] ready");
