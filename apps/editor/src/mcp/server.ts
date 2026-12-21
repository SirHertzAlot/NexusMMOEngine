/**
 * The editor's MCP server (roadmap EM1, docs/EDITOR-MCP.md).
 *
 * Lets an outside agent work on the game the way a person does in the
 * editor: read content, save it through the host's own validation, and
 * run it. Content tools call the host functions directly, so they work
 * with or without the editor open and share its validation by
 * construction; run tools talk to the running editor, which owns the
 * play-mode server.
 *
 * Node only, like every `*-host.ts`: it never imports a view.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerContentTools } from "./tools-content.js";
import { registerRunTools } from "./tools-run.js";

export interface EditorMcpOptions {
  /** The repository the content lives in. */
  repoRoot: string;
  /** Where the running editor answers, e.g. http://localhost:5174. */
  editorUrl: string;
  /** Injected in tests. */
  fetchImpl?: typeof fetch;
}

export const SERVER_NAME = "nexus-editor";

/**
 * Where the editor's dev server answers unless MMO_EDITOR_URL says
 * otherwise. `localhost`, not 127.0.0.1: Vite binds "localhost", which on
 * some machines is the IPv6 loopback alone.
 */
export const DEFAULT_EDITOR_URL = "http://localhost:5174";

export function createEditorMcpServer(opts: EditorMcpOptions): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: "0.1.0" });
  registerContentTools(server, opts);
  registerRunTools(server, opts);
  return server;
}
