/**
 * Run tools of the editor MCP server (MCP1): play mode and playtests, in the
 * running editor. A playtest run can take minutes, longer than an MCP
 * client waits for one call, so run_playtest starts it and playtest_status
 * is how the agent learns how it went.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PLAYTEST_NAME } from "../playtest-model.js";
import { editorRequest, type EditorReply } from "./editor-link.js";
import { errorResult, jsonResult } from "./results.js";
import type { EditorMcpOptions } from "./server.js";

const message = (e: unknown): string => (e as Error)?.message ?? String(e);

/** The editor's reply as a tool reply: its body when it worked, its error when it did not. */
function relay(reply: EditorReply): ReturnType<typeof jsonResult> {
  const body = reply.body as { ok?: boolean; error?: string } | null;
  if (reply.status >= 400 || body?.ok === false) {
    return errorResult(body?.error ?? `the editor answered ${reply.status}`, { status: reply.status });
  }
  return jsonResult(reply.body);
}

/**
 * A play-mode reply without the editor's one-session admin login (and the
 * load-test accounts that share it): those are for the editor's own
 * panels, never for an agent.
 */
function withoutLogin(reply: EditorReply): EditorReply {
  if (reply.body === null || typeof reply.body !== "object") return reply;
  const body = Object.fromEntries(
    Object.entries(reply.body as Record<string, unknown>).filter(([k]) => !/password|username|loadusers/i.test(k)),
  );
  return { ...reply, body };
}

const badName = (name: string): ReturnType<typeof errorResult> =>
  errorResult(`not a scenario name: "${name}" (lowercase letters, digits and dashes, starting with a letter)`);

export function registerRunTools(server: McpServer, opts: EditorMcpOptions): void {
  /** The one run this server has in flight (the editor runs one at a time too). */
  let running: string | null = null;
  /** Each scenario's last run started from here: the run, or why it failed. */
  const finished = new Map<string, { run?: unknown; error?: string }>();

  server.registerTool(
    "play_mode_status",
    {
      description: "Whether the editor's play-mode game server is running, and on which port.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        return relay(withoutLogin(await editorRequest(opts, "GET", "/api/editor/server/status")));
      } catch (e) {
        return errorResult(message(e));
      }
    },
  );

  server.registerTool(
    "play_mode_start",
    { description: "Start the editor's play-mode game server (one only; the editor refuses a second)." },
    async () => {
      try {
        return relay(withoutLogin(await editorRequest(opts, "POST", "/api/editor/server/start", 60_000)));
      } catch (e) {
        return errorResult(message(e));
      }
    },
  );

  server.registerTool(
    "play_mode_stop",
    { description: "Stop the play-mode game server the editor started." },
    async () => {
      try {
        return relay(withoutLogin(await editorRequest(opts, "POST", "/api/editor/server/stop", 30_000)));
      } catch (e) {
        return errorResult(message(e));
      }
    },
  );

  server.registerTool(
    "run_playtest",
    {
      description:
        "Start a saved playtest scenario (see list_documents kind=playtest) on its own scratch server. Returns at once; poll playtest_status for the result. One run at a time.",
      inputSchema: { name: z.string() },
    },
    async ({ name }) => {
      if (!PLAYTEST_NAME.test(name)) return badName(name);
      if (running !== null) return errorResult(`playtest "${running}" is already running — wait for it with playtest_status`);
      running = name;
      finished.delete(name);
      editorRequest(opts, "POST", `/api/editor/playtests/${name}/run`, null)
        .then((reply) => {
          const body = reply.body as { ok?: boolean; run?: unknown; error?: string } | null;
          finished.set(name, body?.ok ? { run: body.run } : { error: body?.error ?? `the editor answered ${reply.status}` });
        })
        .catch((e: unknown) => finished.set(name, { error: message(e) }))
        .finally(() => {
          running = null;
        });
      return jsonResult({ started: name });
    },
  );

  server.registerTool(
    "playtest_status",
    {
      description: "How a playtest scenario's newest run went: `running: true` while it runs, then the run with its assertion results.",
      inputSchema: { name: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ name }) => {
      if (!PLAYTEST_NAME.test(name)) return badName(name);
      if (running === name) return jsonResult({ running: true });
      const mine = finished.get(name);
      if (mine && mine.error === undefined) return jsonResult({ running: false, run: mine.run });
      // No reply of our own (or it was lost): the editor records every run it finishes.
      try {
        const reply = await editorRequest(opts, "GET", "/api/editor/playtests");
        const scenarios = ((reply.body as { scenarios?: Array<{ name: string; history?: unknown[] }> })?.scenarios ?? []);
        const newest = scenarios.find((s) => s.name === name)?.history?.[0];
        if (mine?.error !== undefined) {
          return newest === undefined ? errorResult(mine.error, { running: false }) : jsonResult({ running: false, run: newest, lostReply: mine.error });
        }
        return jsonResult(newest === undefined ? { running: false, runs: 0 } : { running: false, run: newest });
      } catch (e) {
        return errorResult(mine?.error ?? message(e));
      }
    },
  );
}
